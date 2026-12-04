import cron, { ScheduledTask } from 'node-cron';
import { runTelemetryRollup, checkAndAutoResync, type RollupStats } from './telemetryRollup';
import logger from '../common/utils/logger';
import { SnapshotInterval } from '../generated/prisma/client';
import { tryWithDistributedLock } from '../common/utils/distributedLock';
import { withTimeout } from '../config/redis';
import { ReportService } from '../modules/report/report.service';
import { CommandService } from '../modules/command/command.service';

export interface SchedulerJobStatus {
  lastRunAt: string | null;
  lastStatus: 'idle' | 'running' | 'completed' | 'partial' | 'skipped' | 'failed';
  lastOutcome?: RollupStats;
  lastSkipReason?: 'overlap' | 'lock_held' | 'lock_unavailable';
  lastError?: string;
  skippedCount: number;
  partialCount: number;
  failedCount: number;
}

const JOB_NAMES = [
  'rollup:15min',
  'rollup:hourly',
  'rollup:daily',
  'rollup:monthly',
  'rollup:auto-resync',
  'rollup:daily-startup',
] as const;

type JobName = (typeof JOB_NAMES)[number];

let fifteenMinJob: ScheduledTask | null = null;
let hourlyJob: ScheduledTask | null = null;
let dailyJob: ScheduledTask | null = null;
let monthlyJob: ScheduledTask | null = null;
let autoResyncJob: ScheduledTask | null = null;
let recoveryTimer: NodeJS.Timeout | null = null;
let isSchedulerInitialized = false;

const runningJobs = new Set<JobName>();
const activeExecutions = new Set<Promise<void>>();
const jobStatuses = new Map<JobName, SchedulerJobStatus>(
  JOB_NAMES.map((name) => [
    name,
    { lastRunAt: null, lastStatus: 'idle', skippedCount: 0, partialCount: 0, failedCount: 0 },
  ])
);

const reportService = new ReportService();
const commandService = new CommandService();

function isRollupOutcome(value: unknown): value is RollupStats {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    typeof (value as RollupStats).totalPairs === 'number' &&
    typeof (value as RollupStats).failed === 'number' &&
    typeof (value as RollupStats).superseded === 'number'
  );
}

function trackExecution(promise: Promise<void>): Promise<void> {
  activeExecutions.add(promise);
  return promise.finally(() => {
    activeExecutions.delete(promise);
  });
}

export async function runTrackedJob(
  jobName: JobName,
  lockName: string | null,
  ttlSeconds: number,
  fn: () => Promise<RollupStats | void>
): Promise<void> {
  const state = jobStatuses.get(jobName)!;
  if (runningJobs.has(jobName)) {
    state.skippedCount++;
    state.lastRunAt = new Date().toISOString();
    state.lastStatus = 'skipped';
    state.lastSkipReason = 'overlap';
    logger.warn(`${jobName} already in progress, skipping overlap.`);
    return;
  }

  const exec = trackExecution((async () => {
    runningJobs.add(jobName);
    state.lastRunAt = new Date().toISOString();
    state.lastStatus = 'running';
    state.lastSkipReason = undefined;
    state.lastError = undefined;

    try {
      const execute = async () => {
        const result = await fn();
        if (isRollupOutcome(result)) {
          state.lastOutcome = result;
          if (result.failed > 0 || result.superseded > 0) {
            state.partialCount++;
            state.lastStatus = 'partial';
            logger.warn(`${jobName} completed with partial work`, result);
            return;
          }
        }
        state.lastStatus = 'completed';
        logger.info(`${jobName} completed`);
      };

      if (lockName) {
        const lockResult = await tryWithDistributedLock(lockName, ttlSeconds, execute);
        if (lockResult.status === 'skipped') {
          state.skippedCount++;
          state.lastStatus = 'skipped';
          state.lastSkipReason = lockResult.reason;
          state.lastError = lockResult.error;
          logger.warn(`${jobName} skipped (${lockResult.reason})`, { error: lockResult.error });
        }
      } else {
        await execute();
      }
    } catch (error) {
      state.failedCount++;
      state.lastStatus = 'failed';
      state.lastError = error instanceof Error ? error.message : String(error);
      logger.error(`${jobName} failed:`, error);
    } finally {
      runningJobs.delete(jobName);
    }
  })());

  await exec;
}

/**
 * Initialize all scheduled jobs
 */
