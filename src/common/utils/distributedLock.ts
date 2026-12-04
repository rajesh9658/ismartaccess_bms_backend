import crypto from 'crypto';
import { redis, redisKey, withTimeout } from '../../config/redis';
import logger from './logger';

// Lua script to safely release lock only if the token matches
const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("del", KEYS[1])
else
    return 0
end
`;

export type DistributedLockResult<T> =
  | { status: 'executed'; value: T }
  | { status: 'skipped'; reason: 'lock_held' | 'lock_unavailable'; error?: string };

/**
 * Executes a callback with a distributed Redis lock, returning whether it ran or why it skipped.
 */
export async function tryWithDistributedLock<T>(
  lockName: string,
  ttlSeconds: number,
  fn: () => Promise<T>,
  lockTimeoutMs = 1500
): Promise<DistributedLockResult<T>> {
  const key = redisKey('lock', lockName);
  const token = crypto.randomUUID();

  let acquired: string | null;
  try {
    acquired = await withTimeout(
      redis.set(key, token, 'EX', ttlSeconds, 'NX'),
      lockTimeoutMs,
      `Distributed lock '${lockName}'`
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error(`[DistributedLock] Error acquiring lock '${lockName}':`, error);
    return { status: 'skipped', reason: 'lock_unavailable', error: message };
  }

  if (!acquired) {
    logger.debug(`[DistributedLock] '${lockName}' is currently held by another worker; skipping.`);
    return { status: 'skipped', reason: 'lock_held' };
  }

  try {
    return { status: 'executed', value: await fn() };
  } finally {
    await withTimeout(
      redis.eval(RELEASE_LOCK_LUA, 1, key, token),
      lockTimeoutMs,
      `Distributed lock release '${lockName}'`
    ).catch((err) => {
      logger.warn(`[DistributedLock] Failed to release lock '${lockName}':`, err);
    });
  }
}

/**
 * Executes a callback with a distributed Redis lock.
 * If the lock cannot be acquired (held by another instance or Redis error),
 * it skips execution and returns null.
 */
export async function withDistributedLock<T>(
  lockName: string,
  ttlSeconds: number,
  fn: () => Promise<T>
): Promise<T | null> {
  const result = await tryWithDistributedLock(lockName, ttlSeconds, fn);
  return result.status === 'executed' ? result.value : null;
}
