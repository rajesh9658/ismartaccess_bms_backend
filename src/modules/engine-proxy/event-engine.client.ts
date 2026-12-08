import { env } from '../../config/env';
import { EngineCallerContext, requestEngine } from './engine-http.client';

export type EventTimeQuality = 'verified' | 'estimated' | string;
export type EventFirstMode = 'live' | 'replay';

export interface EventEnginePointValue {
  tagKey?: string;
  fieldKey?: string;
  normalizedValue: number | null;
  rawValue?: unknown;
  quality?: string;
  freshness?: string;
  unit?: string;
  resetFlag?: 'reset' | 'rollover' | 'hardware_swap' | null;
  counterReset?: boolean;
  meterMax?: number;
}

export interface EventEngineSample {
  eventId: string;
  moduleId?: number;
  siteId?: number;
  deviceId?: number;
  eventAt: string;
  arrivalAt?: string;
  firstMode?: EventFirstMode;
  timeQuality?: EventTimeQuality;
  excludeFromHistoricalTotals?: boolean;
  quality?: string;
  freshness?: string;
  status?: string;
  points?: Record<string, EventEnginePointValue> | EventEnginePointValue[];
}

export interface EventEngineLatestResponse {
  siteId: number;
  deviceId: number;
  latest?: EventEngineSample | null;
  latestVerifiedGood?: EventEngineSample | null;
  quality?: string;
  freshness?: string;
  [key: string]: unknown;
}

export interface EventEngineHistoryQuery {
  from?: string;
  to?: string;
  limit?: number;
  cursor?: string;
}

export interface EventEngineHistoryResponse {
  items?: EventEngineSample[];
  samples?: EventEngineSample[];
  nextCursor?: string | null;
  hasMore?: boolean;
}

export interface EventEngineFeedItem {
  seq: number;
  deviceId: string;
  moduleId: number;
  eventId: string;
  eventAt: string;
  receivedAt: string;
  firstMode: EventFirstMode;
}

type WirePoint = Omit<EventEnginePointValue, 'normalizedValue'> & { key?: string; normalizedValue: string | number | null };
type WireSample = Omit<EventEngineSample, 'points'> & { receivedAt?: string; points?: WirePoint[] | EventEngineSample['points'] };

function normalizeSample(sample: WireSample): EventEngineSample {
  return {
    ...sample,
    arrivalAt: sample.receivedAt ?? sample.arrivalAt,
    points: Array.isArray(sample.points) ? sample.points.map((point: WirePoint) => {
      const raw = point.normalizedValue;
      const numeric = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
      return { ...point, fieldKey: point.fieldKey ?? point.key, normalizedValue: typeof numeric === 'number' && Number.isFinite(numeric) ? numeric : null };
    }) : sample.points,
  };
}

export class EventEngineClient {
  private getBaseUrl(): string | undefined {
    return env.EVENT_ENGINE_BASE_URL;
  }

  private withServiceAuth(ctx?: EngineCallerContext): EngineCallerContext {
    return {
      ...ctx,
      serviceApiKey: ctx?.serviceApiKey ?? env.EVENT_ENGINE_API_KEY,
    };
  }

  private resolveDeviceId(ctx: EngineCallerContext, siteId: number, deviceId: number | string) {
    if (typeof deviceId === 'string') return deviceId;
    return env.EVENT_ENGINE_DEVICE_BINDINGS.find((binding) => binding.tenantId === ctx.tenantId &&
      binding.siteId === siteId && binding.deviceId === deviceId)?.eventDeviceId ?? deviceId;
  }

  getLatest(ctx: EngineCallerContext, siteId: number, deviceId: number) {
    const upstreamId = this.resolveDeviceId(ctx, siteId, deviceId);
    return requestEngine<EventEngineLatestResponse>({
      engineName: 'EVENT_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'GET',
      path: `/api/events/v1/sites/${siteId}/devices/${upstreamId}/latest`,
      ctx: this.withServiceAuth({ ...ctx, siteId }),
    });
  }

  getHistory(
    ctx: EngineCallerContext,
    siteId: number,
    deviceId: number | string,
    query?: EventEngineHistoryQuery
  ) {
    const upstreamId = this.resolveDeviceId(ctx, siteId, deviceId);
    return requestEngine<{ items?: WireSample[]; samples?: WireSample[]; nextCursor?: string | null; hasMore?: boolean }>({
      engineName: 'EVENT_ENGINE',
      baseUrl: this.getBaseUrl(),
      method: 'GET',
      path: `/api/events/v1/sites/${siteId}/devices/${upstreamId}/history`,
      query: query as Record<string, unknown>,
      ctx: this.withServiceAuth({ ...ctx, siteId }),
    }).then((response): EventEngineHistoryResponse => {
      if (typeof upstreamId === 'number') return response as EventEngineHistoryResponse;
      if (!Array.isArray(response.items)) throw new Error('Invalid Event Engine history response');
      return { items: response.items.map(normalizeSample), nextCursor: response.nextCursor, hasMore: Boolean(response.nextCursor) };
    });
  }

  getFeed(ctx: EngineCallerContext, siteId: number, deviceId: string, afterSeq: number) {
    return requestEngine<{ items: EventEngineFeedItem[]; nextSeq: number | null }>({
      engineName: 'EVENT_ENGINE', baseUrl: this.getBaseUrl(), method: 'GET',
      path: '/api/events/v1/sites/' + siteId + '/feed',
      query: { deviceId, afterSeq, limit: 100 }, ctx: this.withServiceAuth({ ...ctx, siteId }),
    });
  }
}

export const eventEngineClient = new EventEngineClient();
