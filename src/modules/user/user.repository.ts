import { prisma } from '../../config/prisma';
import { Prisma } from '../../generated/prisma/client';

/**
 * User repository - data access layer
 */
export class UserRepository {
  /**
   * Create a user in BMS database
   */
  async create(data: {
    siteId: number;
    sochiotUserId: number;
    name: string;
    email: string;
    roleId: number;
    roleName: string;
    organizationId: number;
    organizationType?: string;
    userType?: string;
    featurePermissions?: any;
    enabled?: boolean;
  }) {
    return prisma.user.create({
      data: {
        id: data.sochiotUserId, // Use Sochiot user ID as primary key
        siteId: data.siteId,
        sochiotUserId: data.sochiotUserId,
        name: data.name,
        email: data.email,
        roleId: data.roleId,
        roleName: data.roleName,
        organizationId: data.organizationId,
        organizationType: data.organizationType,
        userType: data.userType || 'SYSTEM',
        featurePermissions: data.featurePermissions || {},
        enabled: data.enabled !== undefined ? data.enabled : true,
      },
    });
  }

  /**
   * Get all users for a site with pagination
   */
  async findAll(
    siteId: number | undefined,
    skip: number,
    take: number,
    filters?: {
      search?: string;
      roleId?: number;
      enabled?: boolean;
    }
  ) {
    const where: Prisma.UserWhereInput = {
      ...(siteId !== undefined && { siteId }),
      ...(filters?.roleId && { roleId: filters.roleId }),
      ...(filters?.enabled !== undefined && { enabled: filters.enabled }),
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
  async findById(userId: number, siteId?: number) {
    const where: any = { id: userId };
    if (siteId) where.siteId = siteId;

    return prisma.user.findFirst({ where });
  }

  /**
   * Find user by email
   */
  async findByEmail(email: string, siteId?: number) {
    const where: any = { email };
    if (siteId) where.siteId = siteId;

    return prisma.user.findFirst({ where });
  }

  /**
   * Find user by Sochiot user ID
   */
  async findBySochiotUserId(sochiotUserId: number) {
    return prisma.user.findUnique({
      where: { sochiotUserId },
    });
  }

  /**
   * Update user
   */
  async update(
    userId: number,
    data: {
      name?: string;
      email?: string;
      roleId?: number;
      roleName?: string;
      enabled?: boolean;
      featurePermissions?: any;
      lastLoginAt?: Date;
    }
  ) {
    return prisma.user.update({
      where: { id: userId },
      data,
    });
  }

  /**
   * Delete user (soft delete by setting enabled false)
   */
  async softDelete(userId: number, siteId?: number) {
    const where: any = { id: userId };
    if (siteId) where.siteId = siteId;

    return prisma.user.update({
      where,
      data: { enabled: false },
    });
  }

  /**
   * Hard delete user
   */
  async hardDelete(userId: number, siteId?: number) {
    const where: any = { id: userId };
    if (siteId) where.siteId = siteId;

    return prisma.user.delete({ where });
  }

  /**
   * Check if user exists in BMS
   */
  async exists(userId: number): Promise<boolean> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    return !!user;
  }

  /**
   * Get user's feature permissions
   */
  async getFeaturePermissions(userId: number): Promise<any> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { featurePermissions: true },
    });
    return user?.featurePermissions || {};
  }

  /**
   * Get all users with specific role
   */
  async findByRole(siteId: number, roleId: number) {
    return prisma.user.findMany({
      where: {
        siteId,
        roleId,
        enabled: true,
      },
    });
  }
}