import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Types } from 'mongoose';
import type { PipelineStage } from 'mongoose';
import { calculateCumulativeDelta } from '../common/utils/energyAggregation';
import { prisma } from '../config/prisma';
import type { Prisma } from '../generated/prisma/client';
import { redis } from '../config/redis';
import { SnapshotInterval } from '../generated/prisma/client';
import { processDeviceEvent } from '../consumer/event.processor';
import { initSocketGateway } from '../gateway/socket.gateway';
import { DeviceEventModel } from '../mongo/models/deviceEvent.model';
import { DeviceRepository } from '../modules/device/device.repository';
import { DeviceService } from '../modules/device/device.service';
import { RawTelemetryRepository } from '../modules/raw-telemetry/raw-telemetry.repository';
import { RawTelemetryService } from '../modules/raw-telemetry/raw-telemetry.service';
import { SiteService } from '../modules/site/site.service';
import { createSiteSchema } from '../modules/site/site.dto';
import { SiteRepository } from '../modules/site/site.repository';
import { accessScopeResolver } from '../modules/rbac/access-scope-resolver';
import type { BMSUser } from '../common/utils/api-client';
import { checkAndAutoResync, runTelemetryRollup } from '../scheduler/telemetryRollup';
import { TelemetrySnapshotRepository } from '../repositories/telemetry-snapshot.repository';
import type { StagedSnapshot } from '../repositories/telemetry-snapshot.repository';

