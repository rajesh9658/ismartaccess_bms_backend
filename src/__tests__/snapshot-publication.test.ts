import assert from 'node:assert/strict';
import { prisma } from '../config/prisma';
import { SnapshotInterval } from '../generated/prisma/client';
import { DeviceEventModel } from '../mongo/models/deviceEvent.model';
import { runTelemetryRollup } from '../scheduler/telemetryRollup';
import { SiteService } from '../modules/site/site.service';
import { TelemetryService } from '../modules/telemetry/telemetry.service';
import type { StagedSnapshot } from '../repositories/telemetry-snapshot.repository';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(complete => { resolve = complete; });
  return { promise, resolve };
}

async function run() {
  delete process.env.ALERT_WEBHOOK_URL;
  const start = new Date('2026-11-20T00:00:00.000Z');
  const end = new Date('2026-11-20T00:15:00.000Z');
  const interval = SnapshotInterval.MIN_15;
  const settings = ['1,1', '1,2'].map((fieldKey, index) => ({
    id: index + 1, moduleId: 10, sochiotFieldName: fieldKey, displayName: 'Current',
    graphable: true, isTelemetry: true, isActive: true, isCommand: false,
  }));
  const claims = new Map<string, string>();
  const values = new Map<string, number>([['1,1', 1], ['1,2', 2]]);
  const rollup = () => runTelemetryRollup(interval, start, end, 7);
  let failWrite = false;
  let failHourly = false;
  let transactionCount = 0;
  let source = async (): Promise<Array<Record<string, number>>> => [];
  const event = (first: number, second?: number) => ({
    location_id: 42, module_id: 10, generated_at: start.getTime() + 1000,
    '1,1': first,
    ...(second === undefined ? {} : { '1,2': second }),
  });
  const bucketId = (deviceId: string, kind: string, windowStart: Date) =>
    [deviceId, kind, windowStart.toISOString()].join('/');

  Object.assign(prisma.device, {
    findMany: async () => [{ id: 7, site: { id: 1, sochiotLocationId: 42 }, settings, sochiotDeviceIds: [] }],
  });
  Object.assign(DeviceEventModel, {
    aggregate: () => {
      const query = { read: () => query, allowDiskUse: () => query, exec: () => source() };
      return query;
    },
  });
  Object.assign(prisma.telemetrySnapshot, {
    findMany: async () => [],
    deleteMany: async () => assert.fail('Replay must not delete snapshots'),
    upsert: async () => assert.fail('Snapshot writes must use the bucket transaction'),
  });
  Object.assign(prisma.telemetryRollupClaim, {
    deleteMany: async ({ where }: { where: { token: string } }) => {
      for (const [key, token] of claims) {
        if (token === where.token) claims.delete(key);
      }
    },
  });
  Object.assign(prisma, {
    $executeRaw: async (_sql: TemplateStringsArray, kind: string, windowStart: string, token: string, ids: { values: string[] }) => {
      for (const id of ids.values) claims.set(bucketId(id, kind, new Date(windowStart)), token);
      return ids.values.length;
    },
    $transaction: async (execute: (tx: unknown) => Promise<string>) => {
      transactionCount++;
      const draft = new Map(values);
      let consumedClaim: string | undefined;
      const tx = {
        telemetryRollupClaim: {
          deleteMany: async ({ where }: {
            where: { deviceId: string; interval: string; windowStart: Date; token: string };
          }) => {
            if (failHourly && where.interval === SnapshotInterval.HOURLY) {
              throw new Error('Synthetic hourly write failure');
            }
            const key = bucketId(where.deviceId, where.interval, where.windowStart);
            if (claims.get(key) !== where.token) return { count: 0 };
            consumedClaim = key;
            return { count: 1 };
          },
        },
        telemetrySnapshot: {
          findMany: async () => [...draft.keys()].map(fieldKey => ({ fieldKey })),
          upsert: async ({ create }: { create: StagedSnapshot }) => {
            if (failWrite && create.fieldKey === '1,2') throw new Error('Synthetic second write failure');
            assert.equal(typeof create.avgValue, 'number');
            draft.set(create.fieldKey, Number(create.avgValue));
          },
        },
      };
      const outcome = await execute(tx);
      if (consumedClaim) claims.delete(consumedClaim);
      for (const [field, value] of draft) values.set(field, value);
      return outcome;
    },
  });

  source = async () => { throw new Error('Synthetic Mongo failure'); };
  await assert.rejects(rollup(), /Synthetic Mongo failure/);
  assert.equal(transactionCount, 0);
  assert.equal(claims.size, 0);
  assert.deepEqual([...values.values()], [1, 2]);

  source = async () => [event(10)];
  assert.equal((await rollup()).failed, 2);
  assert.deepEqual([...values.values()], [1, 2]);

  source = async () => [event(10, 20)];
  failWrite = true;
  assert.equal((await rollup()).failed, 2);
  assert.equal(claims.size, 0);
  assert.deepEqual([...values.values()], [1, 2]);
  failWrite = false;
  assert.equal((await rollup()).succeeded, 2);
  assert.equal((await rollup()).succeeded, 2);
  assert.deepEqual([...values.values()], [10, 20]);

  const olderRead = deferred();
  const resumeOlder = deferred();
  source = async () => {
    olderRead.resolve();
    await resumeOlder.promise;
    return [event(30, 40)];
  };
  const older = rollup();
  await olderRead.promise;
  source = async () => [event(50, 60)];
  assert.equal((await rollup()).succeeded, 2);
  resumeOlder.resolve();
  assert.equal((await older).superseded, 2);
  assert.deepEqual([...values.values()], [50, 60]);
  assert.equal(claims.size, 0);

  Object.assign(SiteService.prototype, { findById: async () => ({ id: 1 }) });
  failHourly = true;
  const replay = await new TelemetryService().resyncTelemetry(1, {
    from: start.toISOString(),
    to: new Date(end.getTime() + 900_000).toISOString(),
    excludeModuleIds: [],
    limit: 1000,
  });
  assert.equal(replay.failed, 2);
  assert.match(replay.message, /failed or superseded/);

  console.log('Snapshot publication passed for source failure, incomplete input, rollback, retries and overlapping runs');
}

run().then(() => process.exit(0), error => {
  console.error(error);
  process.exit(1);
});
