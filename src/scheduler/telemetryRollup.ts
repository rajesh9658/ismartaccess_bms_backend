import { randomUUID } from 'node:crypto';
import { SnapshotInterval, AlarmState } from '../generated/prisma/client';
import type { DeviceSetting } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { DeviceEventModel } from '../mongo/models/deviceEvent.model';
import { isTelemetrySourceId } from '../mongo/telemetry-source';
import { telemetryClockStages, telemetryEventOrder, telemetryTimeCandidates } from '../mongo/telemetry-clock';
import type { ClockedDeviceEvent } from '../mongo/telemetry-clock';
import { TelemetrySnapshotRepository } from '../repositories/telemetry-snapshot.repository';
import type { StagedSnapshot } from '../repositories/telemetry-snapshot.repository';
import { mapSochiotStatus } from '../common/utils/alarmMapper';
import { mapWithConcurrency } from '../common/utils/concurrency';
import logger from '../common/utils/logger';
import { calculateCumulativeDelta, isCumulativeEnergyField } from '../common/utils/energyAggregation';
import { eventEngineRollupService, stageEventEngineSnapshot } from './event-engine-rollup.service';

/**
 * IST offset: UTC+5:30 = 5.5 hours in milliseconds
 * All time windows are aligned to IST boundaries so that
 * "daily" means IST midnight-to-midnight, not UTC midnight.
 */
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Telemetry Rollup Scheduler
 * 
 * Reads from MongoDB isa_db (READ ONLY) and writes aggregates to PostgreSQL
 * For each device × graphable field pair, aggregates telemetry over time windows
 * 
 * IMPORTANT: MongoDB is READ ONLY - BMS never writes to it
 */

const snapshotRepository = new TelemetrySnapshotRepository();

export interface RollupStats {
  totalPairs: number;
  succeeded: number;
  failed: number;
  superseded: number;
  durationMs: number;
  errors: Array<{ deviceId: number; fieldKey: string; error: string }>;
}

interface RollupField {
  deviceId: number;
  siteId: number;
  tenantId?: string;
  moduleId: number;
  sochiotDeviceId: number | null;
  fieldKey: string;
  fieldDef: DeviceSetting;
}

function eventEngineBinding(pairs: RollupField[]) {
  const pair = pairs[0];
  if (!env.EVENT_ENGINE_BASE_URL || !pair || !pairs.every((item) => item.moduleId === pair.moduleId)) return undefined;
  return env.EVENT_ENGINE_DEVICE_BINDINGS.find((binding) => binding.tenantId === pair.tenantId &&
    binding.siteId === pair.siteId && binding.deviceId === pair.deviceId && binding.moduleId === pair.moduleId);
}

function* rollupModuleGroups(pairs: RollupField[]) {
  const moduleIds = [...new Set(pairs.map(pair => pair.moduleId))];
  for (let offset = 0; offset < moduleIds.length; offset += 200) {
    yield { module_id: { $in: moduleIds.slice(offset, offset + 200) } };
  }
}

/**
 * Get all active devices with their profiles and graphable fields
 */
export async function getActiveDevicesWithGraphableFields() {
  const devices = await prisma.device.findMany({
    where: {
      isActive: true,
      site: { isActive: true },
      profile: {
        isActive: true,
      },
    },
    include: {
      profile: true,
      site: {
        select: { id: true, tenantId: true },
      },
      settings: {
        orderBy: { id: 'asc' },
        where: {
          isActive: true,
          graphable: true,
          isTelemetry: true,
          isCommand: false,
        },
      },
    },
  });

  // Extract graphable fields per device
  const deviceFieldPairs: RollupField[] = [];

  for (const device of devices) {
    const site = device.site;
    if (!site) continue;
    const sochiotDeviceId = (device.sochiotDeviceIds as number[])?.[0]
      ?? (device.sochiotMeta as any)?.deviceId
      ?? null;
    
    for (const setting of device.settings) {
      if (
        setting.isActive === true &&
        setting.graphable === true &&
        setting.isTelemetry === true &&
        setting.isCommand === false &&
        setting.sochiotFieldName &&
        isTelemetrySourceId(setting.moduleId)
      ) {
        deviceFieldPairs.push({
          deviceId: device.id,
          siteId: site.id,
          tenantId: site.tenantId ?? undefined,
          moduleId: setting.moduleId,
          sochiotDeviceId,
          fieldKey: setting.sochiotFieldName,
          fieldDef: setting,
        });
      }
    }
  }

  return deviceFieldPairs;
}

