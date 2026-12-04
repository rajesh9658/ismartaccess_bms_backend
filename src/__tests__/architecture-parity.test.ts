import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { ReportScope, ReportType, SnapshotInterval } from '../generated/prisma/client';
import { createApp, MOUNTED_ROUTERS } from '../app';
import { extractAllRoutes } from '../modules/rbac/matrix-generator';
import { prisma } from '../config/prisma';
import { DeviceEventModel } from '../mongo/models/deviceEvent.model';
import {
  SUPPORTED_ROLLUP_INTERVALS,
  getBucketBounds,
  getPreviousBucketStart,
  getTimeWindow,
  runTelemetryRollup,
  checkAndAutoResync,
} from '../scheduler/telemetryRollup';
import { TelemetryService } from '../modules/telemetry/telemetry.service';
import { SiteService } from '../modules/site/site.service';
import { EnergyMeterCalculator } from '../calculators/energy-meter.calculator';
import { ReportService } from '../modules/report/report.service';
import { TelemetrySnapshotRepository, type StagedSnapshot } from '../repositories/telemetry-snapshot.repository';

async function invokeMountedApp(app: ReturnType<typeof createApp>, method: string, url: string) {
  return new Promise<{ statusCode: number; body: Record<string, unknown> }>((resolve, reject) => {
    const req = Object.assign(new EventEmitter(), {
      method,
      url,
      originalUrl: url,
      headers: { host: 'localhost' },
      socket: { remoteAddress: '127.0.0.1' },
    });
    let statusCode = 200;
    const headers: Record<string, string> = {};
    const chunks: Buffer[] = [];
    const res = Object.assign(new EventEmitter(), {
      statusCode: 200,
      setHeader(name: string, value: string) {
        headers[name.toLowerCase()] = String(value);
        return this;
      },
      getHeader(name: string) {
        return headers[name.toLowerCase()];
      },
      removeHeader(name: string) {
        delete headers[name.toLowerCase()];
      },
      status(code: number) {
        statusCode = code;
        this.statusCode = code;
        return this;
      },
      json(payload: unknown) {
        resolve({ statusCode, body: payload as Record<string, unknown> });
        return this;
      },
      send(payload: unknown) {
        const text = Buffer.isBuffer(payload) ? payload.toString('utf8') : String(payload);
        try {
          resolve({ statusCode, body: JSON.parse(text) as Record<string, unknown> });
        } catch {
          resolve({ statusCode, body: { raw: text } });
        }
        return this;
      },
      write(chunk: Buffer | string) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        return true;
      },
      end(chunk?: Buffer | string) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        const raw = Buffer.concat(chunks).toString('utf8');
        try {
          resolve({ statusCode: this.statusCode ?? statusCode, body: raw ? JSON.parse(raw) : {} });
        } catch {
          resolve({ statusCode: this.statusCode ?? statusCode, body: { raw } });
        }
        return this;
      },
    });
    app(req as any, res as any, (err?: unknown) => {
      if (err) reject(err);
    });
  });
}

