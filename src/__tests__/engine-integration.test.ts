import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import axios from 'axios';
import { DeviceSetting, SnapshotInterval, UserRole, UserStatus } from '../generated/prisma/client';
import { createApp } from '../app';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import { JwtService } from '../modules/identity/application/jwt.service';
import { userRepository, UserRepository } from '../modules/user/user.repository';
import { permissionResolver } from '../modules/rbac/permission-resolver';
import { accessScopeResolver } from '../modules/rbac/access-scope-resolver';
import { userLocationMappingRepository } from '../modules/location/user-location-mapping.repository';
import {
  evaluateTelemetryWindowSamples,
  type TelemetryPointSample,
} from '../common/utils/energyAggregation';
import {
  EventEngineRollupService,
  mapFirstModeToEventSync,
} from '../scheduler/event-engine-rollup.service';
import { TelemetrySnapshotRepository, type StagedSnapshot } from '../repositories/telemetry-snapshot.repository';

async function invokeApp(
  app: ReturnType<typeof createApp>,
  method: string,
  url: string,
  headers: Record<string, string> = {},
  body?: Record<string, unknown>
): Promise<{ statusCode: number; body: any }> {
  return new Promise((resolve, reject) => {
    const reqHeaders: Record<string, string> = { host: 'localhost', ...headers };
    if (body !== undefined) {
      reqHeaders['content-type'] = 'application/json';
    }
    const req = Object.assign(new EventEmitter(), {
      method,
      url,
      originalUrl: url,
      headers: reqHeaders,
      body: body ?? {},
      socket: { remoteAddress: '127.0.0.1' },
      readableEnded: true,
    });
    const resHeaders: Record<string, string> = {};
    const res = Object.assign(new EventEmitter(), {
      statusCode: 200,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      setHeader(name: string, value: string) {
        resHeaders[name.toLowerCase()] = String(value);
        return this;
      },
      getHeader(name: string) {
        return resHeaders[name.toLowerCase()];
      },
      removeHeader(name: string) {
        delete resHeaders[name.toLowerCase()];
      },
      json(payload: unknown) {
        resolve({ statusCode: this.statusCode, body: payload });
        return this;
      },
      send(payload: unknown) {
        resolve({ statusCode: this.statusCode, body: payload });
        return this;
      },
    });
    app(req as any, res as any, (err?: unknown) => {
      if (err) reject(err);
    });
  });
}

