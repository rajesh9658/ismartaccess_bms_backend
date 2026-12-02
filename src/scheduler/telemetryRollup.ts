import { SnapshotInterval, AlarmState } from '../generated/prisma/client';
import type { DeviceSetting } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { DeviceEventModel } from '../mongo/models/deviceEvent.model';
import { isTelemetrySourceId, telemetrySourceKey } from '../mongo/telemetry-source';
import { mapSochiotStatus } from '../common/utils/alarmMapper';
import logger from '../common/utils/logger';
import { calculateCumulativeDelta, isCumulativeEnergyField } from '../common/utils/energyAggregation';

/**
 * IST offset: UTC+5:30 = 5.5 hours in milliseconds
 * All time windows are aligned to IST boundaries so that
 * "daily" means IST midnight-to-midnight, not UTC midnight.
 */
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Shift a UTC Date to IST (for boundary calculations only) */
function toIST(utcDate: Date): Date {
  return new Date(utcDate.getTime() + IST_OFFSET_MS);
}

/** Shift an IST-offset Date back to UTC */
function toUTC(istDate: Date): Date {
  return new Date(istDate.getTime() - IST_OFFSET_MS);
}

/**
 * Parse generated_at (epoch ms, UTC). Falls back to created_at_timestamp / createdAt.
 * Handles seconds-vs-ms ambiguity and strings without timezone.
 */
function parseGeneratedAt(event: any): Date {
  const val = event?.generated_at ?? event?.created_at_timestamp ?? event?.createdAt;
  if (!val) return new Date();
  if (val instanceof Date) return val;
  if (typeof val === 'number') {
    // Heuristic: < year-3000 in ms → treat as seconds
    if (val < 32503680000) return new Date(val * 1000);
    return new Date(val);
  }
  if (typeof val === 'string') {
    if (!val.includes('Z') && !val.match(/[+-]\d{2}:?\d{2}$/)) {
      const isoStr = val.replace(' ', 'T');
      return new Date(isoStr + '+05:30');
    }
    return new Date(val);
  }
  return new Date();
}

/**
 * Telemetry Rollup Scheduler
 * 
 * Reads from MongoDB isa_db (READ ONLY) and writes aggregates to PostgreSQL
 * For each device × graphable field pair, aggregates telemetry over time windows
 * 
 * IMPORTANT: MongoDB is READ ONLY - BMS never writes to it
 */

interface RollupStats {
  totalPairs: number;
  succeeded: number;
  failed: number;
  durationMs: number;
  errors: Array<{ deviceId: number; fieldKey: string; error: string }>;
}

interface RollupField {
  deviceId: number;
  siteId: number;
  locationId: number;
  moduleId: number;
  sochiotDeviceId: number | null;
  fieldKey: string;
  fieldDef: DeviceSetting;
}

function* rollupModuleGroups(pairs: RollupField[]) {
  const byLocation = new Map<number, Set<number>>();
  for (const { locationId, moduleId } of pairs) {
    const ids = byLocation.get(locationId) ?? new Set<number>();
    ids.add(moduleId);
    byLocation.set(locationId, ids);
  }
  for (const [locationId, ids] of byLocation) {
    const modules = [...ids];
    for (let offset = 0; offset < modules.length; offset += 200) {
      yield { location_id: locationId, module_id: { $in: modules.slice(offset, offset + 200) } };
    }
  }
}

/**
 * Get all active devices with their profiles and graphable fields
 */