async function testMountedAppAndOpenApiParity() {
  const app = createApp();

  // Verify mounted routers include both /api/v1/invitations and /invitations
  assert(MOUNTED_ROUTERS.some(m => m.mount === '/api/v1/invitations'));
  assert(MOUNTED_ROUTERS.some(m => m.mount === '/invitations'));

  // Mounted protected routes resolve (401 without token, not 404 ROUTE_NOT_FOUND)
  const mountedChecks: Array<[string, string, number[]]> = [
    ['GET', '/health', [200]],
    ['GET', '/api/v1/health', [200]],
    ['GET', '/api/v1/sites/1/devices/1/telemetry/snapshots', [401]],
    ['GET', '/api/v1/sites/1/reports', [401]],
    ['GET', '/api/v1/reports/energy', [401]],
    ['POST', '/api/v1/sites/1/devices/1/commands', [401]],
    ['GET', '/api/v1/device-templates', [401]],
    ['GET', '/api/v1/invitations/nonexistent-token', [400, 404, 500]],
  ];

  for (const [method, url, allowedStatuses] of mountedChecks) {
    const res = await invokeMountedApp(app, method, url);
    assert(
      allowedStatuses.includes(res.statusCode),
      `Expected ${method} ${url} in ${JSON.stringify(allowedStatuses)}, got ${res.statusCode}`
    );
    assert.notEqual(res.body.code, 'ROUTE_NOT_FOUND', `${method} ${url} must be mounted`);
  }

  // Unmounted phantom paths return 404 ROUTE_NOT_FOUND
  const phantom = await invokeMountedApp(app, 'POST', '/api/v1/alarms/trigger');
  assert.equal(phantom.statusCode, 404);

  // Every OpenAPI path+method maps to a real mounted route
  const norm = (p: string) => p.replace(/:[^/]+/g, ':p').replace(/\{[^}]+\}/g, ':p');
  const mountedSet = new Set(extractAllRoutes().map(r => `${r.method} ${norm(r.path)}`));
  mountedSet.add('GET /api/v1/health');
  mountedSet.add('GET /api/v1/ready');

  const yaml = fs.readFileSync(path.resolve(__dirname, '../../docs/openapi.yaml'), 'utf8');
  const openApiRoutes: string[] = [];
  let currentPath: string | null = null;
  for (const line of yaml.split(/\r?\n/)) {
    const pm = line.match(/^  (\/[^:]+):$/);
    if (pm) {
      currentPath = norm(pm[1]);
      continue;
    }
    const mm = line.match(/^    (get|post|put|patch|delete):$/);
    if (mm && currentPath) {
      openApiRoutes.push(`${mm[1].toUpperCase()} /api/v1${currentPath}`);
    }
  }

  const unmountedInOpenApi = openApiRoutes.filter(route => !mountedSet.has(route));
  assert.deepEqual(unmountedInOpenApi, [], 'Every OpenAPI operation must map to a mounted Express route');
}