async function run() {
  // =========================================================================
  // 1. Telemetry Quality, Freshness, TimeQuality, Exclude & Counter Rules
  // =========================================================================

  // Absent / error quality points NEVER invent 0
  const errorOnly = evaluateTelemetryWindowSamples(
    [
      { eventId: 'e1', eventAt: '2026-12-07T01:00:00.000Z', quality: 'timeout', normalizedValue: null },
      { eventId: 'e2', eventAt: '2026-12-07T01:05:00.000Z', quality: 'crc_error', normalizedValue: null },
      { eventId: 'e3', eventAt: '2026-12-07T01:10:00.000Z', quality: 'exception', normalizedValue: null },
    ],
    { isCumulative: true }
  );
  assert.equal(errorOnly.readingCount, 0);
  assert.equal(errorOnly.delta, null);
  assert.equal(errorOnly.avgValue, null);
  assert.equal(errorOnly.dataQuality, 'degraded');
  assert.equal(errorOnly.badQualityCount, 3);
  assert(errorOnly.anomalyFlags.includes('QUALITY_TIMEOUT'));
  assert(errorOnly.anomalyFlags.includes('QUALITY_CRC_ERROR'));
  assert(errorOnly.anomalyFlags.includes('QUALITY_EXCEPTION'));

  const absentWindow = evaluateTelemetryWindowSamples([], { isCumulative: true });
  assert.equal(absentWindow.readingCount, 0);
  assert.equal(absentWindow.delta, null);
  assert.equal(absentWindow.dataQuality, 'absent');

  // excludeFromHistoricalTotals: true excluded from cumulative totals
  const excludedSamples: TelemetryPointSample[] = [
    {
      eventId: 'e10',
      eventAt: '2026-12-07T02:00:00.000Z',
      firstMode: 'replay',
      timeQuality: 'estimated',
      excludeFromHistoricalTotals: true,
      quality: 'good',
      normalizedValue: 9999,
    },
    {
      eventId: 'e11',
      eventAt: '2026-12-07T02:05:00.000Z',
      firstMode: 'live',
      timeQuality: 'verified',
      excludeFromHistoricalTotals: false,
      quality: 'good',
      normalizedValue: 120,
    },
  ];
  const excludedRes = evaluateTelemetryWindowSamples(excludedSamples, {
    isCumulative: true,
    previousWindow: {
      lastValue: 100,
      maxValue: 100,
      latestVerifiedGoodValue: 100,
      latestVerifiedGoodAt: new Date('2026-12-07T01:55:00.000Z'),
    },
  });
  assert.equal(excludedRes.excludedCount, 1);
  assert.equal(excludedRes.delta, 20); // Only 120 - 100, NOT 9999
  assert.equal(excludedRes.freshnessState, 'replay');
  assert.equal(excludedRes.latestVerifiedGoodValue, 120);
  assert.equal(excludedRes.latestVerifiedGoodAt?.toISOString(), '2026-12-07T02:05:00.000Z');
  assert(excludedRes.anomalyFlags.includes('EXCLUDED_HISTORICAL_TOTALS'));

  // timeQuality: 'estimated' NEVER overwrites latestVerifiedGood
  const estimatedRes = evaluateTelemetryWindowSamples(
    [
      {
        eventId: 'e20',
        eventAt: '2026-12-07T03:10:00.000Z',
        firstMode: 'replay',
        timeQuality: 'estimated',
        excludeFromHistoricalTotals: false,
        quality: 'good',
        normalizedValue: 150,
      },
    ],
    {
      isCumulative: false,
      previousWindow: {
        lastValue: 120,
        maxValue: 120,
        latestVerifiedGoodValue: 120,
        latestVerifiedGoodAt: new Date('2026-12-07T02:05:00.000Z'),
      },
    }
  );
  assert.equal(estimatedRes.latestVerifiedGoodValue, 120);
  assert.equal(estimatedRes.latestVerifiedGoodAt?.toISOString(), '2026-12-07T02:05:00.000Z');

  // Unflagged negative cumulative kWh delta -> delta = null + counter_anomaly (never negative!)
  const negativeDeltaRes = evaluateTelemetryWindowSamples(
    [
      { eventId: 'e30', eventAt: '2026-12-07T04:05:00.000Z', quality: 'good', normalizedValue: 15 },
    ],
    {
      isCumulative: true,
      previousWindow: { lastValue: 500, maxValue: 500 },
    }
  );
  assert.equal(negativeDeltaRes.delta, null);
  assert.equal(negativeDeltaRes.dataQuality, 'counter_anomaly');
  assert(negativeDeltaRes.anomalyFlags.includes('NEGATIVE_COUNTER_DELTA'));

  // Explicit rollover with meterMax succeeds cleanly
  const rolloverRes = evaluateTelemetryWindowSamples(
    [
      {
        eventId: 'e31',
        eventAt: '2026-12-07T04:10:00.000Z',
        quality: 'good',
        normalizedValue: 15,
        resetFlag: 'rollover',
        meterMax: 1000,
      },
    ],
    {
      isCumulative: true,
      previousWindow: { lastValue: 990, maxValue: 990 },
    }
  );
  assert.equal(rolloverRes.delta, 25);
  assert(rolloverRes.anomalyFlags.includes('METER_ROLLOVER'));

  assert.equal(mapFirstModeToEventSync('live'), 0);
  assert.equal(mapFirstModeToEventSync('replay'), 1);

  // =========================================================================
  // 2. Event Engine Rollup Durable Watermark & Late Replay Recalculation
  // =========================================================================
  const origEventBase = (env as any).EVENT_ENGINE_BASE_URL;
  const origConfigBase = (env as any).CONFIG_ENGINE_BASE_URL;
  const origAxiosReq = axios.request;

  (env as any).EVENT_ENGINE_BASE_URL = 'http://event-engine.local';
  (env as any).CONFIG_ENGINE_BASE_URL = 'http://config-engine.local';

  // In-memory store simulating TelemetrySnapshot + TelemetryDeviceWatermark
  const watermarks = new Map<string, any>();
  const snapshots = new Map<string, StagedSnapshot>();

  const mockRepo = {
    getDeviceWatermark: async (siteId: number, deviceId: number) =>
      watermarks.get(`${siteId}:${deviceId}`) ?? null,
    upsertDeviceWatermark: async (p: any) => {
      const key = `${p.siteId}:${p.deviceId}`;
      const row = { ...(watermarks.get(key) ?? {}), ...p, updatedAt: new Date() };
      watermarks.set(key, row);
      return row;
    },
    listSubsequentBucketStarts: async (deviceId: number, interval: SnapshotInterval, after: Date) => {
      const out = new Set<number>();
      for (const s of snapshots.values()) {
        if (s.internalDeviceId === String(deviceId) && s.interval === interval && new Date(s.windowStart).getTime() > after.getTime()) {
          out.add(new Date(s.windowStart).getTime());
        }
      }
      return [...out].sort((a, b) => a - b).map((ms) => new Date(ms));
    },
    claimBuckets: async () => {},
    releaseClaims: async () => {},
    findPreviousSnapshots: async (deviceIds: string[], interval: SnapshotInterval, windowStart: Date) => {
      const out: any[] = [];
      for (const s of snapshots.values()) {
        if (
          deviceIds.includes(s.internalDeviceId) &&
          s.interval === interval &&
          new Date(s.windowStart).getTime() === windowStart.getTime()
        ) {
          out.push(s);
        }
      }
      return out;
    },
    publishBucket: async (_key: any, _token: string, _fields: string[], staged: StagedSnapshot[]) => {
      for (const s of staged) {
        const k = `${s.internalDeviceId}:${s.fieldKey}:${s.interval}:${new Date(s.windowStart).toISOString()}`;
        snapshots.set(k, s);
      }
      return 'published' as const;
    },
  } as unknown as TelemetrySnapshotRepository;

  // Seed bucket1 baseline (prev 00:00..00:15 IST = 100) and bucket2 (00:15..00:30 IST = 120 -> delta 20)
  // Note: IST midnight 2026-12-07T00:00:00+05:30 = 2026-12-06T18:30:00.000Z
  const b0Start = new Date('2026-12-06T18:30:00.000Z');
  const b0End = new Date('2026-12-06T18:45:00.000Z');
  const b1Start = new Date('2026-12-06T18:45:00.000Z');
  const b2Start = new Date('2026-12-06T19:00:00.000Z');
  const b2End = new Date('2026-12-06T19:15:00.000Z');

  snapshots.set(`50:KWH:MIN_15:${b0Start.toISOString()}`, {
    siteId: '10',
    internalDeviceId: '50',
    fieldKey: 'KWH',
    interval: SnapshotInterval.MIN_15,
    windowStart: b0Start,
    windowEnd: b0End,
    lastValue: 100,
    maxValue: 100,
    delta: 0,
    sumValue: 0,
    readingCount: 1,
  });
  snapshots.set(`50:KWH:MIN_15:${b2Start.toISOString()}`, {
    siteId: '10',
    internalDeviceId: '50',
    fieldKey: 'KWH',
    interval: SnapshotInterval.MIN_15,
    windowStart: b2Start,
    windowEnd: b2End,
    lastValue: 150,
    maxValue: 150,
    delta: 50,
    sumValue: 50,
    readingCount: 1,
  });

  const kwhSetting = {
    id: 99,
    deviceId: 50,
    sochiotFieldName: 'KWH',
    displayName: 'Active Energy',
    unit: 'kWh',
    isCumulative: true,
    isActive: true,
    graphable: true,
    isTelemetry: true,
    isCommand: false,
    moduleId: 1,
  } as unknown as DeviceSetting;

  const capturedAxiosCalls: Array<{ method: string; url: string; headers: any; params: any; data: any }> = [];
  const eventDeviceId = '3b874f50-55a3-40b7-8d6e-eef9e767b535';
  (axios as any).request = async (cfg: any) => {
    capturedAxiosCalls.push({
      method: cfg.method,
      url: cfg.url,
      headers: cfg.headers,
      params: cfg.params,
      data: cfg.data,
    });

    if (cfg.url.endsWith('/api/events/v1/sites/10/feed')) {
      const item = { seq: 2, moduleId: 1, deviceId: eventDeviceId, eventId: 'ev-b1', eventAt: '2026-12-06T18:50:00.000Z', receivedAt: '2026-12-06T19:20:00.000Z', firstMode: 'replay' };
      return { data: { requestId: 'feed', data: cfg.params.afterSeq < 2 ? { items: [item], nextSeq: 2 } : { items: [], nextSeq: null } } };
    }
    if (cfg.url.includes('/api/events/v1/sites/10/devices/' + eventDeviceId + '/history')) {
      const from = cfg.params?.from;
      if (from === b1Start.toISOString()) {
        return {
          data: {
            success: true,
            data: {
              items: [
                {
                  eventId: 'ev-b1',
                  moduleId: 1,
                  eventAt: '2026-12-06T18:50:00.000Z',
                  arrivalAt: '2026-12-06T19:20:00.000Z',
                  firstMode: 'replay',
                  timeQuality: 'verified',
                  quality: 'good',
                  points: { KWH: { normalizedValue: 120, quality: 'good' } },
                },
              ],
              hasMore: false,
            },
          },
        };
      }
      if (from === b2Start.toISOString()) {
        return {
          data: {
            success: true,
            data: {
              items: [
                {
                  eventId: 'ev-b2',
                  moduleId: 1,
                  eventAt: '2026-12-06T19:05:00.000Z',
                  arrivalAt: '2026-12-06T19:06:00.000Z',
                  firstMode: 'live',
                  timeQuality: 'verified',
                  quality: 'good',
                  points: { KWH: { normalizedValue: 150, quality: 'good' } },
                },
              ],
              hasMore: false,
            },
          },
        };
      }
      return {
        data: {
          success: true,
          data: {
            items: [
              {
                eventId: 'ev-b1',
                  moduleId: 1,
                  eventAt: '2026-12-06T18:50:00.000Z',
                arrivalAt: '2026-12-06T19:20:00.000Z',
                firstMode: 'replay',
                timeQuality: 'verified',
                quality: 'good',
                points: { KWH: { normalizedValue: 120, quality: 'good' } },
              },
            ],
            nextCursor: 'cursor-10-50-v2',
            hasMore: false,
          },
        },
      };
    }

    return {
      data: {
        success: true,
        data: { ok: true, upstreamUrl: cfg.url, forwardedTenant: cfg.headers?.['X-Tenant-Id'] },
      },
    };
  };

  const rollupService = new EventEngineRollupService(mockRepo);
  const syncRes = await rollupService.syncDeviceFromEventEngine({
    siteId: 10,
    deviceId: 50,
    tenantId: 'tenant-a',
    eventDeviceId,
    moduleId: 1,
    pairs: [{ deviceId: 50, siteId: 10, tenantId: 'tenant-a', fieldKey: 'KWH', fieldDef: kwhSetting }],
    now: new Date('2026-12-06T19:25:00.000Z'),
    intervals: [SnapshotInterval.MIN_15],
  });
  assert.equal(syncRes.eventsProcessed, 1);
  assert.equal(syncRes.bucketsRecalculated, 2);
  // Bucket 1 delta = 120 - 100 = 20; Bucket 2 downstream cumulative delta recalculated from 50 -> 30 (150 - 120)!
  assert.equal(snapshots.get(`50:KWH:MIN_15:${b1Start.toISOString()}`)?.delta, 20);
  assert.equal(snapshots.get(`50:KWH:MIN_15:${b2Start.toISOString()}`)?.delta, 30);
  const wm = await mockRepo.getDeviceWatermark(10, 50);
  assert.equal(wm?.cursor, 'feed:2');
  assert.equal(wm?.lastEventId, 'ev-b1');
  assert.equal(wm?.lastMode, 'replay');
  const restarted = await new EventEngineRollupService(mockRepo).syncDeviceFromEventEngine({
    siteId: 10, deviceId: 50, eventDeviceId, moduleId: 1, tenantId: 'tenant-a',
    pairs: [{ deviceId: 50, siteId: 10, fieldKey: 'KWH', fieldDef: kwhSetting }],
    now: new Date('2026-12-06T19:25:00.000Z'), intervals: [SnapshotInterval.MIN_15],
  });
  assert.deepEqual(restarted, { eventsProcessed: 0, bucketsRecalculated: 0 });

  // =========================================================================
  // 3. Config & Event Engine BFF Proxy Routes (JWT & Scope Forwarding)
  // =========================================================================
  const jwtService = new JwtService();
  const app = createApp();
  const origIsRevoked = JwtService.prototype.isTokenRevoked;
  JwtService.prototype.isTokenRevoked = async () => false;

  const redisCache = new Map<string, string>();
  Object.assign(redis, {
    get: async (k: string) => redisCache.get(k) ?? null,
    set: async (k: string, v: string) => { redisCache.set(k, v); return 'OK'; },
    del: async (k: string) => { redisCache.delete(k); return 1; },
    mget: async (...keys: string[]) => keys.map((k) => redisCache.get(k) ?? null),
  });

  const adminUser = {
    id: 'bff-admin',
    name: 'BFF Admin',
    email: 'bff-admin@tenant-a.local',
    role: UserRole.ADMIN,
    status: UserStatus.ACTIVE,
    deletedAt: null,
    tenantId: 'tenant-a',
    companyId: 'comp-1',
    locationRestricted: false,
  };
  const viewerUser = {
    id: 'bff-viewer',
    name: 'BFF Viewer',
    email: 'bff-viewer@tenant-a.local',
    role: UserRole.VIEWER,
    status: UserStatus.ACTIVE,
    deletedAt: null,
    tenantId: 'tenant-a',
    companyId: 'comp-1',
    locationRestricted: true,
  };

  Object.assign(UserRepository.prototype, {
    findById: async (id: string) => (id === 'bff-admin' ? adminUser : id === 'bff-viewer' ? viewerUser : null),
  });
  Object.assign(userRepository, {
    findById: async (id: string) => (id === 'bff-admin' ? adminUser : id === 'bff-viewer' ? viewerUser : null),
  });
  permissionResolver.resolve = async (id: string) =>
    id === 'bff-admin'
      ? ['site:read', 'device:read', 'device:write', 'template:read', 'tag:read', 'site:manage']
      : ['site:read', 'device:read', 'template:read', 'tag:read'];
  (accessScopeResolver as any).executeResolve = async (id: string) =>
    id === 'bff-viewer'
      ? { all: false, operationalSiteIds: [10], navSiteIds: [10], assetIds: null, deviceIds: null }
      : { all: false, operationalSiteIds: null, navSiteIds: [10], assetIds: null, deviceIds: null };
  Object.assign(userLocationMappingRepository, {
    getActiveSite: async (siteId: number, tenantId?: string) =>
      siteId === 10 && (!tenantId || tenantId === 'tenant-a')
        ? { id: 10, name: 'Site 10', tenantId: 'tenant-a', zoneId: null, areaId: null }
        : null,
    getDeviceContext: async (deviceId: number, tenantId?: string) =>
      deviceId === 50 && (!tenantId || tenantId === 'tenant-a')
        ? { id: 50, siteId: 10, assetId: null, areaId: null, tenantId: 'tenant-a' }
        : null,
  });

  const adminToken = jwtService.generateAccessToken({ sub: 'bff-admin', email: adminUser.email, roles: ['ADMIN'], permissions: [] });
  const viewerToken = jwtService.generateAccessToken({ sub: 'bff-viewer', email: viewerUser.email, roles: ['VIEWER'], permissions: [] });

  capturedAxiosCalls.length = 0;

  // Catalog + Commissioning + Placement + Release BFF calls with admin Bearer token
  const bffChecks: Array<[string, string, number, Record<string, unknown>?]> = [
    ['GET', '/api/v1/config-engine/catalog/hardware-models', 200],
    ['GET', '/api/v1/config-engine/catalog/device-templates', 200],
    ['GET', '/api/v1/config-engine/catalog/tags', 200],
    ['POST', '/api/v1/config-engine/sites/10/gateways/claims', 201, { serial: 'GW-100' }],
    ['GET', '/api/v1/config-engine/sites/10/gateways/gw-1', 200],
    ['POST', '/api/v1/config-engine/sites/10/gateways/gw-1/approve', 200],
    ['PUT', '/api/v1/config-engine/sites/10/gateways/gw-1/buses', 200, { portName: '/dev/ttyS1', baudRate: 9600 }],
    ['PUT', '/api/v1/config-engine/sites/10/gateways/gw-1/modbus-devices', 200, { slaveId: 1 }],
    ['PUT', '/api/v1/sites/10/devices/50/placement', 200, { assetId: 'ast-10-1' }],
    ['GET', '/api/v1/sites/10/devices/50/placement', 200],
    ['POST', '/api/v1/config-engine/sites/10/gateways/gw-1/releases/preview', 200],
    ['POST', '/api/v1/config-engine/sites/10/gateways/gw-1/releases/publish', 200],
    ['POST', '/api/v1/config-engine/sites/10/releases/rel-1/resend', 200],
    ['POST', '/api/v1/config-engine/sites/10/releases/rel-1/rollback', 200],
    ['GET', '/api/v1/config-engine/sites/10/releases/rel-1/status', 200],
    ['GET', '/api/v1/event-engine/sites/10/devices/50/latest', 200],
    ['GET', '/api/v1/event-engine/sites/10/devices/50/history?limit=10', 200],
  ];

  for (const [method, url, expectedStatus, body] of bffChecks) {
    const res = await invokeApp(app, method, url, { authorization: `Bearer ${adminToken}` }, body);
    assert.equal(res.statusCode, expectedStatus, `${method} ${url} expected ${expectedStatus}, got ${res.statusCode}`);
  }
  assert.equal(capturedAxiosCalls.length, bffChecks.length);
  assert.equal(capturedAxiosCalls[0].headers.Authorization, `Bearer ${adminToken}`);
  assert.equal(capturedAxiosCalls[0].headers['X-Tenant-Id'], 'tenant-a');
  assert.equal(
    capturedAxiosCalls.find((c) => c.url.endsWith('/placement') && c.method === 'PUT')?.url,
    'http://config-engine.local/api/config/v1/sites/10/devices/50/placement'
  );
  assert.equal(
    capturedAxiosCalls.find((c) => c.url.endsWith('/latest'))?.url,
    'http://event-engine.local/api/events/v1/sites/10/devices/50/latest'
  );

  // Viewer blocked from privileged placement write / release publish & foreign site 20 -> 403
  assert.equal(
    (await invokeApp(app, 'PUT', '/api/v1/sites/10/devices/50/placement', { authorization: `Bearer ${viewerToken}` }, { assetId: 'ast-1' })).statusCode,
    403
  );
  assert.equal(
    (await invokeApp(app, 'POST', '/api/v1/config-engine/sites/10/gateways/gw-1/releases/publish', { authorization: `Bearer ${viewerToken}` })).statusCode,
    403
  );
  assert.equal(
    (await invokeApp(app, 'GET', '/api/v1/config-engine/sites/20/gateways', { authorization: `Bearer ${adminToken}` })).statusCode,
    403
  );

  axios.request = origAxiosReq;
  JwtService.prototype.isTokenRevoked = origIsRevoked;
  (env as any).EVENT_ENGINE_BASE_URL = origEventBase;
  (env as any).CONFIG_ENGINE_BASE_URL = origConfigBase;
  void prisma;

  console.log('Config & Event Engine BFF proxy, watermark, replay recalculation & counter rule checks passed');
}

run().then(() => process.exit(0), (err) => {
  console.error(err);
  process.exit(1);
});
