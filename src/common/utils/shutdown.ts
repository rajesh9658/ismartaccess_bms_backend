import type http from 'node:http';
import { setShuttingDown } from './health';
import { withTimeout } from '../../config/redis';
import logger from './logger';

export interface ShutdownHooks {
  closeGateway?: () => Promise<unknown>;
  closeServer?: (server: http.Server) => Promise<void>;
  server?: http.Server | null;
  stopScheduler?: () => void;
  drainWorker?: () => Promise<unknown>;
  disconnectPostgres?: () => Promise<unknown>;
  disconnectMongo?: () => Promise<unknown>;
  quitRedis?: () => Promise<unknown>;
}

export interface ShutdownBudgets {
  totalMs?: number;
  webDrainMs?: number;
  workerDrainMs?: number;
  disconnectMs?: number;
}

export interface ShutdownResult {
  completed: boolean;
  timedOut: boolean;
}

async function defaultCloseServer(server: http.Server): Promise<void> {
  server.closeIdleConnections?.();
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

async function runBudgeted(label: string, ms: number, fn: () => Promise<unknown>): Promise<boolean> {
  try {
    await withTimeout(fn(), ms, label);
    return true;
  } catch (error) {
    logger.warn(`${label} did not finish cleanly within budget`, {
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

export async function executeGracefulShutdown(
  hooks: ShutdownHooks,
  budgets: ShutdownBudgets = {}
): Promise<ShutdownResult> {
  const totalMs = budgets.totalMs ?? 30_000;
  const webDrainMs = budgets.webDrainMs ?? 10_000;
  const workerDrainMs = budgets.workerDrainMs ?? 15_000;
  const disconnectMs = budgets.disconnectMs ?? 5_000;

  setShuttingDown(true);

  const work = (async () => {
    const webTasks: Promise<unknown>[] = [];
    if (hooks.closeGateway) webTasks.push(hooks.closeGateway());
    if (hooks.server) {
      const closeServer = hooks.closeServer ?? defaultCloseServer;
      webTasks.push(closeServer(hooks.server));
    }
    if (webTasks.length > 0) {
      await runBudgeted('Web/Socket.IO drain', webDrainMs, () => Promise.allSettled(webTasks));
    }

    hooks.stopScheduler?.();
    if (hooks.drainWorker) {
      await runBudgeted('Worker drain', workerDrainMs, hooks.drainWorker);
    }

    const disconnectTasks: Promise<unknown>[] = [];
    if (hooks.disconnectPostgres) disconnectTasks.push(hooks.disconnectPostgres());
    if (hooks.disconnectMongo) disconnectTasks.push(hooks.disconnectMongo());
    if (hooks.quitRedis) disconnectTasks.push(hooks.quitRedis());
    if (disconnectTasks.length > 0) {
      await runBudgeted('Datastore disconnect', disconnectMs, () => Promise.allSettled(disconnectTasks));
    }
  })();

  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Graceful shutdown exceeded ${totalMs}ms`)), totalMs);
        timer.unref();
      }),
    ]);
    return { completed: true, timedOut: false };
  } catch (error) {
    logger.error('Graceful shutdown timeout reached', {
      error: error instanceof Error ? error.message : String(error),
    });
    return { completed: false, timedOut: true };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
