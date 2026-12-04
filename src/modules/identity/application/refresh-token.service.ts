import * as crypto from 'crypto';
import { prisma } from '../../../config/prisma';
import { RefreshTokenRepository } from '../infrastructure/repositories/refresh-token.repository';
import logger from '../../../common/utils/logger';

export class RefreshTokenService {
  private readonly repository: RefreshTokenRepository;

  constructor() {
    this.repository = new RefreshTokenRepository();
  }

  /**
   * Generate a new refresh token (raw + hashed)
   */
  generate(): { raw: string; hash: string } {
    const raw = crypto.randomBytes(48).toString('hex'); // 96 characters
    const hash = this.hashToken(raw);
    return { raw, hash };
  }

  /**
   * Hash a refresh token using SHA-256
   */
  hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  /**
   * Create a refresh token in database (stores hash only)
   */
  async create(
    userId: string,
    rawToken: string,
    expiresAt: Date,
    userAgent?: string,
    ipAddress?: string
  ) {
    const hash = this.hashToken(rawToken);
    
    return this.repository.create(
      userId,
      hash, // Store hash, not raw token
      expiresAt,
      userAgent,
      ipAddress
    );
  }

  /**
   * Validate a refresh token against stored hash
   */
  async validate(rawToken: string): Promise<{
    valid: boolean;
    tokenId?: string;
    userId?: string;
    error?: string;
  }> {
    const hash = this.hashToken(rawToken);
    
    // Find token by hash
    const token = await this.repository.findByToken(hash);

    if (!token) {
      return { valid: false, error: 'TOKEN_NOT_FOUND' };
    }

    // Check if revoked
    if (token.revoked) {
      return { valid: false, error: 'TOKEN_REVOKED' };
    }

    // Check if expired
    if (token.expiresAt <= new Date()) {
      return { valid: false, error: 'TOKEN_EXPIRED' };
    }

    return {
      valid: true,
      tokenId: token.id,
      userId: token.userId,
    };
  }

  /**
   * Rotate refresh token (revoke old, create new)
   * Implements Refresh Token Rotation with reuse detection
   */
  async rotate(
    rawToken: string,
    userAgent?: string,
    ipAddress?: string
  ): Promise<{
    success: boolean;
    newRawToken?: string;
    userId?: string;
    error?: string;
  }> {
    // 1. Validate token
    const validation = await this.validate(rawToken);
    
    if (!validation.valid) {
      // Detect token reuse attempt (if token exists but is revoked/expired)
      const hash = this.hashToken(rawToken);
      const existing = validation.error === 'TOKEN_REVOKED' ? await this.repository.findByToken(hash) : null;

      if (existing && existing.revoked) {
        // Token reuse detected! Revoke ALL tokens for this user
        await this.repository.revokeAllForUser(existing.userId);
        await this.logSecurityEvent(
          existing.userId,
          'REFRESH_TOKEN_REUSE_DETECTED',
          { ipAddress, userAgent }
        );
        logger.warn('Refresh token reuse detected, revoking all tokens', {
          userId: existing.userId,
          ipAddress,
        });
        return { success: false, error: 'TOKEN_REUSE_DETECTED' };
      }

      return { success: false, error: validation.error };
    }

    const userId = validation.userId!;
    const oldTokenId = validation.tokenId!;

    // Consume the old token and persist the replacement in one transaction.
    const { raw: newRawToken, hash: newHash } = this.generate();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

    const replaced = await this.repository.replaceActive(
      { id: oldTokenId, userId }, { token: newHash, expiresAt, userAgent, ipAddress }
    );
    if (!replaced) return { success: false, error: 'TOKEN_REVOKED' };

    // 5. Clean up old tokens (keep last 10)
    await this.repository.cleanupOldTokens(userId, 10).catch(error => {
      logger.warn('Failed to clean up old refresh tokens after rotation', { userId, error });
    });

    logger.debug('Refresh token rotated', {
      userId,
      oldTokenId,
      ipAddress,
    });

    return {
      success: true,
      newRawToken,
      userId,
    };
  }

  /**
   * Revoke all tokens for a user
   */
  async revokeAllForUser(userId: string): Promise<void> {
    await this.repository.revokeAllForUser(userId);
    logger.info('All refresh tokens revoked for user', { userId });
  }

  /**
   * Revoke a specific token (by raw token, token hash, or record ID)
   */
  async revoke(tokenOrId: string): Promise<void> {
    if (!tokenOrId) return;

    // 1. Try treating as raw token -> hash
    const hash = this.hashToken(tokenOrId);
    const byHash = await this.repository.revokeByToken(hash);
    if (byHash) {
      logger.debug('Refresh token revoked by raw token hash', { id: byHash.id });
      return;
    }

    // 2. Try treating as already-hashed token
    const byExact = await this.repository.revokeByToken(tokenOrId);
    if (byExact) {
      logger.debug('Refresh token revoked by exact hash', { id: byExact.id });
      return;
    }

    // 3. Fallback to record ID
    try {
      await this.repository.revoke(tokenOrId);
      logger.debug('Refresh token revoked by record ID', { tokenId: tokenOrId });
    } catch {
      logger.debug('Refresh token record not found for revocation', { tokenOrId });
    }
  }

  /**
   * Log security events safely without triggering site/device FK violations
   */
  private async logSecurityEvent(
    userId: string,
    event: string,
    details: any
  ): Promise<void> {
    try {
      logger.warn(`[SECURITY_EVENT] ${event}`, { userId, ...details });
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { email: true },
      });
      if (user) {
        await prisma.loginHistory.create({
          data: {
            userId,
            email: user.email,
            success: false,
            message: `[SECURITY_EVENT] ${event}: ${JSON.stringify(details || {})}`,
            ipAddress: details?.ipAddress,
            userAgent: details?.userAgent,
          },
        });
      }
    } catch (error) {
      logger.error('Failed to log security event', { error });
    }
  }

  /**
   * Clean up expired tokens (called by scheduler)
   */
  async cleanupExpiredTokens(): Promise<number> {
    const result = await this.repository.deleteExpired();
    logger.info('Expired tokens cleaned up', { count: result.count });
    return result.count;
  }
}
