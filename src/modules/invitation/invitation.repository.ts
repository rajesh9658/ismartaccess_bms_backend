import { prisma } from '../../config/prisma';
import { User, UserStatus, ScopeType, UserRole } from '../../generated/prisma/client';

export class InvitationRepository {
  /**
   * Find user by unique email
   */
  async findUserByEmail(email: string): Promise<User | null> {
    return prisma.user.findUnique({
      where: { email },
    });
  }

  /**
   * Find user by id
   */
  async findUserById(id: string): Promise<User | null> {
    return prisma.user.findUnique({
      where: { id },
    });
  }

  /**
   * Find reset record by id
   */
  async findResetById(id: string) {
    return prisma.passwordReset.findUnique({
      where: { id },
    });
  }

  /**
   * Find valid reset record by token (supporting hashed token and legacy fallback)
   */
  async findResetByToken(tokenHash: string, rawToken: string) {
    return prisma.passwordReset.findFirst({
      where: {
        OR: [{ token: tokenHash }, { token: rawToken }],
      },
      include: {
        user: true,
      },
    });
  }

  /**
   * Create pending user and reset token atomically
   */
  async createPendingUserWithToken(
    userData: {
      email: string;
      name: string;
      role: UserRole;
      roleId?: string;
      tenantId?: string;
      scopeType?: ScopeType;
      scopeId?: string;
      zoneLocations?: any[];
      createdBy?: string;
    },
    tokenHash: string,
    expiresAt: Date
  ) {
    return prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: userData.email,
          name: userData.name,
          role: userData.role,
          roleId: userData.roleId,
          tenantId: userData.tenantId,
          scopeType: userData.scopeType || ScopeType.TENANT,
          scopeId: userData.scopeId || userData.tenantId,
          zoneLocations: userData.zoneLocations || [],
          status: UserStatus.PENDING,
          createdBy: userData.createdBy,
        },
      });

      const reset = await tx.passwordReset.create({
        data: {
          userId: user.id,
          token: tokenHash,
          expiresAt,
        },
      });

      return { user, reset };
    });
  }

  /**
   * Reissue invitation token for an existing pending user atomically
   */
  async reissueTokenForPendingUser(userId: string, tokenHash: string, expiresAt: Date) {
    return prisma.$transaction(async (tx) => {
      // Invalidate any existing unused reset tokens
      await tx.passwordReset.updateMany({
        where: { userId, used: false },
        data: { used: true, usedAt: new Date() },
      });

      const reset = await tx.passwordReset.create({
        data: {
          userId,
          token: tokenHash,
          expiresAt,
        },
      });

      const user = await tx.user.findUnique({
        where: { id: userId },
      });

      return { user: user!, reset };
    });
  }

  /**
   * Atomically accept invitation: activate user and mark reset token as used
   */
  async acceptInvitationAtomic(
    resetId: string,
    userId: string,
    updateData: { name: string; passwordHash: string }
  ) {
    return prisma.$transaction(async (tx) => {
      // Verify token hasn't been consumed concurrently
      const reset = await tx.passwordReset.findUnique({
        where: { id: resetId },
      });

      if (!reset || reset.used || reset.expiresAt < new Date()) {
        return null;
      }

      await tx.passwordReset.update({
        where: { id: resetId },
        data: { used: true, usedAt: new Date() },
      });

      const updatedUser = await tx.user.update({
        where: { id: userId },
        data: {
          name: updateData.name,
          passwordHash: updateData.passwordHash,
          status: UserStatus.ACTIVE,
        },
      });

      return { user: updatedUser, reset };
    });
  }

  /**
   * Atomically decline invitation
   */
  async declineInvitationAtomic(resetId: string, userId: string) {
    return prisma.$transaction(async (tx) => {
      await tx.passwordReset.update({
        where: { id: resetId },
        data: { used: true, usedAt: new Date() },
      });

      const user = await tx.user.update({
        where: { id: userId },
        data: { status: UserStatus.INACTIVE },
      });

      return user;
    });
  }

  /**
   * Atomically revoke a pending invitation
   */
  async revokeInvitationAtomic(userId: string) {
    return prisma.$transaction(async (tx) => {
      await tx.passwordReset.deleteMany({
        where: { userId },
      });

      await tx.user.delete({
        where: { id: userId },
      });
    });
  }

  /**
   * Find pending users with active reset tokens (excludes SUPER_ADMIN)
   */
  async findPendingUsers(where: any, skip: number = 0, take: number = 50) {
    const finalWhere = {
      ...where,
      role: { not: UserRole.SUPER_ADMIN },
    };
    return prisma.user.findMany({
      where: finalWhere,
      include: {
        passwordResets: {
          where: { used: false },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take,
    });
  }

  /**
   * Count pending users matching filter (excludes SUPER_ADMIN)
   */
  async countPendingUsers(where: any): Promise<number> {
    const finalWhere = {
      ...where,
      role: { not: UserRole.SUPER_ADMIN },
    };
    return prisma.user.count({ where: finalWhere });
  }
}

export const invitationRepository = new InvitationRepository();
