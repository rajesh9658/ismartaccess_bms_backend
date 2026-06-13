import { Request, Response, NextFunction } from 'express';
import { UnauthorizedError } from '../errors/HttpErrors';
import { getUserMeDetails, BMSUser } from '../utils/api-client';
import { redis, redisKey } from '../../config/redis';
import logger from '../utils/logger';

/**
 * Extended Request with user info
 */
export interface AuthenticatedRequest extends Request {
  user: BMSUser;
  token: string;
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
      logger.debug(`User authenticated from cache: ${user.email}`);
      return next();
    }

    // Call auth engine to validate token and get user details
    const user = await getUserMeDetails(token);

    if (!user || !user.id) {
      throw new UnauthorizedError('Invalid token or user not found', 'TOKEN_INVALID');
    }

    // Attach to request
    (req as AuthenticatedRequest).user = user;
    (req as AuthenticatedRequest).token = token;

    // Cache for 5 minutes (300 seconds)
    await redis.set(cacheKey, JSON.stringify(user), 'EX', 300);

    logger.info(`User authenticated: ${user.email} (${user.id})`, {
      role: user.roles[0],
      permissionCount: user.permissions.length,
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