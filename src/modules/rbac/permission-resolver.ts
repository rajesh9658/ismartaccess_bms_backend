import { redis, redisKey } from '../../config/redis';
import { expandPermissions } from './permissions.registry';
import { UnauthorizedError } from '../../common/errors/HttpErrors';
import logger from '../../common/utils/logger';
import { userRepository } from '../user/user.repository';
import { roleRepository } from './role.repository';
import { apiKeyRepository } from '../identity/infrastructure/repositories/api-key.repository';

export interface CachedUserPermissions {
  status: string;
  permissions: string[];
}

export class PermissionResolver {
  private readonly CACHE_TTL_SECONDS = 60;

  /**
   * Resolves the full effective permission set for a user.
   * Checks 60s Redis cache, falls back to DB, verifies user ACTIVE status,
   * falls back to predefined role for user.role enum if roleId is null,
   * and expands implies codes in memory.
   */
  async resolve(userId: string): Promise<string[]> {
    // Input guard: reject null, undefined, non-string, or empty userId
    if (!userId || typeof userId !== 'string' || userId.trim() === '') {
      throw new UnauthorizedError('Invalid user identifier', 'USER_NOT_FOUND');
    }

    if (userId.startsWith('svc:')) {
      const keyRecord = await apiKeyRepository.findActiveScopeById(userId.slice(4));
      if (
        !keyRecord ||
        !keyRecord.isActive ||
        keyRecord.revokedAt !== null ||
        (keyRecord.expiresAt && keyRecord.expiresAt.getTime() <= Date.now())
      ) {
        throw new UnauthorizedError('API key is invalid or inactive', 'API_KEY_INVALID');
      }
      const rawPerms = Array.isArray(keyRecord.permissions) ? keyRecord.permissions : [];
      return rawPerms.filter(
        (p): p is string => typeof p === 'string' && p !== '*' && !p.endsWith(':*')
      );
    }

    const cacheKey = redisKey('rbac', 'user', userId);

    // 1. Check Redis cache
    try {
      const cached = await redis.get(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached) as CachedUserPermissions;
        if (parsed.status !== 'ACTIVE') {
          throw new UnauthorizedError(
            'User account is inactive or disabled',
            'ACCOUNT_INACTIVE'
          );
        }
        return parsed.permissions;
      }
    } catch (err) {
      if (err instanceof UnauthorizedError) throw err;
      logger.warn('Failed to read RBAC permissions from Redis, reading DB', {
        userId,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    // 2. Query user with assigned role from database
    const user = await userRepository.findUserWithRoleAndPermissions(userId);

    if (!user) {
      throw new UnauthorizedError('User not found', 'USER_NOT_FOUND');
    }

    if (user.status !== 'ACTIVE') {
      // Never cache inactive status
      throw new UnauthorizedError(
        'User account is inactive or disabled',
        'ACCOUNT_INACTIVE'
      );
    }

    let permissions: string[] = [];
    let shouldCache = false;

    // 3. SuperAdmin code-level bypass check
    if (
      user.role === 'SUPER_ADMIN' ||
      (user.assignedRole && user.assignedRole.name === 'SUPER_ADMIN')
    ) {
      permissions = ['*'];
      shouldCache = true;
    } else if (user.roleId && user.assignedRole && !user.assignedRole.isDeleted) {
      // 4. Role assigned directly
      const rawCodes = user.assignedRole.rolePermissions
        .filter((rp) => rp.permission && rp.permission.isActive)
        .map((rp) => rp.permission.code);
      permissions = expandPermissions(rawCodes);
      if (permissions.length > 0) {
        shouldCache = true;
      } else {
        logger.warn('User assigned role has empty permissions; not caching', {
          userId,
          roleId: user.roleId,
        });
      }
    } else {
      // 5. Fallback: resolve to matching predefined system role by user.role enum
      const predefinedRole = await roleRepository.findPredefinedByName(user.role);

      if (predefinedRole) {
        const rawCodes = predefinedRole.rolePermissions
          .filter((rp) => rp.permission && rp.permission.isActive)
          .map((rp) => rp.permission.code);
        permissions = expandPermissions(rawCodes);
        if (permissions.length > 0) {
          shouldCache = true;
        } else {
          logger.warn('Predefined role has empty permissions; not caching', {
            userId,
            role: user.role,
          });
        }
      } else {
        // Missing predefined role fallback: NEVER cache, log an error
        logger.error('Missing predefined role for user role enum; falling back to device:read without caching', {
          userId,
          role: user.role,
        });
        permissions = ['device:read'];
        shouldCache = false;
      }
    }

    // 6. Cache resolved permissions in Redis:
    // Cache ONLY a fully resolved ACTIVE result with a non-empty permission set from the real role row
    if (shouldCache && user.status === 'ACTIVE' && permissions.length > 0) {
      try {
        await redis.set(
          cacheKey,
          JSON.stringify({ status: user.status, permissions }),
          'EX',
          this.CACHE_TTL_SECONDS
        );
      } catch (err) {
        logger.warn('Failed to cache RBAC permissions in Redis', {
          userId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return permissions;
  }

  /**
   * Invalidate cached permissions and site access for a specific user.
   */
  async invalidateUser(userId: string): Promise<void> {
    const keys = [
      redisKey('rbac', 'user', userId),
      redisKey('user', 'sites', userId),
    ];

    try {
      await Promise.all(keys.map((k) => redis.del(k)));
      logger.debug(`Invalidated RBAC cache for user ${userId}`);
    } catch (err) {
      logger.warn(`Failed to invalidate RBAC cache for user ${userId}:`, err);
    }
  }

  /**
   * Invalidate cached permissions for all users assigned to a given roleId.
   */
  async invalidateRole(roleId: string): Promise<void> {
    try {
      const userIds = await userRepository.findUserIdsByRoleId(roleId);

      await Promise.all(userIds.map((id) => this.invalidateUser(id)));
      logger.info(
        `Invalidated RBAC cache for ${userIds.length} users with roleId ${roleId}`
      );
    } catch (err) {
      logger.warn(`Failed to invalidate RBAC cache for roleId ${roleId}:`, err);
    }
  }

  /**
   * SCAN-based deletion of keys matching patterns (e.g. bms:auth:* and bms:rbac:*)
   */
  async scanDelete(pattern: string): Promise<number> {
    let cursor = '0';
    let count = 0;
    try {
      do {
        const [nextCursor, keys] = await redis.scan(
          cursor,
          'MATCH',
          pattern,
          'COUNT',
          100
        );
        cursor = nextCursor;
        if (keys.length > 0) {
          await redis.del(...keys);
          count += keys.length;
        }
      } while (cursor !== '0');
      logger.info(`SCAN deleted ${count} keys matching ${pattern}`);
    } catch (err) {
      logger.warn(`Failed SCAN deletion for pattern ${pattern}:`, err);
    }
    return count;
  }
}

export const permissionResolver = new PermissionResolver();
