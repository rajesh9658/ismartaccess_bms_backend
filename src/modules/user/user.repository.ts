import { prisma } from '../../config/prisma';
import { Prisma, UserRole, UserStatus, ScopeType, AccessLevel } from '../../generated/prisma/client';
import { BadRequestError } from '../../common/errors/HttpErrors';

/**
 * User repository - data access layer for simplified User model
 */
export class UserRepository {
  /**
   * Create a user in BMS database
   */
  async create(data: {
    tenantId?: string;
    sochiotUserId?: number;
    name: string;
    email: string;
    phone?: string;
    employeeId?: string;
    passwordHash?: string;
    role: UserRole;
    roleId?: string;
    scopeType?: ScopeType;
    scopeId?: string;
    scopedRoles?: any;
    access?: AccessLevel;
    features?: any;
    zoneLocations?: any;
    preferredView?: string;
    status?: UserStatus;
    createdBy?: string;
  }) {
    return prisma.user.create({
      data: {
        ...(data.tenantId && { tenantId: data.tenantId }),
        ...(data.sochiotUserId && { sochiotUserId: data.sochiotUserId }),
        ...(data.roleId && { roleId: data.roleId }),
        name: data.name,
        email: data.email,
        phone: data.phone,
        employeeId: data.employeeId,
        passwordHash: data.passwordHash,
        role: data.role,
        scopeType: data.scopeType,
        scopeId: data.scopeId,
        scopedRoles: data.scopedRoles,
        access: data.access || AccessLevel.BOTH,
        features: data.features || {},
        zoneLocations: data.zoneLocations || [],
        preferredView: data.preferredView,
        status: data.status || UserStatus.ACTIVE,
        createdBy: data.createdBy,
      },
    });
  }

  /**
   * Get all users with pagination and filtering
   */
  async findAll(
    skip: number,
    take: number,
    filters?: {
      search?: string;
      role?: UserRole;
      status?: UserStatus;
      scopeType?: ScopeType;
      scopeId?: string;
      tenantId?: string;
    }
  ) {
    if (filters?.role === UserRole.SUPER_ADMIN) {
      return { data: [], total: 0 };
    }

    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      role: filters?.role ? filters.role : { not: UserRole.SUPER_ADMIN },
      ...(filters?.tenantId && { tenantId: filters.tenantId }),
      ...(filters?.status && { status: filters.status }),
      ...(filters?.scopeType && { scopeType: filters.scopeType }),
      ...(filters?.scopeId && { scopeId: filters.scopeId }),
      ...(filters?.search && {
        OR: [
          { name: { contains: filters.search, mode: 'insensitive' } },
          { email: { contains: filters.search, mode: 'insensitive' } },
        ],
      }),
    };

    const [data, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take,
        include: {
          locationMappings: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.user.count({ where }),
    ]);

