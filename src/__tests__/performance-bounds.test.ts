import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { ReportScope, ReportType, SnapshotInterval } from '../generated/prisma/client';
import { mapWithConcurrency } from '../common/utils/concurrency';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import { DeviceEventModel } from '../mongo/models/deviceEvent.model';
import { DeviceService } from '../modules/device/device.service';
import { DeviceController } from '../modules/device/device.controller';
import { DeviceRepository } from '../modules/device/device.repository';
import { SiteService } from '../modules/site/site.service';
import { accessScopeResolver } from '../modules/rbac/access-scope-resolver';
import { DgService } from '../modules/dg/dg.service';
import { ReportService } from '../modules/report/report.service';
import { TelemetrySnapshotRepository } from '../repositories/telemetry-snapshot.repository';
import { runTelemetryRollup } from '../scheduler/telemetryRollup';

async function testPerf01LatestAndRecent() {
  // 1. Bounded concurrency helper preserves order and caps in-flight work
  let inFlight = 0;
  let maxInFlight = 0;
  const output = await mapWithConcurrency([10, 20, 30, 40, 50, 60, 70, 80], 3, async (v) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await delay(5);
    inFlight--;
    return v * 2;
  });
  assert.deepEqual(output, [20, 40, 60, 80, 100, 120, 140, 160]);
  assert(maxInFlight <= 3, `Expected maxInFlight <= 3, got ${maxInFlight}`);

  // 2. Batch latest controller bounds concurrency to <= 4 and deduplicates IDs
  const origGetLatest = DeviceService.prototype.getLatestDeviceEvents;
  let batchInFlight = 0;
  let batchMaxInFlight = 0;
  const seenBatchIds: string[] = [];
  Object.assign(DeviceService.prototype, {
    getLatestDeviceEvents: async (id: string | number) => {
      seenBatchIds.push(String(id));
      batchInFlight++;
      batchMaxInFlight = Math.max(batchMaxInFlight, batchInFlight);
      await delay(5);
      batchInFlight--;
      if (id === 'bad-id') throw new Error('Device not found');
      return { deviceId: id };
    },
  });

  const batchIds = [
    ...Array.from({ length: 12 }, (_, i) => `dev-${i}`),
    'dev-0', // duplicate
    'bad-id',
  ];
  let responsePayload: any;
  try {
    await new Promise<void>((resolve, reject) => {
      DeviceController.getBatchLatestEventsDirect(
        { body: { deviceIds: batchIds }, user: { id: 'u1' } } as any,
        {
          status: () => ({ json: (p: any) => { responsePayload = p; resolve(); } }),
          json: (p: any) => { responsePayload = p; resolve(); },
        } as any,
        (err?: unknown) => (err ? reject(err) : resolve())
      );
    });
  } finally {
    DeviceService.prototype.getLatestDeviceEvents = origGetLatest;
  }
  assert(batchMaxInFlight <= 4, `Batch latest must cap concurrency at 4, got ${batchMaxInFlight}`);
  assert.equal(seenBatchIds.length, 13, 'Duplicate deviceIds should be fetched once');
  assert.equal(responsePayload.data.results.length, 13);
  assert.equal(responsePayload.data.errors.length, 1);

  // 3. Singleflight on cold cache + paginated & bounded getRecentEvents
  Object.assign(redis, {
    get: async () => null,
    set: async () => 'OK',
  });
  Object.assign(SiteService.prototype, { findById: async () => ({ id: 1, isActive: true }) });
  Object.assign(accessScopeResolver, { assertAccess: async () => {} });

  let mongoLatestCalls = 0;
  let skipPassed: number | undefined;
  let limitPassed: number | undefined;
  let countOptsPassed: any;

  Object.assign(DeviceRepository.prototype, {
    findDeviceForLatestEvents: async () => ({
      id: 42,
      siteId: 1,
      bmsDeviceId: 'dev-42',
      name: 'Meter 42',
      category: 'ENERGY_METER',
      templateName: 'T',
      buildingId: null,
      assetId: null,
      sochiotMeta: null,
      building: null,
      asset: null,
      settings: [{
        id: 1,
        moduleId: 99,
        sochiotFieldName: 'KWH',
        displayName: 'Energy',
        dataType: 'FLOAT',
        unit: 'kWh',
      }],
    }),
    findDevicesForRecentEvents: async () => [{ id: 42, settings: [{ moduleId: 99 }], sochiotMeta: null }],
  });

  Object.assign(DeviceEventModel, {
    aggregate: () => {
      mongoLatestCalls++;
      const cursor = {
        allowDiskUse: () => cursor,
        exec: async () => {
          await delay(15);
          return [{ module_id: 99, eventTimeMs: 1_700_000_000_000, KWH: 123 }];
        },
      };
      return cursor;
    },
    find: () => {
      const q: any = {
        sort: () => q,
        skip: (s: number) => { skipPassed = s; return q; },
        limit: (l: number) => { limitPassed = l; return q; },
        lean: () => q,
        exec: async () => [{ module_id: 99, _id: 'e1' }],
      };
      return q;
    },
    countDocuments: async (_filter: any, opts?: any) => {
      countOptsPassed = opts;
      throw new Error('Count timeout');
    },
  });

  const svc = new DeviceService();
  const [l1, l2] = await Promise.all([
    svc.getLatestDeviceEvents('dev-42', 1, { id: 'u1' } as any),
    svc.getLatestDeviceEvents('dev-42', 1, { id: 'u1' } as any),
  ]);
  assert.equal(mongoLatestCalls, 1, 'Concurrent cold-cache latest requests share one Mongo query');
  assert.equal(l1.fields[0].currentValue, 123);
  assert.equal(l2.fields[0].currentValue, 123);

  const recent = await svc.getRecentEvents(1, 2, 25);
  assert.equal(skipPassed, 25);
  assert.equal(limitPassed, 25);
  assert.equal(countOptsPassed?.limit, 10000);
  assert.equal(countOptsPassed?.maxTimeMS, 1500);
  assert.equal(recent.total, 26, 'Cold count timeout falls back to skip + data.length');
}

