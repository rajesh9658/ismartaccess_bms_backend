
import { redis, redisKey } from '../../../config/redis';
import logger from '../../../common/utils/logger';

export interface LockoutConfig {
  maxAttempts: number;
  lockDurations: number[]; // seconds per attempt count
}

const DEFAULT_CONFIG: LockoutConfig = {
  maxAttempts: 6,
  lockDurations: [
    0,      // 1-2 attempts: no lock
    60,     // 3 attempts: 1 minute
    300,    // 4 attempts: 5 minutes
    900,    // 5 attempts: 15 minutes
    3600,   // 6+ attempts: 1 hour
  ],
};

export class AccountLockoutService {
  private config: LockoutConfig;

  constructor(config: LockoutConfig = DEFAULT_CONFIG) {
    this.config = config;
  }

  /**
   * Record a failed login attempt
   * Returns lock duration if account should be locked
   */
  async recordFailedAttempt(email: string): Promise<{
    attempts: number;
    locked: boolean;
    lockDuration: number;
    remainingAttempts: number;
  }> {
    const key = redisKey('lockout', email);
    
    // Increment attempts atomically with TTL via Redis multi to avoid permanent key leaks
    const results = await redis
      .multi()
      .incr(key)
      .expire(key, 86400)
      .exec();

    const attempts = Number(results?.[0]?.[1]) || 1;

    // Calculate lock duration based on attempts
    const lockDuration = this.getLockDuration(attempts);
    const locked = lockDuration > 0;

    if (locked) {
      // Store lock duration with TTL
      const lockKey = redisKey('lockout', email, 'lock');
      await redis.setex(lockKey, lockDuration, String(lockDuration));
      
      logger.warn(`Account locked`, {
        email,
        attempts,
        lockDuration,
      });
    }

    return {
      attempts,
      locked,
      lockDuration,
      remainingAttempts: Math.max(0, this.config.maxAttempts - attempts),
    };
  }

  /**
   * Check if account is locked
   */
  async isLocked(email: string): Promise<{
    locked: boolean;
    remainingLockTime: number;
    attempts: number;
  }> {
    const attempts = await this.getAttemptCount(email);
    const lockKey = redisKey('lockout', email, 'lock');
    const lockTTL = await redis.ttl(lockKey);

    if (lockTTL > 0) {
      return {
        locked: true,
        remainingLockTime: lockTTL,
        attempts,
      };
    }

    return {
      locked: false,
      remainingLockTime: 0,
      attempts,
    };
  }

  /**
   * Reset lockout on successful login
   */
  async reset(email: string): Promise<void> {
    const key = redisKey('lockout', email);
    const lockKey = redisKey('lockout', email, 'lock');
    
    await Promise.all([
      redis.del(key),
      redis.del(lockKey),
    ]);

    logger.debug(`Lockout reset`, { email });
  }

  /**
   * Get attempt count
   */
  async getAttemptCount(email: string): Promise<number> {
    const key = redisKey('lockout', email);
    const attempts = await redis.get(key);
    return attempts ? parseInt(attempts) : 0;
  }

  /**
   * Get lock duration based on attempt count
   */
  private getLockDuration(attempts: number): number {
    // attempts: 1-2 → index 0, 3 → index 1, 4 → index 2, 5 → index 3, 6+ → index 4
    const index = Math.min(
      Math.max(0, attempts - 1),
      this.config.lockDurations.length - 1
    );
    return this.config.lockDurations[index] || 0;
  }

  /**
   * Get remaining attempts before lockout
   */
  getRemainingAttempts(attempts: number): number {
    return Math.max(0, this.config.maxAttempts - attempts);
  }
}

// Singleton instance
export const accountLockout = new AccountLockoutService();