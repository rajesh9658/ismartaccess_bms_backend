import assert from 'node:assert/strict';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { redis, safeRedisGet, safeRedisSet, safeRedisDel } from '../config/redis';
import { getLivenessPayload, getReadinessStatus, setShuttingDown, isShuttingDown } from '../common/utils/health';
import { executeGracefulShutdown } from '../common/utils/shutdown';
import { tryWithDistributedLock } from '../common/utils/distributedLock';
import { JwtService } from '../modules/identity/application/jwt.service';
import { SiteService } from '../modules/site/site.service';
import { SiteRepository } from '../modules/site/site.repository';
import { getSchedulerHealth, runTrackedJob } from '../scheduler';
import { createApp } from '../app';

async function testLivenessAndReadinessOutages() {
  setShuttingDown(false);
  const live = getLivenessPayload();
  assert.equal(live.status, 'ok');

  const ok = await getReadinessStatus({
    probes: {
      postgres: async () => {},
      redis: async () => 'PONG',
      mongo: async () => {},
    },
  });
  assert.equal(ok.httpStatus, 200);
  assert.equal(ok.body.status, 'ready');
  assert.equal(ok.body.checks.postgres?.status, 'up');
  assert.equal(ok.body.checks.redis?.status, 'up');
  assert.equal(ok.body.checks.mongo?.status, 'up');

  // Isolated PostgreSQL outage -> 503 not_ready while liveness stays ok
  const pgDown = await getReadinessStatus({
    probes: {
      postgres: async () => { throw new Error('PG down'); },
      redis: async () => 'PONG',
      mongo: async () => {},
    },
  });
  assert.equal(getLivenessPayload().status, 'ok');
  assert.equal(pgDown.httpStatus, 503);
  assert.equal(pgDown.body.status, 'not_ready');
  assert.equal(pgDown.body.checks.postgres?.status, 'down');
  assert.equal(pgDown.body.checks.redis?.status, 'up');

  // Isolated Redis timeout -> 503 not_ready bounded by timeoutMs
  const started = Date.now();
  const redisTimeout = await getReadinessStatus({
    timeoutMs: 40,
    probes: {
      postgres: async () => {},
      redis: () => new Promise(() => {}),
      mongo: async () => {},
    },
  });
  assert(Date.now() - started < 500, 'Readiness probe enforces timeout budget');
  assert.equal(redisTimeout.httpStatus, 503);
  assert.equal(redisTimeout.body.status, 'not_ready');
  assert.equal(redisTimeout.body.checks.redis?.status, 'down');

  // Isolated MongoDB outage -> 200 degraded with mongo status down
  const mongoDown = await getReadinessStatus({
    probes: {
      postgres: async () => {},
      redis: async () => 'PONG',
      mongo: async () => { throw new Error('Mongo unreachable'); },
    },
  });
  assert.equal(mongoDown.httpStatus, 200);
  assert.equal(mongoDown.body.status, 'degraded');
  assert.equal(mongoDown.body.checks.mongo?.status, 'down');

  // Shutting down -> immediate 503
  setShuttingDown(true);
  const draining = await getReadinessStatus({
    probes: { postgres: async () => {}, redis: async () => 'PONG', mongo: async () => {} },
  });
  assert.equal(draining.httpStatus, 503);
  assert.equal(draining.body.status, 'shutting_down');
  setShuttingDown(false);
}

async function testRedisOutageBehavior() {
  const origGet = redis.get.bind(redis);
  const origSet = redis.set.bind(redis);
  const origDel = redis.del.bind(redis);
  const origMget = redis.mget.bind(redis);
  const origEval = redis.eval.bind(redis);

  try {
    // Simulate Redis throwing errors
    Object.assign(redis, {
      get: async () => { throw new Error('Redis down'); },
      set: async () => { throw new Error('Redis down'); },
      del: async () => { throw new Error('Redis down'); },
      mget: async () => { throw new Error('Redis down'); },
    });

    // 1. Token revocation fails closed with 503
    const jwt = new JwtService();
    await assert.rejects(
      jwt.isTokenRevoked('some.jwt.token'),
      (err: unknown) =>
        err instanceof Error &&
        (err as { statusCode?: number; code?: string }).statusCode === 503 &&
        (err as { statusCode?: number; code?: string }).code === 'AUTH_SERVICE_UNAVAILABLE'
    );

    // 2. Ordinary cache helpers degrade cleanly without throwing
    assert.equal(await safeRedisGet('bms:test:key', 50), null);
    await safeRedisSet('bms:test:key', 'v', 60, 50);
    await safeRedisDel('bms:test:key');

    // 3. SiteService falls back to PostgreSQL repository on Redis outage
    Object.assign(SiteRepository.prototype, {
      findById: async (id: number) => ({ id, name: 'Fallback Site', isActive: true }),
    });
    const site = await new SiteService().findById(7);
    assert.equal(site.name, 'Fallback Site');

    // 4. Distributed lock exposes skipped reason when Redis is unavailable vs held
    const unavailable = await tryWithDistributedLock('rollup:test', 60, async () => 'ran', 50);
    assert.equal(unavailable.status, 'skipped');
    assert.equal(unavailable.reason, 'lock_unavailable');

    await runTrackedJob('rollup:15min', 'rollup:15min', 60, async () => ({
      totalPairs: 1,
      succeeded: 1,
      failed: 0,
      superseded: 0,
      durationMs: 1,
      errors: [],
    }));
    const afterSkippedLock = getSchedulerHealth().jobs['rollup:15min'];
    assert.equal(afterSkippedLock.lastStatus, 'skipped');
    assert.equal(afterSkippedLock.lastSkipReason, 'lock_unavailable');
    assert.equal(afterSkippedLock.skippedCount, 1);

    Object.assign(redis, {
      set: async () => null,
    });
    const held = await tryWithDistributedLock('rollup:test', 60, async () => 'ran', 50);
    assert.equal(held.status, 'skipped');
    assert.equal(held.reason, 'lock_held');

    let released = false;
    Object.assign(redis, {
      set: async () => 'OK',
      eval: async () => { released = true; return 1; },
    });
    const executed = await tryWithDistributedLock('rollup:test', 60, async () => 42, 50);
    assert.deepEqual(executed, { status: 'executed', value: 42 });
    assert.equal(released, true);

    await runTrackedJob('rollup:hourly', 'rollup:hourly', 60, async () => ({
      totalPairs: 3,
      succeeded: 2,
      failed: 1,
      superseded: 0,
      durationMs: 5,
      errors: [{ deviceId: 1, fieldKey: 'KWH', error: 'Synthetic failure' }],
    }));
    const afterPartial = getSchedulerHealth().jobs['rollup:hourly'];
    assert.equal(afterPartial.lastStatus, 'partial');
    assert.equal(afterPartial.partialCount, 1);
    assert.equal(afterPartial.lastOutcome?.failed, 1);

    const degradedByWork = await getReadinessStatus({
      probes: { postgres: async () => {}, redis: async () => 'PONG', mongo: async () => {} },
    });
    assert.equal(degradedByWork.httpStatus, 200);
    assert.equal(degradedByWork.body.status, 'degraded');
  } finally {
    Object.assign(redis, {
      get: origGet,
      set: origSet,
      del: origDel,
      mget: origMget,
      eval: origEval,
    });
  }
}

