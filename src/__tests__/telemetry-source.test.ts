import assert from 'node:assert/strict';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import { SnapshotInterval } from '../generated/prisma/client';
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

async function run() {
  const start = new Date(Math.floor(Date.now() / 900_000) * 900_000 - 3_600_000);
  const end = new Date(start.getTime() + 900_000);
  const moduleId = 42;
  const settings = [{
    id: 1, moduleId, sochiotFieldName: '1,1', displayName: 'Current', graphable: true,
    isTelemetry: true, isActive: true, isCommand: false,
  }];
  const devices = [11, 22, null].map((locationId, index) => ({
    id: index + 1, siteId: index + 1, bmsDeviceId: `device-${index + 1}`, name: `Device ${index + 1}`,
    site: { id: index + 1, sochiotLocationId: locationId }, settings, sochiotDeviceIds: [],
  }));
  const events = [11, 22].map((locationId, index) => ({
    location_id: locationId, module_id: moduleId, generated_at: start.getTime() + 60_000, '1,1': (index + 1) * 10,
  }));
  type Filter = { location_id: number; module_id: number | { $in: number[] }; created_at_timestamp?: unknown };
  let mongoReads = 0;
  function selectEvents(filter: Filter) {
    mongoReads++;
    assert([11, 22].includes(filter.location_id), 'Mongo reads require a mapped source location');
    const ids = typeof filter.module_id === 'number' ? [filter.module_id] : filter.module_id.$in;
    return events.filter(event =>
      event.location_id === filter.location_id && ids.includes(event.module_id) &&
      (!filter.created_at_timestamp || event.location_id === 11)
    );
  }
  function query<T>(result: T) {
    const promise = Promise.resolve(result);
    return Object.assign(promise, {
      sort: () => promise, limit: () => promise, select: () => promise, lean: () => promise, exec: () => promise,
    });
  }
  Object.assign(DeviceEventModel, {
    find: (filter: Filter) => query(selectEvents(filter)),
    findOne: (filter: Filter) => query(selectEvents(filter)[0] ?? null),
    countDocuments: async (filter: Filter) => selectEvents(filter).length,
  });
  const cache = new Map<string, string>();
  Object.assign(redis, {
    get: async (key: string) => {
      assert(key.includes(':v2:'), 'Legacy unscoped cache entries are no longer read');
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
  assert.equal((await deviceService.getLatestDeviceEvents(1)).fields[0].currentValue, 10);
  assert.equal((await deviceService.getLatestDeviceEvents(2)).fields[0].currentValue, 20);
  assert.equal((await deviceService.getRecentEvents(1)).data[0].location_id, 11);
  assert.equal((await deviceService.getRecentEvents(2)).data[0].location_id, 22);
  const readsBeforeUnmappedDevice = mongoReads;
  assert.equal((await deviceService.getLatestDeviceEvents(3)).lastEventTime, null);
  assert.deepEqual(await deviceService.getRecentEvents(3), { data: [], total: 0 });
  assert.equal(mongoReads, readsBeforeUnmappedDevice);

  const rawWrites: number[][] = [];
  const modules = (siteId: number) => [{ siteId, deviceId: siteId, moduleId }];
  Object.assign(RawTelemetryRepository.prototype, {
    getTelemetryLocationId: async (siteId: number) => devices[siteId - 1].site.sochiotLocationId,
    getDevicesWithModules: async (siteId: number) => modules(siteId),
    getDeviceModules: async (deviceId: number, siteId: number) => {
      assert.equal(deviceId, siteId);
      return modules(siteId);
    },
    rawTelemetryExists: async (siteId: number, deviceId: number, id: number) => {
      assert.equal(siteId, deviceId);
      assert.equal(id, moduleId);
      return false;
    },
    saveRawTelemetryBatch: async (rows: Array<{ siteId: number; data: { events: Array<{ locationId: number }> } }>) => {
      for (const row of rows) rawWrites.push([row.siteId, ...row.data.events.map(event => event.locationId)]);
    },
    deleteDeviceRawTelemetry: async () => assert.fail('An unmapped site must not delete raw telemetry'),
  });
  const raw = new RawTelemetryService();
  await raw.processRawTelemetry(1, start, end);
  await raw.processDeviceRawTelemetry(2, 2, start, end);
  await raw.resyncDeviceRawTelemetry(3, 3, { from: start.toISOString(), to: end.toISOString(), excludeModuleIds: [] });
  assert.deepEqual(rawWrites, [[1, 11], [2, 22]]);

  const snapshotValues = new Map<string, number>();
  const deletedDevices: string[][] = [];
  Object.assign(prisma.device, { findMany: async () => devices });
  Object.assign(prisma.telemetrySnapshot, {
    findUnique: async () => null,
    findMany: async () => [],
    deleteMany: async ({ where }: { where: { deviceId: { in: string[] } } }) => {
      deletedDevices.push(where.deviceId.in);
      return { count: 0 };
    },
    upsert: async ({ create }: { create: { deviceId: string; avgValue: number } }) => {
      snapshotValues.set(create.deviceId, create.avgValue);
    },
  });
  const rollup = await runTelemetryRollup(SnapshotInterval.MIN_15, start, end);
  assert.equal(rollup.failed, 0);
  assert.deepEqual([...snapshotValues.entries()].sort(), [['1', 10], ['2', 20]]);
  assert.deepEqual(deletedDevices, [['1', '2']]);
  snapshotValues.clear();
  deletedDevices.length = 0;
  await checkAndAutoResync();
  assert.deepEqual([...snapshotValues], [['1', 10]]);
  assert(deletedDevices.length > 0 && deletedDevices.every(ids => ids.length === 1 && ids[0] === '1'));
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
  console.log('Telemetry source isolation passed for reads, raw replay, rollups and late-event replay');
}

run().then(() => process.exit(0), error => {
  console.error(error);
  process.exit(1);
});
