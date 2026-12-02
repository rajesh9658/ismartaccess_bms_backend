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

// Graceful shutdown
process.on('beforeExit', async () => {
  await redis.quit();
});