export const SUPPORTED_ROLLUP_INTERVALS = [
  SnapshotInterval.MIN_15,
  SnapshotInterval.HOURLY,
  SnapshotInterval.DAILY,
  SnapshotInterval.MONTHLY,
] as const;

const FIXED_INTERVAL_MS: Partial<Record<SnapshotInterval, number>> = {
  [SnapshotInterval.MIN_15]: 15 * 60 * 1000,
  [SnapshotInterval.HOURLY]: 60 * 60 * 1000,
  [SnapshotInterval.DAILY]: 24 * 60 * 60 * 1000,
};

export function getBucketBounds(
  interval: SnapshotInterval,
  timestampMs: number
): { start: number; end: number } {
  const fixedMs = FIXED_INTERVAL_MS[interval];
  if (fixedMs) {
    const start = Math.floor((timestampMs + IST_OFFSET_MS) / fixedMs) * fixedMs - IST_OFFSET_MS;
    return { start, end: start + fixedMs };
  }
  if (interval === SnapshotInterval.MONTHLY) {
    const ist = new Date(timestampMs + IST_OFFSET_MS);
    const year = ist.getUTCFullYear();
    const month = ist.getUTCMonth();
    const start = Date.UTC(year, month, 1, 0, 0, 0, 0) - IST_OFFSET_MS;
    const end = Date.UTC(year, month + 1, 1, 0, 0, 0, 0) - IST_OFFSET_MS;
    return { start, end };
  }
  throw new Error(`Unknown interval: ${interval}`);
}

export function getPreviousBucketStart(interval: SnapshotInterval, windowStart: Date): Date {
  return new Date(getBucketBounds(interval, windowStart.getTime() - 1).start);
}

/**
 * Compute time window for rollup based on interval
 */
export function getTimeWindow(
  interval: SnapshotInterval,
  now: Date = new Date()
): { windowStart: Date; windowEnd: Date } {
  const current = getBucketBounds(interval, now.getTime());
  const previous = getBucketBounds(interval, current.start - 1);
  return {
    windowStart: new Date(previous.start),
    windowEnd: new Date(previous.end),
  };
}

function aggregateNumericValuesInMemory(setting: DeviceSetting, moduleEvents: ClockedDeviceEvent[]) {
  const numericValues: number[] = [];
  const statusCounts = new Map<string, number>();
  const eventKey = setting.sochiotFieldName?.replace(/E$/, '');
  for (const event of moduleEvents) {
    const status = event._status || event.status || 'NORMAL';
    statusCounts.set(status, (statusCounts.get(status) ?? 0) + 1);
    const value = eventKey ? event[eventKey] : null;
    const numericValue = typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN;
    if (Number.isFinite(numericValue)) numericValues.push(numericValue);
  }
  return { numericValues, statusCounts };
}
/**
 * Compute alarm state counts from status counts
 */
