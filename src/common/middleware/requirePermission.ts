import { Request, Response, NextFunction } from 'express';
import { ForbiddenError } from '../errors/HttpErrors';
import { hasPermission, hasAnyPermission } from '../utils/api-client';
import { AuthenticatedRequest } from './authenticate';
import logger from '../utils/logger';
import { isValidPermissionCode } from '../../modules/rbac/permissions.registry';
import { permissionResolver } from '../../modules/rbac/permission-resolver';
import { hasExplicitScope } from '../../modules/service-auth/service-access.policy';
export { requireSuperAdmin } from './requireSuperAdmin';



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
      if (authenticatedReq.apiKey) {
        if (authenticatedReq.apiKey.serviceIdentity) {
          authenticatedReq.user.permissions = authenticatedReq.apiKey.permissions;
          if (hasExplicitScope(authenticatedReq.apiKey.permissions, requiredPermission)) {
            return next();
          }
          return next(new ForbiddenError(
            `Insufficient API key scope. Required: ${requiredPermission}`,
            'INSUFFICIENT_SCOPE'
          ));
        }

        // Legacy user API key: enforce user RBAC permissions intersected with non-empty key permissions
        const resolved = await permissionResolver.resolve(authenticatedReq.user.id);
        const keyPerms = authenticatedReq.apiKey.permissions;
        authenticatedReq.user.permissions =
          keyPerms.length > 0
            ? resolved.includes('*')
              ? keyPerms
              : resolved.filter((p) => keyPerms.includes(p))
            : resolved;
      } else if (authenticatedReq.user.id) {
        // Resolve permissions via PermissionResolver (60s Redis cache, user active check, role fallback)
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
      if (authenticatedReq.apiKey) {
        if (authenticatedReq.apiKey.serviceIdentity) {
          authenticatedReq.user.permissions = authenticatedReq.apiKey.permissions;
          if (requiredPermissions.some((perm) => hasExplicitScope(authenticatedReq.apiKey!.permissions, perm))) {
            return next();
          }
          return next(new ForbiddenError(
            `Insufficient API key scope. Required one of: ${requiredPermissions.join(', ')}`,
            'INSUFFICIENT_SCOPE'
          ));
        }

        const resolved = await permissionResolver.resolve(authenticatedReq.user.id);
        const keyPerms = authenticatedReq.apiKey.permissions;
        authenticatedReq.user.permissions =
          keyPerms.length > 0
            ? resolved.includes('*')
              ? keyPerms
              : resolved.filter((p) => keyPerms.includes(p))
            : resolved;
      } else if (authenticatedReq.user.id) {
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

