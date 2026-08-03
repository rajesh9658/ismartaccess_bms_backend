//src/modules/raw-telemetry/raw-telemetry.service.ts
import { RawTelemetryRepository } from './raw-telemetry.repository';
import { DeviceEventModel } from '../../mongo/models/deviceEvent.model';
import { SiteService } from '../site/site.service';
import { DeviceService } from '../device/device.service';
import { NotFoundError, BadRequestError } from '../../common/errors/HttpErrors';
import { ResyncTelemetryInput, ResyncDeviceTelemetryInput } from './raw-telemetry.dto';
import { env } from '../../config/env';
import logger from '../../common/utils/logger';

const siteService = new SiteService();
const deviceService = new DeviceService();

/**
 * Raw Telemetry service - business logic layer
 */
export class RawTelemetryService {
  private repository: RawTelemetryRepository;

  constructor() {
    this.repository = new RawTelemetryRepository();
  }

  /**
   * Process raw telemetry for a specific device
   * Used for per-device resync
   */
  async processDeviceRawTelemetry(
    siteId: number,
    deviceId: number,
    windowStart?: Date,
    windowEnd?: Date
  ) {
    const now = new Date();
    const start = windowStart || new Date(now.getTime() - 15 * 60 * 1000);
    const end = windowEnd || now;

    // Get device modules
    const deviceModules = await this.repository.getDeviceModules(deviceId);

    if (deviceModules.length === 0) {
      logger.info(`No modules found for device ${deviceId}`);
      return { processed: 0, skipped: 0, errors: 0 };
    }

    logger.info(`Processing raw telemetry for device ${deviceId}`, {
      siteId,
      modulesCount: deviceModules.length,
      windowStart: start.toISOString(),
      windowEnd: end.toISOString(),
    });

    let processed = 0;
    let skipped = 0;
    let errors = 0;
    const batchData: Array<{
      siteId: number;
      deviceId: number;
      moduleId: number;
      data: any;
      createdAt: Date;
    }> = [];

    for (const dm of deviceModules) {
      try {
        const exists = await this.repository.rawTelemetryExists(
          dm.moduleId,
          start,
          end
        );

        if (exists) {
          console.log(`[Resync Device Debug] Skipped module ${dm.moduleId} (${dm.moduleName}) because raw telemetry already exists in database for this interval [${start.toISOString()} - ${end.toISOString()}].`);
          skipped++;
          continue;
        }

        console.log(`[Resync Device Debug] Querying MongoDB for module_id: ${dm.moduleId} in range: [${start.toISOString()} - ${end.toISOString()}]`);
        const events = await DeviceEventModel.find({
          module_id: dm.moduleId,
          generated_at: { $gte: start.getTime(), $lte: end.getTime() },
        } as any)
          .sort({ generated_at: 1 })
          .lean();

        console.log(`[Resync Device Debug] MongoDB response for module_id ${dm.moduleId}: found ${events.length} events`);

        if (events.length === 0) {
          // Check if there are any events for this module at all in MongoDB
          const totalEventsCount = await DeviceEventModel.countDocuments({ module_id: dm.moduleId } as any);
          if (totalEventsCount > 0) {
            console.log(`[Resync Device Debug] Info: Found ${totalEventsCount} total events in MongoDB for module_id ${dm.moduleId}, but 0 in the requested range [${start.toISOString()} - ${end.toISOString()}]`);
          } else {
            console.log(`[Resync Device Debug] Info: Found 0 total events in MongoDB for module_id ${dm.moduleId}`);
          }
          skipped++;
          continue;
        }

        console.log(`[Resync Device Debug] Sample event data from MongoDB for module_id ${dm.moduleId}:`, JSON.stringify(events[0]).substring(0, 300));

        const transformedEvents = events.map((event: any) => {
          const fieldKeys = Object.keys(event).filter(key => 
            /^\d+,\d+[a-zA-Z]*$/.test(key)
          );

          const eventFields: Record<string, any> = {};
          for (const key of fieldKeys) {
            eventFields[key] = event[key];
          }

          return {
            eventType: event.event_type || 'device',
            eventFields: eventFields,
            status: event._status || 'SUCCESS',
            moduleId: event.module_id,
            locationId: event.location_id,
            generatedAt: event.generated_at,
            createdAt: event.createdAt || event.created_at_timestamp,
            deviceId: event.device_id,
          };
        });

        batchData.push({
          siteId: dm.siteId,
          deviceId: dm.deviceId||null,
          moduleId: dm.moduleId,
          data: {
            moduleId: dm.moduleId,
            moduleName: dm.moduleName,
            moduleNumber: dm.moduleNumber,
            deviceId: dm.deviceId,
            sochiotDeviceIds: dm.sochiotDeviceIds || null,
            eventCount: events.length,
            windowStart: start.toISOString(),
            windowEnd: end.toISOString(),
            events: transformedEvents,
          },
          createdAt: end,
        });

        processed++;

        if (batchData.length >= 100) {
          await this.repository.saveRawTelemetryBatch(batchData);
          batchData.length = 0;
        }

      } catch (error) {
        errors++;
        logger.error(`Failed to process raw telemetry for module`, {
          deviceId: dm.deviceId,
          moduleId: dm.moduleId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    if (batchData.length > 0) {
      await this.repository.saveRawTelemetryBatch(batchData);
    }

    logger.info(`Raw telemetry processing completed for device ${deviceId}`, {
      siteId,
      processed,
      skipped,
      errors,
      totalModules: deviceModules.length,
    });

    return { processed, skipped, errors, totalModules: deviceModules.length };
  }

  /**
   * Process raw telemetry for all devices in a site
   * Runs every 15 minutes via scheduler
   */
  async processRawTelemetry(siteId: number, windowStart?: Date, windowEnd?: Date) {
    const now = new Date();
    const start = windowStart || new Date(now.getTime() - 15 * 60 * 1000);
    const end = windowEnd || now;

    const deviceModules = await this.repository.getDevicesWithModules(siteId);

    if (deviceModules.length === 0) {
      logger.info(`No device modules found for site ${siteId}`);
      return { processed: 0, skipped: 0, errors: 0 };
    }

    logger.info(`Processing raw telemetry for ${deviceModules.length} device-module pairs`, {
      siteId,
      windowStart: start.toISOString(),
      windowEnd: end.toISOString(),
    });

    let processed = 0;
    let skipped = 0;
    let errors = 0;
    const batchData: Array<{
      siteId: number;
      deviceId: number;
      moduleId: number;
      data: any;
      createdAt: Date;
    }> = [];

    for (const dm of deviceModules) {
      try {
        const exists = await this.repository.rawTelemetryExists(
          dm.moduleId,
          start,
          end
        );

        if (exists) {
          console.log(`[Resync Site Debug] Skipped module ${dm.moduleId} (${dm.moduleName}) because raw telemetry already exists in database for this interval [${start.toISOString()} - ${end.toISOString()}].`);
          skipped++;
          continue;
        }

        console.log(`[Resync Site Debug] Querying MongoDB for module_id: ${dm.moduleId} in range: [${start.toISOString()} - ${end.toISOString()}]`);
        const events = await DeviceEventModel.find({
          module_id: dm.moduleId,
          generated_at: { $gte: start.getTime(), $lte: end.getTime() },
        } as any)
          .sort({ generated_at: 1 })
          .lean();

        console.log(`[Resync Site Debug] MongoDB response for module_id ${dm.moduleId}: found ${events.length} events`);

        if (events.length === 0) {
          // Check if there are any events for this module at all in MongoDB
          const totalEventsCount = await DeviceEventModel.countDocuments({ module_id: dm.moduleId } as any);
          if (totalEventsCount > 0) {
            console.log(`[Resync Site Debug] Info: Found ${totalEventsCount} total events in MongoDB for module_id ${dm.moduleId}, but 0 in the requested range [${start.toISOString()} - ${end.toISOString()}]`);
          } else {
            console.log(`[Resync Site Debug] Info: Found 0 total events in MongoDB for module_id ${dm.moduleId}`);
          }
          skipped++;
          continue;
        }

        console.log(`[Resync Site Debug] Sample event data from MongoDB for module_id ${dm.moduleId}:`, JSON.stringify(events[0]).substring(0, 300));

        const transformedEvents = events.map((event: any) => {
          const fieldKeys = Object.keys(event).filter(key => 
            /^\d+,\d+[a-zA-Z]*$/.test(key)
          );

          const eventFields: Record<string, any> = {};
          for (const key of fieldKeys) {
            eventFields[key] = event[key];
          }

          return {
            eventType: event.event_type || 'device',
            eventFields: eventFields,
            status: event._status || 'SUCCESS',
            moduleId: event.module_id,
            locationId: event.location_id,
            generatedAt: event.generated_at,
            createdAt: event.createdAt || event.created_at_timestamp,
            deviceId: event.device_id,
          };
        });

        batchData.push({
          siteId: dm.siteId,
          deviceId: dm.deviceId,
          moduleId: dm.moduleId,
          data: {
            moduleId: dm.moduleId,
            moduleName: dm.moduleName,
            moduleNumber: dm.moduleNumber,
            deviceId: dm.deviceId,
            sochiotDeviceIds: dm.sochiotDeviceIds || null,
            eventCount: events.length,
            windowStart: start.toISOString(),
            windowEnd: end.toISOString(),
            events: transformedEvents,
          },
          createdAt: end,
        });

        processed++;

        if (batchData.length >= 100) {
          await this.repository.saveRawTelemetryBatch(batchData);
          batchData.length = 0;
        }

      } catch (error) {
        errors++;
        logger.error(`Failed to process raw telemetry`, {
          deviceId: dm.deviceId,
          moduleId: dm.moduleId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    if (batchData.length > 0) {
      await this.repository.saveRawTelemetryBatch(batchData);
    }

    logger.info(`Raw telemetry processing completed`, {
      siteId,
      processed,
      skipped,
      errors,
      total: deviceModules.length,
    });

    return { processed, skipped, errors, total: deviceModules.length };
  }

  /**
   * Resync raw telemetry for all devices in a site (up to 15 days)
   */
  async resyncRawTelemetry(
    siteId: number,
    options: ResyncTelemetryInput & { userId?: string }
  ) {
    const { from, to, excludeModuleIds = [], userId } = options;

    await siteService.findById(siteId);

    const now = new Date();
    const fromDate = from ? new Date(from) : new Date(now.getTime() - env.MAX_BACKFILL_DAYS * 24 * 60 * 60 * 1000);
    const requestedTo = to ? new Date(to) : now;
    const toDate = new Date(Math.min(requestedTo.getTime(), now.getTime()));

    const daysDiff = (toDate.getTime() - fromDate.getTime()) / (1000 * 60 * 60 * 24);
    if (daysDiff > env.MAX_BACKFILL_DAYS) {
      throw new BadRequestError(
        `Date range cannot exceed ${env.MAX_BACKFILL_DAYS} days`,
        'RESYNC_DATE_RANGE_EXCEEDED'
      );
    }

    if (daysDiff < 0) {
      throw new BadRequestError(
        'From date must be before to date',
        'RESYNC_INVALID_DATE_RANGE'
      );
    }

    logger.info(`Starting telemetry resync for site ${siteId}`, {
      from: fromDate.toISOString(),
      to: toDate.toISOString(),
      daysDiff: Math.round(daysDiff * 10) / 10,
      userId,
    });
    console.log(`[Resync Site Debug] Starting resync for site ${siteId}. range: [${fromDate.toISOString()} - ${toDate.toISOString()}]`);

    let deviceModules = await this.repository.getDevicesWithModules(siteId);

    if (excludeModuleIds.length > 0) {
      const excludeSet = new Set(excludeModuleIds);
      deviceModules = deviceModules.filter(dm => !excludeSet.has(dm.moduleId));
    }

    if (deviceModules.length === 0) {
      return {
        message: 'No device modules found for resync',
        processed: 0,
        total: 0,
      };
    }

    const batchSize = 15 * 60 * 1000;
    let currentStart = new Date(fromDate);
    const totalIntervals = Math.ceil((toDate.getTime() - fromDate.getTime()) / batchSize);
    
    let totalProcessed = 0;
    let totalSkipped = 0;
    let totalErrors = 0;

    for (let i = 0; i < totalIntervals; i++) {
      const intervalStart = new Date(currentStart);
      const intervalEnd = new Date(Math.min(
        currentStart.getTime() + batchSize,
        toDate.getTime()
      ));

      const result = await this.processRawTelemetry(
        siteId,
        intervalStart,
        intervalEnd
      );

      totalProcessed += result.processed;
      totalSkipped += result.skipped;
      totalErrors += result.errors;

      currentStart = new Date(intervalEnd);

      if ((i + 1) % 10 === 0) {
        logger.info(`Resync progress: ${i + 1}/${totalIntervals} intervals completed`);
      }
    }

    return {
      message: 'Resync completed successfully',
      intervalsProcessed: totalIntervals,
      totalDeviceModules: deviceModules.length,
      processed: totalProcessed,
      skipped: totalSkipped,
      errors: totalErrors,
      dateRange: {
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
      },
    };
  }

  /**
   * Resync raw telemetry for a specific device (up to 15 days)
   * This deletes existing data for the device in the date range and re-fetches
   */
  async resyncDeviceRawTelemetry(
    siteId: number,
    deviceId: number,
    options: ResyncDeviceTelemetryInput & { userId?: string }
  ) {
    const { from, to, excludeModuleIds = [], userId } = options;

    // Validate site and device exist
    await siteService.findById(siteId);
    await deviceService.findById(siteId, deviceId);

    const now = new Date();
    const fromDate = from ? new Date(from) : new Date(now.getTime() - env.MAX_BACKFILL_DAYS * 24 * 60 * 60 * 1000);
    const requestedTo = to ? new Date(to) : now;
    const toDate = new Date(Math.min(requestedTo.getTime(), now.getTime()));

    const daysDiff = (toDate.getTime() - fromDate.getTime()) / (1000 * 60 * 60 * 24);
    if (daysDiff > env.MAX_BACKFILL_DAYS) {
      throw new BadRequestError(
        `Date range cannot exceed ${env.MAX_BACKFILL_DAYS} days`,
        'RESYNC_DATE_RANGE_EXCEEDED'
      );
    }

    if (daysDiff < 0) {
      throw new BadRequestError(
        'From date must be before to date',
        'RESYNC_INVALID_DATE_RANGE'
      );
    }

    logger.info(`Starting device telemetry resync for device ${deviceId}`, {
      siteId,
      from: fromDate.toISOString(),
      to: toDate.toISOString(),
      daysDiff: Math.round(daysDiff * 10) / 10,
      userId,
    });
    console.log(`[Resync Device Debug] Starting resync for device ${deviceId}. range: [${fromDate.toISOString()} - ${toDate.toISOString()}]`);

    // STEP 1: Delete existing raw telemetry for this device in the date range
    const deleted = await this.repository.deleteDeviceRawTelemetry(
      deviceId,
      fromDate,
      toDate
    );

    logger.info(`Deleted ${deleted.count} existing raw telemetry records for device ${deviceId}`, {
      siteId,
      deletedCount: deleted.count,
    });

    // STEP 2: Get device modules
    let deviceModules = await this.repository.getDeviceModules(deviceId);

    if (excludeModuleIds.length > 0) {
      const excludeSet = new Set(excludeModuleIds);
      deviceModules = deviceModules.filter((dm: any) => !excludeSet.has(dm.moduleId));
    }

    if (deviceModules.length === 0) {
      return {
        message: 'No modules found for this device',
        processed: 0,
        deleted: deleted.count,
        totalModules: 0,
      };
    }

    // STEP 3: Process each module in 15-minute intervals
    const batchSize = 15 * 60 * 1000;
    let currentStart = new Date(fromDate);
    const totalIntervals = Math.ceil((toDate.getTime() - fromDate.getTime()) / batchSize);
    
    let totalProcessed = 0;
    let totalSkipped = 0;
    let totalErrors = 0;

    for (let i = 0; i < totalIntervals; i++) {
      const intervalStart = new Date(currentStart);
      const intervalEnd = new Date(Math.min(
        currentStart.getTime() + batchSize,
        toDate.getTime()
      ));

      // Process only this device
      const result = await this.processDeviceRawTelemetry(
        siteId,
        deviceId,
        intervalStart,
        intervalEnd
      );

      totalProcessed += result.processed;
      totalSkipped += result.skipped;
      totalErrors += result.errors;

      currentStart = new Date(intervalEnd);

      if ((i + 1) % 10 === 0) {
        logger.info(`Device resync progress: ${i + 1}/${totalIntervals} intervals completed`);
      }
    }

    logger.info(`Device telemetry resync completed for device ${deviceId}`, {
      siteId,
      intervalsProcessed: totalIntervals,
      totalModules: deviceModules.length,
      processed: totalProcessed,
      skipped: totalSkipped,
      errors: totalErrors,
      deleted: deleted.count,
    });

    return {
      message: 'Device resync completed successfully',
      deviceId,
      intervalsProcessed: totalIntervals,
      totalModules: deviceModules.length,
      processed: totalProcessed,
      skipped: totalSkipped,
      errors: totalErrors,
      deleted: deleted.count,
      dateRange: {
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
      },
    };
  }

  /**
   * Get raw telemetry with pagination
   */
  async getRawTelemetry(
    siteId: number,
    page: number,
    pageSize: number,
    filters?: {
      deviceId?: number;
      moduleId?: number;
      from?: Date;
      to?: Date;
    }
  ) {
    await siteService.findById(siteId);
    const skip = (page - 1) * pageSize;
    return this.repository.getRawTelemetry(siteId, skip, pageSize, filters);
  }

  /**
   * Get raw telemetry by ID
   */
  async getRawTelemetryById(siteId: number, id: number) {
    await siteService.findById(siteId);
    const record = await this.repository.getRawTelemetryById(id, siteId);
    if (!record) {
      throw new NotFoundError(`Raw telemetry record ${id} not found`, 'RAW_TELEMETRY_NOT_FOUND');
    }
    return record;
  }

  /**
   * Get device modules
   */
  async getDeviceModules(siteId: number, deviceId?: number) {
    await siteService.findById(siteId);
    
    if (deviceId) {
      await deviceService.findById(siteId, deviceId);
      return this.repository.getDeviceModules(deviceId);
    }
    
    return this.repository.getDevicesWithModules(siteId);
  }
}