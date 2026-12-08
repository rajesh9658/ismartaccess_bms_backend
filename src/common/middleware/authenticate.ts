import { Request, Response, NextFunction } from 'express';
import { ForbiddenError, UnauthorizedError } from '../errors/HttpErrors';
import { BMSUser } from '../utils/api-client';
import { redis, redisKey } from '../../config/redis';
import logger from '../utils/logger';
import { JwtService } from '../../modules/identity/application/jwt.service';
import { apiKeyService, type AuthenticatedApiKeyContext } from '../../modules/identity/application/api-key.service';
import { userRepository } from '../../modules/user/user.repository';
import { findMatchingServicePolicy } from '../../modules/service-auth/service-access.policy';

const jwtService = new JwtService();

/**
 * Extended Request with user info
 */
export interface AuthenticatedRequest extends Request {
  user: BMSUser;
  token: string;
  siteId?: number; // Extracted from user's zone locations (may be absent for root users)
  apiKey?: AuthenticatedApiKeyContext;
}

/**
 * Authentication middleware - validates JWT via auth engine
 * 
 * Flow:
 * 1. Extract Bearer token from Authorization header
 * 2. Check Redis cache for user info
 * 3. If not cached, call auth engine /api/auth-engine/user/me
 * 4. Cache user info for 5 minutes
 * 5. Attach user to request object
 * 6. Extract siteId from user's zone locations
 */
