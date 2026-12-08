import { randomUUID } from 'node:crypto';
import type { DeviceSetting } from '../generated/prisma/client';
import { AlarmState, SnapshotInterval } from '../generated/prisma/client';
import { env } from '../config/env';
import {
  evaluateTelemetryWindowSamples,
  isBadTelemetryQuality,
  isCumulativeEnergyField,
  type TelemetryPointSample,
} from '../common/utils/energyAggregation';
import { mapSochiotStatus } from '../common/utils/alarmMapper';
import logger from '../common/utils/logger';
import {
  eventEngineClient,
  type EventEnginePointValue,
  type EventEngineSample,
} from '../modules/engine-proxy/event-engine.client';
import { TelemetrySnapshotRepository, type StagedSnapshot } from '../repositories/telemetry-snapshot.repository';

export interface EventRollupPair {
  deviceId: number;
  siteId: number;
  tenantId?: string;
  fieldKey: string;
  externalDeviceId?: number | null;
  fieldDef: DeviceSetting;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const FIXED_INTERVAL_MS: Partial<Record<SnapshotInterval, number>> = {
  [SnapshotInterval.MIN_15]: 15 * 60 * 1000,
  [SnapshotInterval.HOURLY]: 60 * 60 * 1000,
  [SnapshotInterval.DAILY]: 24 * 60 * 60 * 1000,
};

function getIstBucketBounds(interval: SnapshotInterval, timestampMs: number): { start: number; end: number } {
  const fixedMs = FIXED_INTERVAL_MS[interval];
  if (fixedMs) {
    const start = Math.floor((timestampMs + IST_OFFSET_MS) / fixedMs) * fixedMs - IST_OFFSET_MS;
    return { start, end: start + fixedMs };
  }
  const ist = new Date(timestampMs + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth();
  return {
    start: Date.UTC(year, month, 1, 0, 0, 0, 0) - IST_OFFSET_MS,
    end: Date.UTC(year, month + 1, 1, 0, 0, 0, 0) - IST_OFFSET_MS,
  };
}

export function mapFirstModeToEventSync(firstMode?: string): 0 | 1 {
  return firstMode === 'replay' ? 1 : 0;
}

function resolvePointForField(
  sample: EventEngineSample,
  fieldKey: string
): EventEnginePointValue | null {
  const altKey = fieldKey.replace(/E$/, '');
  if (Array.isArray(sample.points)) {
    return (
      sample.points.find(
        (p) => p.fieldKey === fieldKey || p.tagKey === fieldKey || p.fieldKey === altKey || p.tagKey === altKey
      ) ?? null
    );
  }
  if (sample.points && typeof sample.points === 'object') {
    return sample.points[fieldKey] ?? sample.points[altKey] ?? null;
  }
  return null;
}

export function toTelemetryPointSample(
  sample: EventEngineSample,
  fieldKey: string
): TelemetryPointSample | null {
  const point = resolvePointForField(sample, fieldKey);
  if (!point) {
    if (isBadTelemetryQuality(sample.quality)) {
      return {
        eventId: sample.eventId,
        eventAt: sample.eventAt,
        arrivalAt: sample.arrivalAt,
        firstMode: sample.firstMode,
        timeQuality: sample.timeQuality,
        excludeFromHistoricalTotals: sample.excludeFromHistoricalTotals,
        quality: sample.quality,
        freshness: sample.freshness,
        normalizedValue: null,
      };
    }
    return null;
  }

  return {
    eventId: sample.eventId,
    eventAt: sample.eventAt,
    arrivalAt: sample.arrivalAt,
    firstMode: sample.firstMode,
    timeQuality: sample.timeQuality,
    excludeFromHistoricalTotals: sample.excludeFromHistoricalTotals,
    quality: point.quality ?? sample.quality,
    freshness: point.freshness ?? sample.freshness,
    normalizedValue: point.normalizedValue,
    resetFlag: point.resetFlag,
    counterReset: point.counterReset,
    meterMax: point.meterMax,
  };
}

export function stageEventEngineSnapshot(
  pair: EventRollupPair,
  interval: SnapshotInterval,
  windowStart: Date,
  windowEnd: Date,
  events: EventEngineSample[],
  previousSnapshot?: {
    lastValue: number | null;
    maxValue: number | null;
    latestVerifiedGoodValue?: number | null;
    latestVerifiedGoodAt?: Date | null;
  } | null
): StagedSnapshot | null {
  const pointSamples: TelemetryPointSample[] = [];
  let alarmCount = 0;
  let normalCount = 0;
  let maintenanceCount = 0;
  let sensorFaultCount = 0;
  let dominantStateCount = 0;
  let dominantAlarmState: AlarmState = AlarmState.NORMAL;
  const statusCounts = new Map<string, number>();

  for (const ev of events) {
    const mapped = toTelemetryPointSample(ev, pair.fieldKey);
    if (mapped) {
      pointSamples.push(mapped);
    }
    const status = ev.status || 'NORMAL';
    statusCounts.set(status, (statusCounts.get(status) ?? 0) + 1);
  }

  if (pointSamples.length === 0) return null;

  for (const [status, count] of statusCounts.entries()) {
    const state = mapSochiotStatus(status);
    if (state === AlarmState.NORMAL) normalCount += count;
    else if (state === AlarmState.MAINTENANCE) maintenanceCount += count;
    else if (state === AlarmState.SENSOR_FAULT) sensorFaultCount += count;
    else alarmCount += count;

    if (state !== AlarmState.NORMAL && count > dominantStateCount) {
      dominantStateCount = count;
      dominantAlarmState = state;
    }
  }

  const metrics = evaluateTelemetryWindowSamples(pointSamples, {
    isCumulative: isCumulativeEnergyField(pair.fieldKey, pair.fieldDef),
    previousWindow: previousSnapshot,
    maxCeiling: parseFloat((env as any).MAX_PLAUSIBLE_15MIN_DELTA_KWH || '500'),
    glitchZeroThreshold: parseFloat((env as any).GLITCH_ZERO_THRESHOLD || '10'),
  });

  return {
    siteId: String(pair.siteId),
    internalDeviceId: String(pair.deviceId),
    externalDeviceId: pair.externalDeviceId ?? null,
    fieldKey: pair.fieldKey,
    settingId: pair.fieldDef.id,
    interval,
    windowStart,
    windowEnd,
    avgValue: metrics.avgValue,
    minValue: metrics.minValue,
    maxValue: metrics.maxValue,
    firstValue: metrics.firstValue,
    lastValue: metrics.lastValue,
    delta: metrics.delta,
    sumValue: metrics.sumValue,
    readingCount: metrics.readingCount,
    alarmState: dominantAlarmState,
    alarmCount,
    normalCount,
    maintenanceCount,
    sensorFaultCount,
    dataQuality: metrics.dataQuality,
    freshnessState: metrics.freshnessState,
    latestVerifiedGoodValue: metrics.latestVerifiedGoodValue,
    latestVerifiedGoodAt: metrics.latestVerifiedGoodAt,
    anomalyFlags: metrics.anomalyFlags,
  };
}

export class EventEngineRollupService {
  constructor(private readonly snapshotRepository = new TelemetrySnapshotRepository()) {}

  async readWindow(params: { tenantId?: string; siteId: number; eventDeviceId: string; moduleId: number; windowStart: Date; windowEnd: Date }): Promise<EventEngineSample[]> {
    const { tenantId, siteId, eventDeviceId, moduleId, windowStart, windowEnd } = params;
    const items: EventEngineSample[] = [];
    let cursor: string | undefined;
    const to = new Date(windowEnd.getTime() - 1).toISOString();
    for (let page = 0; page < 1000; page++) {
      const result = await eventEngineClient.getHistory({ tenantId, siteId }, siteId, eventDeviceId, {
        from: windowStart.toISOString(), to, cursor, limit: 100,
      });
      items.push(...(result.items ?? []).filter((sample) => sample.moduleId === moduleId));
      if (!result.nextCursor) return items;
      if (cursor === result.nextCursor) throw new Error('Event Engine history cursor did not advance');
      cursor = result.nextCursor;
    }
    throw new Error('Event Engine window exceeded history page budget');
  }

  async syncDeviceFromEventEngine(params: {
    siteId: number;
    deviceId: number;
    eventDeviceId: string;
    moduleId: number;
    tenantId?: string;
    pairs: EventRollupPair[];
    now?: Date;
    intervals?: readonly SnapshotInterval[];
    maxPages?: number;
  }): Promise<{ eventsProcessed: number; bucketsRecalculated: number }> {
    const { siteId, deviceId, tenantId, pairs } = params;
    if (pairs.length === 0) return { eventsProcessed: 0, bucketsRecalculated: 0 };

    const nowMs = (params.now ?? new Date()).getTime();
    const intervals = params.intervals ?? [
      SnapshotInterval.MIN_15,
      SnapshotInterval.HOURLY,
      SnapshotInterval.DAILY,
      SnapshotInterval.MONTHLY,
    ];
    const maxPages = params.maxPages ?? 20;

    const existingWatermark = await this.snapshotRepository.getDeviceWatermark(siteId, deviceId);
    const saved = existingWatermark?.cursor ?? '';
    let afterSeq = /^feed:[0-9]+$/.test(saved) ? Number(saved.slice(5)) : 0;
    const fetchedEvents: Array<{ eventId: string; eventAt: string; receivedAt: string; firstMode: string }> = [];
    for (let page = 0; page < maxPages; page++) {
      const { items, nextSeq } = await eventEngineClient.getFeed({ tenantId }, siteId, params.eventDeviceId, afterSeq);
      if (!items.length) break;
      if (!Number.isSafeInteger(nextSeq) || nextSeq !== items.at(-1)?.seq || nextSeq! <= afterSeq ||
          items.some((item, index) => !Number.isSafeInteger(item.seq) || item.seq <= (items[index - 1]?.seq ?? afterSeq))) {
        throw new Error('Invalid Event Engine feed sequence');
      }
      fetchedEvents.push(...items.filter((item) => item.moduleId === params.moduleId && item.deviceId === params.eventDeviceId));
      afterSeq = nextSeq!;
      if (items.length < 100) break;
    }

    if (afterSeq === (saved.startsWith('feed:') ? Number(saved.slice(5)) : 0)) {
      return { eventsProcessed: 0, bucketsRecalculated: 0 };
    }

    const hasCumulative = pairs.some((p) => isCumulativeEnergyField(p.fieldKey, p.fieldDef));
    const bucketMap = new Map<string, { interval: SnapshotInterval; start: number; end: number }>();

    let maxArrivalAt: Date | null = existingWatermark?.lastArrivalAt ?? null;
    let maxEventAt: Date | null = existingWatermark?.lastEventAt ?? null;
    let lastEventId: string | null = existingWatermark?.lastEventId ?? null;
    let lastMode: string | null = existingWatermark?.lastMode ?? null;

    for (const ev of fetchedEvents) {
      const eventAtMs = new Date(ev.eventAt).getTime();
      if (!Number.isFinite(eventAtMs)) throw new Error('Invalid Event Engine feed event time');
      const arrivalAtDate = new Date(ev.receivedAt);

      if (!maxArrivalAt || arrivalAtDate.getTime() > maxArrivalAt.getTime()) {
        maxArrivalAt = arrivalAtDate;
      }
      if (
        !maxEventAt ||
        eventAtMs > maxEventAt.getTime() ||
        (eventAtMs === maxEventAt.getTime() && ev.eventId > (lastEventId ?? ''))
      ) {
        maxEventAt = new Date(eventAtMs);
        lastEventId = ev.eventId;
        lastMode = ev.firstMode;
      }

      const eventSync = mapFirstModeToEventSync(ev.firstMode);
      for (const interval of intervals) {
        const bounds = getIstBucketBounds(interval, eventAtMs);
        if (bounds.end > nowMs) continue;
        // Include completed windows and replay/late arrivals
        if (eventSync === 1 || arrivalAtDate.getTime() >= bounds.start) {
          bucketMap.set(`${interval}:${bounds.start}`, { interval, ...bounds });
          if (hasCumulative) {
            const subsequentStarts = await this.snapshotRepository.listSubsequentBucketStarts(
              deviceId,
              interval,
              new Date(bounds.start),
              siteId
            );
            for (const nextStart of subsequentStarts) {
              const nextBounds = getIstBucketBounds(interval, nextStart.getTime());
              if (nextBounds.end <= nowMs) {
                bucketMap.set(`${interval}:${nextBounds.start}`, { interval, ...nextBounds });
              }
            }
          }
        }
      }
    }

    // Sort buckets chronologically per interval so previousWindow cascades downstream
    const orderedBuckets = [...bucketMap.values()].sort((a, b) => a.start - b.start);
    let bucketsRecalculated = 0;

    for (const bucket of orderedBuckets) {
      const windowStart = new Date(bucket.start);
      const windowEnd = new Date(bucket.end);
      const token = randomUUID();

      const windowEvents = await this.readWindow({ tenantId, siteId, eventDeviceId: params.eventDeviceId, moduleId: params.moduleId, windowStart, windowEnd });

      await this.snapshotRepository.claimBuckets([String(deviceId)], bucket.interval, windowStart, token);
      try {
        const prevStart = new Date(getIstBucketBounds(bucket.interval, bucket.start - 1).start);
        const previousSnapshots = await this.snapshotRepository.findPreviousSnapshots(
          [String(deviceId)],
          bucket.interval,
          prevStart
        );
        const prevByKey = new Map(previousSnapshots.filter((s) => s.siteId === String(siteId)).map((s) => [s.fieldKey, s]));

        const staged = pairs.flatMap((pair) => {
          const snap = stageEventEngineSnapshot(
            pair,
            bucket.interval,
            windowStart,
            windowEnd,
            windowEvents,
            prevByKey.get(pair.fieldKey)
          );
          return snap ? [snap] : [];
        });

        const result = await this.snapshotRepository.publishBucket(
          { deviceId: String(deviceId), interval: bucket.interval, windowStart },
          token,
          pairs.map((p) => p.fieldKey),
          staged
        );
        if (result === 'superseded' || result === 'incomplete') {
          throw new Error(`Bucket publication returned '${result}' for ${bucket.interval} ${windowStart.toISOString()}`);
        }
        bucketsRecalculated++;
      } finally {
        await this.snapshotRepository.releaseClaims(token).catch(() => {});
      }
    }

    await this.snapshotRepository.upsertDeviceWatermark({
      siteId,
      deviceId,
      lastArrivalAt: maxArrivalAt,
      lastEventAt: maxEventAt,
      lastEventId,
      cursor: 'feed:' + afterSeq,
      lastMode,
    });

    logger.info('Synced device telemetry from Event Engine', {
      siteId,
      deviceId,
      eventsProcessed: fetchedEvents.length,
      bucketsRecalculated,
    });

    return { eventsProcessed: fetchedEvents.length, bucketsRecalculated };
  }
}

export const eventEngineRollupService = new EventEngineRollupService();
