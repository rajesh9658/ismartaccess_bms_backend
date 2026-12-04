import { pingPostgres } from '../../repositories/health.repository';
import { mongoose } from '../../config/mongo';
import { redis, withTimeout } from '../../config/redis';
import { getConsumerHealth } from '../../consumer/rabbitmq.consumer';
import { getSchedulerHealth } from '../../scheduler';
import { ReportService } from '../../modules/report/report.service';

export interface DependencyCheckResult {
  status: 'up' | 'down';
  latencyMs: number;
  error?: string;
}

export interface ReadinessProbes {
  postgres?: () => Promise<void>;
  redis?: () => Promise<unknown>;
  mongo?: () => Promise<void>;
}

let shuttingDown = false;

export function setShuttingDown(value: boolean): void {
  shuttingDown = value;
}

export function isShuttingDown(): boolean {
  return shuttingDown;
}

async function runProbe(fn: () => Promise<unknown>, timeoutMs: number, label: string): Promise<DependencyCheckResult> {
  const started = Date.now();
  try {
    await withTimeout(fn(), timeoutMs, label);
    return { status: 'up', latencyMs: Date.now() - started };
  } catch (error) {
    return {
      status: 'down',
      latencyMs: Date.now() - started,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function defaultMongoProbe(): Promise<void> {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    throw new Error(`MongoDB readyState=${mongoose.connection.readyState}`);
  }
  await mongoose.connection.db.admin().ping();
}

export function getLivenessPayload() {
  return {
    status: 'ok' as const,
    timestamp: new Date().toISOString(),
  };
}

export async function getReadinessStatus(options?: {
  timeoutMs?: number;
  probes?: ReadinessProbes;
}) {
  const timeoutMs = options?.timeoutMs ?? 1500;
  const timestamp = new Date().toISOString();
  const scheduler = getSchedulerHealth();
  const consumer = getConsumerHealth();
  const workloads = {
    reports: { draining: ReportService.isDraining() },
    scheduler,
    consumer,
  };

  if (shuttingDown) {
    return {
      httpStatus: 503 as const,
      body: {
        status: 'shutting_down' as const,
        timestamp,
        checks: {},
        workloads,
      },
    };
  }

  const [postgres, redisCheck, mongo] = await Promise.all([
    runProbe(options?.probes?.postgres ?? pingPostgres, timeoutMs, 'PostgreSQL readiness'),
    runProbe(options?.probes?.redis ?? (() => redis.ping()), timeoutMs, 'Redis readiness'),
    runProbe(options?.probes?.mongo ?? defaultMongoProbe, timeoutMs, 'MongoDB readiness'),
  ]);

  const criticalDown = postgres.status === 'down' || redisCheck.status === 'down';
  const schedulerIssues = Object.values(scheduler.jobs).some(
    (job) => job.lastStatus === 'partial' || job.lastStatus === 'failed' || job.lastStatus === 'skipped'
  );
  const consumerDegraded = consumer.active && consumer.state !== 'subscribed';
  const degraded = mongo.status === 'down' || schedulerIssues || consumerDegraded;

  const status = criticalDown ? 'not_ready' : degraded ? 'degraded' : 'ready';

  return {
    httpStatus: criticalDown ? (503 as const) : (200 as const),
    body: {
      status,
      timestamp,
      checks: {
        postgres,
        redis: redisCheck,
        mongo,
      },
      workloads,
    },
  };
}
