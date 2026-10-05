import { prisma } from '../../config/prisma';
import { CreateTenantOutput, UpdateTenantOutput } from './tenant.dto';
import { Prisma, TenantStatus, SubscriptionType, SubscriptionPeriod } from '../../generated/prisma/client';

export class TenantRepository {
  /**
   * Create a new tenant
   */
  async create(data: CreateTenantOutput) {
    return prisma.tenant.create({
      data: {
        companyId: data.companyId,
        name: data.name,
        email: data.email,
        phone: data.phone,
        address: data.address,
        subscription: data.subscription,
        subscriptionPeriod: data.subscriptionPeriod,
        licenseValidity: data.licenseValidity ? new Date(data.licenseValidity) : undefined,
        features: data.features as any,
        dashboardTemplate: data.dashboardTemplate,
        status: data.status,
        sochiotOrgId: data.sochiotOrgId,
      },
      include: {
        zones: {
          where: { status: 'ACTIVE' },
          include: {
            tenantAreas: {
              where: { status: 'ACTIVE' },
            },
          },
        },
        users: {
          where: { status: 'ACTIVE' },
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            status: true,
          },
        },
        sites: {
          where: { isActive: true },
          select: {
            id: true,
            name: true,
            sochiotLocationId: true,
            isActive: true,
          },
        },
      },
    });
  }

  /**
   * Get tenant by ID
   */
  async findById(id: string, includeDetails: boolean = true) {
    const include: Prisma.TenantInclude = {
      zones: {
        where: { status: 'ACTIVE' },
        include: {
          tenantAreas: {
            where: { status: 'ACTIVE' },
          },
        },
      },
      users: {
        where: { status: 'ACTIVE' },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          status: true,
        },
      },
      sites: {
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          sochiotLocationId: true,
          isActive: true,
        },
      },
    };

    if (!includeDetails) {
      return prisma.tenant.findUnique({
        where: { id },
        include: {
          _count: {
            select: {
              zones: { where: { status: 'ACTIVE' } },
              sites: { where: { isActive: true } },
              users: { where: { status: 'ACTIVE' } },
            },
          },
        },
      });
    }

    return prisma.tenant.findUnique({
      where: { id },
      include,
    });
  }

  /**
   * Find tenant by Sochiot organization ID
   */
  async findBySochiotOrgId(sochiotOrgId: number) {
    return prisma.tenant.findUnique({
      where: { sochiotOrgId },
      include: {
        zones: {
          where: { status: 'ACTIVE' },
          include: {
            tenantAreas: {
              where: { status: 'ACTIVE' },
            },
          },
        },
      },
    });
  }

  /**
   * Get all tenants with pagination
   */
  async findAll(
    skip: number,
    take: number,
    filters?: {
      companyId?: string;
      status?: TenantStatus;
      search?: string;
      tenantIds?: string[];
      sochiotOrgIds?: number[];
    }
  ) {
    if (
      (filters?.tenantIds !== undefined || filters?.sochiotOrgIds !== undefined) &&
      (!filters.tenantIds || filters.tenantIds.length === 0) &&
      (!filters.sochiotOrgIds || filters.sochiotOrgIds.length === 0)
    ) {
      return { data: [], total: 0 };
    }

    const conditions: Prisma.TenantWhereInput[] = [];
    if (filters?.tenantIds && filters.tenantIds.length > 0) {
      conditions.push({ id: { in: filters.tenantIds } });
    }
    if (filters?.sochiotOrgIds && filters.sochiotOrgIds.length > 0) {
      conditions.push({ sochiotOrgId: { in: filters.sochiotOrgIds } });
    }

    const where: Prisma.TenantWhereInput = {
      ...(filters?.companyId && { companyId: filters.companyId }),
      ...(filters?.status && { status: filters.status }),
      ...(filters?.search && {
        OR: [
          { name: { contains: filters.search, mode: 'insensitive' } },
          { email: { contains: filters.search, mode: 'insensitive' } },
        ],
      }),
      ...(conditions.length > 0 && { OR: conditions }),
      deletedAt: null,
    };

    const [data, total] = await Promise.all([
      prisma.tenant.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          _count: {
            select: {
              zones: { where: { status: 'ACTIVE' } },
              sites: { where: { isActive: true } },
              users: { where: { status: 'ACTIVE' } },
            },
          },
        },
      }),
      prisma.tenant.count({ where }),
    ]);

    return { data, total };
  }

  /**
   * Update tenant
   */
  async update(id: string, data: UpdateTenantOutput) {
    const updateData: any = { ...data };
    if (data.licenseValidity) {
      updateData.licenseValidity = new Date(data.licenseValidity);
    }
    if (data.features) {
      updateData.features = data.features as any;
    }

    return prisma.tenant.update({
      where: { id },
      data: updateData,
      include: {
        zones: {
          where: { status: 'ACTIVE' },
        },
        users: {
          where: { status: 'ACTIVE' },
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
      },
    });
  }

  /**
   * Soft delete tenant (set deletedAt)
   */
  async softDelete(id: string) {
    return prisma.tenant.update({
      where: { id },
      data: { deletedAt: new Date(), status: 'INACTIVE' },
    });
  }

  /**
   * Hard delete tenant
   */
  async hardDelete(id: string) {
    return prisma.tenant.delete({
      where: { id },
    });
  }

  /**
   * Update tenant features
   */
  async updateFeatures(id: string, features: Record<string, boolean>) {
    return prisma.tenant.update({
      where: { id },
      data: { features: features as any },
    });
  }

  /**
   * Update tenant subscription
   */
  async updateSubscription(
    id: string,
    data: {
      subscription: SubscriptionType;
      subscriptionPeriod: SubscriptionPeriod;
      licenseValidity?: Date;
    }
  ) {
    return prisma.tenant.update({
      where: { id },
      data: {
        subscription: data.subscription,
        subscriptionPeriod: data.subscriptionPeriod,
        licenseValidity: data.licenseValidity,
      },
    });
  }

  /**
   * Find tenant by email
   */
  async findByEmail(email: string) {
    return prisma.tenant.findFirst({
      where: { email, deletedAt: null },
    });
  }
}

export const tenantRepository = new TenantRepository();