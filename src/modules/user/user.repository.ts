import { prisma } from '../../config/prisma';
import { Prisma, UserRole, UserStatus, ScopeType, AccessLevel } from '../../generated/prisma/client';
import { BadRequestError, NotFoundError } from '../../common/errors/HttpErrors';
import { userLocationMappingRepository } from '../location/user-location-mapping.repository';
import { roleRepository } from '../rbac/role.repository';
import { lockCredentialUser } from '../identity/infrastructure/repositories/refresh-token.repository';

/**
 * User repository - data access layer for simplified User model
 */
export class UserRepository {
  /**
   * Create a user in BMS database
   */
  async create(
    data: {
      companyId?: string;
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
      locationRestricted?: boolean;
    },
    tx?: Prisma.TransactionClient
  ) {
    const user: Prisma.UserUncheckedCreateInput = {
      ...(data.companyId && { companyId: data.companyId }),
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
      ...(data.locationRestricted !== undefined && { locationRestricted: data.locationRestricted }),
    };
    const run = async (client: Prisma.TransactionClient) => {
      if (data.roleId) await roleRepository.lockAssignableRole(data.roleId, client);
      return client.user.create({ data: user });
    };

    if (tx) return run(tx);
    return data.roleId ? prisma.$transaction(run) : run(prisma);
  }

  /**
   * Create user along with optional initial location mappings in a single atomic transaction
   */
  async createWithLocationMappings(
    data: {
      companyId?: string;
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
    },
    locationMappings?: Array<{
      companyId?: string | null;
      tenantId?: string | null;
      zoneId?: string | null;
      tenantAreaId?: string | null;
      siteId?: number | null;
      areaId?: number | null;
      assetId?: string | null;
      deviceId?: number | null;
    }>,
    createdById?: string
  ) {
    if (!locationMappings || locationMappings.length === 0) {
      return this.create(data);
    }

    return prisma.$transaction(async (tx) => {
      const user = await this.create(
        {
          ...data,
          locationRestricted: true,
        },
        tx
      );

      await tx.userLocationMapping.createMany({
        data: locationMappings.map((m) => ({
          userId: user.id,
          createdById: createdById || null,
          companyId: m.companyId || null,
          tenantId: m.tenantId || null,
          zoneId: m.zoneId || null,
          tenantAreaId: m.tenantAreaId || null,
          siteId: m.siteId || null,
          areaId: m.areaId || null,
          assetId: m.assetId || null,
          deviceId: m.deviceId || null,
        })),
      });

      return user;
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
      role?: string;
      roleId?: string;
      status?: UserStatus;
      scopeType?: ScopeType;
      scopeId?: string;
      tenantId?: string;
      companyId?: string;
    }
  ) {
    if (filters?.role === UserRole.SUPER_ADMIN) {
      return { data: [], total: 0 };
    }

    const andConditions: Prisma.UserWhereInput[] = [
      { deletedAt: null },
    ];

    if (filters?.role) {
      if (Object.values(UserRole).includes(filters.role as UserRole)) {
        andConditions.push({ role: filters.role as UserRole });
      } else {
        andConditions.push({ assignedRole: { name: filters.role } });
      }
    } else {
      andConditions.push({ role: { not: UserRole.SUPER_ADMIN } });
    }

    if (filters?.roleId) {
      andConditions.push({ roleId: String(filters.roleId) });
    }

    if (filters?.tenantId) {
      andConditions.push({ tenantId: filters.tenantId });
    }

    if (filters?.companyId) {
      andConditions.push({
        OR: [
          { companyId: filters.companyId },
          { tenant: { companyId: filters.companyId } },
        ],
      });
    }

    if (filters?.status) {
      andConditions.push({ status: filters.status });
    }

    if (filters?.scopeType) {
      andConditions.push({ scopeType: filters.scopeType });
    }

    if (filters?.scopeId) {
      andConditions.push({ scopeId: filters.scopeId });
    }

    if (filters?.search) {
      andConditions.push({
        OR: [
          { name: { contains: filters.search, mode: 'insensitive' } },
          { email: { contains: filters.search, mode: 'insensitive' } },
        ],
      });
    }

    const where: Prisma.UserWhereInput = {
      AND: andConditions,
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
        // Concurrency guard: row-lock the tenant record to prevent concurrent demotion/deletion race conditions
        await client.$queryRaw<{ id: string }[]>`
          SELECT id FROM tenants
          WHERE id = ${checkLastAdminTenantId}
          FOR UPDATE
        `;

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
    data: Prisma.UserUncheckedUpdateInput,
    checkLastAdminTenantId?: string | null,
    tx?: Prisma.TransactionClient
  ) {
    const run = async (client: Prisma.TransactionClient) => {
      if (checkLastAdminTenantId) {
        // Concurrency guard: row-lock the tenant record to prevent concurrent demotion/deletion race conditions
        await client.$queryRaw<{ id: string }[]>`
          SELECT id FROM tenants
          WHERE id = ${checkLastAdminTenantId}
          FOR UPDATE
        `;

        const otherAdminCount = await this.countAdminsInTenant(checkLastAdminTenantId, userId, client);
        if (otherAdminCount === 0) {
          throw new BadRequestError(
            'Cannot deactivate, delete, or demote the last active administrator in tenant',
            'LAST_ADMIN_CANNOT_BE_REMOVED'
          );
        }
      }

      const roleId = typeof data.roleId === 'string' ? data.roleId : data.roleId?.set;
      if (roleId) await roleRepository.lockAssignableRole(roleId, client);
      return client.user.update({ where: { id: userId }, data });
    };

    return tx ? run(tx) : prisma.$transaction(run);
  }

  /**
   * Atomic update of user profile and location mappings inside one transaction
   */
  async updateWithMappings(
    userId: string,
    data: Prisma.UserUncheckedUpdateInput,
    checkLastAdminTenantId?: string | null,
    locationMappings?: Array<any>,
    createdById?: string
  ) {
    const run = async (client: Prisma.TransactionClient) => {
      const updated = await this.updateWithLastAdminCheck(userId, data, checkLastAdminTenantId, client);

      if (locationMappings !== undefined) {
        await userLocationMappingRepository.saveLocationMappingsDiff(
          userId,
          locationMappings,
          createdById,
          client
        );
      }

      return updated;
    };

    return prisma.$transaction(run);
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
   * Find user profile for /me endpoint with all safe relations
   */
  async findProfile(userId: string, tx?: Prisma.TransactionClient) {
    const client = tx || prisma;
    return client.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        companyId: true,
        tenantId: true,
        sochiotUserId: true,
        name: true,
        email: true,
        phone: true,
        employeeId: true,
        role: true,
        roleId: true,
        scopeType: true,
        scopeId: true,
        scopedRoles: true,
        access: true,
        features: true,
        zoneLocations: true,
        preferredView: true,
        status: true,
        locationRestricted: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
        company: {
          select: { id: true, name: true, code: true, status: true },
        },
        tenant: {
          select: { id: true, name: true, email: true, companyId: true, status: true },
        },
        assignedRole: {
          select: { id: true, name: true, description: true, isPredefined: true, tenantId: true, companyId: true },
        },
        locationMappings: {
          select: {
            id: true,
            userId: true,
            companyId: true,
            tenantId: true,
            zoneId: true,
            tenantAreaId: true,
            siteId: true,
            areaId: true,
            assetId: true,
            deviceId: true,
            createdAt: true,
          },
        },
      },
    });
  }

