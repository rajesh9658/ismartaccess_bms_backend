import { Request, Response, NextFunction } from 'express';
import { ForbiddenError, BadRequestError } from '../errors/HttpErrors';
import { hasPermission, hasAnyPermission } from '../utils/api-client';
import { AuthenticatedRequest } from './authenticate';
import logger from '../utils/logger';
import { redis, redisKey } from '../../config/redis';
import { SiteService } from '../../modules/site/site.service';
import { isValidPermissionCode } from '../../modules/rbac/permissions.registry';
import { permissionResolver } from '../../modules/rbac/permission-resolver';
export { requireSuperAdmin } from './requireSuperAdmin';

let siteServiceInstance: SiteService | null = null;
function getSiteService(): SiteService {
  if (!siteServiceInstance) {
    siteServiceInstance = new SiteService();
  }
  return siteServiceInstance;
}

/**
 * Permission factory middleware - checks if user has required permission
 * Performs boot-time verification that code exists in PERMISSIONS_REGISTRY
 * 
 * @param requiredPermission - Permission required (e.g., 'device:write', 'user:read')
 */
export function requirePermission(requiredPermission: string) {
  // Boot check: validate code at route registration time
  if (!isValidPermissionCode(requiredPermission) && requiredPermission !== '*') {
    throw new Error(
      `[RBAC Boot Check] Unknown permission code '${requiredPermission}'. Register it in permissions.registry.ts.`
    );
  }

  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const authenticatedReq = req as AuthenticatedRequest;

    if (!authenticatedReq.user) {
      return next(new ForbiddenError('Authentication required before permission check', 'AUTH_REQUIRED'));
    }

    try {
      // Resolve permissions via PermissionResolver (60s Redis cache, user active check, role fallback)
      if (authenticatedReq.user.id) {
        const resolved = await permissionResolver.resolve(authenticatedReq.user.id);
        authenticatedReq.user.permissions = resolved;
      }

      if (hasPermission(authenticatedReq.user, requiredPermission)) {
        logger.debug(`Permission granted: ${requiredPermission}`, {
          userId: authenticatedReq.user.id,
          email: authenticatedReq.user.email,
        });
        return next();
      }

      return next(new ForbiddenError(
        `Insufficient permissions. Required: ${requiredPermission}`,
        'INSUFFICIENT_PERMISSIONS'
      ));
    } catch (err) {
      return next(err);
    }
  };
}

/**
 * Check if user has any of the required permissions
 * Performs boot-time verification that each code exists in PERMISSIONS_REGISTRY
 * 
 * @param requiredPermissions - Array of permissions (e.g., ['device:write', 'alarm:read'])
 */
export function requireAnyPermission(requiredPermissions: string[]) {
  // Boot check: validate all codes at route registration time
  for (const perm of requiredPermissions) {
    if (!isValidPermissionCode(perm) && perm !== '*') {
      throw new Error(
        `[RBAC Boot Check] Unknown permission code '${perm}'. Register it in permissions.registry.ts.`
      );
    }
  }

  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const authenticatedReq = req as AuthenticatedRequest;

    if (!authenticatedReq.user) {
      return next(new ForbiddenError('Authentication required before permission check', 'AUTH_REQUIRED'));
    }

    try {
      if (authenticatedReq.user.id) {
        const resolved = await permissionResolver.resolve(authenticatedReq.user.id);
        authenticatedReq.user.permissions = resolved;
      }

      if (hasAnyPermission(authenticatedReq.user, requiredPermissions)) {
        logger.debug(`Permission granted: one of [${requiredPermissions.join(', ')}]`, {
          userId: authenticatedReq.user.id,
        });
        return next();
      }

      return next(new ForbiddenError(
        `Insufficient permissions. Required one of: ${requiredPermissions.join(', ')}`,
        'INSUFFICIENT_PERMISSIONS'
      ));
    } catch (err) {
      return next(err);
    }
  };
}

/**
 * Site access middleware - checks if user can access a specific site/location
 * Validates against user's tenant, company, zone, and assigned sites.
 * Rejects unauthorized cross-tenant requests with 403 Forbidden.
 */
export function requireSiteAccess() {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const authenticatedReq = req as AuthenticatedRequest;
    const user = authenticatedReq.user;

    if (!user) {
      return next(new ForbiddenError('Authentication required before site access check', 'AUTH_REQUIRED'));
    }

    // 1. Super admin has access to all sites across all tenants
    if (
      user.isRootUser ||
      user.roles?.includes('SUPER_ADMIN') ||
      (user as any).role === 'SUPER_ADMIN' ||
      user.permissions?.includes('*')
    ) {
      return next();
    }

    // 2. Extract target siteId from params, query, or body
    const rawSiteId = req.params.siteId || (req.query.siteId as string) || (req.body && (req.body.siteId as string | number));

    // If route doesn't specify a siteId (e.g., global cross-site queries), pass through
    if (rawSiteId === undefined || rawSiteId === null || rawSiteId === '') {
      return next();
    }

    const targetSiteId = Number(rawSiteId);
    if (isNaN(targetSiteId) || targetSiteId <= 0) {
      return next(new BadRequestError(`Invalid siteId '${rawSiteId}'. Must be a positive integer.`, 'INVALID_SITE_ID'));
    }

    try {
      // 3. Check Redis cache for allowed site IDs for this user
      const cacheKey = redisKey('user', 'sites', String(user.id));
      let allowedSiteIds: number[] | null = null;

      try {
        const cached = await redis.get(cacheKey);
        if (cached) {
          allowedSiteIds = JSON.parse(cached);
        }
      } catch (cacheErr) {
        logger.warn('Failed to read user sites from Redis cache', { error: cacheErr });
      }

      if (!allowedSiteIds) {
        // 4. Resolve accessible sites via SiteService
        const siteService = getSiteService();
        const accessibleSites = await siteService.getAccessibleSites(null, user);
        const idSet = new Set<number>();
        for (const site of accessibleSites) {
          if (site.id) idSet.add(Number(site.id));
          if (site.sochiotLocationId) idSet.add(Number(site.sochiotLocationId));
        }
        allowedSiteIds = Array.from(idSet);

        // Cache for 300 seconds (5 minutes)
        try {
          await redis.set(cacheKey, JSON.stringify(allowedSiteIds), 'EX', 300);
        } catch (cacheErr) {
          logger.warn('Failed to cache user sites in Redis', { error: cacheErr });
        }
      }

      // 5. Verify targetSiteId is in allowedSiteIds
      if (!allowedSiteIds.includes(targetSiteId)) {
        logger.warn(`BOLA / IDOR access blocked: User ${user.id} (${user.email}) attempted to access unauthorized site ${targetSiteId}`);
        return next(new ForbiddenError(`Access denied to site ${targetSiteId}`, 'FORBIDDEN_SITE_ACCESS'));
      }

      authenticatedReq.siteId = targetSiteId;
      logger.debug(`Site access verified: User ${user.id} -> Site ${targetSiteId}`);
      next();
    } catch (err) {
      logger.error('Error verifying site access:', err);
      next(err);
    }
  };
}