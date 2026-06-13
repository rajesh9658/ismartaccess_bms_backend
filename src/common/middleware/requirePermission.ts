import { Request, Response, NextFunction } from 'express';
import { ForbiddenError } from '../errors/HttpErrors';
import { hasPermission, hasAnyPermission } from '../utils/api-client';
import { AuthenticatedRequest } from './authenticate';
import logger from '../utils/logger';

/**
 * Permission factory middleware - checks if user has required permission
 * 
 * Permissions from auth engine:
 * - PERM_SUPER_ADMIN: Super admin (grants all permissions)
 * - PERM_INST_MANAGE_DEVICE: Can manage devices
 * - PERM_INST_MANAGE_GATEWAY: Can manage gateways
 * - PERM_MANAGE_LOCATIONS: Can manage locations
 * - etc.
 * 
 * @param requiredPermission - Permission required (e.g., 'PERM_INST_MANAGE_DEVICE')
 */
export function requirePermission(requiredPermission: string) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const authenticatedReq = req as AuthenticatedRequest;

    if (!authenticatedReq.user) {
      throw new ForbiddenError('Authentication required before permission check', 'AUTH_REQUIRED');
    }

    if (hasPermission(authenticatedReq.user, requiredPermission)) {
      logger.debug(`Permission granted: ${requiredPermission}`, {
        userId: authenticatedReq.user.id,
        email: authenticatedReq.user.email,
      });
      return next();
    }

    throw new ForbiddenError(
      `Insufficient permissions. Required: ${requiredPermission}`,
      'INSUFFICIENT_PERMISSIONS'
    );
  };
}

/**
 * Check if user has any of the required permissions
 * Useful for endpoints that can be accessed by multiple permission levels
 * 
 * @param requiredPermissions - Array of permissions (e.g., ['PERM_INST_MANAGE_DEVICE', 'PERM_SUPER_ADMIN'])
 */
export function requireAnyPermission(requiredPermissions: string[]) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const authenticatedReq = req as AuthenticatedRequest;

    if (!authenticatedReq.user) {
      throw new ForbiddenError('Authentication required before permission check', 'AUTH_REQUIRED');
    }

    if (hasAnyPermission(authenticatedReq.user, requiredPermissions)) {
      logger.debug(`Permission granted: one of [${requiredPermissions.join(', ')}]`, {
        userId: authenticatedReq.user.id,
      });
      return next();
    }

    throw new ForbiddenError(
      `Insufficient permissions. Required one of: ${requiredPermissions.join(', ')}`,
      'INSUFFICIENT_PERMISSIONS'
    );
  };
}

/**
 * Site access middleware - checks if user can access a specific site/location
 * For now, super admin has access to all sites
 * For non-admin users, we would need to check their location hierarchy
 */
export function requireSiteAccess() {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const authenticatedReq = req as AuthenticatedRequest;
    const siteId = req.params.siteId || req.query.siteId as string;

    if (!authenticatedReq.user) {
      throw new ForbiddenError('Authentication required', 'AUTH_REQUIRED');
    }

    // Super admin has access to all sites
    if (hasPermission(authenticatedReq.user, 'PERM_SUPER_ADMIN')) {
      return next();
    }

    // For non-super admin, we would need to check if the user has access to this site
    // This requires additional API call to auth engine or pre-loading user's accessible locations
    // For now, we'll assume all authenticated non-admin users have access
    // TODO: Implement proper location-based access control
    
    logger.debug(`Site access granted`, {
      userId: authenticatedReq.user.id,
      siteId,
    });
    
    next();
  };
}