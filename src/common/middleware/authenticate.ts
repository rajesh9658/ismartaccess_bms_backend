import { Request, Response, NextFunction } from 'express';
import { UnauthorizedError } from '../errors/HttpErrors';
import { getUserMeDetails, BMSUser } from '../utils/api-client';
import { redis, redisKey } from '../../config/redis';
import logger from '../utils/logger';
import { JwtService } from '../../modules/identity/application/jwt.service';
import { prisma } from '../../config/prisma';

const jwtService = new JwtService();

/**
 * Extended Request with user info
 */
export interface AuthenticatedRequest extends Request {
  user: BMSUser;
  token: string;
  siteId?: number; // Extracted from user's zone locations (may be absent for root users)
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

    // Create cache key from token hash
    const tokenHash = require('crypto')
      .createHash('md5')
      .update(token)
      .digest('hex');
    const cacheKey = redisKey('auth', tokenHash);

    // Check Redis cache first
    const cached = await redis.get(cacheKey);
    if (cached) {
      const user = JSON.parse(cached) as BMSUser;
      (req as AuthenticatedRequest).user = user;
      (req as AuthenticatedRequest).token = token;
      
      // Extract siteId from user's zone locations
      const siteId = extractSiteIdFromUser(user);
      if (siteId) {
        (req as AuthenticatedRequest).siteId = siteId;
      }
      
      logger.debug(`User authenticated from cache: ${user.email}`);
      return next();
    }

    // 1. Attempt local BMS JWT verification first
    let user: BMSUser | null = null;
    const decodedBmsJwt = jwtService.verifyAccessToken(token);

    if (decodedBmsJwt && decodedBmsJwt.sub) {
      const localUser = await prisma.user.findUnique({ where: { id: decodedBmsJwt.sub } });
      if (localUser && localUser.status === 'ACTIVE') {
        user = {
          id: localUser.id,
          name: localUser.name,
          email: localUser.email,
          roles: [localUser.role],
          permissions: decodedBmsJwt.permissions || [],
          isRootUser: localUser.role === 'SUPER_ADMIN',
          tenantId: localUser.tenantId || undefined,
          organizationId: localUser.sochiotUserId || 0,
          organizationName: 'BMS',
          organizationType: 'SAAS',
          preferredZoneId: null,
          preferredZoneType: null,
          timezone: 'Asia/Kolkata',
          zoneList: (localUser.zoneLocations as any) || [],
        };
      }
    }

    // 2. If not local BMS token, fallback to Sochiot Auth Engine token verification
    if (!user) {
      user = await getUserMeDetails(token);
    }

    if (!user || !user.id) {
      throw new UnauthorizedError('Invalid token or user not found', 'TOKEN_INVALID');
    }

    // Attach to request
    (req as AuthenticatedRequest).user = user;
    (req as AuthenticatedRequest).token = token;

    // Extract siteId from user's zone locations
    const siteId = extractSiteIdFromUser(user);
    if (siteId) {
      (req as AuthenticatedRequest).siteId = siteId;
    }

    // Cache for 5 minutes (300 seconds)
    await redis.set(cacheKey, JSON.stringify(user), 'EX', 300);

    logger.info(`User authenticated: ${user.email} (${user.id})`, {
      role: user.roles[0],
      permissionCount: user.permissions.length,
      isRootUser: user.isRootUser,
      siteId: siteId || 'none',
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
  // 1. Check zoneLocations array (e.g., from local BMS user or request payload)
  const zoneLocations = user.zoneLocations || user.zoneList;
  if (Array.isArray(zoneLocations)) {
    const siteNode = zoneLocations.find((z: any) => {
      const type = (z.zoneNodeType || z.type || '').toUpperCase();
      return type === 'SITE' || type === 'LOCATION';
    });
    if (siteNode) {
      const idStr = siteNode.zoneNodeId || siteNode.id;
      const num = Number(idStr);
      if (!isNaN(num) && num > 0) {
        return num;
      }
    }
  }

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