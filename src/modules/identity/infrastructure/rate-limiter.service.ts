import { redis, redisKey } from '../../../config/redis';
import logger from '../../../common/utils/logger';

export interface RateLimitConfig {
  windowSeconds: number;
  maxRequests: number;
  blockDurationSeconds?: number; // Optional: block after exceeding
}

export class RateLimiterService {
  private readonly LUA_SCRIPT = `
    -- KEYS[1]: rate limit key
    -- ARGV[1]: window in seconds
    -- ARGV[2]: limit
    -- ARGV[3]: current timestamp
    -- ARGV[4]: block duration in seconds (optional)
    
    local key = KEYS[1]
    local window = tonumber(ARGV[1])
    local limit = tonumber(ARGV[2])
    local now = tonumber(ARGV[3])
    local block_duration = tonumber(ARGV[4] or 0)
    
    -- Check if blocked
    local block_key = key .. ':block'
    if block_duration > 0 then
      local blocked_until = redis.call('GET', block_key)
      if blocked_until and tonumber(blocked_until) > now then
        return {0, limit, tonumber(blocked_until) - now}
      end
    end
    
    -- Clean old entries
    redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
    
    -- Count current window
    local count = redis.call('ZCARD', key)
    
    if count < limit then
      -- Add current request
      local request_id = now .. ':' .. math.random(1, 1000000)
      redis.call('ZADD', key, now, request_id)
      redis.call('EXPIRE', key, window)
      return {count + 1, limit, 0}
    else
      -- Rate limited - set block if configured
      if block_duration > 0 then
        local blocked_until = now + block_duration
        redis.call('SETEX', block_key, block_duration, blocked_until)
        return {count, limit, block_duration}
      end
      return {count, limit, 0}
    end
  `;

  private scriptSha: string | null = null;

  constructor() {
    this.loadScript();
  }

  private async loadScript(): Promise<void> {
    try {
      this.scriptSha = (await redis.script('LOAD', this.LUA_SCRIPT)) as string;
      logger.info('Rate limiter Lua script loaded');
    } catch (error) {
      logger.error('Failed to load rate limiter script', { error });
      this.scriptSha = null;
    }
  }

  /**
   * Check if request is allowed by rate limiter
   */
  async check(
    identifier: string,
    config: RateLimitConfig
  ): Promise<{
    allowed: boolean;
    remaining: number;
    limit: number;
    retryAfter?: number;
    blockedFor?: number;
  }> {
    const key = redisKey('ratelimit', identifier);
    const now = Math.floor(Date.now() / 1000);

    try {
      let result: number[];

      if (this.scriptSha) {
        // Use cached Lua script
        result = (await redis.evalsha(
          this.scriptSha,
          1,
          key,
          String(config.windowSeconds),
          String(config.maxRequests),
          String(now),
          String(config.blockDurationSeconds || 0)
        )) as number[];
      } else {
        // Fallback to individual commands
        result = await this.fallbackCheck(key, config, now);
      }

      const [count, limit, blocked] = result;

      return {
        allowed: count <= limit && blocked === 0,
        remaining: Math.max(0, limit - count),
        limit,
        retryAfter: blocked > 0 ? blocked : 0,
        blockedFor: blocked,
      };

    } catch (error) {
      logger.error('Rate limiter error', { identifier, error });
      // Fail open - allow request if rate limiter fails
      return {
        allowed: true,
        remaining: config.maxRequests,
        limit: config.maxRequests,
      };
    }
  }

  /**
   * Fallback rate limit check using individual Redis commands
   */
  private async fallbackCheck(
    key: string,
    config: RateLimitConfig,
    now: number
  ): Promise<number[]> {
    const blockKey = key + ':block';

    // Check if blocked
    if (config.blockDurationSeconds) {
      const blockedUntil = await redis.get(blockKey);
      if (blockedUntil && parseInt(blockedUntil) > now) {
        return [config.maxRequests, config.maxRequests, parseInt(blockedUntil) - now];
      }
    }

    // Clean old entries
    await redis.zremrangebyscore(key, 0, now - config.windowSeconds);

    // Count current window
    const count = await redis.zcard(key);

    if (count < config.maxRequests) {
      // Add current request
      const requestId = `${now}:${Math.random().toString(36).substring(2, 8)}`;
      await redis.zadd(key, now, requestId);
      await redis.expire(key, config.windowSeconds);
      return [count + 1, config.maxRequests, 0];
    }

    // Rate limited - set block if configured
    if (config.blockDurationSeconds) {
      const blockedUntil = now + config.blockDurationSeconds;
      await redis.setex(blockKey, config.blockDurationSeconds, String(blockedUntil));
      return [count, config.maxRequests, config.blockDurationSeconds];
    }

    return [count, config.maxRequests, 0];
  }

  /**
   * Reset rate limit for an identifier
   */
  async reset(identifier: string): Promise<void> {
    const key = redisKey('ratelimit', identifier);
    await redis.del(key);
    await redis.del(key + ':block');
  }

  /**
   * Get current rate limit status
   */
  async getStatus(identifier: string, windowSeconds: number): Promise<{
    current: number;
    limit: number;
    remaining: number;
  }> {
    const key = redisKey('ratelimit', identifier);
    const now = Math.floor(Date.now() / 1000);
    
    // Clean old entries and count
    await redis.zremrangebyscore(key, 0, now - windowSeconds);
    const count = await redis.zcard(key);

    return {
      current: count,
      limit: 0, // Will be set by caller
      remaining: 0,
    };
  }
}

// Singleton instance
export const rateLimiter = new RateLimiterService();