import crypto from 'crypto';
import { redis, redisKey } from '../../config/redis';
import logger from './logger';

// Lua script to safely release lock only if the token matches
const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("del", KEYS[1])
else
    return 0
end
`;

/**
 * Executes a callback with a distributed Redis lock.
 * If the lock cannot be acquired (held by another instance),
 * it skips execution and returns null.
 *
 * @param lockName - The base name for the lock
 * @param ttlSeconds - Lock TTL in seconds
 * @param fn - Callback to execute when lock is acquired
 */
export async function withDistributedLock<T>(
  lockName: string,
  ttlSeconds: number,
  fn: () => Promise<T>
): Promise<T | null> {
  const key = redisKey('lock', lockName);
  const token = crypto.randomUUID();

  try {
    // SET key token EX ttl NX
    const acquired = await redis.set(key, token, 'EX', ttlSeconds, 'NX');
    if (!acquired) {
      logger.debug(`[DistributedLock] '${lockName}' is currently held by another worker; skipping.`);
      return null;
    }

    try {
      return await fn();
    } finally {
      await redis.eval(RELEASE_LOCK_LUA, 1, key, token).catch((err) => {
        logger.warn(`[DistributedLock] Failed to release lock '${lockName}':`, err);
      });
    }
  } catch (error) {
    logger.error(`[DistributedLock] Error managing lock '${lockName}':`, error);
    return null;
  }
}
