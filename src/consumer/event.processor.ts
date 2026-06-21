import { redis, redisKey } from '../config/redis';
import { prisma } from '../config/prisma';
import { mapSochiotStatus } from '../common/utils/alarmMapper';
import { resolveThreshold, ThresholdResult } from '../common/utils/thresholdResolver';
import { getSocketGateway } from '../gateway/socket.gateway';
import logger from '../common/utils/logger';
import { LiveFields } from '../common/types/common';
import { AlarmState } from '../generated/prisma/client';

/**
 * Event Processor - Handles RabbitMQ device events
 * 
 * Processing pipeline:
 * 1. Device lookup with Redis cache
 * 2. Parse event template fields
 * 3. Map event status to AlarmState
 * 4. Build updated liveFields object
 * 5. Compute field-level alarm states from thresholds
 * 6. Emit to Socket.IO rooms
 * 7. Atomic update to PostgreSQL
 * 8. Invalidate cache
 */

/**
 * Compute field-level alarm state based on numeric value and thresholds
 * Falls back to event status for non-numeric fields
 */
function computeFieldAlarm(
  numericValue: number | null,
  thresholds: ThresholdResult,
  fallback: AlarmState
): AlarmState {
  if (numericValue === null) return fallback;
  
  // Check critical thresholds first (highest severity)
  if (thresholds.criticalHigh !== null && numericValue >= thresholds.criticalHigh) {
    return AlarmState.CRITICAL;
  }
  if (thresholds.criticalLow !== null && numericValue <= thresholds.criticalLow) {
    return AlarmState.CRITICAL;
  }
  
  // Check warning thresholds
  if (thresholds.warningHigh !== null && numericValue >= thresholds.warningHigh) {
    return AlarmState.WARNING;
  }
  if (thresholds.warningLow !== null && numericValue <= thresholds.warningLow) {
    return AlarmState.WARNING;
  }
  
  return AlarmState.NORMAL;
}

/**
 * Emit telemetry and alarm events to Socket.IO rooms
 */
async function emitToRooms(
  device: any,
  fieldKey: string,
  numericValue: number | null,
  rawValue: string,
  alarmState: AlarmState,
  receivedAt: string
): Promise<void> {
  try {
    const gateway = getSocketGateway();
    const areaId = device.areaId;
    const siteName = device.site?.name || null;
    
    // Always emit telemetry
    gateway.emitTelemetry(device.id, areaId, siteName, {
      fieldKey,
      numericValue,
      rawValue,
      alarmState,
      receivedAt,
    });
    
    // Emit alarm if state is not NORMAL
    if (alarmState !== AlarmState.NORMAL) {
      const severity = alarmState === AlarmState.CRITICAL ? 'CRITICAL' : 'WARNING';
      gateway.emitAlarm(device.id, areaId, siteName, device.name, {
        fieldKey,
        alarmState,
        severity,
        value: numericValue ?? rawValue,
        receivedAt,
      });
    }
  } catch (error) {
    // Don't let socket errors break the event processing
    logger.error(`Failed to emit to rooms`, { deviceId: device.id, fieldKey, error });
  }
}

export interface RawMqttEventPayload {
  msgType: string;
  hwType?: string;
  parentUuid?: string;
  deviceId?: string;
  moduleId: number;
  locationId?: number;
  generatedAt?: number;
  persist?: number;
  eventSync?: number;
  STATUS?: number;
  COUNTER?: number;
  IDLE_TIME?: number;
  ON_TIME?: number;
  OFF_TIME?: number;
  OPEN_TIME?: number;
  CLOSE_TIME?: number;
  // Dynamic fields
  [key: string]: any;
}

/**
 * Process a single device event from RabbitMQ
 * Always resolves - never throws (errors are logged, event is acked)
 */
