import { prisma } from '../config/prisma';
import { SnapshotInterval } from '../generated/prisma/client';
import { TelemetryAggregateRepository } from '../repositories/telemetry-aggregate.repository';
import { MongoQueryService } from './mongo-query.service';
import logger from '../common/utils/logger';
import { calculateCumulativeDelta, isCumulativeEnergyField } from '../common/utils/energyAggregation';
/**
 * ⚠️ DEPRECATED & DORMANT (DO NOT USE)
 * This service previously computed aggregates for the dormant `telemetry_aggregates` table.
 * Active rollup logic is maintained in `src/scheduler/telemetryRollup.ts` writing to `telemetry_snapshots`.
 * Retained temporarily to prevent breakage; planned for full removal.
 */
export class AggregationService {
  private repository: TelemetryAggregateRepository;
  private mongoQueryService: MongoQueryService;

  constructor() {
    this.repository = new TelemetryAggregateRepository();
    this.mongoQueryService = new MongoQueryService();
  }

  /**
   * Run the 15-minute aggregation window:
   * 1. Fetches all active devices and their settings from PG
   * 2. Fetches raw telemetry from MongoDB for the window
   * 3. Calculates aggregates (avg, min, max, first, last, sum, count)
   * 4. Idempotently stores them in PG
   */
  async aggregate15MinWindow(
    windowStart: Date,
    windowEnd: Date,
    targetDeviceId?: number
  ): Promise<{ succeeded: number; failed: number }> {
    logger.info(`Starting 15-minute telemetry aggregation for window: [${windowStart.toISOString()} - ${windowEnd.toISOString()}]${targetDeviceId ? ` (Device: ${targetDeviceId})` : ''}`);
    let succeeded = 0;
    let failed = 0;

    try {
      // 1. Fetch active devices and settings
      const devices = await prisma.device.findMany({
        where: {
          isActive: true,
          ...(targetDeviceId ? { id: targetDeviceId } : {})
        },
        include: { settings: true },
      });

      if (devices.length === 0) {
        logger.info('No active devices found for aggregation.');
        return { succeeded: 0, failed: 0 };
      }

      // 2. Extract module IDs
      const moduleIdToDeviceSettings = new Map<number, Array<{ deviceId: number; siteId: number; setting: any }>>();
      const moduleIds: number[] = [];

      for (const device of devices) {
        for (const setting of device.settings) {
          if (setting.moduleId && setting.sochiotFieldName) {
            if (!moduleIdToDeviceSettings.has(setting.moduleId)) {
              moduleIdToDeviceSettings.set(setting.moduleId, []);
              moduleIds.push(setting.moduleId);
            }
            moduleIdToDeviceSettings.get(setting.moduleId)!.push({
              deviceId: device.id,
              siteId: device.siteId || 0,
              setting,
            });
          }
        }
      }

      if (moduleIds.length === 0) {
        logger.info('No device settings with module IDs found for aggregation.');
        return { succeeded: 0, failed: 0 };
      }

      // 3. Fetch all events for these modules from MongoDB in one query
      const events = await this.mongoQueryService.fetchEventsByModules(moduleIds, windowStart, windowEnd);

      // Group events by module_id
      const eventsByModule = new Map<number, any[]>();
      for (const event of events) {
        const mId = event.module_id;
        if (mId !== undefined && mId !== null) {
          if (!eventsByModule.has(mId)) {
            eventsByModule.set(mId, []);
          }
          eventsByModule.get(mId)!.push(event);
        }
      }

      const aggregatesToUpsert: any[] = [];

      // 4. Process each module's settings and events
      for (const [moduleId, mappings] of moduleIdToDeviceSettings.entries()) {
        const moduleEvents = eventsByModule.get(moduleId) || [];
        if (moduleEvents.length === 0) {
          continue;
        }

        // Sort events by generated_at (device timestamp) to identify first and last values correctly
        const sortedEvents = [...moduleEvents].sort((a, b) => {
          const tA = a.generated_at ?? a.created_at_timestamp ?? new Date(a.createdAt).getTime();
          const tB = b.generated_at ?? b.created_at_timestamp ?? new Date(b.createdAt).getTime();
          return tA - tB;
        });

        // Group by fieldKey (sochiotFieldName)
        // Note: multiple devices might share a moduleId, or multiple fields map to the same moduleId
        const fields = Array.from(new Set(mappings.map(m => m.setting.sochiotFieldName)));

        for (const fieldKey of fields) {
          // Find matching mappings for this field
          const activeMappings = mappings.filter(m => m.setting.sochiotFieldName === fieldKey);

          // Extract numeric values from sorted events
          const numericValuesWithTime: Array<{ value: number; time: number }> = [];
          for (const event of sortedEvents) {
            const val = event[fieldKey];
            if (val !== undefined && val !== null) {
              const numVal = parseFloat(String(val));
              if (!isNaN(numVal)) {
                numericValuesWithTime.push({
                  value: numVal,
                  time: event.generated_at ?? event.created_at_timestamp ?? new Date(event.createdAt).getTime(),
                });
              }
            }
          }

          if (numericValuesWithTime.length === 0) {
            continue;
          }

          // Compute aggregates
          const values = numericValuesWithTime.map(v => v.value);
          const sum = values.reduce((acc, val) => acc + val, 0);
          const count = values.length;
          const avg = sum / count;
          const min = Math.min(...values);
          const max = Math.max(...values);
          const first = numericValuesWithTime[0].value;
          const last = numericValuesWithTime[numericValuesWithTime.length - 1].value;

          // Push upserts for each device mapped to this setting field
          for (const mapping of activeMappings) {
            const isCumulativeEnergy = isCumulativeEnergyField(fieldKey, mapping.setting);

            aggregatesToUpsert.push({
              siteId: mapping.siteId,
              deviceId: mapping.deviceId,
              fieldKey,
              interval: SnapshotInterval.MIN_15,
              windowStart,
              windowEnd,
              avgValue: avg,
              minValue: min,
              maxValue: max,
              firstValue: first,
              lastValue: last,
              sumValue: isCumulativeEnergy ? calculateCumulativeDelta(values) : null,
              readingCount: count,
            });
          }
        }
      }

      // 5. Batch upsert in PostgreSQL
      if (aggregatesToUpsert.length > 0) {
        await this.repository.upsertMany(aggregatesToUpsert);
        succeeded = aggregatesToUpsert.length;
        logger.info(`Successfully aggregated and saved ${succeeded} telemetry aggregate records (15-min).`);
      } else {
        logger.info('No telemetry aggregates computed in this window.');
      }

      // 6. Proactively trigger rollups for HOURLY, DAILY, and MONTHLY
      // For HOURLY: if the windowEnd aligns with an hour boundary, roll up the last hour
      if (windowEnd.getMinutes() === 0) {
        const hourStart = new Date(windowEnd.getTime() - 60 * 60 * 1000);
        await this.rollupToHigherInterval(SnapshotInterval.HOURLY, hourStart, windowEnd, targetDeviceId);

        // For DAILY: if it aligns with a day boundary (midnight in site local time)
        if (windowEnd.getHours() === 0) {
          const dayStart = new Date(windowEnd.getTime() - 24 * 60 * 60 * 1000);
          await this.rollupToHigherInterval(SnapshotInterval.DAILY, dayStart, windowEnd, targetDeviceId);

          // For MONTHLY: if it's the first day of the month
          if (windowEnd.getDate() === 1) {
            // Subtract 1 month
            const monthStart = new Date(windowEnd);
            monthStart.setMonth(monthStart.getMonth() - 1);
            await this.rollupToHigherInterval(SnapshotInterval.MONTHLY, monthStart, windowEnd, targetDeviceId);
          }
        }
      }

    } catch (error) {
      logger.error('Failed to run 15-minute telemetry aggregation:', error);
      failed = 1;
    }

    return { succeeded, failed };
  }

