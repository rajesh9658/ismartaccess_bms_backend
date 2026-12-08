import jwt from 'jsonwebtoken';
import { createHash } from 'crypto';
import { env } from '../../../config/env';
import { redis, redisKey, withTimeout } from '../../../config/redis';
import logger from '../../../common/utils/logger';
import { ServiceUnavailableError } from '../../../common/errors/HttpErrors';

export interface JwtPayload {
  sub: string;
  email: string;
  roles: string[];
  permissions: string[];
  scopeType?: string;
  scopeId?: string;
  iss?: string;
  aud?: string;
  exp?: number;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export function accessTokenRevocationKey(token: string): string {
  return redisKey('blacklist', 'sha256', createHash('sha256').update(token).digest('hex'));
}

export class JwtService {
  private readonly accessSecret = env.JWT_ACCESS_SECRET || env.JWT_SECRET;
  private readonly refreshSecret = env.JWT_REFRESH_SECRET || env.JWT_SECRET;
  private readonly accessExpiresIn = parseInt(env.JWT_ACCESS_EXPIRY || '900', 10); // 15 minutes
  private readonly refreshExpiresIn = parseInt(env.JWT_REFRESH_EXPIRY || '604800', 10); // 7 days
  private readonly issuer = 'bms-platform';
  private readonly audience = 'bms-api';

  /**
   * Generate access token
   */
  generateAccessToken(payload: Omit<JwtPayload, 'iss' | 'aud'>): string {
    return jwt.sign(
      {
        ...payload,
        iss: this.issuer,
        aud: this.audience,
        type: 'access',
      },
      this.accessSecret,
      { expiresIn: this.accessExpiresIn }
    );
  }

  /**
   * Generate refresh token
   */
  generateRefreshToken(payload: { sub: string; email: string }): string {
    return jwt.sign(
      {
        sub: payload.sub,
        email: payload.email,
        iss: this.issuer,
        aud: this.audience,
        type: 'refresh',
      },
      this.refreshSecret,
      { expiresIn: this.refreshExpiresIn }
    );
  }

  /**
   * Generate both access and refresh tokens
   */
  generateTokenPair(
    userId: string,
    email: string,
    roles: string[],
    permissions: string[],
    scopeType?: string,
    scopeId?: string
  ): TokenPair {
    const payload: Omit<JwtPayload, 'iss' | 'aud'> = {
      sub: userId,
      email,
      roles,
      permissions,
      scopeType,
      scopeId,
    };

    return {
      accessToken: this.generateAccessToken(payload),
      refreshToken: this.generateRefreshToken({ sub: userId, email }),
      expiresIn: this.accessExpiresIn,
    };
  }

  /**
   * Verify access token
   */
  verifyAccessToken(
    token: string,
    options?: { issuer?: string; audience?: string }
  ): JwtPayload | null {
    try {
      const decoded = jwt.verify(token, this.accessSecret, {
        issuer: options?.issuer || this.issuer,
        audience: options?.audience || this.audience,
        algorithms: ['HS256'],
      }) as JwtPayload;

      // Ensure it's an access token
      if ((decoded as any).type !== 'access') {
        return null;
      }

      return decoded;
    } catch (error) {
      logger.debug('Access token verification failed', { error });
      return null;
    }
  }

  /**
   * Verify refresh token
   */
  verifyRefreshToken(token: string): { sub: string; email: string } | null {
    try {
      const decoded = jwt.verify(token, this.refreshSecret, {
        issuer: this.issuer,
        audience: this.audience,
        algorithms: ['HS256'],
      }) as any;

      // Ensure it's a refresh token
      if (decoded.type !== 'refresh') {
        return null;
      }

      return {
        sub: decoded.sub,
        email: decoded.email,
      };
    } catch (error) {
      logger.debug('Refresh token verification failed', { error });
      return null;
    }
  }

  /**
   * Decode token without verification (for debugging)
   */
  decodeToken(token: string): any {
    return jwt.decode(token);
  }

  /**
   * Revoke a token (add to blacklist)
   */
  async revokeToken(token: string, ttl: number = 86400): Promise<void> {
    await redis.set(accessTokenRevocationKey(token), '1', 'EX', ttl);
    logger.debug('Access token revoked');
  }

  /**
   * Check if token is revoked
   * Fails closed with 503 ServiceUnavailableError if Redis is unreachable
   */
  async isTokenRevoked(token: string): Promise<boolean> {
    try {
      // Keep existing revocations effective while legacy entries expire.
      const [hashed, legacy] = await withTimeout(
        redis.mget(accessTokenRevocationKey(token), redisKey('blacklist', token)),
        1500,
        'Redis revocation check'
      );
      return Boolean(hashed || legacy);
    } catch (error) {
      logger.error('Redis error during token revocation check (failing closed)', {
        errorType: error instanceof Error ? error.name : 'UnknownError',
      });
      throw new ServiceUnavailableError(
        'Authentication service temporarily unavailable',
        'AUTH_SERVICE_UNAVAILABLE'
      );
    }
  }

  /**
   * Get token expiration time in seconds
   */
  getAccessTokenExpiry(): number {
    return this.accessExpiresIn;
  }

  /**
   * Get refresh token expiration time in seconds
   */
  getRefreshTokenExpiry(): number {
    return this.refreshExpiresIn;
  }
}
