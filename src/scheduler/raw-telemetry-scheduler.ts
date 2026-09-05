import cron, { ScheduledTask } from 'node-cron';
import { prisma } from '../config/prisma';
import { RawTelemetryService } from '../modules/raw-telemetry/raw-telemetry.service';
import logger from '../common/utils/logger';

const rawTelemetryService = new RawTelemetryService();

import { withDistributedLock } from '../common/utils/distributedLock';

let rawTelemetryJob: ScheduledTask | null = null;
let isRawTelemetryRunning = false;

/**
 * Scheduler for raw telemetry processing
 * Runs every 15 minutes to pull data from MongoDB
 */
export function startRawTelemetryScheduler(): void {
  if (rawTelemetryJob) return;

  logger.info('Starting raw telemetry scheduler...');

  rawTelemetryJob = cron.schedule('*/15 * * * *', async () => {
    if (isRawTelemetryRunning) {
      logger.warn('Raw telemetry processing already in progress, skipping overlap.');
      return;
    }

    await withDistributedLock('scheduler:raw-telemetry', 14 * 60, async () => {
      isRawTelemetryRunning = true;
      try {
        logger.info('Running raw telemetry processing...');
        
        const sites = await prisma.site.findMany({
          where: { isActive: true },
          select: { id: true },
        });

        let totalProcessed = 0;
        let totalSkipped = 0;
        let totalErrors = 0;

        for (const site of sites) {
          try {
            const result = await rawTelemetryService.processRawTelemetry(site.id);
            totalProcessed += result.processed;
            totalSkipped += result.skipped;
            totalErrors += result.errors;
          } catch (error) {
            logger.error(`Failed to process raw telemetry for site ${site.id}`, {
              error: error instanceof Error ? error.message : String(error),
            });
          }
        }

        logger.info('Raw telemetry processing completed', {
          totalProcessed,
          totalSkipped,
          totalErrors,
          sitesProcessed: sites.length,
        });

      } catch (error) {
        logger.error('Raw telemetry scheduler failed', {
          error: error instanceof Error ? error.message : String(error),
        });
      } finally {
        isRawTelemetryRunning = false;
      }
    });
  });

  logger.info('Raw telemetry scheduler started successfully');
}

export function stopRawTelemetryScheduler(): void {
  if (rawTelemetryJob) {
    logger.info('Stopping raw telemetry scheduler...');
    rawTelemetryJob.stop();
    rawTelemetryJob = null;
  }
}