  /**
   * Find accessible sites with hierarchy (company, tenant, zone) for user profile
   */
  async findAccessibleSites(
    filters: {
      siteIds?: number[];
      tenantId?: string;
      companyId?: string;
    },
    tx?: Prisma.TransactionClient
  ) {
    const client = tx || prisma;
    const where: Prisma.SiteWhereInput = { isActive: true };

    if (filters.siteIds && filters.siteIds.length > 0) {
      where.id = { in: filters.siteIds };
    } else if (filters.tenantId) {
      where.tenantId = filters.tenantId;
    } else if (filters.companyId) {
      where.tenant = { companyId: filters.companyId };
    }

    return client.site.findMany({
      where,
      select: {
        id: true,
        name: true,
        city: true,
        state: true,
        timezone: true,
        zone: { select: { id: true, name: true } },
        tenant: {
          select: {
            id: true,
            name: true,
            company: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { name: 'asc' },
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
    const run = async (client: Prisma.TransactionClient) => {
      if (!await lockCredentialUser(client, userId)) throw new NotFoundError('User not found', 'USER_NOT_FOUND');
      await client.passwordReset.deleteMany({ where: { userId } });
      return client.passwordReset.create({ data: { userId, token, resetCode, expiresAt } });
    };
    return tx ? run(tx) : prisma.$transaction(run);
  }
}

export const userRepository = new UserRepository();