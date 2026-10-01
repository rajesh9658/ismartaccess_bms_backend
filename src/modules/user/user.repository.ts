import { prisma } from '../../config/prisma';
import { Prisma, UserRole, UserStatus, ScopeType, AccessLevel } from '../../generated/prisma/client';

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
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      ...(filters?.tenantId && { tenantId: filters.tenantId }),
      ...(filters?.role && { role: filters.role }),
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
        orderBy: { createdAt: 'desc' },
      }),
      prisma.user.count({ where }),
    ]);

    return { data, total };
  }

  /**
   * Find user by ID
   */
  async findById(userId: string) {
    return prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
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
        status: UserStatus.ACTIVE,
        deletedAt: null,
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
        status: UserStatus.ACTIVE,
        deletedAt: null,
      },
    });
  }
}