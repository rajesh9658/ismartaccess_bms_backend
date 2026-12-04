import Redis from 'ioredis';
import logger from '../common/utils/logger';
import { env } from './env';

/**
 * Redis client - shared with auth service
 * All BMS keys MUST use the bms: prefix via redisKey() helper
 * Never store keys without prefix
 */
export const redis = new Redis({
  host: env.REDIS_HOST,
  port: env.REDIS_PORT,
  db: env.REDIS_DB ?? 0,
  username: env.REDIS_USERNAME || undefined,
  password: env.REDIS_PASSWORD || undefined,
  tls: env.REDIS_TLS ? {
    rejectUnauthorized: true,
    ...(env.REDIS_TLS_SERVER_NAME ? { servername: env.REDIS_TLS_SERVER_NAME } : {}),
  } : undefined,
  retryStrategy: (times) => {
    const delay = Math.min(times * 50, 2000);
    logger.warn(`Redis reconnecting in ${delay}ms (attempt ${times})`);
    return delay;
  },
  maxRetriesPerRequest: 3,
});

// Connection event handlers
redis.on('connect', () => {
  logger.info('✅ Redis connected successfully');
});

redis.on('error', (err) => {
  logger.error('Redis connection error:', err);
});

redis.on('close', () => {
  logger.warn('Redis connection closed');
});

/**
 * Builds a namespaced Redis key with 'bms:' prefix
 * All BMS keys must use this helper to ensure isolation
 * 
 * @param parts - Key parts to join with colon separator
 * @returns Namespaced key string (e.g., "bms:dev:123")
 * 
 * @example
 * redisKey('dev', '123') // returns "bms:dev:123"
 * redisKey('lastseen', device.id) // returns "bms:lastseen:abc123"
 */
export const redisKey = (...parts: string[]): string => {
  return `bms:${parts.join(':')}`;
};

export async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
        timer.unref();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function safeRedisGet(key: string, timeoutMs = 500): Promise<string | null> {
  try {
    return await withTimeout(redis.get(key), timeoutMs, 'Redis GET');
  } catch (err) {
    logger.warn('Redis cache read failed, falling back', {
      key,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

export async function safeRedisSet(
  key: string,
  value: string,
  ttlSeconds: number,
  timeoutMs = 500
): Promise<void> {
  try {
    await withTimeout(redis.set(key, value, 'EX', ttlSeconds), timeoutMs, 'Redis SET');
  } catch (err) {
    logger.warn('Redis cache write failed, continuing without cache', {
      key,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function safeRedisDel(...keys: string[]): Promise<void> {
  const validKeys = keys.filter(Boolean);
  if (validKeys.length === 0) return;
  try {
    await withTimeout(redis.del(...validKeys), 500, 'Redis DEL');
  } catch (err) {
    logger.warn('Redis cache invalidation failed', {
      keys: validKeys,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function quitRedisSafely(
  client: Pick<Redis, 'quit' | 'disconnect'> | null | undefined,
  timeoutMs = 2000
): Promise<void> {
  if (!client) return;
  try {
    await withTimeout(client.quit(), timeoutMs, 'Redis quit');
  } catch {
    client.disconnect();
  }
}

// Graceful shutdown
process.on('beforeExit', async () => {
  await redis.quit();
});

