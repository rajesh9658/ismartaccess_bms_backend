import cron, { ScheduledTask } from 'node-cron';
import { runTelemetryRollup, checkAndAutoResync } from './telemetryRollup';
import { startRawTelemetryScheduler, stopRawTelemetryScheduler } from './raw-telemetry-scheduler';
import logger from '../common/utils/logger';
import { SnapshotInterval } from '../generated/prisma/client';
import { withDistributedLock } from '../common/utils/distributedLock';

/**
 * Scheduler - Manages all cron jobs for BMS
 * 
 * All time windows are aligned to IST (UTC+5:30) boundaries.
 * Jobs:
 * - Raw telemetry: Every 15 minutes (pulls from MongoDB)
 * - 15-min rollup: Every 15 minutes
 * - Hourly rollup: At 5 minutes past each hour
 * - Daily rollup: At 18:40 UTC (00:10 IST) — just after IST midnight
 * - Auto-resync: At 2, 17, 32, 47 past each hour — detects offline/memory-card events
 */

let fifteenMinJob: ScheduledTask | null = null;
let hourlyJob: ScheduledTask | null = null;
let dailyJob: ScheduledTask | null = null;
let autoResyncJob: ScheduledTask | null = null;
let isSchedulerInitialized = false;

let isFifteenMinRunning = false;
let isHourlyRunning = false;
let isDailyRunning = false;
let isAutoResyncRunning = false;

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
  // 1. Raw Telemetry Scheduler (every 15 minutes)
  // ============================================
  startRawTelemetryScheduler();

  // ============================================
  // 2. Aggregated Telemetry Rollup Jobs
  // ============================================

  // 15-min rollup - runs at */15 * * * *
  fifteenMinJob = cron.schedule('*/15 * * * *', async () => {
    if (isFifteenMinRunning) {
      logger.warn('15-min telemetry rollup already in progress, skipping overlap.');
      return;
    }

    await withDistributedLock('rollup:15min', 14 * 60, async () => {
      isFifteenMinRunning = true;
      logger.info('Running 15-min telemetry rollup...');
      try {
        await runTelemetryRollup(SnapshotInterval.MIN_15);
        logger.info('15-min telemetry rollup completed');
      } catch (error) {
        logger.error('15-min telemetry rollup/aggregation failed:', error);
      } finally {
        isFifteenMinRunning = false;
      }
    });
  });

  // Hourly rollup - runs at 5 minutes past each hour (5 * * * *)
  hourlyJob = cron.schedule('5 * * * *', async () => {
    if (isHourlyRunning) {
      logger.warn('Hourly telemetry rollup already in progress, skipping overlap.');
      return;
    }

    await withDistributedLock('rollup:hourly', 50 * 60, async () => {
      isHourlyRunning = true;
      logger.info('Running hourly telemetry rollup...');
      try {
        await runTelemetryRollup(SnapshotInterval.HOURLY);
        logger.info('Hourly telemetry rollup completed');
      } catch (error) {
        logger.error('Hourly telemetry rollup failed:', error);
      } finally {
        isHourlyRunning = false;
      }
    });
  });

  // Daily rollup - runs at 18:40 UTC = 00:10 IST (just after IST midnight)
  dailyJob = cron.schedule(
    '40 18 * * *',
    async () => {
      if (isDailyRunning) {
        logger.warn('Daily telemetry rollup already in progress, skipping overlap.');
        return;
      }

      await withDistributedLock('rollup:daily', 12 * 3600, async () => {
        isDailyRunning = true;
        logger.info('Running daily telemetry rollup...');
        try {
          await runTelemetryRollup(SnapshotInterval.DAILY);
          logger.info('Daily telemetry rollup completed');
        } catch (error) {
          logger.error('Daily telemetry rollup failed:', error);
        } finally {
          isDailyRunning = false;
        }
      });
    },
    { timezone: 'UTC' }
  );

  // ============================================
  // 3. Auto-resync: detect memory-card events and backfill
  // ============================================
  // Runs at 2,17,32,47 past each hour (2 min after each 15-min rollup)
  autoResyncJob = cron.schedule('2,17,32,47 * * * *', async () => {
    if (isAutoResyncRunning) {
      logger.warn('Auto-resync check already in progress, skipping overlap.');
      return;
    }

    await withDistributedLock('rollup:auto-resync', 14 * 60, async () => {
      isAutoResyncRunning = true;
      logger.info('Running auto-resync check for memory-card events...');
      try {
        await checkAndAutoResync();
        logger.info('Auto-resync check completed');
      } catch (error) {
        logger.error('Auto-resync check failed:', error);
      } finally {
        isAutoResyncRunning = false;
      }
    });
  });

  isSchedulerInitialized = true;
  logger.info('All scheduler jobs started successfully');

  // Startup catch-up: run daily rollup once on boot to ensure completed day snapshots exist
  runTelemetryRollup(SnapshotInterval.DAILY).catch((error) => {
    logger.error('Startup daily telemetry rollup catch-up failed:', error);
  });
}

/**
 * Stop all scheduled jobs
 */
export function stopScheduler(): void {
  if (!isSchedulerInitialized) {
    return;
  }
  logger.info('Stopping scheduler jobs...');
  
  stopRawTelemetryScheduler();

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
  if (autoResyncJob) {
    autoResyncJob.stop();
    autoResyncJob = null;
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