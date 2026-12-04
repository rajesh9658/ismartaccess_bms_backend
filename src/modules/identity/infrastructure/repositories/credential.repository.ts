import { prisma } from '../../../../config/prisma';
import { lockCredentialUser, RefreshTokenRepository } from './refresh-token.repository';

export class PasswordResetRepository {
  async findByToken(tokenHash: string, legacyToken: string) {
    return prisma.passwordReset.findFirst({
      where: { OR: [{ token: tokenHash }, { token: legacyToken }] },
      include: { user: true },
    });
  }

  async issue(userId: string, token: string, resetCode: string, expiresAt: Date) {
    return prisma.$transaction(async tx => {
      if (!await lockCredentialUser(tx, userId)) return false;
      const now = new Date();
      await tx.passwordReset.updateMany({ where: { userId, used: false }, data: { used: true, usedAt: now } });
      await tx.passwordReset.create({ data: { userId, token, resetCode, expiresAt } });
      return true;
    });
  }

  async consume(id: string, userId: string, passwordHash: string): Promise<'completed' | 'invalid' | 'expired'> {
    return prisma.$transaction(async tx => {
      if (!await lockCredentialUser(tx, userId)) return 'invalid';
      const now = new Date();
      const claimed = await tx.passwordReset.updateMany({
        where: { id, userId, used: false, expiresAt: { gt: now } },
        data: { used: true, usedAt: now },
      });
      if (!claimed.count) {
        const reset = await tx.passwordReset.findUnique({ where: { id } });
        return reset && !reset.used && reset.expiresAt <= now ? 'expired' : 'invalid';
      }

      await tx.user.update({ where: { id: userId }, data: { passwordHash } });
      await tx.passwordReset.updateMany({ where: { userId, used: false }, data: { used: true, usedAt: now } });
      await new RefreshTokenRepository().revokeAllForUser(userId, tx);
      return 'completed';
    });
  }
}