function computeAlarmCounts(statusCounts: Map<string, number>): {
  alarmCount: number;
  normalCount: number;
  maintenanceCount: number;
  sensorFaultCount: number;
  dominantAlarmState: AlarmState;
} {
  let alarmCount = 0;
  let normalCount = 0;
  let maintenanceCount = 0;
  let sensorFaultCount = 0;
  let dominantStateCount = 0;
  let dominantAlarmState: AlarmState = AlarmState.NORMAL;

  for (const [status, count] of statusCounts.entries()) {
    const mappedState = mapSochiotStatus(status);
    
    switch (mappedState) {
      case AlarmState.ALARM:
      case AlarmState.CRITICAL:
      case AlarmState.WARNING:
        alarmCount += count;
        break;
      case AlarmState.NORMAL:
        normalCount += count;
        break;
      case AlarmState.MAINTENANCE:
        maintenanceCount += count;
        break;
      case AlarmState.SENSOR_FAULT:
        sensorFaultCount += count;
        break;
    }

    // Track dominant state (most frequent non-NORMAL state)
    if (mappedState !== AlarmState.NORMAL && count > dominantStateCount) {
      dominantStateCount = count;
      dominantAlarmState = mappedState;
    }
  }

  return {
    alarmCount,
    normalCount,
    maintenanceCount,
    sensorFaultCount,
    dominantAlarmState,
  };
}

function stageSnapshot(
  pair: RollupField,
  interval: SnapshotInterval,
  windowStart: Date,
  windowEnd: Date,
  moduleEvents: ClockedDeviceEvent[],
  previousSnapshot: Awaited<ReturnType<TelemetrySnapshotRepository['findPreviousSnapshots']>>[number] | undefined,
): StagedSnapshot | null {
  const setting = pair.fieldDef;
  const { numericValues, statusCounts } = aggregateNumericValuesInMemory(setting, moduleEvents);
  if (numericValues.length === 0) return null;

  let sum = 0;
  let minValue = Infinity;
  let maxValue = -Infinity;
  for (const value of numericValues) {
    sum += value;
    minValue = Math.min(minValue, value);
    maxValue = Math.max(maxValue, value);
  }
  const delta = isCumulativeEnergyField(pair.fieldKey, setting)
    ? calculateCumulativeDelta(numericValues, previousSnapshot, {
      maxCeiling: parseFloat((env as any).MAX_PLAUSIBLE_15MIN_DELTA_KWH || '500'),
      glitchZeroThreshold: parseFloat((env as any).GLITCH_ZERO_THRESHOLD || '10'),
    })
    : null;
  const { alarmCount, normalCount, maintenanceCount, sensorFaultCount, dominantAlarmState } =
    computeAlarmCounts(statusCounts);

  return {
    siteId: String(pair.siteId),
    internalDeviceId: String(pair.deviceId),
    fieldKey: pair.fieldKey,
    externalDeviceId: pair.sochiotDeviceId,
    settingId: setting.id,
    interval,
    windowStart,
    windowEnd,
    avgValue: sum / numericValues.length,
    minValue,
    maxValue,
    firstValue: numericValues[0],
    lastValue: numericValues[numericValues.length - 1],
    delta,
    sumValue: delta,
    readingCount: numericValues.length,
    alarmState: dominantAlarmState,
    alarmCount,
    normalCount,
    maintenanceCount,
    sensorFaultCount,
  };
}

/**
 * Run telemetry rollup for a specific interval
 * Processes all active devices and their graphable fields
 */
