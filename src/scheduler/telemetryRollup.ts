import { SnapshotInterval, AlarmState } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { DeviceEventModel } from '../mongo/models/deviceEvent.model';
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
 * Safely parse a MongoDB timestamp that might be a local time string without timezone.
 * Forces IST (+05:30) if no timezone is provided, preventing prod (UTC) servers from parsing it as UTC.
 */
function parseLocalTimestamp(val: any): Date {
  if (!val) return new Date();
  if (val instanceof Date) return val;
  if (typeof val === 'number') {
    // Check if it's a Unix timestamp in seconds (heuristic: < year 3000 in ms)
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

/**
 * Get all active devices with their profiles and graphable fields
 */
export async function getActiveDevicesWithGraphableFields() {
  const devices = await prisma.device.findMany({
    where: {
      isActive: true,
      profile: {
        isActive: true,
      },
    },
    include: {
      profile: true,
      site: {
        select: { id: true, name: true },
      },
      settings: true,
    },
  });

  // Extract graphable fields per device
  const deviceFieldPairs: Array<{
    deviceId: number;
    siteId: number;
    sochiotDeviceId: number;
    fieldKey: string;
    fieldDef: any;
  }> = [];

  for (const device of devices) {
    if (!device.settings) continue;
    const sochiotDeviceIds = (device.sochiotDeviceIds as number[]) || [];
    
    for (const setting of device.settings) {
      if (setting.graphable === true && setting.sochiotFieldName) {
        for (const sochiotDeviceId of sochiotDeviceIds) {
          deviceFieldPairs.push({
            deviceId: device.id,
            siteId: device.siteId || 0,
            sochiotDeviceId: sochiotDeviceId,
            fieldKey: setting.sochiotFieldName,
            fieldDef: setting,
          });
        }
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

  // Sort events by timestamp (createdAt) to identify first and last values correctly
  const sortedEvents = [...moduleEvents].sort((a, b) => {
    const tA = parseLocalTimestamp(a.createdAt || a.created_at_timestamp || a.generated_at).getTime();
    const tB = parseLocalTimestamp(b.createdAt || b.created_at_timestamp || b.generated_at).getTime();
    return tA - tB;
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
        const timestamp = parseLocalTimestamp(eventAny.createdAt || eventAny.created_at_timestamp || eventAny.generated_at);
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
  sochiotDeviceId: number,
  fieldKey: string,
  interval: SnapshotInterval,
  windowStart: Date,
  windowEnd: Date,
  setting: any,
  moduleEvents: any[]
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
    
    const isCumulativeEnergy = isCumulativeEnergyField(fieldKey, setting);
    const cumulativeDelta = isCumulativeEnergy
      ? calculateCumulativeDelta(numericValues)
      : null;
    const delta = isCumulativeEnergy
      ? cumulativeDelta
      : (lastValue !== null && firstValue !== null ? lastValue - firstValue : null);
    const sumValue = isCumulativeEnergy ? cumulativeDelta : null;
    // 4. Compute alarm counts
    const { alarmCount, normalCount, maintenanceCount, sensorFaultCount, dominantAlarmState } =
      computeAlarmCounts(statusCounts);

    // 5. Upsert to PostgreSQL
    await prisma.telemetrySnapshot.upsert({
      where: {
        sochiotDeviceId_fieldKey_interval_windowStart: {
          sochiotDeviceId,
          fieldKey,
          interval,
          windowStart,
        },
      },
      update: {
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
        sochiotDeviceId,
        deviceId: String(deviceId),
        fieldKey,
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
  preFetchedPairs?: any[]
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

    // Extract all unique moduleIds from the pairs
    const moduleIds = Array.from(
      new Set(
        deviceFieldPairs
          .map(pair => pair.fieldDef?.moduleId)
          .filter((id): id is number => typeof id === 'number')
      )
    );

    // Fetch all events for these modules in the time window in a single query
    let events: any[] = [];
    if (moduleIds.length > 0) {
      events = await DeviceEventModel.find({
        module_id: { $in: moduleIds },
        createdAt: { $gte: windowStart, $lt: windowEnd },
      } as any).lean();
    }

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

    // Process each pair concurrently with Promise.allSettled using in-memory events
    const results = await Promise.allSettled(
      deviceFieldPairs.map(pair => {
        const moduleId = pair.fieldDef?.moduleId;
        const moduleEvents = moduleId ? (eventsByModule.get(moduleId) || []) : [];
        return rollupDeviceField(
          pair.deviceId,
          pair.siteId,
          pair.sochiotDeviceId,
          pair.fieldKey,
          interval,
          windowStart,
          windowEnd,
          pair.fieldDef,
          moduleEvents
        );
      })
    );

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
      logger.warn(`Rollup failures: ${stats.failed} pairs failed`, {
        errors: stats.errors.slice(0, 10), // Log first 10 errors
      });
    }

    return stats;

  } catch (error) {
    stats.durationMs = Date.now() - startTime;
    logger.error(`Fatal error during telemetry rollup for ${interval}`, { error });
    throw error;
  }
}