async function run() {
  const start = new Date(Math.floor(Date.now() / 900_000) * 900_000 - 26 * 3_600_000);
  const end = new Date(start.getTime() + 900_000);
  const moduleId = 42;
  const settings = [{
    id: 1, moduleId, sochiotFieldName: '1,1', displayName: 'Current', graphable: true,
    isTelemetry: true, isActive: true, isCommand: false,
  }];
  const devices = [11, 22, null].map((locationId, index) => ({
    id: index + 1, siteId: index + 1, bmsDeviceId: `device-${index + 1}`, name: `Device ${index + 1}`,
    site: { id: index + 1, sochiotLocationId: locationId },
    settings: settings.map(setting => ({ ...setting, id: index + 1, moduleId: moduleId + index })),
    sochiotDeviceIds: [],
  }));
  const events = [99, 22, 33].map((locationId, index) => ({
    _id: new Types.ObjectId(), location_id: locationId, module_id: moduleId + index,
    generated_at: start.getTime() + 60_000, '1,1': (index + 1) * 10,
  }));
  type TimeRange = { $gte: number; $lt: number };
  type Filter = {
    location_id?: number;
    module_id: number | { $in: number[] };
    created_at_timestamp?: TimeRange;
    generated_at?: TimeRange;
  };
  let rollupMode = false;
  const rollupEvents = [
    { location_id: 99, module_id: 42, generated_at: +start, created_at_timestamp: +start, eventSync: 1, '1,1': 10 },
    { location_id: 22, module_id: 43, generated_at: +start + 1, created_at_timestamp: +start + 3_600_000, eventSync: 0, '1,1': 20 },
    { module_id: 44, generated_at: +start + 1, created_at_timestamp: +end + 1, eventSync: 0, '1,1': 30 },
  ];
  const scannedArrivals: TimeRange[] = [];
  const inRange = (timestamp: number, range?: TimeRange) => !range || (timestamp >= range.$gte && timestamp < range.$lt);
  function selectEvents(filter: Filter) {
    const ids = typeof filter.module_id === 'number' ? [filter.module_id] : filter.module_id.$in;
    assert(!('location_id' in filter), 'Recent events use modules without a site location filter');
    return events.filter(event => ids.includes(event.module_id) &&
      inRange(event.generated_at, filter.generated_at));
  }
  function query<T>(result: T) {
    const promise = Promise.resolve(result);
    return Object.assign(promise, {
      sort: () => promise, limit: () => promise, select: () => promise, read: () => promise, lean: () => promise, exec: () => promise,
    });
  }
  Object.assign(DeviceEventModel, {
    find: (filter: Filter) => query(selectEvents(filter)),
    countDocuments: async (filter: Filter) => selectEvents(filter).length,
    aggregate: (pipeline: PipelineStage[]) => {
      const scoped = (pipeline[0] as PipelineStage.Match).$match as unknown as Filter;
      const range = (pipeline[3] as PipelineStage.Match).$match as {
        eventTimeMs: TimeRange; arrivalTimeMs?: TimeRange;
      };
      const latest = pipeline.some(stage => '$group' in stage);
      const ids = typeof scoped.module_id === 'number' ? [scoped.module_id] : scoped.module_id.$in;
      assert(!('location_id' in scoped));
      if (range.arrivalTimeMs) scannedArrivals.push(range.arrivalTimeMs);
      const samples = rollupMode
        ? rollupEvents
        : events.map(event => ({ ...event, created_at_timestamp: event._id === delayedId ? +end : event.generated_at }));
      const readings = samples.filter(event => ids.includes(event.module_id) &&
        (latest || inRange(event.generated_at, range.eventTimeMs)) && inRange(event.created_at_timestamp, range.arrivalTimeMs))
        .map(event => ({ ...event, eventTimeMs: event.generated_at, arrivalTimeMs: event.created_at_timestamp }));
      if (!range.arrivalTimeMs) {
        const sort = (pipeline.find(stage => '$sort' in stage) as PipelineStage.Sort).$sort;
        assert.deepEqual(sort, latest ? { eventTimeMs: -1, arrivalTimeMs: -1, _id: -1 } : { eventTimeMs: 1, arrivalTimeMs: 1, _id: 1 });
        readings.sort((a, b) => Number(sort.eventTimeMs) * (a.eventTimeMs - b.eventTimeMs || a.arrivalTimeMs - b.arrivalTimeMs));
      }
      const result = latest ? readings.filter((event, index) => readings.findIndex(row => row.module_id === event.module_id) === index) : readings;
      const cursor = { read: () => cursor, allowDiskUse: () => cursor, project: () => cursor, exec: async () => result };
      return cursor;
    },
  });
  const cache = new Map<string, string>();
  Object.assign(redis, {
    get: async (key: string) => {
      assert(key.includes(':v3:') || key.includes(':v4:'), 'Legacy location-scoped cache entries are bypassed');
      return cache.get(key) ?? null;
    },
    set: async (key: string, value: string) => { cache.set(key, value); return 'OK'; },
  });
  Object.assign(DeviceRepository.prototype, {
    findDeviceForLatestEvents: async (id: number) => devices[id - 1],
    findDevicesForRecentEvents: async (siteId: number) => [devices[siteId - 1]],
  });
  Object.assign(SiteService.prototype, { findById: async () => ({ id: 1 }) });
  Object.assign(DeviceService.prototype, { findById: async () => ({ id: 3, siteId: 3 }) });

  const deviceService = new DeviceService();
  const delayedId = new Types.ObjectId();
  const delayedReading = { ...events[0], _id: delayedId, generated_at: +start, '1,1': 5 };
  events.push(delayedReading);
  assert.equal((await deviceService.getLatestDeviceEvents(1)).fields[0].currentValue, 10);
  assert.equal((await deviceService.getLatestDeviceEvents(1)).lastEventTime, +start + 60_000);
  events.pop();
  assert.equal((await deviceService.getLatestDeviceEvents(2)).fields[0].currentValue, 20);
  assert.equal((await deviceService.getRecentEvents(1)).data[0].location_id, 99);
  assert.equal((await deviceService.getRecentEvents(2)).data[0].location_id, 22);
  assert.equal((await deviceService.getLatestDeviceEvents(3)).fields[0].currentValue, 30);
  assert.equal((await deviceService.getRecentEvents(3)).data[0].module_id, 44);

  type RawBatch = { siteId: number; data: Prisma.InputJsonObject };
  type RawIdentity = { siteId: number; deviceId: number; moduleId: number; sourceEventId: string };
  let batches = new Map<number, RawBatch>();
  let identities = new Set<string>();
  let nextBatchId = 0;
  let failRawUpdate = false;
  let pendingTransaction: Promise<unknown> = Promise.resolve();
  Object.assign(prisma, {
    $transaction: (write: (tx: unknown) => Promise<number>) => {
      const completed = pendingTransaction.then(async () => {
        const draftBatches = new Map(batches);
        const draftIdentities = new Set(identities);
        const saved = await write({
          rawTelemetry: {
            create: async ({ data }: { data: RawBatch }) => {
              const id = ++nextBatchId;
              draftBatches.set(id, data);
              return { id };
            },
            delete: async ({ where }: { where: { id: number } }) => draftBatches.delete(where.id),
            update: async ({ where, data }: { where: { id: number }; data: { data: Prisma.InputJsonObject } }) => {
              if (failRawUpdate) throw new Error('Synthetic raw payload write failure');
              draftBatches.set(where.id, { ...draftBatches.get(where.id)!, data: data.data });
            },
          },
          rawTelemetrySourceEvent: {
            createManyAndReturn: async ({ data, skipDuplicates }: { data: RawIdentity[]; skipDuplicates: boolean }) => {
              assert.equal(skipDuplicates, true);
              return data.filter(({ siteId, deviceId, moduleId, sourceEventId }) => {
                const key = JSON.stringify([siteId, deviceId, moduleId, sourceEventId]);
                if (draftIdentities.has(key)) return false;
                draftIdentities.add(key);
                return true;
              });
            },
          },
        });
        batches = draftBatches;
        identities = draftIdentities;
        return saved;
      });
      pendingTransaction = completed.catch(() => {});
      return completed;
    },
  });
  Object.assign(prisma.rawTelemetry, { deleteMany: async () => assert.fail('Replay must preserve existing raw batches') });
  const modules = (siteId: number) => [{ siteId, deviceId: siteId, moduleId: moduleId + siteId - 1 }];
  Object.assign(RawTelemetryRepository.prototype, {
    getDevicesWithModules: async (siteId: number) => modules(siteId),
    getDeviceModules: async (deviceId: number, siteId: number) => {
      assert.equal(deviceId, siteId);
      return modules(siteId);
    },
  });
  const raw = new RawTelemetryService();
  await raw.processRawTelemetry(1, start, end);
  await raw.processDeviceRawTelemetry(2, 2, start, end);
  await raw.resyncDeviceRawTelemetry(3, 3, { from: start.toISOString(), to: end.toISOString(), excludeModuleIds: [] });
  const copied = (siteId: number) => [...batches.values()].filter(batch => batch.siteId === siteId)
    .flatMap(batch => batch.data.events as Array<{ locationId: number; eventFields: { '1,1': number } }>);
  assert.deepEqual(copied(1).map(event => event.locationId), [99]);
  assert.deepEqual(copied(2).map(event => event.locationId), [22]);
  assert.deepEqual(copied(3).map(event => event.locationId), [33]);

  events.push({ ...events[0], _id: new Types.ObjectId(), '1,1': 15 });
  events.push({ ...events[0], _id: new Types.ObjectId(), generated_at: +end, '1,1': 30 });
  const options = { from: start.toISOString(), to: end.toISOString(), excludeModuleIds: [] };
  failRawUpdate = true;
  assert.equal((await raw.resyncRawTelemetry(1, options)).message, 'Resync completed with errors');
  assert.equal(identities.size, 3);
  assert.equal(copied(1).length, 1);
  failRawUpdate = false;
  const replays = await Promise.all([raw.resyncRawTelemetry(1, options), raw.resyncDeviceRawTelemetry(1, 1, options)]);
  assert.equal(replays.reduce((sum, replay) => sum + replay.processed, 0), 1);
  assert.deepEqual(copied(1).map(event => event.eventFields['1,1']), [10, 15]);
  const followingWindow = { from: end.toISOString(), to: new Date(+end + 900_000).toISOString(), excludeModuleIds: [] };
  await raw.resyncRawTelemetry(1, { ...followingWindow, excludeModuleIds: [moduleId] });
  assert.equal(copied(1).length, 2);
  await raw.resyncDeviceRawTelemetry(1, 1, followingWindow);
  assert.deepEqual(copied(1).map(event => event.eventFields['1,1']), [10, 15, 30]);

  const snapshotValues = new Map<string, number>();
  const claimedDevices: string[][] = [];
  const publishedWindows: Array<{ deviceId: string; interval: SnapshotInterval; windowStart: Date }> = [];
  let checkpoint = start;
  let failPublication = false;
  rollupMode = true;
  Object.assign(prisma.device, {
    findMany: async ({ where }: { where: { site: unknown } }) => {
      assert.deepEqual(where.site, { isActive: true });
      return devices.map((device, index) => ({
        ...device,
        settings: settings.map(setting => ({ ...setting, id: index + 1, moduleId: moduleId + index, isCumulative: index === 2 })),
      }));
    },
  });
  Object.assign(TelemetrySnapshotRepository.prototype, {
    getLateReplayCheckpoint: async () => checkpoint,
    advanceLateReplayCheckpoint: async (from: Date, to: Date) => {
      assert.equal(+from, +checkpoint);
      checkpoint = to;
    },
    claimBuckets: async (ids: string[]) => { claimedDevices.push(ids); },
    findPreviousSnapshots: async () => [],
    releaseClaims: async () => {},
    publishBucket: async (key: typeof publishedWindows[number], _token: string, _fields: string[], snapshots: StagedSnapshot[]) => {
      if (failPublication) return 'incomplete';
      publishedWindows.push(key);
      for (const snapshot of snapshots) {
        if (typeof snapshot.avgValue === 'number') snapshotValues.set(snapshot.internalDeviceId, snapshot.avgValue);
      }
      return 'published';
    },
  });
  const rollup = await runTelemetryRollup(SnapshotInterval.MIN_15, start, end);
  assert.equal(rollup.failed, 0);
  assert.deepEqual([...snapshotValues.entries()].sort(), [['1', 10], ['2', 20], ['3', 30]]);
  assert.deepEqual(claimedDevices, [['1', '2', '3']]);
  snapshotValues.clear();
  claimedDevices.length = 0;
  publishedWindows.length = 0;
  failPublication = true;
  await assert.rejects(checkAndAutoResync(), /Late replay did not publish/);
  assert.equal(+checkpoint, +start);
  failPublication = false;
  await checkAndAutoResync();
  assert.deepEqual([...snapshotValues.entries()].sort(), [['1', 10], ['3', 30]]);
  assert.deepEqual(new Set(publishedWindows.map(window => window.interval)), new Set([
    SnapshotInterval.MIN_15, SnapshotInterval.HOURLY, SnapshotInterval.DAILY,
  ]));
  assert.deepEqual(publishedWindows.filter(window => window.interval === SnapshotInterval.MIN_15)
    .map(window => [window.deviceId, +window.windowStart]), [['1', +start], ['3', +start], ['3', +end]]);
  assert.deepEqual(scannedArrivals, Array.from({ length: 2 }, () => ({ $gte: +start, $lt: +start + 3_600_000 })));
  assert.equal(+checkpoint, +start + 3_600_000);
  snapshotValues.clear();
  await checkAndAutoResync();
  assert.deepEqual([...snapshotValues], [['2', 20]]);
  assert.equal(+checkpoint, +start + 2 * 3_600_000);
  assert.equal(calculateCumulativeDelta([105, 110], { lastValue: 100, maxValue: 100 }), 10);
  assert.equal(calculateCumulativeDelta([105, 0, 110], { lastValue: 100, maxValue: 100 }), 10);
  assert.equal(calculateCumulativeDelta([3, 7], { lastValue: 100, maxValue: 100 }), 7);
  assert.equal(calculateCumulativeDelta([105, 110]), 5);
  const siteService = new SiteService();
  const siteManager = { id: 'site-manager', roles: ['ADMIN'], tenantId: 'tenant-a' } as BMSUser;
  Object.assign(SiteRepository.prototype, {
    findById: async (id: number) => devices[id - 1].site,
    findBySochiotLocationId: async () => assert.fail('The mapping must be authorized before lookup'),
    update: async () => assert.fail('A non-SuperAdmin cannot replace the upstream mapping'),
  });
  accessScopeResolver.assertAccess = async () => {};
  await assert.rejects(siteService.create(
    createSiteSchema.parse({ name: 'Fixture', autoCreateHierarchy: true, sochiotLocationId: 11 }),
    siteManager.id, siteManager,
  ), { code: 'SITE_SOURCE_MAPPING_FORBIDDEN' });
  await assert.rejects(siteService.update(1, { sochiotLocationId: 22 }, siteManager), {
    code: 'SITE_SOURCE_MAPPING_FORBIDDEN',
  });
  await assert.rejects(siteService.update(1, { sochiotLocationId: null }, siteManager), {
    code: 'SITE_SOURCE_MAPPING_FORBIDDEN',
  });
  assert.deepEqual(await siteService.getAccessibleSites({ zoneList: [{ locations: [{ id: 11 }] }] }), []);

  const rooms: string[] = [];
  const lookups: number[] = [];
  Object.assign(initSocketGateway(createServer()).getIO(), {
    to: (room: string) => ({ emit: () => rooms.push(room) }),
  });
  Object.assign(DeviceRepository.prototype, {
    findActiveSitesForModule: async (id: number) => {
      lookups.push(id);
      return id === 44 ? [{ id: 3, name: 'Site without mapping' }] : [{ id: 1 }, { id: 2 }];
    },
  });
  await processDeviceEvent({ module_id: 44, locationId: 99 });
  await processDeviceEvent({ moduleId: 42 });
  await processDeviceEvent({ module_id: 44, moduleId: 42 });
  await processDeviceEvent({ locationId: 11 });
  assert.deepEqual(lookups, [44, 42]);
  assert.deepEqual(rooms, ['site:3']);
  console.log('Telemetry source tests passed for module-only reads, raw replay, rollups and late-event replay');
}

run().then(() => process.exit(0), error => {
  console.error(error);
  process.exit(1);
});