export async function runTelemetryRollup(
  interval: SnapshotInterval,
  customStart?: Date,
  customEnd?: Date,
  targetDeviceId?: number,
  preFetchedPairs?: RollupField[]
): Promise<RollupStats> {
  const startTime = Date.now();
  const token = randomUUID();
  let releaseClaims = false;
  const stats: RollupStats = {
    totalPairs: 0,
    succeeded: 0,
    failed: 0,
    superseded: 0,
    durationMs: 0,
    errors: [],
  };

  try {
    logger.info(`Starting telemetry rollup for interval: ${interval}${targetDeviceId ? ` (Device: ${targetDeviceId})` : ''}`);

    // Get all device-field pairs
    let deviceFieldPairs = preFetchedPairs || await getActiveDevicesWithGraphableFields();
    if (targetDeviceId) {
      deviceFieldPairs = deviceFieldPairs.filter(pair => pair.deviceId === targetDeviceId);
    }
    stats.totalPairs = deviceFieldPairs.length;

    if (stats.totalPairs === 0) {
      logger.info(`No device-field pairs found for rollup`);
      return stats;
    }

    logger.info(`Found ${stats.totalPairs} device-field pairs to process`);

    // Get time window
    const { windowStart, windowEnd } = customStart && customEnd
      ? { windowStart: customStart, windowEnd: customEnd }
      : getTimeWindow(interval);
    logger.info(`Time window: ${windowStart.toISOString()} - ${windowEnd.toISOString()}`);

    const pairsByDevice = new Map<string, RollupField[]>();
    for (const pair of deviceFieldPairs) {
      const deviceId = String(pair.deviceId);
      const pairs = pairsByDevice.get(deviceId) ?? [];
      pairs.push(pair);
      pairsByDevice.set(deviceId, pairs);
    }

    releaseClaims = true;
    await snapshotRepository.claimBuckets([...pairsByDevice.keys()], interval, windowStart, token);

    const previousWindowStart = getPreviousBucketStart(interval, windowStart);
    const devices = [...pairsByDevice.entries()];
    const DEVICE_BATCH_SIZE = 50;
    const PUBLISH_CONCURRENCY = 4;
    const start = windowStart.getTime();
    const end = windowEnd.getTime();

    for (let batchOffset = 0; batchOffset < devices.length; batchOffset += DEVICE_BATCH_SIZE) {
      const deviceBatch = devices.slice(batchOffset, batchOffset + DEVICE_BATCH_SIZE);
      const batchPairs = deviceBatch.flatMap(([, pairs]) => eventEngineBinding(pairs) ? [] : pairs);
      const batchDeviceIds = deviceBatch.map(([deviceId]) => deviceId);

      const projection: Record<string, 1> = {
        module_id: 1,
        eventTimeMs: 1,
        arrivalTimeMs: 1,
        _status: 1,
        status: 1,
      };
      for (const pair of batchPairs) {
        if (pair.fieldKey) {
          projection[pair.fieldKey] = 1;
          projection[pair.fieldKey.replace(/E$/, '')] = 1;
        }
      }

      const eventsByModule = new Map<number, ClockedDeviceEvent[]>();
      for (const source of rollupModuleGroups(batchPairs)) {
        const chunkEvents = await DeviceEventModel.aggregate<ClockedDeviceEvent>([
          { $match: { ...source, ...telemetryTimeCandidates('generated_at', start, end) } },
          ...telemetryClockStages,
          { $match: { eventTimeMs: { $gte: start, $lt: end } } },
          { $sort: telemetryEventOrder },
          { $project: projection },
        ]).read('primary').allowDiskUse(true).exec();

        for (const event of chunkEvents) {
          const events = eventsByModule.get(event.module_id) ?? [];
          events.push(event);
          eventsByModule.set(event.module_id, events);
        }
      }

      const previousSnapshots = await snapshotRepository.findPreviousSnapshots(
        batchDeviceIds, interval, previousWindowStart,
      );
      const previousByField = new Map(previousSnapshots.map(snapshot => [
        [snapshot.siteId, snapshot.internalDeviceId, snapshot.fieldKey].join('_'), snapshot,
      ]));

      await mapWithConcurrency(deviceBatch, PUBLISH_CONCURRENCY, async ([deviceId, pairs]) => {
        try {
          const binding = eventEngineBinding(pairs);
          const eventSamples = binding ? await eventEngineRollupService.readWindow({ ...binding, windowStart, windowEnd }) : null;
          const staged = pairs.flatMap(pair => {
            const moduleEvents = eventsByModule.get(pair.moduleId) ?? [];
            const previous = previousByField.get([pair.siteId, deviceId, pair.fieldKey].join('_'));
            const snapshot = eventSamples
              ? stageEventEngineSnapshot({ ...pair, externalDeviceId: pair.sochiotDeviceId }, interval, windowStart, windowEnd, eventSamples, previous)
              : stageSnapshot(pair, interval, windowStart, windowEnd, moduleEvents, previous);
            return snapshot ? [snapshot] : [];
          });
          const result = await snapshotRepository.publishBucket(
            { deviceId, interval, windowStart }, token, pairs.map(pair => pair.fieldKey), staged,
          );
          if (result === 'superseded') {
            stats.superseded += pairs.length;
            return;
          }
          if (result === 'incomplete') throw new Error('Previously published fields have no replacement readings');
          stats.succeeded += pairs.length;
        } catch (error) {
          stats.failed += pairs.length;
          const message = error instanceof Error ? error.message : String(error);
          for (const pair of pairs) {
            stats.errors.push({ deviceId: pair.deviceId, fieldKey: pair.fieldKey, error: message });
          }
        }
      });
    }

    stats.durationMs = Date.now() - startTime;
    
    logger.info(`Telemetry rollup completed for ${interval}`, {
      totalPairs: stats.totalPairs,
      succeeded: stats.succeeded,
      failed: stats.failed,
      superseded: stats.superseded,
      durationMs: stats.durationMs,
    });

    if (stats.failed > 0) {
      const failureRate = (stats.failed / stats.totalPairs) * 100;
      logger.error(`[ROLLUP_DEGRADED] Telemetry rollup degraded for ${interval}: ${stats.failed}/${stats.totalPairs} pairs failed (${failureRate.toFixed(1)}%)`, {
        interval,
        windowStart,
        windowEnd,
        failed: stats.failed,
        total: stats.totalPairs,
        errors: stats.errors.slice(0, 10),
      });

      if (process.env.ALERT_WEBHOOK_URL) {
        try {
          fetch(process.env.ALERT_WEBHOOK_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: `⚠️ [ROLLUP_DEGRADED] BMS Telemetry Rollup degraded for interval ${interval}: ${stats.failed}/${stats.totalPairs} pairs failed.`,
              errors: stats.errors.slice(0, 5),
            }),
          }).catch(() => {});
        } catch {}
      }
    }

    return stats;

  } catch (error) {
    stats.durationMs = Date.now() - startTime;
    logger.error(`Fatal error during telemetry rollup for ${interval}`, { error });
    throw error;
  } finally {
    if (releaseClaims) {
      await snapshotRepository.releaseClaims(token).catch(error => {
        logger.warn('Unable to release unfinished telemetry rollup claims', { error });
      });
    }
  }
}

