import { prisma } from '../../config/prisma';
import { CreateZoneInput, UpdateZoneInput } from './zone.dto';
import { Prisma, ZoneStatus } from '../../generated/prisma/client';
import { BMSUser } from '../../common/utils/api-client';

export class ZoneRepository {
  /**
   * Create a new zone
   */
  async create(tenantId: string, data: CreateZoneInput) {
    return prisma.zone.create({
      data: {
        tenantId,
        name: data.name,
        region: data.region,
        timezone: data.timezone,
        country: data.country,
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
        tenantAreas: {
          where: { status: 'ACTIVE' },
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
   * Get zone by ID
   */
  async findById(zoneId: string, includeDetails: boolean = true) {
    const include: Prisma.ZoneInclude = {
      tenant: {
        select: {
          id: true,
          name: true,
        },
      },
      tenantAreas: {
        where: { status: 'ACTIVE' },
        include: {
          sites: {
            where: { isActive: true },
            select: {
              id: true,
              name: true,
            },
          },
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
    };

    if (!includeDetails) {
      return prisma.zone.findUnique({
        where: { id: zoneId },
        include: {
          _count: {
            select: {
              tenantAreas: { where: { status: 'ACTIVE' } },
              sites: { where: { isActive: true } },
            },
          },
        },
      });
    }

    return prisma.zone.findUnique({
      where: { id: zoneId },
      include,
    });
  }

  /**
   * Get all zones with pagination and user scoping
   */
  async findAll(
    tenantId: string | undefined,
    skip: number,
    take: number,
    filters?: {
      status?: ZoneStatus;
      search?: string;
    },
    user?: BMSUser
  ) {
    const isSuperAdmin =
      user?.isRootUser ||
      user?.permissions?.includes('PERM_SUPER_ADMIN') ||
      user?.roles?.includes('SUPER_ADMIN');

    let scopedTenantIds: string[] | undefined;
    if (!isSuperAdmin && user && !tenantId) {
      scopedTenantIds = [];
      if (user.tenantId) scopedTenantIds.push(user.tenantId);
      if (user.id) {
        const dbUser = await prisma.user.findUnique({
          where: { id: user.id },
          select: { tenantId: true, scopeType: true, scopeId: true },
        });
        if (dbUser?.tenantId && !scopedTenantIds.includes(dbUser.tenantId)) {
          scopedTenantIds.push(dbUser.tenantId);
        }
        if (dbUser?.scopeType === 'TENANT' && dbUser?.scopeId && !scopedTenantIds.includes(dbUser.scopeId)) {
          scopedTenantIds.push(dbUser.scopeId);
        }
      }
    }

    const where: Prisma.ZoneWhereInput = {
      deletedAt: null,
      ...(tenantId && { tenantId }),
      ...(scopedTenantIds && scopedTenantIds.length > 0 && { tenantId: { in: scopedTenantIds } }),
      ...(filters?.status && { status: filters.status }),
      ...(filters?.search && {
        OR: [
          { name: { contains: filters.search, mode: 'insensitive' } },
          { description: { contains: filters.search, mode: 'insensitive' } },
          { region: { contains: filters.search, mode: 'insensitive' } },
        ],
      }),
    };

    const [data, total] = await Promise.all([
      prisma.zone.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          tenant: {
            select: {
              id: true,
              name: true,
            },
          },
          _count: {
            select: {
              tenantAreas: { where: { status: 'ACTIVE' } },
              sites: { where: { isActive: true } },
            },
          },
        },
      }),
      prisma.zone.count({ where }),
    ]);

    return { data, total };
  }

  /**
   * Update zone
   */
  async update(zoneId: string, data: UpdateZoneInput) {
    const { tenantId, ...updateData } = data as any;
    if (data.features) {
      updateData.features = data.features as any;
    }

    return prisma.zone.update({
      where: { id: zoneId },
      data: updateData,
      include: {
        tenantAreas: {
          where: { status: 'ACTIVE' },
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
          },
        },
      },
    });
  }

  /**
   * Soft delete zone
   */
  async softDelete(zoneId: string) {
    return prisma.zone.update({
      where: { id: zoneId },
      data: { deletedAt: new Date(), status: 'INACTIVE' },
    });
  }

  /**
   * Get zone hierarchy (zone → tenantAreas → sites → devices)
   */
  async getHierarchy(zoneId: string) {
    return prisma.zone.findUnique({
      where: { id: zoneId },
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
          },
        },
        tenantAreas: {
          where: { status: 'ACTIVE' },
          include: {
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
   * Get zone stats
   */
  async getStats(zoneId: string) {
    const [tenantAreas, sites, devices] = await Promise.all([
      prisma.tenantArea.count({
        where: { zoneId, status: 'ACTIVE' },
      }),
      prisma.site.count({
        where: { zoneId, isActive: true },
      }),
      prisma.device.count({
        where: {
          site: { zoneId },
          isActive: true,
        },
      }),
    ]);

    return { tenantAreas, sites, devices };
  }

  /**
   * Find zone by name within tenant
   */
  async findByName(tenantId: string, name: string) {
    return prisma.zone.findFirst({
      where: {
        tenantId,
        name,
        deletedAt: null,
      },
    });
  }

  /**
   * Find child areas of zone
   */
  async findChildAreas(zoneId: string) {
    return prisma.tenantArea.findMany({
      where: { zoneId, deletedAt: null },
    });
  }

  /**
   * Soft delete zone and cascade to child areas atomically
   */
  async softDeleteWithAreas(zoneId: string) {
    return prisma.$transaction(async (tx) => {
      const zone = await tx.zone.update({
        where: { id: zoneId },
        data: { deletedAt: new Date(), status: 'INACTIVE' },
      });

      await tx.tenantArea.updateMany({
        where: { zoneId, deletedAt: null },
        data: { deletedAt: new Date(), status: 'INACTIVE' },
      });

      return zone;
    });
  }

  /**
   * Reactivate zone and cascade to child areas atomically
   */
  async reactivateWithAreas(zoneId: string) {
    return prisma.$transaction(async (tx) => {
      const zone = await tx.zone.update({
        where: { id: zoneId },
        data: { deletedAt: null, status: 'ACTIVE' },
      });

      await tx.tenantArea.updateMany({
        where: { zoneId },
        data: { deletedAt: null, status: 'ACTIVE' },
      });

      return zone;
    });
  }
}

export const zoneRepository = new ZoneRepository();