async function invokeApp(app: ReturnType<typeof createApp>, method: string, path: string) {
  return new Promise<{ statusCode: number; body: Record<string, unknown> }>((resolve, reject) => {
    const req = Object.assign(new EventEmitter(), {
      method,
      url: path,
      originalUrl: path,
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
        resolve({ statusCode, body: JSON.parse(text) as Record<string, unknown> });
        return this;
      },
      write(chunk: Buffer | string) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        return true;
      },
      end(chunk?: Buffer | string) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve({ statusCode: this.statusCode ?? statusCode, body: raw ? JSON.parse(raw) : {} });
        return this;
      },
    });
    app(req as any, res as any, (err?: unknown) => {
      if (err) reject(err);
    });
  });
}

async function testHttpHealthRoutesAndShutdown() {
  const app = createApp();

  try {
    setShuttingDown(false);
    const livenessRes = await invokeApp(app, 'GET', '/health');
    assert.equal(livenessRes.statusCode, 200);
    assert.equal(livenessRes.body.status, 'ok');

    // While shutting down, /health stays 200 (liveness) while /ready returns 503
    setShuttingDown(true);
    const liveDuringDrain = await invokeApp(app, 'GET', '/api/v1/health');
    assert.equal(liveDuringDrain.statusCode, 200);
    const readyDuringDrain = await invokeApp(app, 'GET', '/api/v1/ready');
    assert.equal(readyDuringDrain.statusCode, 503);
    assert.equal(readyDuringDrain.body.status, 'shutting_down');
    assert((readyDuringDrain.body.workloads as { scheduler?: unknown })?.scheduler);
  } finally {
    setShuttingDown(false);
  }

  // Graceful in-flight drain ordering
  const order: string[] = [];
  const drained = await executeGracefulShutdown(
    {
      closeGateway: async () => { order.push('gateway'); },
      server: {} as http.Server,
      closeServer: async () => { order.push('http'); },
      stopScheduler: () => { order.push('stopScheduler'); },
      drainWorker: async () => {
        await delay(10);
        order.push('workerDrain');
      },
      disconnectPostgres: async () => { order.push('pg'); },
      disconnectMongo: async () => { order.push('mongo'); },
      quitRedis: async () => { order.push('redis'); },
    },
    { totalMs: 1000, webDrainMs: 200, workerDrainMs: 200, disconnectMs: 200 }
  );
  assert.equal(isShuttingDown(), true);
  assert.deepEqual(drained, { completed: true, timedOut: false });
  assert(order.indexOf('stopScheduler') > order.indexOf('http'));
  assert(order.indexOf('workerDrain') < order.indexOf('pg'));
  setShuttingDown(false);

  // Forced timeout when total budget is exceeded
  const timedOut = await executeGracefulShutdown(
    {
      drainWorker: () => new Promise(() => {}),
    },
    { totalMs: 40, workerDrainMs: 1000 }
  );
  assert.deepEqual(timedOut, { completed: false, timedOut: true });
  setShuttingDown(false);

  // Scheduler health structure check
  const schedulerHealth = getSchedulerHealth();
  assert('rollup:15min' in schedulerHealth.jobs);
  assert('rollup:auto-resync' in schedulerHealth.jobs);
}

async function run() {
  await testLivenessAndReadinessOutages();
  await testRedisOutageBehavior();
  await testHttpHealthRoutesAndShutdown();
  console.log('Liveness/readiness split, Redis outage fallbacks, lock skips and budgeted shutdown checks passed');
}

run().then(() => process.exit(0), (error) => {
  console.error(error);
  process.exit(1);
});