  /**
   * Roll up aggregates from lower-level SnapshotInterval to a higher level.
   * e.g. Roll up MIN_15 records to HOURLY, HOURLY to DAILY, etc.
   * To keep it simple and accurate, we always roll up from MIN_15 aggregates.
   */
  async rollupToHigherInterval(
    targetInterval: SnapshotInterval,
    windowStart: Date,
    windowEnd: Date,
    targetDeviceId?: number
  ): Promise<void> {
    logger.info(`Rolling up aggregates to ${targetInterval} for range: [${windowStart.toISOString()} - ${windowEnd.toISOString()}]${targetDeviceId ? ` (Device: ${targetDeviceId})` : ''}`);

    try {
      // 1. Fetch all MIN_15 records in the range (must adjust queries to IST)
      const toIST = (d: Date) => new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
      const subRecords = await prisma.telemetryAggregate.findMany({
        where: {
          interval: SnapshotInterval.MIN_15,
          windowStart: {
            gte: toIST(windowStart),
            lt: toIST(windowEnd),
          },
          ...(targetDeviceId ? { deviceId: targetDeviceId } : {}),
        },
        orderBy: {
          windowStart: 'asc',
        },
      });

      if (subRecords.length === 0) {
        logger.info(`No MIN_15 records found to roll up to ${targetInterval}`);
        return;
      }

      // 2. Group by deviceId and settingId (coalesced to fk:fieldKey for unbackfilled rows)
      const groups = new Map<string, typeof subRecords>();
      for (const record of subRecords) {
        const key = `${record.deviceId}_${record.settingId ? `id:${record.settingId}` : `fk:${record.fieldKey}`}`;
        if (!groups.has(key)) {
          groups.set(key, []);
        }
        groups.get(key)!.push(record);
      }

      const rollupsToUpsert: any[] = [];

      // 3. Process each group
      for (const [, records] of groups.entries()) {
        const firstRecord = records[0];
        
        // Filter out nulls for calculations
        const avgValues = records.map(r => r.avgValue).filter((v): v is number => v !== null);
        const minValues = records.map(r => r.minValue).filter((v): v is number => v !== null);
        const maxValues = records.map(r => r.maxValue).filter((v): v is number => v !== null);
        const sumValues = records.map(r => r.sumValue).filter((v): v is number => v !== null);
        const readingCount = records.reduce((acc, r) => acc + r.readingCount, 0);

        const avg = avgValues.length > 0 ? avgValues.reduce((acc, val) => acc + val, 0) / avgValues.length : null;
        const min = minValues.length > 0 ? Math.min(...minValues) : null;
        const max = maxValues.length > 0 ? Math.max(...maxValues) : null;
        const sum = sumValues.length > 0 ? sumValues.reduce((acc, val) => acc + val, 0) : null;

        // Get first and last values by windowStart order
        const firstVal = records.find(r => r.firstValue !== null)?.firstValue ?? null;
        const lastVal = [...records].reverse().find(r => r.lastValue !== null)?.lastValue ?? null;

        rollupsToUpsert.push({
          siteId: firstRecord.siteId,
          deviceId: firstRecord.deviceId,
          fieldKey: firstRecord.fieldKey,
          settingId: firstRecord.settingId ?? null,
          interval: targetInterval,
          windowStart,
          windowEnd,
          avgValue: avg,
          minValue: min,
          maxValue: max,
          firstValue: firstVal,
          lastValue: lastVal,
          sumValue: sum,
          readingCount,
        });
      }

      // 4. Batch upsert
      if (rollupsToUpsert.length > 0) {
        await this.repository.upsertMany(rollupsToUpsert);
        logger.info(`Successfully saved ${rollupsToUpsert.length} rolled up records for ${targetInterval}.`);
      }
    } catch (error) {
      logger.error(`Failed to rollup aggregates to ${targetInterval}:`, error);
      throw error;
    }
  }
}
