import { Request, Response, NextFunction } from 'express';
import { ForbiddenError } from '../errors/HttpErrors';
import { isSuperAdminUser } from '../utils/api-client';
import { AuthenticatedRequest } from './authenticate';
import logger from '../utils/logger';

/**
 * SuperAdmin-only guard middleware
 * Used strictly for platform-level management endpoints (e.g. companies, tenants, Sochiot gateway token).
 * This check is a code-level bypass and is never grantable via custom roles.
 */
export function requireSuperAdmin() {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const authenticatedReq = req as AuthenticatedRequest;

    if (!authenticatedReq.user) {
      return next(new ForbiddenError('Authentication required before permission check', 'AUTH_REQUIRED'));
    }

    if (isSuperAdminUser(authenticatedReq.user)) {
      return next();
    }

    logger.warn(`SuperAdmin access denied for user ${authenticatedReq.user.id} (${authenticatedReq.user.email})`);
    return next(
      new ForbiddenError(
        'Access denied: Super Administrator privilege required',
        'SUPER_ADMIN_REQUIRED'
      )
    );
  };
}
