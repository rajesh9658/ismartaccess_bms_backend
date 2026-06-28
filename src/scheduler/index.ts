import cron from 'node-cron';
import { runTelemetryRollup } from './telemetryRollup';
import { startRawTelemetryScheduler } from './raw-telemetry-scheduler';
import logger from '../common/utils/logger';
import { SnapshotInterval } from '../generated/prisma/client';
// import { AggregationService } from '../services/aggregation.service';

// const aggregationService = new AggregationService();

/**
 * Scheduler - Manages all cron jobs for BMS
 * 
 * All time windows are aligned to IST (UTC+5:30) boundaries.
 * Jobs:
 * - Raw telemetry: Every 15 minutes (pulls from MongoDB)
 * - 15-min rollup: Every 15 minutes
 * - Hourly rollup: At 5 minutes past each hour
 * - Daily rollup: At 18:40 UTC (00:10 IST) — just after IST midnight
 */

let isSchedulerInitialized = false;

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
  const fifteenMinJob = cron.schedule('*/15 * * * *', async () => {
    logger.info('Running 15-min telemetry rollup...');
    try {
      // Run old rollup (updates telemetry_snapshots)
      await runTelemetryRollup(SnapshotInterval.MIN_15);
      logger.info('15-min telemetry rollup completed');
      
      // Run new aggregate engine (updates telemetry_aggregates) - paused for now
      // logger.info('Running new 15-min telemetry aggregation engine...');
      // const now = new Date();
      // const roundedMinutes = Math.floor(now.getMinutes() / 15) * 15;
      // const windowEnd = new Date(now);
      // windowEnd.setMinutes(roundedMinutes, 0, 0);
      // const windowStart = new Date(windowEnd.getTime() - 15 * 60 * 1000);
      // await aggregationService.aggregate15MinWindow(windowStart, windowEnd);
      // logger.info('New 15-min telemetry aggregation engine completed');
    } catch (error) {
      logger.error('15-min telemetry rollup/aggregation failed:', error);
    }
  });

  // Hourly rollup - runs at 5 minutes past each hour (5 * * * *)
  const hourlyJob = cron.schedule('5 * * * *', async () => {
    logger.info('Running hourly telemetry rollup...');
    try {
      await runTelemetryRollup(SnapshotInterval.HOURLY);
      logger.info('Hourly telemetry rollup completed');
    } catch (error) {
      logger.error('Hourly telemetry rollup failed:', error);
    }
  });

  // Daily rollup - runs at 18:40 UTC = 00:10 IST (just after IST midnight)
  const dailyJob = cron.schedule('40 18 * * *', async () => {
    logger.info('Running daily telemetry rollup...');
    try {
      await runTelemetryRollup(SnapshotInterval.DAILY);
      logger.info('Daily telemetry rollup completed');
    } catch (error) {
      logger.error('Daily telemetry rollup failed:', error);
    }
  });

  isSchedulerInitialized = true;
  logger.info('All scheduler jobs started successfully');

  // Graceful shutdown for cron jobs
  process.on('SIGTERM', () => {
    logger.info('Stopping all scheduler jobs...');
    fifteenMinJob.stop();
    hourlyJob.stop();
    dailyJob.stop();
    isSchedulerInitialized = false;
  });
}

/**
 * Stop all scheduled jobs
 */
export function stopScheduler(): void {
  if (!isSchedulerInitialized) {
    return;
  }
  logger.info('Stopping scheduler...');
  isSchedulerInitialized = false;
}

/**
 * Check if scheduler is running
 */
export function isSchedulerRunning(): boolean {
  return isSchedulerInitialized;
}