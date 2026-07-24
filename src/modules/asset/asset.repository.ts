import { prisma } from '../../config/prisma';
import { CreateAssetInput, UpdateAssetInput } from './asset.dto';
import { Prisma, AssetType, AssetStatus } from '../../generated/prisma/client';

export class AssetRepository {
  /**
   * Create a new asset
   */
  async create(siteId: number, data: CreateAssetInput) {
    return prisma.asset.create({
      data: {
        siteId,
        name: data.name,
        assetType: data.assetType,
        description: data.description,
        parentAssetId: data.parentAssetId,
        status: data.status,
        installDate: data.installDate ? new Date(data.installDate) : undefined,
        installBy: data.installBy,
        lastVisitDate: data.lastVisitDate ? new Date(data.lastVisitDate) : undefined,
        firmware: data.firmware,
        serialNumber: data.serialNumber,
        sochiotDeviceIds: data.sochiotDeviceIds || [],
        widgetConfig: data.widgetConfig as any,
      },
      include: {
        parentAsset: {
          select: {
            id: true,
            name: true,
            assetType: true,
          },
        },
        children: {
          where: { deletedAt: null },
          select: {
            id: true,
            name: true,
            assetType: true,
            status: true,
          },
        },
      },
    });
  }

  /**
   * Get asset by ID with full hierarchy
   */
  async findById(assetId: string, includeHierarchy: boolean = true) {
    const include: Prisma.AssetInclude = {
      site: {
        select: {
          id: true,
          name: true,
        },
      },
      parentAsset: {
        select: {
          id: true,
          name: true,
          assetType: true,
        },
      },
      children: {
        where: { deletedAt: null },
        include: {
          children: {
            where: { deletedAt: null },
            include: {
              children: {
                where: { deletedAt: null },
              },
            },
          },
        },
      },
      devices: {
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          category: true,
          isActive: true,
          bmsDeviceId: true,
        },
      },
    };

    if (!includeHierarchy) {
      return prisma.asset.findUnique({
        where: { id: assetId, deletedAt: null },
        include: {
          _count: {
            select: {
              children: { where: { deletedAt: null } },
              devices: { where: { isActive: true } },
            },
          },
        },
      });
    }

    return prisma.asset.findUnique({
      where: { id: assetId, deletedAt: null },
      include,
    });
  }

  /**
   * Get all assets for a site with pagination
   */
  async findAll(
    siteId: number,
    skip: number,
    take: number,
    filters?: {
      assetType?: AssetType;
      status?: AssetStatus;
      search?: string;
      parentAssetId?: string;
    }
  ) {
    const where: Prisma.AssetWhereInput = {
      siteId,
      deletedAt: null,
      ...(filters?.assetType && { assetType: filters.assetType }),
      ...(filters?.status && { status: filters.status }),
      ...(filters?.parentAssetId !== undefined && { parentAssetId: filters.parentAssetId }),
      ...(filters?.search && {
        OR: [
          { name: { contains: filters.search, mode: 'insensitive' } },
          { description: { contains: filters.search, mode: 'insensitive' } },
          { serialNumber: { contains: filters.search, mode: 'insensitive' } },
        ],
      }),
    };

    const [data, total] = await Promise.all([
      prisma.asset.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          parentAsset: {
            select: {
              id: true,
              name: true,
              assetType: true,
            },
          },
          _count: {
            select: {
              children: { where: { deletedAt: null } },
              devices: { where: { isActive: true } },
            },
          },
        },
      }),
      prisma.asset.count({ where }),
    ]);

    return { data, total };
  }

  /**
   * Get asset hierarchy (tree structure)
   */
  async getHierarchy(siteId: number, rootAssetId?: string) {
    const where: Prisma.AssetWhereInput = {
      siteId,
      deletedAt: null,
      ...(rootAssetId ? { id: rootAssetId } : { parentAssetId: null }),
    };

    const assets = await prisma.asset.findMany({
      where,
      include: {
        children: {
          where: { deletedAt: null },
          include: {
            children: {
              where: { deletedAt: null },
              include: {
                children: {
                  where: { deletedAt: null },
                  include: {
                    devices: {
                      where: { isActive: true },
                      select: {
                        id: true,
                        name: true,
                        category: true,
                        bmsDeviceId: true,
                      },
                    },
                  },
                },
                devices: {
                  where: { isActive: true },
                  select: {
                    id: true,
                    name: true,
                    category: true,
                    bmsDeviceId: true,
                  },
                },
              },
            },
            devices: {
              where: { isActive: true },
              select: {
                id: true,
                name: true,
                category: true,
                bmsDeviceId: true,
              },
            },
          },
        },
        devices: {
          where: { isActive: true },
          select: {
            id: true,
            name: true,
            category: true,
            bmsDeviceId: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return assets;
  }

  /**
   * Update asset
   */
  async update(assetId: string, data: UpdateAssetInput) {
    const updateData: any = { ...data };
    if (data.installDate) {
      updateData.installDate = new Date(data.installDate);
    }
    if (data.lastVisitDate) {
      updateData.lastVisitDate = new Date(data.lastVisitDate);
    }
    if (data.widgetConfig) {
      updateData.widgetConfig = data.widgetConfig as any;
    }

    return prisma.asset.update({
      where: { id: assetId },
      data: updateData,
      include: {
        parentAsset: {
          select: {
            id: true,
            name: true,
            assetType: true,
          },
        },
        children: {
          where: { deletedAt: null },
          select: {
            id: true,
            name: true,
            assetType: true,
          },
        },
      },
    });
  }

  /**
   * Soft delete asset
   */
  async softDelete(assetId: string) {
    // First, soft delete all child assets
    const children = await prisma.asset.findMany({
      where: { parentAssetId: assetId, deletedAt: null },
      select: { id: true },
    });

    for (const child of children) {
      await this.softDelete(child.id);
    }

    // Then soft delete the asset itself
    return prisma.asset.update({
      where: { id: assetId },
      data: { deletedAt: new Date(), status: 'INACTIVE' },
    });
  }

  /**
   * Get assets by type
   */
  async findByType(siteId: number, assetType: AssetType) {
    return prisma.asset.findMany({
      where: {
        siteId,
        assetType,
        deletedAt: null,
      },
      include: {
        _count: {
          select: {
            children: { where: { deletedAt: null } },
            devices: { where: { isActive: true } },
          },
        },
      },
    });
  }

  /**
   * Get asset stats
   */
  async getStats(siteId: number) {
    const [total, byType, byStatus, devices] = await Promise.all([
      prisma.asset.count({
        where: { siteId, deletedAt: null },
      }),
      prisma.asset.groupBy({
        by: ['assetType'],
        where: { siteId, deletedAt: null },
        _count: true,
      }),
      prisma.asset.groupBy({
        by: ['status'],
        where: { siteId, deletedAt: null },
        _count: true,
      }),
      prisma.device.count({
        where: {
          siteId,
          isActive: true,
        },
      }),
    ]);

    return {
      total,
      byType: byType.reduce((acc, curr) => {
        acc[curr.assetType] = curr._count;
        return acc;
      }, {} as Record<string, number>),
      byStatus: byStatus.reduce((acc, curr) => {
        acc[curr.status] = curr._count;
        return acc;
      }, {} as Record<string, number>),
      devices,
    };
  }
}