export async function getActiveDevicesWithGraphableFields() {
  const devices = await prisma.device.findMany({
    where: {
      isActive: true,
      site: { isActive: true, sochiotLocationId: { gt: 0 } },
      profile: {
        isActive: true,
      },
    },
    include: {
      profile: true,
      site: {
        select: { id: true, sochiotLocationId: true },
      },
      settings: {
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
    if (!site || !isTelemetrySourceId(site.sochiotLocationId)) continue;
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
          locationId: site.sochiotLocationId,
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

/**
 * Compute time window for rollup based on interval
 */
export function getTimeWindow(
  interval: SnapshotInterval,
  now: Date = new Date()
): { windowStart: Date; windowEnd: Date } {
  // Convert to IST for boundary alignment
  const nowIST = toIST(now);
  let windowStartIST: Date;
  let windowEndIST: Date;

  switch (interval) {
    case SnapshotInterval.MIN_15: {
      // Roll up the previous completed 15-minute window.
      const minutes = nowIST.getUTCMinutes();
      const roundedMinutes = Math.floor(minutes / 15) * 15;
      windowEndIST = new Date(nowIST);
      windowEndIST.setUTCMinutes(roundedMinutes, 0, 0);
      windowStartIST = new Date(windowEndIST.getTime() - 15 * 60 * 1000);
      break;
    }

    case SnapshotInterval.HOURLY: {
      // Roll up the previous completed hour.
      windowEndIST = new Date(nowIST);
      windowEndIST.setUTCMinutes(0, 0, 0);
      windowStartIST = new Date(windowEndIST.getTime() - 60 * 60 * 1000);
      break;
    }

    case SnapshotInterval.DAILY: {
      // Roll up the previous completed IST day.
      windowEndIST = new Date(nowIST);
      windowEndIST.setUTCHours(0, 0, 0, 0);
      windowStartIST = new Date(windowEndIST.getTime() - 24 * 60 * 60 * 1000);
      break;
    }

    default:
      throw new Error(`Unknown interval: ${interval}`);
  }

  // Convert back to UTC for storage and MongoDB queries
  return { windowStart: toUTC(windowStartIST), windowEnd: toUTC(windowEndIST) };
}

/**
 * Aggregate numeric values from MongoDB events for a specific device and field
 */
/*
async function aggregateNumericValues(
  deviceId: number,
  _sochiotDeviceId: number,
  fieldKey: string,
  windowStart: Date,
  windowEnd: Date
): Promise<{
  numericValues: number[];
  statusCounts: Map<string, number>;
  eventsByTimestamp: Map<Date, { value: number; status: string }>;
}> {
  // Find the setting mapping for this field
  const settings = await prisma.deviceSetting.findMany({
    where: { deviceId }
  });
  
  const clean = (str: string) => str.toLowerCase().replace(/[^a-z0-9]/g, '');
  const setting = settings.find(s => {
    if (!s.graphable) return false;
    const sName = clean(s.displayName);
    const fKey = clean(fieldKey);
    const sNameNormal = sName.replace('tarif', 'tariff');
    const fKeyNormal = fKey.replace('tarif', 'tariff');
    return sNameNormal === fKeyNormal || s.sochiotFieldName === fieldKey;
  });

  if (!setting || !setting.moduleId) {
    return { numericValues: [], statusCounts: new Map(), eventsByTimestamp: new Map() };
  }

  // Query MongoDB using module_id (top-level) and createdAt
  const events = await DeviceEventModel.find({
    module_id: setting.moduleId,
    createdAt: { $gte: windowStart, $lte: windowEnd },
  } as any)
    .sort({ createdAt: 1 })
    .lean();

  const numericValues: number[] = [];
  const statusCounts = new Map<string, number>();
  const eventsByTimestamp = new Map<Date, { value: number; status: string }>();

  for (const event of events) {
    const eventAny = event as any;
    const status = eventAny._status || eventAny.status || 'NORMAL';
    statusCounts.set(status, (statusCounts.get(status) || 0) + 1);

    // Extract field value using raw parameter code from top level of MongoDB document
    const fieldValue = eventAny[setting.sochiotFieldName];
    if (fieldValue !== undefined && fieldValue !== null) {
      const numericValue = parseFloat(String(fieldValue));
      if (!isNaN(numericValue)) {
        numericValues.push(numericValue);
        eventsByTimestamp.set(eventAny.createdAt, {
          value: numericValue,
          status,
        });
      }
    }
  }

  return { numericValues, statusCounts, eventsByTimestamp };
}
*/

/**
 * Aggregate numeric values in-memory from pre-fetched MongoDB events
 */
function aggregateNumericValuesInMemory(
  setting: any,
  moduleEvents: any[]
): {
  numericValues: number[];
  statusCounts: Map<string, number>;
  eventsByTimestamp: Map<Date, { value: number; status: string }>;
} {
  const numericValues: number[] = [];
  const statusCounts = new Map<string, number>();
  const eventsByTimestamp = new Map<Date, { value: number; status: string }>();

  if (!setting || !setting.moduleId) {
    return { numericValues, statusCounts, eventsByTimestamp };
  }

  // Sort events by generated_at (device timestamp) to identify first and last values correctly
  const sortedEvents = [...moduleEvents].sort((a, b) => {
    return parseGeneratedAt(a).getTime() - parseGeneratedAt(b).getTime();
  });

  for (const event of sortedEvents) {
    const eventAny = event as any;
    const status = eventAny._status || eventAny.status || 'NORMAL';
    statusCounts.set(status, (statusCounts.get(status) || 0) + 1);

    // Strip trailing 'E' from sochiotFieldName to match MongoDB event keys (e.g. 4,0FE -> 4,0F)
    const eventKey = setting.sochiotFieldName ? setting.sochiotFieldName.replace(/E$/, '') : undefined;
    const fieldValue = eventKey ? eventAny[eventKey] : undefined;
    if (fieldValue !== undefined && fieldValue !== null) {
      const numericValue = parseFloat(String(fieldValue));
      if (!isNaN(numericValue)) {
        numericValues.push(numericValue);
        const timestamp = parseGeneratedAt(eventAny);
        eventsByTimestamp.set(timestamp, {
          value: numericValue,
          status,
        });
      }
    }
  }

  return { numericValues, statusCounts, eventsByTimestamp };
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

/**
 * Rollup telemetry for a single device-field pair
 */
async function rollupDeviceField(
  deviceId: number,
  siteId: number,
  sochiotDeviceId: number | null | undefined,
  fieldKey: string,
  interval: SnapshotInterval,
  windowStart: Date,
  windowEnd: Date,
  setting: any,
  moduleEvents: any[],
  previousSnapshot?: { lastValue: number | null; maxValue: number | null; avgValue: number | null; delta: number | null } | null
): Promise<{ success: boolean; error?: string }> {
  try {
    // 1. Process in-memory events
    const { numericValues, statusCounts, eventsByTimestamp } = aggregateNumericValuesInMemory(
      setting,
      moduleEvents
    );

    // 2. If no numeric values, skip (no upsert)
    if (numericValues.length === 0) {
      logger.debug(`No numeric values for rollup`, {
        deviceId,
        fieldKey,
        interval,
        windowStart,
      });
      return { success: true };
    }

    // 3. Compute aggregates
    const sum = numericValues.reduce((acc, val) => acc + val, 0);
    const count = numericValues.length;
    const avg = sum / count;
    const min = Math.min(...numericValues);
    const max = Math.max(...numericValues);

    // Get first and last values by timestamp
    const sortedEntries = Array.from(eventsByTimestamp.entries()).sort((a, b) => a[0].getTime() - b[0].getTime());
    const firstValue = sortedEntries[0]?.[1]?.value ?? null;
    const lastValue = sortedEntries[sortedEntries.length - 1]?.[1]?.value ?? null;
    
    const isCumulative = isCumulativeEnergyField(fieldKey, setting);
    const maxCeiling = parseFloat((env as any).MAX_PLAUSIBLE_15MIN_DELTA_KWH || '500');
    const glitchZeroThreshold = parseFloat((env as any).GLITCH_ZERO_THRESHOLD || '10');

    let delta: number | null = null;
    let sumValue: number | null = null;

    if (isCumulative) {
      const cumulativeDelta = calculateCumulativeDelta(
        numericValues,
        previousSnapshot,
        { maxCeiling, glitchZeroThreshold }
      );
      delta = cumulativeDelta;
      sumValue = cumulativeDelta;
    } else {
      // Instantaneous analog sensors (voltage, temp, pf, etc.): delta and sumValue are strictly null
      delta = null;
      sumValue = null;
    }

    // Check for silent mutation on re-run / late arrival
    const existingSnapshot = await prisma.telemetrySnapshot.findUnique({
      where: {
        deviceId_fieldKey_interval_windowStart: {
          deviceId: String(deviceId),
          fieldKey,
          interval,
          windowStart,
        },
      },
      select: {
        avgValue: true,
        delta: true,
      },
    });

    if (existingSnapshot) {
      const avgDiff = Math.abs((existingSnapshot.avgValue ?? 0) - avg);
      const deltaDiff = Math.abs((existingSnapshot.delta ?? 0) - (delta ?? 0));
      if (avgDiff > 0.001 || deltaDiff > 0.001) {
        logger.info('[ROLLUP_RERUN_MUTATION] Historical snapshot altered by late events', {
          deviceId,
          fieldKey,
          interval,
          windowStart: windowStart.toISOString(),
          oldAvg: existingSnapshot.avgValue,
          newAvg: avg,
          oldDelta: existingSnapshot.delta,
          newDelta: delta,
        });
      }
    }

    // 4. Compute alarm counts
    const { alarmCount, normalCount, maintenanceCount, sensorFaultCount, dominantAlarmState } =
      computeAlarmCounts(statusCounts);

    // 5. Upsert to PostgreSQL
    await prisma.telemetrySnapshot.upsert({
      where: {
        deviceId_fieldKey_interval_windowStart: {
          deviceId: String(deviceId),
          fieldKey,
          interval,
          windowStart,
        },
      },
      update: {
        settingId: setting?.id ?? null,
        sochiotDeviceId: sochiotDeviceId ?? undefined,
        avgValue: avg,
        minValue: min,
        maxValue: max,
        firstValue,
        lastValue,
        delta,
        sumValue,
        readingCount: count,
        alarmState: dominantAlarmState,
        alarmCount,
        normalCount,
        maintenanceCount,
        sensorFaultCount,
        updatedAt: new Date(),
      },
      create: {
        siteId: String(siteId),
        sochiotDeviceId: sochiotDeviceId ?? null,
        deviceId: String(deviceId),
        fieldKey,
        settingId: setting?.id ?? null,
        interval,
        windowStart,
        windowEnd,
        avgValue: avg,
        minValue: min,
        maxValue: max,
        firstValue,
        lastValue,
        delta,
        sumValue,
        readingCount: count,
        alarmState: dominantAlarmState,
        alarmCount,
        normalCount,
        maintenanceCount,
        sensorFaultCount,
      },
    });

    return { success: true };

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.error(`Rollup failed for device-field pair`, {
      deviceId,
      fieldKey,
      interval,
      error: errorMessage,
    });
    return { success: false, error: errorMessage };
  }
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
  const stats: RollupStats = {
    totalPairs: 0,
    succeeded: 0,
    failed: 0,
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

    // If this is a custom range (resync), delete existing data first
    if (customStart && customEnd && deviceFieldPairs.length > 0) {
      const deviceIds = Array.from(new Set(deviceFieldPairs.map(p => String(p.deviceId))));
      const deleted = await prisma.telemetrySnapshot.deleteMany({
        where: {
          interval,
          windowStart: {
            gte: windowStart,
            lt: windowEnd
          },
          deviceId: { in: deviceIds }
        }
      });
      logger.info(`Deleted ${deleted.count} existing telemetry snapshots for interval ${interval} in window`);
    }

    const eventsBySource = new Map<string, any[]>();
    for (const source of rollupModuleGroups(deviceFieldPairs)) {
      const chunkEvents = await DeviceEventModel.find({
        ...source,
        generated_at: { $gte: windowStart.getTime(), $lt: windowEnd.getTime() },
      }).lean();

      for (const event of chunkEvents) {
        const key = telemetrySourceKey(event.location_id, event.module_id);
        const events = eventsBySource.get(key) ?? [];
        events.push(event);
        eventsBySource.set(key, events);
      }
    }

    // Batch-fetch previous window snapshots to support single-reading baseline carry-forward (P0.3)
    const intervalMs = interval === SnapshotInterval.MIN_15
      ? 15 * 60 * 1000
      : interval === SnapshotInterval.HOURLY
      ? 60 * 60 * 1000
      : 24 * 60 * 60 * 1000;
    const previousWindowStart = new Date(windowStart.getTime() - intervalMs);

    const uniqueDeviceIds = Array.from(new Set(deviceFieldPairs.map(p => String(p.deviceId))));
    const previousSnapshots = await prisma.telemetrySnapshot.findMany({
      where: {
        interval,
        windowStart: previousWindowStart,
        deviceId: { in: uniqueDeviceIds },
      },
      select: {
        deviceId: true,
        fieldKey: true,
        lastValue: true,
        maxValue: true,
        avgValue: true,
        delta: true,
      },
    });

    const previousSnapshotMap = new Map<string, { lastValue: number | null; maxValue: number | null; avgValue: number | null; delta: number | null }>();
    for (const snap of previousSnapshots) {
      previousSnapshotMap.set(`${snap.deviceId}_${snap.fieldKey}`, snap);
    }

    // Process pairs with controlled concurrency limit (30 workers) to prevent Prisma pool exhaustion
    const CONCURRENCY_LIMIT = 30;
    const results: PromiseSettledResult<{ success: boolean; error?: string }>[] = [];
    for (let i = 0; i < deviceFieldPairs.length; i += CONCURRENCY_LIMIT) {
      const chunk = deviceFieldPairs.slice(i, i + CONCURRENCY_LIMIT);
      const chunkResults = await Promise.allSettled(
        chunk.map(pair => {
          const moduleEvents = eventsBySource.get(telemetrySourceKey(pair.locationId, pair.moduleId)) ?? [];
          const prevSnap = previousSnapshotMap.get(`${pair.deviceId}_${pair.fieldKey}`) || null;
          return rollupDeviceField(
            pair.deviceId,
            pair.siteId,
            pair.sochiotDeviceId,
            pair.fieldKey,
            interval,
            windowStart,
            windowEnd,
            pair.fieldDef,
            moduleEvents,
            prevSnap
          );
        })
      );
      results.push(...chunkResults);
    }

    // Count results
    for (let i = 0; i < results.length; i++) {
      const result = results[i];
      const pair = deviceFieldPairs[i];

      if (result.status === 'fulfilled') {
        if (result.value.success) {
          stats.succeeded++;
        } else {
          stats.failed++;
          stats.errors.push({
            deviceId: pair.deviceId,
            fieldKey: pair.fieldKey,
            error: result.value.error || 'Unknown error',
          });
        }
      } else {
        stats.failed++;
        stats.errors.push({
          deviceId: pair.deviceId,
          fieldKey: pair.fieldKey,
          error: result.reason?.message || 'Promise rejected',
        });
      }
    }

    stats.durationMs = Date.now() - startTime;
    
    logger.info(`Telemetry rollup completed for ${interval}`, {
      totalPairs: stats.totalPairs,
      succeeded: stats.succeeded,
      failed: stats.failed,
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
  }
}

/**
 * Auto-resync: detect recently-arrived memory-card events (eventSync=1)
 * and re-rollup the time windows their generated_at timestamps cover.
 *
 * Runs on a schedule (e.g. every 15 min). Only looks at memory-card events
 * that were *received* in the last polling window (created_at_timestamp)
 * but whose *device timestamp* (generated_at) falls in the past.
 *
 * Caps lookback at AUTO_RESYNC_WINDOW_DAYS from env.
 */
export async function checkAndAutoResync(): Promise<void> {
  const maxLookbackMs = env.AUTO_RESYNC_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const now = Date.now();
  // Only look at memory-card events that arrived in the last 20 minutes
  // (slight overlap with 15-min schedule to avoid gaps)
  const recentCutoff = now - 20 * 60 * 1000;

  try {
    const lateArrivalThreshold = 15 * 60 * 1000;
    const activePairs = await getActiveDevicesWithGraphableFields();
    const lateSources = new Set<string>();
    let eventCount = 0;
    let minGenerated = Infinity;
    let maxGenerated = -Infinity;
    for (const source of rollupModuleGroups(activePairs)) {
      const events = await DeviceEventModel.find({
        ...source,
        created_at_timestamp: { $gte: recentCutoff },
        $or: [
          { eventSync: 1 },
          { generated_at: { $lt: now - lateArrivalThreshold } },
        ],
      }).select({ generated_at: 1, location_id: 1, module_id: 1, _id: 0 }).lean();

      for (const event of events) {
        const generated = event.generated_at;
        if (!isTelemetrySourceId(generated)) continue;
        lateSources.add(telemetrySourceKey(event.location_id, event.module_id));
        minGenerated = Math.min(minGenerated, generated);
        maxGenerated = Math.max(maxGenerated, generated);
        eventCount++;
      }
    }

    if (eventCount === 0) {
      logger.debug('Auto-resync: no mapped late events found');
      return;
    }

    // Cap lookback
    const oldestAllowed = now - maxLookbackMs;
    if (minGenerated < oldestAllowed) {
      logger.warn(`Auto-resync: capping lookback from ${new Date(minGenerated).toISOString()} to ${new Date(oldestAllowed).toISOString()} (${env.AUTO_RESYNC_WINDOW_DAYS} day limit)`);
      minGenerated = oldestAllowed;
    }

    // Align to IST 15-min boundaries
    const rangeStartIST = toIST(new Date(minGenerated));
    rangeStartIST.setUTCMinutes(Math.floor(rangeStartIST.getUTCMinutes() / 15) * 15, 0, 0);
    const alignedStart = toUTC(rangeStartIST);

    const rangeEndIST = toIST(new Date(maxGenerated));
    rangeEndIST.setUTCMinutes(Math.ceil(rangeEndIST.getUTCMinutes() / 15) * 15, 0, 0);
    const alignedEnd = toUTC(rangeEndIST);

    logger.info(`Auto-resync: re-rolling ${eventCount} mapped late events covering ${alignedStart.toISOString()} - ${alignedEnd.toISOString()}`);

    const affectedDevices = new Set(activePairs
      .filter(pair => lateSources.has(telemetrySourceKey(pair.locationId, pair.moduleId)))
      .map(pair => pair.deviceId));
    const deviceFieldPairs = activePairs.filter(pair => affectedDevices.has(pair.deviceId));

    // Re-rollup 15-min windows
    const batchMs = 15 * 60 * 1000;
    let cursor = new Date(alignedStart);
    while (cursor.getTime() < alignedEnd.getTime()) {
      const batchEnd = new Date(Math.min(cursor.getTime() + batchMs, alignedEnd.getTime()));
      try {
        await runTelemetryRollup(SnapshotInterval.MIN_15, cursor, batchEnd, undefined, deviceFieldPairs);
      } catch (err) {
        logger.error(`Auto-resync: 15-min rollup failed for ${cursor.toISOString()}`, err);
      }
      cursor = batchEnd;
    }

    // Re-rollup hourly windows - ONLY completed 1-hour windows
    const maxEndMs = Math.min(alignedEnd.getTime(), now);
    const hourlyStartIST = toIST(new Date(alignedStart));
    hourlyStartIST.setUTCMinutes(0, 0, 0);
    let hourlyCursor = toUTC(hourlyStartIST);
    while (hourlyCursor.getTime() + 60 * 60 * 1000 <= maxEndMs) {
      const hourlyEnd = new Date(hourlyCursor.getTime() + 60 * 60 * 1000);
      try {
        await runTelemetryRollup(SnapshotInterval.HOURLY, hourlyCursor, hourlyEnd, undefined, deviceFieldPairs);
      } catch (err) {
        logger.error(`Auto-resync: hourly rollup failed for ${hourlyCursor.toISOString()}`, err);
      }
      hourlyCursor = hourlyEnd;
    }

    // Re-rollup daily windows - ONLY completed 24-hour days
    const dailyStartIST = toIST(new Date(alignedStart));
    dailyStartIST.setUTCHours(0, 0, 0, 0);
    let dailyCursor = toUTC(dailyStartIST);
    while (dailyCursor.getTime() + 24 * 60 * 60 * 1000 <= maxEndMs) {
      const dailyEnd = new Date(dailyCursor.getTime() + 24 * 60 * 60 * 1000);
      try {
        await runTelemetryRollup(SnapshotInterval.DAILY, dailyCursor, dailyEnd, undefined, deviceFieldPairs);
      } catch (err) {
        logger.error(`Auto-resync: daily rollup failed for ${dailyCursor.toISOString()}`, err);
      }
      dailyCursor = dailyEnd;
    }

    logger.info('Auto-resync: completed successfully');
  } catch (error) {
    logger.error('Auto-resync: fatal error', { error });
  }
}