    return { data, total };
  }

  /**
   * Find user by ID (hides SUPER_ADMIN by default)
   */
  async findById(userId: string, includeSuperAdmin = false) {
    return prisma.user.findFirst({
      where: {
        id: userId,
        deletedAt: null,
        ...(!includeSuperAdmin ? { role: { not: UserRole.SUPER_ADMIN } } : {}),
      },
      include: {
        locationMappings: true,
      },
    });
  }

  /**
   * Find user by Sochiot user ID
   */
  async findBySochiotUserId(sochiotUserId: number) {
    return prisma.user.findFirst({
      where: { sochiotUserId, deletedAt: null },
    });
  }

  /**
   * Find user by email
   */
  async findByEmail(email: string) {
    return prisma.user.findFirst({
      where: { email, deletedAt: null },
    });
  }

  /**
   * Find users by scope
   */
  async findByScope(scopeType: ScopeType, scopeId: string) {
    return prisma.user.findMany({
      where: {
        scopeType,
        scopeId,
        role: { not: UserRole.SUPER_ADMIN },
        status: UserStatus.ACTIVE,
        deletedAt: null,
      },
      include: {
        locationMappings: true,
      },
    });
  }

  /**
   * Update user
   */
  async update(
    userId: string,
    data: Prisma.UserUpdateInput
  ) {
    return prisma.user.update({
      where: { id: userId },
      data,
    });
  }

  /**
   * Delete user (soft delete)
   */
  async softDelete(userId: string, email?: string) {
    let newEmail = email;
    if (!newEmail) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { email: true },
      });
      if (user) {
        newEmail = `${user.email}_deleted_${Date.now()}`;
      }
    }
    return prisma.user.update({
      where: { id: userId },
      data: {
        status: UserStatus.INACTIVE,
        deletedAt: new Date(),
        sochiotUserId: null,
        ...(newEmail && { email: newEmail }),
      },
    });
  }

  /**
   * Atomic soft-delete with last-admin guard in one transaction
   */
  async softDeleteWithLastAdminCheck(
    userId: string,
    email?: string,
    checkLastAdminTenantId?: string | null,
    tx?: Prisma.TransactionClient
  ) {
    const run = async (client: Prisma.TransactionClient) => {
      if (checkLastAdminTenantId) {
        const otherAdminCount = await this.countAdminsInTenant(checkLastAdminTenantId, userId, client);
        if (otherAdminCount === 0) {
          throw new BadRequestError(
            'Cannot deactivate, delete, or demote the last active administrator in tenant',
            'LAST_ADMIN_CANNOT_BE_REMOVED'
          );
        }
      }

      let newEmail = email;
      if (!newEmail) {
        const user = await client.user.findUnique({
          where: { id: userId },
          select: { email: true },
        });
        if (user) {
          newEmail = `${user.email}_deleted_${Date.now()}`;
        }
      }

      return client.user.update({
        where: { id: userId },
        data: {
          status: UserStatus.INACTIVE,
          deletedAt: new Date(),
          sochiotUserId: null,
          ...(newEmail && { email: newEmail }),
        },
      });
    };

    return tx ? run(tx) : prisma.$transaction(run);
  }

  /**
   * Atomic update with optional last-admin guard in one transaction
   */
  async updateWithLastAdminCheck(
    userId: string,
    data: Prisma.UserUpdateInput,
    checkLastAdminTenantId?: string | null,
    tx?: Prisma.TransactionClient
  ) {
    const run = async (client: Prisma.TransactionClient) => {
      if (checkLastAdminTenantId) {
        const otherAdminCount = await this.countAdminsInTenant(checkLastAdminTenantId, userId, client);
        if (otherAdminCount === 0) {
          throw new BadRequestError(
            'Cannot deactivate, delete, or demote the last active administrator in tenant',
            'LAST_ADMIN_CANNOT_BE_REMOVED'
          );
        }
      }

      return client.user.update({
        where: { id: userId },
        data,
      });
    };

    return tx ? run(tx) : prisma.$transaction(run);
  }

  /**
   * Hard delete user
   */
  async hardDelete(userId: string) {
    return prisma.user.delete({
      where: { id: userId },
    });
  }

  /**
   * Get users by role
   */
  async findByRole(role: UserRole) {
    if (role === UserRole.SUPER_ADMIN) {
      return [];
    }
    return prisma.user.findMany({
      where: {
        role,
        status: UserStatus.ACTIVE,
        deletedAt: null,
      },
    });
  }

  /**
   * Get users by tenant
   */
  async findByTenant(tenantId: string) {
    return prisma.user.findMany({
      where: {
        tenantId,
        role: { not: UserRole.SUPER_ADMIN },
        status: UserStatus.ACTIVE,
        deletedAt: null,
      },
    });
  }

  /**
   * Count users by scope
   */
  async countByScope(scopeType: ScopeType, scopeId: string): Promise<number> {
    return prisma.user.count({
      where: {
        scopeType,
        scopeId,
        role: { not: UserRole.SUPER_ADMIN },
        status: UserStatus.ACTIVE,
        deletedAt: null,
      },
    });
  }

  /**
   * Find user with assigned role and permission mappings
   */
  async findUserWithRoleAndPermissions(userId: string, tx?: Prisma.TransactionClient) {
    const client = tx || prisma;
    return client.user.findUnique({
      where: { id: userId },
      include: {
        assignedRole: {
          include: {
            rolePermissions: {
              include: { permission: true },
            },
          },
        },
      },
    });
  }

  /**
   * Find user profile for /me endpoint
   */
  async findProfile(userId: string, tx?: Prisma.TransactionClient) {
    const client = tx || prisma;
    return client.user.findUnique({
      where: { id: userId },
      select: { role: true, roleId: true, features: true, tenantId: true },
    });
  }

  /**
   * Find user IDs assigned to a role (used for role cache invalidation)
   */
  async findUserIdsByRoleId(roleId: string, tx?: Prisma.TransactionClient): Promise<string[]> {
    const client = tx || prisma;
    const users = await client.user.findMany({
      where: { roleId },
      select: { id: true },
    });
    return users.map((u) => u.id);
  }

  /**
   * Count users assigned to role (non-deleted)
   */
  async countByRoleId(roleId: string, tx?: Prisma.TransactionClient): Promise<number> {
    const client = tx || prisma;
    return client.user.count({
      where: { roleId, deletedAt: null },
    });
  }

  /**
   * Count active users assigned to role
   */
  async countActiveByRoleId(roleId: string, tx?: Prisma.TransactionClient): Promise<number> {
    const client = tx || prisma;
    return client.user.count({
      where: { roleId, status: UserStatus.ACTIVE, deletedAt: null },
    });
  }

  /**
   * Count other active administrators in tenant excluding specified roleId
   */
  async countOtherAdminsInTenant(tenantId: string, excludeRoleId: string, tx?: Prisma.TransactionClient): Promise<number> {
    const client = tx || prisma;
    return client.user.count({
      where: {
        tenantId,
        status: UserStatus.ACTIVE,
        deletedAt: null,
        roleId: { not: excludeRoleId },
        OR: [
          { role: UserRole.ADMIN },
          { role: UserRole.SUPER_ADMIN },
          {
            assignedRole: {
              rolePermissions: {
                some: {
                  permission: { code: 'role:manage' },
                },
              },
            },
          },
        ],
      },
    });
  }

  /**
   * Count active administrators in tenant
   */
  async countAdminsInTenant(tenantId: string, excludeUserId?: string, tx?: Prisma.TransactionClient): Promise<number> {
    const client = tx || prisma;
    return client.user.count({
      where: {
        tenantId,
        status: UserStatus.ACTIVE,
        deletedAt: null,
        ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
        OR: [
          { role: UserRole.ADMIN },
          { role: UserRole.SUPER_ADMIN },
          {
            assignedRole: {
              rolePermissions: {
                some: {
                  permission: { code: 'role:manage' },
                },
              },
            },
          },
        ],
      },
    });
  }

  /**
   * Create password reset token for user
   */
  async createPasswordReset(
    userId: string,
    token: string,
    resetCode: string,
    expiresAt: Date,
    tx?: Prisma.TransactionClient
  ) {
    const client = tx || prisma;
    return client.passwordReset.create({
      data: {
        userId,
        token,
        resetCode,
        expiresAt,
      },
    });
  }
}

export const userRepository = new UserRepository();