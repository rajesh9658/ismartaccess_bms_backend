import { prisma } from '../../../../config/prisma';
import type { Prisma, RefreshToken } from '../../../../generated/prisma/client';

// Credential transitions take the user lock before touching token rows.
export async function lockCredentialUser(tx: Prisma.TransactionClient, userId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM users WHERE id = ${userId} FOR NO KEY UPDATE
  `;
  return rows.length !== 0;
}

export class RefreshTokenRepository {
  async replaceActive(oldToken: Pick<RefreshToken, 'id' | 'userId'>, replacement: Pick<RefreshToken, 'token' | 'expiresAt'> & { userAgent?: string; ipAddress?: string }) {
    const { id, userId } = oldToken;
    return prisma.$transaction(async tx => {
      if (!await lockCredentialUser(tx, userId)) return false;
      const now = new Date();
      const claimed = await tx.refreshToken.updateMany({
        where: { id, userId, revoked: false, expiresAt: { gt: now } },
        data: { revoked: true, revokedAt: now },
      });
      if (!claimed.count) return false;

      await tx.refreshToken.create({ data: { userId, ...replacement } });
      return true;
    });
  }

  /**
   * Create a refresh token
   */
  async create(
    userId: string,
    token: string,
    expiresAt: Date,
    userAgent?: string,
    ipAddress?: string
  ): Promise<RefreshToken> {
    return prisma.refreshToken.create({
      data: {
        userId,
        token,
        expiresAt,
        userAgent,
        ipAddress,
      },
    });
  }

  /**
   * Find refresh token by token string
   */
  async findByToken(token: string): Promise<RefreshToken | null> {
    return prisma.refreshToken.findUnique({
      where: { token },
    });
  }

  /**
   * Find all active refresh tokens for a user
   */
  async findActiveByUserId(userId: string): Promise<RefreshToken[]> {
    return prisma.refreshToken.findMany({
      where: {
        userId,
        revoked: false,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Revoke a refresh token
   */
  async revoke(tokenId: string): Promise<RefreshToken> {
    return prisma.refreshToken.update({
      where: { id: tokenId },
      data: { revoked: true, revokedAt: new Date() },
    });
  }

  /**
   * Revoke a refresh token by its hashed token string
   */
  async revokeByToken(tokenHash: string): Promise<RefreshToken | null> {
    const existing = await prisma.refreshToken.findUnique({
      where: { token: tokenHash },
    });
    if (!existing) {
      return null;
    }
    return prisma.refreshToken.update({
      where: { id: existing.id },
      data: { revoked: true, revokedAt: new Date() },
    });
  }

  /**
   * Revoke all refresh tokens for a user
   */
  async revokeAllForUser(userId: string, tx?: Prisma.TransactionClient): Promise<{ count: number }> {
    const revoke = (client: Prisma.TransactionClient) => client.refreshToken.updateMany({
      where: { userId, revoked: false },
      data: { revoked: true, revokedAt: new Date() },
    });
    if (tx) return revoke(tx);
    return prisma.$transaction(async client => {
      if (!await lockCredentialUser(client, userId)) return { count: 0 };
      return revoke(client);
    });
  }

  /**
   * Delete expired refresh tokens
   */
  async deleteExpired(): Promise<{ count: number }> {
    const result = await prisma.refreshToken.deleteMany({
      where: {
        OR: [
          { expiresAt: { lt: new Date() } },
          { revoked: true },
        ],
      },
    });
    return { count: result.count };
  }

  /**
   * Clean up old refresh tokens (keep last N per user)
   */
  async cleanupOldTokens(userId: string, keepCount: number = 10): Promise<{ count: number }> {
    const tokens = await prisma.refreshToken.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      skip: keepCount,
      select: { id: true },
    });

    if (tokens.length === 0) {
      return { count: 0 };
    }

    const result = await prisma.refreshToken.deleteMany({
      where: {
        id: { in: tokens.map(t => t.id) },
      },
    });

    return { count: result.count };
  }
}