async function testSingleProjectionWriterAndTotalsParity() {
  assert.deepEqual(
    [...SUPPORTED_ROLLUP_INTERVALS],
    [SnapshotInterval.MIN_15, SnapshotInterval.HOURLY, SnapshotInterval.DAILY, SnapshotInterval.MONTHLY]
  );

  // IST calendar month boundaries (March 1 00:00 IST -> previous window is Feb 1..Mar 1 IST)
  const marchFirstIst = new Date('2026-02-28T18:45:00.000Z'); // 2026-03-01 00:15 IST
  const monthlyWindow = getTimeWindow(SnapshotInterval.MONTHLY, marchFirstIst);
  assert.equal(monthlyWindow.windowStart.toISOString(), '2026-01-31T18:30:00.000Z');
  assert.equal(monthlyWindow.windowEnd.toISOString(), '2026-02-28T18:30:00.000Z');
  assert.equal(
    getPreviousBucketStart(SnapshotInterval.MONTHLY, monthlyWindow.windowStart).toISOString(),
    '2025-12-31T18:30:00.000Z'
  );

  // Stub projection writer storage and Mongo events
  const publishedSnapshots: StagedSnapshot[] = [];
  const settings = [{
    id: 18,
    moduleId: 10,
    sochiotFieldName: 'KWH',
    displayName: 'Active Energy',
    unit: 'kWh',
    dataType: 'FLOAT',
    isCumulative: true,
    graphable: true,
    isTelemetry: true,
    isActive: true,
    isCommand: false,
  }];

  const eventsByRange = [
    { module_id: 10, eventTimeMs: new Date('2026-02-05T10:00:00.000Z').getTime(), KWH: 110, arrivalTimeMs: new Date('2026-02-05T10:00:05.000Z').getTime(), eventSync: 0 },
    { module_id: 10, eventTimeMs: new Date('2026-02-20T10:00:00.000Z').getTime(), KWH: 150, arrivalTimeMs: new Date('2026-02-20T10:00:05.000Z').getTime(), eventSync: 0 },
  ];

  Object.assign(prisma.device, {
    findMany: async () => [{ id: 7, siteId: 1, name: 'Main Meter', category: 'ENERGY_METER', site: { id: 1 }, settings, sochiotDeviceIds: [], profile: { fieldMappings: { KWH: { graphable: true, displayName: 'Active Energy', unit: 'kWh' } } }, energyGroup: { name: 'Incomer' } }],
    findFirst: async () => ({ id: 7, name: 'Main Meter', settings }),
  });
  Object.assign(prisma.deviceSetting, {
    findMany: async () => settings,
  });
  Object.assign(prisma.telemetryReplayCheckpoint, {
    findUnique: async () => ({ job: 'late-event-replay', nextArrivalAt: new Date('2026-03-01T00:00:00.000Z') }),
    updateMany: async () => ({ count: 1 }),
  });
  const lateEvent = {
    module_id: 10,
    eventTimeMs: new Date('2026-02-20T10:00:00.000Z').getTime(),
    KWH: 150,
    arrivalTimeMs: new Date('2026-03-01T00:10:00.000Z').getTime(),
    eventSync: 1,
  };

  Object.assign(DeviceEventModel, {
    aggregate: (pipeline: any[]) => {
      const hasProject = pipeline.some(stage => '$project' in stage);
      const query = {
        read: () => query,
        allowDiskUse: () => query,
        exec: async () => (hasProject ? [lateEvent] : eventsByRange),
      };
      return query;
    },
  });
  Object.assign(prisma.telemetryRollupClaim, {
    deleteMany: async () => ({ count: 1 }),
  });
  Object.assign(prisma.telemetrySnapshot, {
    findMany: async ({ where }: { where: any }) => {
      // Previous baseline lookup for MONTHLY returns closing 100 kWh from Jan
      if (where?.windowStart instanceof Date) {
        return [{ internalDeviceId: '7', siteId: 1, fieldKey: 'KWH', lastValue: 100, maxValue: 100, avgValue: 100, delta: 0 }];
      }
      return publishedSnapshots.filter(s =>
        (!where?.interval || s.interval === where.interval) &&
        (!where?.internalDeviceId || s.internalDeviceId === '7')
      );
    },
  });
  Object.assign(prisma, {
    $executeRaw: async () => 1,
    $transaction: async (fn: (tx: any) => Promise<string>) =>
      fn({
        telemetryRollupClaim: { deleteMany: async () => ({ count: 1 }) },
        telemetrySnapshot: {
          findMany: async () => [],
          upsert: async ({ create }: { create: StagedSnapshot }) => {
            const idx = publishedSnapshots.findIndex(
              s => s.internalDeviceId === create.internalDeviceId &&
                s.fieldKey === create.fieldKey &&
                s.interval === create.interval &&
                new Date(s.windowStart).getTime() === new Date(create.windowStart).getTime()
            );
            if (idx >= 0) publishedSnapshots[idx] = create;
            else publishedSnapshots.push(create);
          },
        },
      }),
  });

  // 1. MONTHLY rollup writes through the single projection writer with Jan baseline (100 -> 150 = 50 kWh)
  const monthlyStats = await runTelemetryRollup(SnapshotInterval.MONTHLY, monthlyWindow.windowStart, monthlyWindow.windowEnd, 7);
  assert.equal(monthlyStats.succeeded, 1);
  const monthlyRow = publishedSnapshots.find(s => s.interval === SnapshotInterval.MONTHLY);
  assert(monthlyRow, 'MONTHLY snapshot written to telemetry_snapshots');
  assert.equal(monthlyRow.sumValue, 50);

  // 2. Late-event replay schedules MIN_15, HOURLY, DAILY, and completed MONTHLY buckets
  publishedSnapshots.length = 0;
  await checkAndAutoResync(new Date('2026-03-01T01:00:00.000Z'));
  const replayedIntervals = new Set(publishedSnapshots.map(s => s.interval));
  for (const interval of SUPPORTED_ROLLUP_INTERVALS) {
    assert(replayedIntervals.has(interval), `Late replay must recompute ${interval}`);
  }

  // 3. Manual resync replays MONTHLY as well
  Object.assign(SiteService.prototype, { findById: async () => ({ id: 1, name: 'Site 1' }) });
  Object.assign(TelemetryService.prototype as any, {});
  const resync = await new TelemetryService().resyncTelemetry(1, {
    from: monthlyWindow.windowStart.toISOString(),
    to: monthlyWindow.windowEnd.toISOString(),
    excludeModuleIds: [],
    limit: 1000,
  });
  assert(resync.succeeded >= 1);

  // 4. Report vs Chart totals parity across TelemetryService, EnergyMeterCalculator, and ReportService
  publishedSnapshots.length = 0;
  const day1Start = new Date('2026-02-04T18:30:00.000Z');
  const day1End = new Date('2026-02-05T18:30:00.000Z');
  const day2Start = day1End;
  const day2End = new Date('2026-02-06T18:30:00.000Z');
  publishedSnapshots.push(
    {
      internalDeviceId: '7',
      externalDeviceId: 0,
      siteId: '1',
      settingId: 18,
      fieldKey: 'KWH',
      interval: SnapshotInterval.DAILY,
      windowStart: day1Start,
      windowEnd: day1End,
      firstValue: 110,
      lastValue: 125,
      sumValue: 25, // includes +10 carry-forward from prior day's 100 closing
      delta: 25,
      avgValue: 117.5,
      minValue: 110,
      maxValue: 125,
      readingCount: 2,
      alarmState: 'NORMAL',
      alarmCount: 0,
      normalCount: 2,
      maintenanceCount: 0,
      sensorFaultCount: 0,
    },
    {
      internalDeviceId: '7',
      externalDeviceId: 0,
      siteId: '1',
      settingId: 18,
      fieldKey: 'KWH',
      interval: SnapshotInterval.DAILY,
      windowStart: day2Start,
      windowEnd: day2End,
      firstValue: 125,
      lastValue: 150,
      sumValue: 25,
      delta: 25,
      avgValue: 137.5,
      minValue: 125,
      maxValue: 150,
      readingCount: 2,
      alarmState: 'NORMAL',
      alarmCount: 0,
      normalCount: 2,
      maintenanceCount: 0,
      sensorFaultCount: 0,
    }
  );

  const chart = await new TelemetryService().getDeviceSnapshots(
    1,
    7,
    'KWH',
    SnapshotInterval.DAILY,
    day1Start,
    day2End,
    18
  );
  const chartTotal = (chart as { snapshots: Array<{ sumValue: number | null }> }).snapshots.reduce(
    (sum, s) => sum + (s.sumValue ?? 0),
    0
  );

  const calcRepo = new TelemetrySnapshotRepository();
  Object.assign(calcRepo, {
    findSnapshots: async () => publishedSnapshots.filter(s => s.interval === SnapshotInterval.DAILY),
  });
  const calcReport = await new EnergyMeterCalculator(calcRepo).generate(7, day1Start, day2End, SnapshotInterval.DAILY);

  const siteReportData = await (new ReportService() as any).buildReportData(
    { title: 'Energy Report', periodStart: day1Start, periodEnd: day2End, scope: ReportScope.SITE, reportType: ReportType.DAILY },
    [7]
  );

  assert.equal(chartTotal, 50);
  assert.equal(calcReport.summary.totalEnergyConsumed, chartTotal, 'Calculator energy total must match chart snapshot sum');
  assert.equal(siteReportData.energySummary.grandTotalKwh, chartTotal, 'Site PDF report energy total must match chart snapshot sum');
  assert.equal(getBucketBounds(SnapshotInterval.MIN_15, day1Start.getTime()).end - day1Start.getTime(), 15 * 60 * 1000);
}

async function run() {
  await testMountedAppAndOpenApiParity();
  await testSingleProjectionWriterAndTotalsParity();
  console.log('Mounted app, OpenAPI parity, 4-interval single writer and report/chart totals parity passed');
}

run().then(() => process.exit(0), (error) => {
  console.error(error);
  process.exit(1);
});