async function testPerf02PushdownsAndBoundedWork() {
  // 1. DG cross-site analytics pushes siteIds and grouping into PostgreSQL
  let groupByWhere: any;
  let groupByCalled = false;
  Object.assign(prisma.dgSession, {
    findMany: async () => assert.fail('Cross-site DG analytics must not fetch raw session rows'),
    groupBy: async ({ where }: { where: any }) => {
      groupByCalled = true;
      groupByWhere = where;
      return [{
        siteId: 10,
        _count: { _all: 2 },
        _sum: { runtimeMinutes: 90, fuelConsumedLitres: 30, generatedUnits: 120, totalCost: 2400 },
      }];
    },
  });
  Object.assign(prisma.site, {
    findMany: async () => [{ id: 10, name: 'Site Ten' }],
  });
  Object.assign(SiteService.prototype, {
    getAccessibleSites: async () => [],
  });

  const dg = new DgService();
  const emptyForUnassigned = await dg.getCrossSiteAnalytics(undefined, undefined, undefined, { id: 'u1', roles: ['VIEWER'], permissions: [] } as any);
  assert.equal(groupByCalled, false, 'Zero accessible sites short-circuits before querying dg_sessions');
  assert.equal(emptyForUnassigned.totalSessions, 0);

  Object.assign(SiteService.prototype, {
    getAccessibleSites: async () => [{ id: 10 }],
  });
  const analytics = await dg.getCrossSiteAnalytics(undefined, undefined, undefined, { id: 'u1', roles: ['MANAGER'], permissions: [] } as any);
  assert.deepEqual(groupByWhere.siteId, { in: [10] });
  assert.equal(analytics.totalSessions, 2);
  assert.equal(analytics.totalRuntimeHours, 1.5);
  assert.equal(analytics.bySite[0].siteName, 'Site Ten');

  // 2. Rollup batches devices (65 devices -> 2 batches) and projects only active fields
  const manyDevices = Array.from({ length: 65 }, (_, i) => ({
    id: i + 1,
    siteId: 1,
    site: { id: 1 },
    sochiotDeviceIds: [],
    settings: [{
      id: i + 1,
      moduleId: 1000 + i,
      sochiotFieldName: 'TEMP',
      isActive: true,
      graphable: true,
      isTelemetry: true,
      isCommand: false,
      isCumulative: false,
    }],
  }));
  Object.assign(prisma.device, {
    findMany: async () => manyDevices,
  });
  Object.assign(TelemetrySnapshotRepository.prototype, {
    claimBuckets: async () => {},
    findPreviousSnapshots: async () => [],
    releaseClaims: async () => {},
    publishBucket: async () => 'published',
  });
  let rollupAggregateCalls = 0;
  let lastProjection: Record<string, number> | undefined;
  Object.assign(DeviceEventModel, {
    aggregate: (pipeline: any[]) => {
      rollupAggregateCalls++;
      const projStage = pipeline.find(s => '$project' in s);
      lastProjection = projStage?.$project;
      const q = { read: () => q, allowDiskUse: () => q, exec: async () => [] };
      return q;
    },
  });

  const start = new Date('2026-12-01T00:00:00.000Z');
  const end = new Date('2026-12-01T00:15:00.000Z');
  const rollupResult = await runTelemetryRollup(SnapshotInterval.MIN_15, start, end);
  assert.equal(rollupResult.succeeded, 65);
  assert.equal(rollupAggregateCalls, 2, '65 devices should execute in 2 bounded 50-device batches');
  assert(lastProjection && lastProjection.TEMP === 1, 'Rollup projection includes active fieldKey');

  // 3. Report buildReportData filters snapshots by graphableFieldKeys
  let snapshotWhere: any;
  Object.assign(prisma.device, {
    findMany: async () => [{
      id: 1,
      name: 'D1',
      category: 'ENERGY_METER',
      profile: {
        fieldMappings: {
          KWH: { graphable: true, displayName: 'Energy', unit: 'kWh' },
          DEBUG_RAW: { graphable: false, displayName: 'Debug', unit: null },
        },
      },
      energyGroup: null,
    }],
  });
  Object.assign(prisma.telemetrySnapshot, {
    findMany: async ({ where }: { where: any }) => {
      snapshotWhere = where;
      return [];
    },
  });
  await (new ReportService() as any).buildReportData(
    { title: 'R', periodStart: start, periodEnd: end, scope: ReportScope.SITE, reportType: ReportType.DAILY },
    [1]
  );
  assert.deepEqual(snapshotWhere.fieldKey, { in: ['KWH'] });
}

async function run() {
  await testPerf01LatestAndRecent();
  await testPerf02PushdownsAndBoundedWork();
  console.log('PERF-01 and PERF-02 performance bounds and pushdown checks passed');
}

run().then(() => process.exit(0), (error) => {
  console.error(error);
  process.exit(1);
});