export function startScheduler(): void {
  if (isSchedulerInitialized) {
    logger.warn('Scheduler already initialized');
    return;
  }

  logger.info('Starting all scheduler jobs...');

  // ============================================
  // 1. Aggregated Telemetry Rollup Jobs
  // ============================================

  // 15-min rollup - runs at 2, 17, 32, 47 past each hour (2 min ingestion lag buffer)
  fifteenMinJob = cron.schedule('2,17,32,47 * * * *', () =>
    runTrackedJob('rollup:15min', 'rollup:15min', 14 * 60, () => runTelemetryRollup(SnapshotInterval.MIN_15))
  );

  // Hourly rollup - runs at 5 minutes past each hour (5 * * * *)
  hourlyJob = cron.schedule('5 * * * *', () =>
    runTrackedJob('rollup:hourly', 'rollup:hourly', 50 * 60, () => runTelemetryRollup(SnapshotInterval.HOURLY))
  );

  // Daily rollup - runs at 18:40 UTC = 00:10 IST (just after IST midnight)
  dailyJob = cron.schedule(
    '40 18 * * *',
    () => runTrackedJob('rollup:daily', 'rollup:daily', 12 * 3600, () => runTelemetryRollup(SnapshotInterval.DAILY)),
    { timezone: 'UTC' }
  );

  // Monthly rollup - runs at 18:45 UTC on day 1 = 00:15 IST on the 1st of each month
  monthlyJob = cron.schedule(
    '45 18 1 * *',
    () => runTrackedJob('rollup:monthly', 'rollup:monthly', 12 * 3600, () => runTelemetryRollup(SnapshotInterval.MONTHLY)),
    { timezone: 'UTC' }
  );

  // ============================================
  // 2. Auto-resync: detect memory-card events and backfill
  // ============================================
  // Runs at 5, 20, 35, 50 past each hour (3 min after each 15-min rollup completes)
  autoResyncJob = cron.schedule('5,20,35,50 * * * *', () =>
    runTrackedJob('rollup:auto-resync', 'rollup:auto-resync', 14 * 60, () => checkAndAutoResync())
  );

  isSchedulerInitialized = true;
  logger.info('All scheduler jobs started successfully');

  // Startup catch-up: run daily rollup once on boot to ensure completed day snapshots exist
  void runTrackedJob('rollup:daily-startup', 'rollup:daily', 12 * 3600, () =>
    runTelemetryRollup(SnapshotInterval.DAILY)
  );

  // Startup recovery and polling for durable report jobs and ambiguous commands
  const runRecoverySweep = (reconcileCommands: boolean) => {
    void trackExecution(
      reportService.drainPendingReports().catch((error) => {
        logger.error('Report worker drain failed:', error);
      })
    );
    if (reconcileCommands) {
      void trackExecution(
        commandService.reconcileStaleCommands().then(() => undefined).catch((error) => {
          logger.error('Command reconciliation failed:', error);
        })
      );
    }
  };

  runRecoverySweep(true);
  let tick = 0;
  recoveryTimer = setInterval(() => {
    tick++;
    runRecoverySweep(tick % 6 === 0);
  }, 5000);
  recoveryTimer.unref();
}

/**
 * Stop all scheduled jobs
 */
export function stopScheduler(): void {
  if (!isSchedulerInitialized) {
    return;
  }
  logger.info('Stopping scheduler jobs...');

  if (fifteenMinJob) {
    fifteenMinJob.stop();
    fifteenMinJob = null;
  }
  if (hourlyJob) {
    hourlyJob.stop();
    hourlyJob = null;
  }
  if (dailyJob) {
    dailyJob.stop();
    dailyJob = null;
  }
  if (monthlyJob) {
    monthlyJob.stop();
    monthlyJob = null;
  }
  if (autoResyncJob) {
    autoResyncJob.stop();
    autoResyncJob = null;
  }
  if (recoveryTimer) {
    clearInterval(recoveryTimer);
    recoveryTimer = null;
  }
  
  isSchedulerInitialized = false;
  logger.info('Scheduler jobs stopped');
}

/**
 * Check if scheduler is running
 */
export function isSchedulerRunning(): boolean {
  return isSchedulerInitialized;
}

export async function drainScheduler(timeoutMs = 15_000): Promise<{ drained: boolean; timedOut: boolean }> {
  stopScheduler();
  if (activeExecutions.size === 0) {
    return { drained: true, timedOut: false };
  }
  try {
    await withTimeout(Promise.allSettled([...activeExecutions]), timeoutMs, 'Scheduler drain');
    return { drained: true, timedOut: false };
  } catch {
    return { drained: false, timedOut: true };
  }
}

export function getSchedulerHealth() {
  const jobs = Object.fromEntries(
    [...jobStatuses.entries()].map(([name, status]) => [name, { ...status }])
  );
  return {
    initialized: isSchedulerInitialized,
    activeJobCount: activeExecutions.size,
    jobs,
  };
}