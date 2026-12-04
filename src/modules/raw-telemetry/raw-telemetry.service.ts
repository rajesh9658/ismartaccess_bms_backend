//src/modules/raw-telemetry/raw-telemetry.service.ts
import { RawTelemetryRepository } from './raw-telemetry.repository';
import type { DeviceModule } from './raw-telemetry.repository';
import type { Prisma } from '../../generated/prisma/client';
import { Types } from 'mongoose';
import { DeviceEventModel } from '../../mongo/models/deviceEvent.model';
import { telemetryClockStages, telemetryEventOrder, telemetryTimeCandidates } from '../../mongo/telemetry-clock';
import type { ClockedDeviceEvent } from '../../mongo/telemetry-clock';
import { SiteService } from '../site/site.service';
import { DeviceService } from '../device/device.service';
import { NotFoundError, BadRequestError } from '../../common/errors/HttpErrors';
import { ResyncTelemetryInput, ResyncDeviceTelemetryInput } from './raw-telemetry.dto';
import { env } from '../../config/env';
import logger from '../../common/utils/logger';
import { mapWithConcurrency } from '../../common/utils/concurrency';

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

  async processDeviceRawTelemetry(siteId: number, deviceId: number, windowStart?: Date, windowEnd?: Date) {
    const end = windowEnd ?? new Date();
    const start = windowStart ?? new Date(end.getTime() - 15 * 60_000);
    const modules = await this.repository.getDeviceModules(deviceId, siteId);
    const result = await this.copyWindow(siteId, modules, start, end);
    return modules.length ? { ...result, totalModules: modules.length } : result;
  }

  async processRawTelemetry(siteId: number, windowStart?: Date, windowEnd?: Date) {
    const end = windowEnd ?? new Date();
    const start = windowStart ?? new Date(end.getTime() - 15 * 60_000);
    const modules = await this.repository.getDevicesWithModules(siteId);
    const result = await this.copyWindow(siteId, modules, start, end);
    return modules.length ? { ...result, totalModules: modules.length } : result;
  }

  private async copyWindow(siteId: number, modules: DeviceModule[], start: Date, end: Date) {
    let processed = 0;
    let skipped = 0;
    let errors = 0;
    if (modules.length === 0) return { processed, skipped, errors };

    const MODULE_CHUNK_SIZE = 50;
    for (let offset = 0; offset < modules.length; offset += MODULE_CHUNK_SIZE) {
      const moduleBatch = modules.slice(offset, offset + MODULE_CHUNK_SIZE);
      const uniqueModuleIds = [...new Set(moduleBatch.map(m => m.moduleId))];
      const moduleMatch = uniqueModuleIds.length === 1
        ? uniqueModuleIds[0]
        : { $in: uniqueModuleIds };

      const eventsByModule = new Map<number, ClockedDeviceEvent[]>();
      try {
        const events = await DeviceEventModel.aggregate<ClockedDeviceEvent>([
          {
            $match: {
              module_id: moduleMatch,
              ...telemetryTimeCandidates('generated_at', start.getTime(), end.getTime()),
            },
          },
          ...telemetryClockStages,
          { $match: { eventTimeMs: { $gte: start.getTime(), $lt: end.getTime() } } },
          { $sort: telemetryEventOrder },
        ]).read('primary').allowDiskUse(true).exec();

        for (const event of events) {
          const list = eventsByModule.get(event.module_id) ?? [];
          list.push(event);
          eventsByModule.set(event.module_id, list);
        }
      } catch (error) {
        errors += moduleBatch.length;
        logger.error('Failed to query raw telemetry chunk', { siteId, moduleCount: uniqueModuleIds.length, error });
        continue;
      }

      await mapWithConcurrency(moduleBatch, 4, async (module) => {
        try {
          const events = eventsByModule.get(module.moduleId) ?? [];
          const readings = new Map<string, Prisma.InputJsonObject>();
          for (const event of events) {
            const id: unknown = event._id;
            let sourceEventId: string;
            if (id instanceof Types.ObjectId) {
              sourceEventId = `oid:${id.toHexString()}`;
            } else if (typeof id === 'string' && id.length > 0) {
              sourceEventId = `string:${id}`;
            } else {
              throw new Error('Raw telemetry event has an unsupported MongoDB _id');
            }

            const eventFields = Object.fromEntries(
              Object.entries(event).filter(([key]) => /^\d+,\d+[a-zA-Z]*$/.test(key))
            ) as Prisma.InputJsonObject;
            readings.set(sourceEventId, {
              eventType: event.event_type || 'device',
              eventFields,
              status: event._status || 'SUCCESS',
              moduleId: event.module_id,
              locationId: event.location_id,
              generatedAt: event.eventTimeMs,
              createdAt: event.createdAt instanceof Date
                ? event.createdAt.toISOString()
                : event.createdAt ?? event.created_at_timestamp,
              deviceId: event.device_id,
            });
          }

          const saved = await this.repository.saveRawTelemetryBatch({
            siteId,
            deviceId: module.deviceId,
            moduleId: module.moduleId,
            data: {
              moduleId: module.moduleId,
              moduleName: module.moduleName,
              moduleNumber: module.moduleNumber,
              deviceId: module.deviceId,
              sochiotDeviceIds: module.sochiotDeviceIds || null,
              windowStart: start.toISOString(),
              windowEnd: end.toISOString(),
            },
            events: readings,
            createdAt: end,
          });
          if (saved > 0) processed++;
          else skipped++;
        } catch (error) {
          errors++;
          logger.error('Failed to process raw telemetry', { siteId, deviceId: module.deviceId, moduleId: module.moduleId, error });
        }
      });
    }
    return { processed, skipped, errors };
  }

  private async replayRange(siteId: number, modules: DeviceModule[], from: Date, to: Date) {
    const windowMs = 15 * 60_000;
    let intervalsProcessed = 0;
    let processed = 0;
    let skipped = 0;
    let errors = 0;
    for (let cursor = from.getTime(); cursor < to.getTime(); cursor += windowMs) {
      const result = await this.copyWindow(siteId, modules, new Date(cursor), new Date(Math.min(cursor + windowMs, to.getTime())));
      intervalsProcessed++;
      processed += result.processed;
      skipped += result.skipped;
      errors += result.errors;
    }
    return { intervalsProcessed, processed, skipped, errors, dateRange: { from: from.toISOString(), to: to.toISOString() } };
  }

  private getReplayRange(from?: string, to?: string) {
    const now = Date.now();
    const limit = env.MAX_BACKFILL_DAYS * 24 * 60 * 60_000;
    const start = from ? new Date(from) : new Date(now - limit);
    const end = to ? new Date(Math.min(new Date(to).getTime(), now)) : new Date(now);
    const duration = end.getTime() - start.getTime();
    if (duration > limit) {
      throw new BadRequestError(`Date range cannot exceed ${env.MAX_BACKFILL_DAYS} days`, 'RESYNC_DATE_RANGE_EXCEEDED');
    }
    if (!Number.isFinite(duration) || duration < 0) {
      throw new BadRequestError('From date must be before to date', 'RESYNC_INVALID_DATE_RANGE');
    }
    return { start, end };
  }

  async resyncRawTelemetry(siteId: number, options: ResyncTelemetryInput & { userId?: string }) {
    await siteService.findById(siteId);
    const { start, end } = this.getReplayRange(options.from, options.to);
    const excluded = new Set(options.excludeModuleIds);
    const modules = (await this.repository.getDevicesWithModules(siteId)).filter(module => !excluded.has(module.moduleId));
    if (!modules.length) return { message: 'No device modules found for resync', processed: 0, total: 0 };

    const result = await this.replayRange(siteId, modules, start, end);
    return {
      message: result.errors ? 'Resync completed with errors' : 'Resync completed successfully',
      totalDeviceModules: modules.length,
      ...result,
    };
  }

  async resyncDeviceRawTelemetry(siteId: number, deviceId: number, options: ResyncDeviceTelemetryInput & { userId?: string }) {
    await siteService.findById(siteId);
    await deviceService.findById(siteId, deviceId);
    const { start, end } = this.getReplayRange(options.from, options.to);
    const excluded = new Set(options.excludeModuleIds);
    const modules = (await this.repository.getDeviceModules(deviceId, siteId)).filter(module => !excluded.has(module.moduleId));
    if (!modules.length) return { message: 'No modules found for this device', processed: 0, errors: 0, deleted: 0, totalModules: 0 };

    const result = await this.replayRange(siteId, modules, start, end);
    return {
      message: result.errors ? 'Device resync completed with errors' : 'Device resync completed successfully',
      deviceId,
      totalModules: modules.length,
      deleted: 0,
      ...result,
    };
  }

  /**
   * Get raw telemetry with keyset cursor or bounded offset pagination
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
      cursor?: string;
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
      return this.repository.getDeviceModules(deviceId, siteId);
    }

    return this.repository.getDevicesWithModules(siteId);
  }
}