/**
 * Replay completed IST buckets for late arrivals. The arrival checkpoint is
 * exclusive at the upper bound and advances only after successful publication.
 */
export async function checkAndAutoResync(nowOverride?: Date): Promise<void> {
  const allPairs = await getActiveDevicesWithGraphableFields();
  const byDevice = new Map<number, RollupField[]>();
  for (const pair of allPairs) {
    const group = byDevice.get(pair.deviceId) ?? [];
    group.push(pair);
    byDevice.set(pair.deviceId, group);
  }
  const legacyPairs: RollupField[] = [];
  let eventEngineFailure: unknown;
  for (const pairs of byDevice.values()) {
    const binding = eventEngineBinding(pairs);
    if (!binding) {
      legacyPairs.push(...pairs);
      continue;
    }
    try {
      await eventEngineRollupService.syncDeviceFromEventEngine({
        ...binding,
        pairs: pairs.map((pair) => ({ ...pair, externalDeviceId: pair.sochiotDeviceId })),
        now: nowOverride,
      });
    } catch (error) {
      eventEngineFailure = error;
      logger.warn('Event Engine repair failed; its checkpoint will be retried', { deviceId: binding.deviceId });
    }
  }
  await repairLegacyTelemetry(legacyPairs, nowOverride);
  if (eventEngineFailure) throw eventEngineFailure;
}