export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // Check for inbound API key via X-API-Key header
    const rawApiKeyHeader = req.headers['x-api-key'];
    if (rawApiKeyHeader !== undefined) {
      if (typeof rawApiKeyHeader !== 'string') {
        throw new UnauthorizedError('Invalid API key header', 'API_KEY_INVALID');
      }

      const { user, apiKey } = await apiKeyService.authenticateRawKey(rawApiKeyHeader);
      (req as AuthenticatedRequest).user = user;
      (req as AuthenticatedRequest).token = '';
      (req as AuthenticatedRequest).apiKey = apiKey;

      // Deny-by-default for service identities: only explicitly approved endpoints are reachable
      if (apiKey.serviceIdentity) {
        const tenantHeader = req.headers['x-tenant-id'];
        if (tenantHeader !== undefined) {
          if (typeof tenantHeader !== 'string' || tenantHeader.trim() !== apiKey.tenantId) {
            throw new ForbiddenError(
              'X-Tenant-Id header does not match API key tenant scope',
              'FORBIDDEN_TENANT_ACCESS'
            );
          }
        }

        const policy = findMatchingServicePolicy(req.method, req.originalUrl || req.url);
        if (!policy) {
          throw new ForbiddenError(
            'Endpoint is not approved for service API key access',
            'SERVICE_ENDPOINT_FORBIDDEN'
          );
        }
        if (!policy.allowedServices.includes(apiKey.serviceIdentity)) {
          throw new ForbiddenError(
            `Service '${apiKey.serviceIdentity}' is not permitted to access this endpoint`,
            'SERVICE_IDENTITY_FORBIDDEN'
          );
        }
      }

      return next();
    }

    // Extract token from Authorization header
    let authHeader = req.headers.authorization || req.headers['Authorization'] as string;
    
    // Handle WebSocket connections (sec-websocket-protocol)
    if (!authHeader && req.headers['sec-websocket-protocol']) {
      authHeader = req.headers['sec-websocket-protocol'] as string;
    }
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedError('No token provided', 'TOKEN_MISSING');
    }

    const token = authHeader.substring(7); // Remove 'Bearer ' prefix

    // Pure BMS JWT verification
    const decodedBmsJwt = jwtService.verifyAccessToken(token);
    if (!decodedBmsJwt || !decodedBmsJwt.sub) {
      throw new UnauthorizedError('Invalid token or user not found', 'TOKEN_INVALID');
    }

    // Check if token is revoked in Redis blacklist (fails closed with 503 if Redis is unreachable)
    if (await jwtService.isTokenRevoked(token)) {
      throw new UnauthorizedError('Token has been revoked', 'TOKEN_REVOKED');
    }

    // Create cache key from token hash
    const tokenHash = require('crypto')
      .createHash('md5')
      .update(token)
      .digest('hex');
    const cacheKey = redisKey('auth', tokenHash);

    // Check Redis cache first (identity & status only; falls through to DB on Redis failure)
    try {
      const cached = await redis.get(cacheKey);
      if (cached) {
        const cachedAuth = JSON.parse(cached);
        if (cachedAuth.status !== 'ACTIVE') {
          throw new UnauthorizedError('User account is inactive or disabled', 'ACCOUNT_INACTIVE');
        }

        const user: BMSUser = {
          id: cachedAuth.id,
          name: cachedAuth.name,
          email: cachedAuth.email,
          roles: decodedBmsJwt.roles || ['VIEWER'],
          permissions: [], // Decoupled from session cache; resolved strictly via PermissionResolver
          isRootUser: cachedAuth.isRootUser ?? false,
          tenantId: cachedAuth.tenantId || undefined,
          companyId: cachedAuth.companyId || undefined,
          organizationId: cachedAuth.organizationId || 0,
          organizationName: cachedAuth.organizationName || 'BMS',
          organizationType: cachedAuth.organizationType || 'SAAS',
          preferredZoneId: null,
          preferredZoneType: null,
          timezone: cachedAuth.timezone || 'Asia/Kolkata',
          zoneList: [],
        };

        (req as AuthenticatedRequest).user = user;
        (req as AuthenticatedRequest).token = token;

        const siteId = extractSiteIdFromUser(user);
        if (siteId) {
          (req as AuthenticatedRequest).siteId = siteId;
        }
        
        logger.debug(`User authenticated from cache: ${user.email}`);
        return next();
      }
    } catch (cacheErr) {
      if (cacheErr instanceof UnauthorizedError) throw cacheErr;
      logger.warn('Failed to read session cache from Redis, falling through to DB', {
        error: cacheErr instanceof Error ? cacheErr.message : String(cacheErr),
      });
    }

    // DB Fallback
    const localUser = await userRepository.findById(decodedBmsJwt.sub, true);
    if (!localUser) {
      throw new UnauthorizedError('Invalid token or user not found', 'TOKEN_INVALID');
    }

    if (localUser.status !== 'ACTIVE') {
      throw new UnauthorizedError('User account is inactive or disabled', 'ACCOUNT_INACTIVE');
    }

    const user: BMSUser = {
      id: localUser.id,
      name: localUser.name,
      email: localUser.email,
      roles: [localUser.role],
      permissions: [], // Decoupled from session cache; resolved strictly via PermissionResolver
      isRootUser: localUser.role === 'SUPER_ADMIN',
      tenantId: localUser.tenantId || undefined,
      companyId: localUser.companyId || undefined,
      locationRestricted: localUser.locationRestricted,
      organizationId: localUser.sochiotUserId || 0,
      organizationName: 'BMS',
      organizationType: 'SAAS',
      preferredZoneId: null,
      preferredZoneType: null,
      timezone: 'Asia/Kolkata',
    };

    // Attach to request
    (req as AuthenticatedRequest).user = user;
    (req as AuthenticatedRequest).token = token;

    const dbSiteId = extractSiteIdFromUser(user);
    if (dbSiteId) {
      (req as AuthenticatedRequest).siteId = dbSiteId;
    }

    // Cache identity/status only for 5 minutes (300 seconds) - NO roles, permissions, or zone lists
    try {
      const authSessionData = {
        id: localUser.id,
        name: localUser.name,
        email: localUser.email,
        status: localUser.status,
        isRootUser: localUser.role === 'SUPER_ADMIN',
        tenantId: localUser.tenantId || undefined,
        companyId: localUser.companyId || undefined,
        organizationId: localUser.sochiotUserId || 0,
        organizationName: 'BMS',
        organizationType: 'SAAS',
        timezone: 'Asia/Kolkata',
      };
      await redis.set(
        cacheKey,
        JSON.stringify(authSessionData),
        'EX',
        300
      );
    } catch (cacheErr) {
      logger.warn('Failed to cache session in Redis', {
        error: cacheErr instanceof Error ? cacheErr.message : String(cacheErr),
      });
    }

    logger.info(`User authenticated: ${user.email} (${user.id})`, {
      role: user.roles[0],
      isRootUser: user.isRootUser,
    });

    next();
  } catch (error) {
    if (error instanceof Error && error.message === 'UNAUTHORIZED') {
      next(new UnauthorizedError('Token validation failed', 'TOKEN_INVALID'));
    } else {
      next(error);
    }
  }
}

/**
 * Extract siteId from user's zone locations
 * Finds the first location ID from user's zone hierarchy
 */
function extractSiteIdFromUser(user: BMSUser | any): number | null {
  // Find the first location from Sochiot zone hierarchy if available

  // 2. Find the first location from Sochiot zone hierarchy
  if (user.zoneList && Array.isArray(user.zoneList)) {
    for (const zone of user.zoneList) {
      if (zone.locations && zone.locations.length > 0) {
        return zone.locations[0].id;
      }
    }
  }

  return null;
}