import { prisma } from '../../config/prisma';
import { CreateTenantAreaInput, UpdateTenantAreaInput } from './tenant-area.dto';
import { Prisma, AreaStatus } from '../../generated/prisma/client';
import { BMSUser, isSuperAdminUser } from '../../common/utils/api-client';
import { accessScopeResolver } from '../rbac/access-scope-resolver';

export class TenantAreaRepository {
  /**
   * Create a new area
   */
  async create(tenantId: string, zoneId: string, data: CreateTenantAreaInput) {
    return prisma.tenantArea.create({
      data: {
        tenantId,
        zoneId,
        name: data.name,
        description: data.description,
        features: data.features as any,
        dashboardTemplate: data.dashboardTemplate,
        status: data.status,
      },
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
          },
        },
        zone: {
          select: {
            id: true,
            name: true,
          },
        },
        sites: {
          where: { isActive: true },
          select: {
            id: true,
            name: true,
            sochiotLocationId: true,
          },
        },
      },
    });
  }

  /**
   * Get area by ID
   */
  async findById(areaId: string, includeDetails: boolean = true) {
    const include: Prisma.TenantAreaInclude = {
      tenant: {
        select: {
          id: true,
          name: true,
        },
      },
      zone: {
        select: {
          id: true,
          name: true,
        },
      },
      sites: {
        where: { isActive: true },
        include: {
          devices: {
            where: { isActive: true },
            select: {
              id: true,
              name: true,
              category: true,
              isActive: true,
            },
          },
        },
      },
    };

    if (!includeDetails) {
      return prisma.tenantArea.findUnique({
        where: { id: areaId },
        include: {
          _count: {
            select: {
              sites: { where: { isActive: true } },
            },
          },
        },
      });
    }

    return prisma.tenantArea.findUnique({
      where: { id: areaId },
      include,
    });
  }

  /**
   * Get all areas with pagination
   */
  async findAll(
    zoneId: string | undefined,
    skip: number,
    take: number,
    filters?: {
      status?: AreaStatus;
      search?: string;
      tenantId?: string;
    },
    user?: BMSUser
  ) {
    const isSuperAdmin = !user || isSuperAdminUser(user);

    let scopedTenantIds: string[] | undefined;
    let allowedSiteIds: number[] | undefined;

    if (!isSuperAdmin && user) {
      if (filters?.tenantId && user.tenantId && filters.tenantId !== user.tenantId) {
        return { data: [], total: 0 };
      }
      scopedTenantIds = user.tenantId ? [user.tenantId] : undefined;
      const scope = await accessScopeResolver.resolve(user.id);
      if (scope.operationalSiteIds !== null) {
        allowedSiteIds = Array.from(new Set([...(scope.operationalSiteIds || []), ...(scope.navSiteIds || [])]));
        if (allowedSiteIds.length === 0) {
          return { data: [], total: 0 };
        }
      }
    }

    const where: Prisma.TenantAreaWhereInput = {
      deletedAt: null,
      ...(zoneId && { zoneId }),
      ...(filters?.tenantId && { tenantId: filters.tenantId }),
      ...(scopedTenantIds && scopedTenantIds.length > 0 && { tenantId: { in: scopedTenantIds } }),
      ...(allowedSiteIds && { sites: { some: { id: { in: allowedSiteIds }, isActive: true } } }),
      ...(filters?.status && { status: filters.status }),
      ...(filters?.search && {
        OR: [
          { name: { contains: filters.search, mode: 'insensitive' } },
          { description: { contains: filters.search, mode: 'insensitive' } },
        ],
      }),
    };

    const [data, total] = await Promise.all([
      prisma.tenantArea.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          _count: {
            select: {
              sites: { where: { isActive: true } },
            },
          },
        },
      }),
      prisma.tenantArea.count({ where }),
    ]);

    return { data, total };
  }

  /**
   * Update area
   */
  async update(areaId: string, data: UpdateTenantAreaInput) {
    const updateData: any = { ...data };
    if (data.features) {
      updateData.features = data.features as any;
    }

    return prisma.tenantArea.update({
      where: { id: areaId },
      data: updateData,
      include: {
        sites: {
          where: { isActive: true },
          select: {
            id: true,
            name: true,
          },
        },
      },
    });
  }

  /**
   * Soft delete area
   */
  async softDelete(areaId: string) {
    return prisma.tenantArea.update({
      where: { id: areaId },
      data: { deletedAt: new Date(), status: 'INACTIVE' },
    });
  }

  /**
   * Get area hierarchy (area → sites → devices)
   */
  async getHierarchy(areaId: string) {
    return prisma.tenantArea.findUnique({
      where: { id: areaId },
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
          },
        },
        zone: {
          select: {
            id: true,
            name: true,
          },
        },
        sites: {
          where: { isActive: true },
          include: {
            devices: {
              where: { isActive: true },
              select: {
                id: true,
                name: true,
                category: true,
                isActive: true,
              },
            },
          },
        },
      },
    });
  }

  /**
   * Get area stats
   */
  async getStats(areaId: string) {
    const [sites, devices] = await Promise.all([
      prisma.site.count({
        where: { areaId, isActive: true },
      }),
      prisma.device.count({
        where: {
          site: { areaId },
          isActive: true,
        },
      }),
    ]);

    return { sites, devices };
  }

  /**
   * Get all areas for a tenant
   */
  async findAllByTenant(
    tenantId: string,
    skip: number,
    take: number,
    filters?: {
      status?: AreaStatus;
      search?: string;
    }
  ) {
    const where: Prisma.TenantAreaWhereInput = {
      tenantId,
      deletedAt: null,
      ...(filters?.status && { status: filters.status }),
      ...(filters?.search && {
        OR: [
          { name: { contains: filters.search, mode: 'insensitive' } },
          { description: { contains: filters.search, mode: 'insensitive' } },
        ],
      }),
    };

    const [data, total] = await Promise.all([
      prisma.tenantArea.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          zone: {
            select: {
              id: true,
              name: true,
            },
          },
          _count: {
            select: {
              sites: { where: { isActive: true } },
            },
          },
        },
      }),
      prisma.tenantArea.count({ where }),
    ]);

    return { data, total };
  }

  /**
   * Find tenant area by name within zone
   */
  async findByName(zoneId: string, name: string) {
    return prisma.tenantArea.findFirst({
      where: {
        zoneId,
        name,
        deletedAt: null,
      },
    });
  }

  /**
   * Find child sites for area
   */
  async findChildSites(areaId: string) {
    return prisma.site.findMany({
      where: { areaId, deletedAt: null },
    });
  }

  /**
   * Soft delete area and cascade to child sites atomically
   */
  async softDeleteWithSites(areaId: string) {
    return prisma.$transaction(async (tx) => {
      const area = await tx.tenantArea.update({
        where: { id: areaId },
        data: { deletedAt: new Date(), status: 'INACTIVE' },
      });

      await tx.site.updateMany({
        where: { areaId, deletedAt: null },
        data: { deletedAt: new Date(), isActive: false },
      });

      return area;
    });
  }

  /**
   * Reactivate area and cascade to child sites atomically
   */
  async reactivateWithSites(areaId: string) {
    return prisma.$transaction(async (tx) => {
      const area = await tx.tenantArea.update({
        where: { id: areaId },
        data: { deletedAt: null, status: 'ACTIVE' },
      });

      await tx.site.updateMany({
        where: { areaId },
        data: { deletedAt: null, isActive: true },
      });

      return area;
    });
  }
}

export const tenantAreaRepository = new TenantAreaRepository();