async function repairLegacyTelemetry(activePairs: RollupField[], nowOverride?: Date): Promise<void> {
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  const now = (nowOverride ?? new Date()).getTime();
  const arrivalCutoff = now - 2 * minute;
  const scanStart = await snapshotRepository.getLateReplayCheckpoint(new Date(arrivalCutoff - 20 * minute));
  const scanEnd = new Date(Math.min(arrivalCutoff, scanStart.getTime() + hour));
  if (scanEnd <= scanStart) return;

  const devicesByModule = new Map<number, Set<number>>();
  const pairsByDevice = new Map<number, RollupField[]>();
  for (const pair of activePairs) {
    const devices = devicesByModule.get(pair.moduleId) ?? new Set<number>();
    devices.add(pair.deviceId);
    devicesByModule.set(pair.moduleId, devices);
    const pairs = pairsByDevice.get(pair.deviceId) ?? [];
    pairs.push(pair);
    pairsByDevice.set(pair.deviceId, pairs);
  }

  const buckets = new Map<string, { interval: SnapshotInterval; start: number; end: number; devices: Set<number> }>();
  const cumulativeDevices = new Set(activePairs
    .filter(pair => isCumulativeEnergyField(pair.fieldKey, pair.fieldDef))
    .map(pair => pair.deviceId));

  function scheduleBucket(interval: SnapshotInterval, start: number, end: number, device: number) {
    if (end > now) return;
    const key = `${interval}:${start}`;
    const bucket = buckets.get(key) ?? { interval, start, end, devices: new Set<number>() };
    bucket.devices.add(device);
    buckets.set(key, bucket);
  }

  const latestCompleted15MinEnd = getBucketBounds(SnapshotInterval.MIN_15, now).start;
  for (const source of rollupModuleGroups(activePairs)) {
    const start = scanStart.getTime(), end = scanEnd.getTime();
    const events = await DeviceEventModel.aggregate<ClockedDeviceEvent>([
      { $match: { ...source, ...telemetryTimeCandidates('created_at_timestamp', start, end) } },
      ...telemetryClockStages,
      { $match: {
        arrivalTimeMs: { $gte: start, $lt: end },
        eventTimeMs: { $gte: now - env.AUTO_RESYNC_WINDOW_DAYS * day, $lt: latestCompleted15MinEnd },
      } },
      { $project: { eventTimeMs: 1, arrivalTimeMs: 1, eventSync: 1, module_id: 1, _id: 0 } },
    ]).read('primary').exec();

    for (const event of events) {
      const generated = event.eventTimeMs;
      const arrival = event.arrivalTimeMs;
      const devices = devicesByModule.get(event.module_id);
      if (!devices || !isTelemetrySourceId(generated) || !isTelemetrySourceId(arrival)) continue;
      if (event.eventSync !== 1 && arrival < getBucketBounds(SnapshotInterval.MIN_15, generated).end) continue;

      for (const interval of SUPPORTED_ROLLUP_INTERVALS) {
        const bucket = getBucketBounds(interval, generated);
        for (const device of devices) {
          scheduleBucket(interval, bucket.start, bucket.end, device);
          if (cumulativeDevices.has(device)) {
            const nextBucket = getBucketBounds(interval, bucket.end);
            scheduleBucket(interval, nextBucket.start, nextBucket.end, device);
          }
        }
      }
    }
  }

  for (const { interval, start, end, devices } of [...buckets.values()].sort((a, b) => a.start - b.start)) {
    const pairs = [...devices].flatMap(device => pairsByDevice.get(device) ?? []);
    const result = await runTelemetryRollup(interval, new Date(start), new Date(end), undefined, pairs);
    if (result.failed || result.superseded) {
      throw new Error(`Late replay did not publish ${interval} starting ${new Date(start).toISOString()}`);
    }
  }

  await snapshotRepository.advanceLateReplayCheckpoint(scanStart, scanEnd);
  logger.info('Auto-resync arrival range processed', { scanStart, scanEnd, buckets: buckets.size });
}