export async function processDeviceEvent(payload: RawMqttEventPayload): Promise<void> {
  const startTime = Date.now();
  const moduleId = payload.moduleId;
  let fhdId: string | number = 'unknown';
  
  try {
    logger.debug(`Processing device event`, { moduleId, msgType: payload.msgType });
    
    // 1. Device lookup with Redis cache
    const cacheKey = redisKey('dev_mod', String(moduleId));
    let device: any = null;
    
    const cached = await redis.get(cacheKey);
    if (cached) {
      device = JSON.parse(cached);
      logger.debug(`Device cache hit`, { moduleId });
    } else {
      // Find device where sochiotMeta->'modules' contains an object with id = moduleId
      const devices: any[] = await prisma.$queryRaw`
        SELECT id FROM "devices" 
        WHERE "sochiotMeta"->'modules' @> ${JSON.stringify([{ id: moduleId }])}::jsonb
        LIMIT 1
      `;
      
      if (devices.length > 0) {
        device = await prisma.device.findUnique({
          where: { id: devices[0].id },
          include: {
            profile: true,
            site: { select: { id: true, name: true } },
          },
        });
      }
      
      if (device) {
        await redis.set(cacheKey, JSON.stringify(device), 'EX', 60);
        logger.debug(`Device cache miss - loaded from DB`, { moduleId });
      }
    }
    
    // Device not found - log warning and return (do not throw)
    if (!device) {
      logger.warn(`Device not found for moduleId: ${moduleId}`, { moduleId, eventType: payload.msgType });
      return;
    }
    
    fhdId = device.sochiotDeviceId;
    
    // 2. Separate metadata from actual telemetry fields
    const {
      msgType, hwType, parentUuid, deviceId: payloadDeviceId, 
      moduleId: _, locationId, generatedAt, persist, eventSync, 
      STATUS, COUNTER, IDLE_TIME, ON_TIME, OFF_TIME, OPEN_TIME, CLOSE_TIME,
      ...eventFields
    } = payload;
    
    // 3. Map event status to AlarmState (fallback to NORMAL)
    const eventAlarmState = STATUS !== undefined ? mapSochiotStatus(String(STATUS)) : AlarmState.NORMAL;
    
    // 4. Build new liveFields object (clone existing, update changed fields)
    const currentLiveFields: LiveFields = (device.liveFields as LiveFields) ?? {};
    const updatedLiveFields: LiveFields = { ...currentLiveFields };
    const receivedAt = new Date().toISOString();
    
    // Track if any field changed
    let fieldsChanged = false;
    let alarmTriggered = false;
    
    // 5. Process each event field
    for (const [fieldKey, rawValue] of Object.entries(eventFields)) {
      // a. Check fieldKey exists in profile.fieldMappings
      const fieldMappings = device.profile.fieldMappings as Record<string, any>;
      const fieldDef = fieldMappings[fieldKey];
      
      if (!fieldDef) {
        logger.debug(`Field key not in profile mappings, skipping`, { fhdId, fieldKey });
        continue;
      }
      
      // b. Parse numeric value
      let numericValue: number | null = null;
      if (rawValue !== null && rawValue !== undefined) {
        const num = Number(rawValue);
        if (!isNaN(num)) {
          numericValue = num;
        }
      }
      
      // c. Resolve effective thresholds
      const thresholds = resolveThreshold(
        device.thresholdConfig as Record<string, unknown> | null,
        device.profile.defaultThresholds as Record<string, unknown>,
        fieldKey
      );
      
      // d. Compute field-level alarm state
      const fieldAlarmState = computeFieldAlarm(numericValue, thresholds, eventAlarmState);
      
      // e. Check if value actually changed
      const oldEntry = currentLiveFields[fieldKey];
      const valueChanged = oldEntry?.rawValue !== String(rawValue);
      const alarmChanged = oldEntry?.alarmState !== fieldAlarmState;
      
      if (valueChanged || alarmChanged) {
        fieldsChanged = true;
        if (fieldAlarmState !== AlarmState.NORMAL) {
          alarmTriggered = true;
        }
      }
      
      // f. Update liveFields entry
      updatedLiveFields[fieldKey] = {
        rawValue: String(rawValue),
        numericValue,
        stringValue: numericValue === null ? String(rawValue) : null,
        alarmState: fieldAlarmState,
        receivedAt,
      };
      
      // g. Emit to Socket.IO rooms (fire-and-forget, don't await)
      emitToRooms(device, fieldKey, numericValue, String(rawValue), fieldAlarmState, receivedAt).catch(err => {
        logger.error(`Socket emit failed`, { deviceId: device.id, fieldKey, error: err });
      });
    }
    
    // 6. Only update database if something changed
    if (!fieldsChanged) {
      logger.debug(`No field changes detected, skipping DB update`, { fhdId });
      return;
    }
    
    // 7. Atomic update: liveFields + lastSeenAt with debounce
    const now = new Date();
    let shouldUpdateLastSeen = false;
    
    // Debounce lastSeenAt: only update DB if Redis key absent (>60s since last)
    const lastSeenKey = redisKey('lastseen', device.id);
    const lastSeenLock = await redis.set(lastSeenKey, '1', 'EX', 60, 'NX');
    if (lastSeenLock) {
      shouldUpdateLastSeen = true;
    }
    
    // Update device
    await prisma.device.update({
      where: { id: device.id },
      data: {
        liveFields: updatedLiveFields as any,
        ...(shouldUpdateLastSeen ? { lastSeenAt: now } : {}),
      },
    });
    
    // 8. Invalidate device cache (force refresh next event)
    await redis.del(cacheKey);
    
    const duration = Date.now() - startTime;
    logger.info(`Device event processed`, {
      fhdId,
      deviceId: device.id,
      fieldsUpdated: Object.keys(eventFields).length,
      alarmTriggered,
      durationMs: duration,
    });
    
  } catch (error) {
    // Log error but don't throw - we still want to ack the message
    const duration = Date.now() - startTime;
    logger.error(`Failed to process device event`, {
      fhdId,
      durationMs: duration,
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
  }
}

