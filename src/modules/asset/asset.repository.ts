import { prisma } from '../../config/prisma';
import { CreateAssetInput, UpdateAssetInput, AssetQueryParams } from './asset.dto';
import { Prisma, AssetType, AssetStatus } from '../../generated/prisma/client';

export class AssetRepository {
  /**
   * Create a new asset with computed depth and materialized path
   */
  async create(siteId: number, data: CreateAssetInput) {
    const parentId = data.parentId !== undefined ? data.parentId : (data.parentAssetId ?? null);
    let depth = 0;
    let parentPath: string | null = null;

    if (parentId) {
      const parent = await prisma.asset.findUnique({
        where: { id: parentId },
        select: { id: true, depth: true, path: true },
      });
      if (parent) {
        depth = parent.depth + 1;
        parentPath = parent.path || `/${parent.id}`;
      }
    }

    const created = await prisma.asset.create({
      data: {
        siteId,
        name: data.name,
        assetType: data.assetType,
        description: data.description,
        parentId,
        depth,
        order: data.order ?? 0,
        metadata: data.metadata ? (data.metadata as Prisma.InputJsonValue) : Prisma.JsonNull,
        status: data.status,
        installDate: data.installDate ? new Date(data.installDate) : undefined,
        installBy: data.installBy,
        lastVisitDate: data.lastVisitDate ? new Date(data.lastVisitDate) : undefined,
        firmware: data.firmware,
        serialNumber: (data.serialNumber && data.serialNumber.trim().length > 0)
          ? data.serialNumber.trim()
          : `AST-${(data.assetType || 'GEN').replace(/_/g, '').substring(0, 3).toUpperCase()}-${siteId}-${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).substring(2, 6).toUpperCase()}`,
        sochiotDeviceIds: data.sochiotDeviceIds || [],
        widgetConfig: data.widgetConfig ? (data.widgetConfig as Prisma.InputJsonValue) : undefined,
      },
      include: {
        parent: {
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
            depth: true,
            order: true,
          },
        },
      },
    });

    // Materialize path
    const path = parentPath ? `${parentPath}/${created.id}` : `/${created.id}`;
    return prisma.asset.update({
      where: { id: created.id },
      data: { path },
      include: {
        parent: {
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
            depth: true,
            order: true,
          },
        },
      },
    });
  }

  /**
   * Get asset by ID with hierarchy details
   */
  async findById(assetId: string, includeHierarchy: boolean = true) {
    if (!includeHierarchy) {
      return prisma.asset.findUnique({
        where: { id: assetId, deletedAt: null },
        include: {
          parent: {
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
      });
    }

    return prisma.asset.findUnique({
      where: { id: assetId, deletedAt: null },
      include: {
        site: {
          select: {
            id: true,
            name: true,
          },
        },
        parent: {
          select: {
            id: true,
            name: true,
            assetType: true,
          },
        },
        children: {
          where: { deletedAt: null },
          orderBy: [{ order: 'asc' }, { name: 'asc' }],
          include: {
            children: {
              where: { deletedAt: null },
              orderBy: [{ order: 'asc' }, { name: 'asc' }],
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
   * Get all assets for a site or permitted sites with pagination and advanced filtering
   */
  async findAll(
    siteId: number | undefined,
    skip: number,
    take: number,
    filters?: AssetQueryParams,
    permittedSiteIds?: number[],
    permittedAssetIds?: string[]
  ) {
    if (permittedAssetIds !== undefined && permittedAssetIds.length === 0) {
      return { data: [], total: 0 };
    }

    const parentId = filters?.parentId !== undefined ? filters.parentId : filters?.parentAssetId;

    let siteFilter: Prisma.IntFilter | number | undefined = undefined;
    if (siteId !== undefined) {
      siteFilter = siteId;
    } else if (permittedSiteIds !== undefined) {
      siteFilter = { in: permittedSiteIds };
    }

    const where: Prisma.AssetWhereInput = {
      ...(siteFilter !== undefined ? { siteId: siteFilter } : {}),
      ...(permittedAssetIds !== undefined ? { id: { in: permittedAssetIds } } : {}),
      deletedAt: null,
      ...(filters?.assetType && { assetType: filters.assetType }),
      ...(filters?.status && { status: filters.status }),
      ...(parentId !== undefined && { parentId: parentId === 'null' ? null : parentId }),
      ...(filters?.depth !== undefined && { depth: filters.depth }),
      ...((filters?.minDepth !== undefined || filters?.maxDepth !== undefined) && {
        depth: {
          ...(filters?.minDepth !== undefined && { gte: filters.minDepth }),
          ...(filters?.maxDepth !== undefined && { lte: filters.maxDepth }),
        },
      }),
      ...(filters?.pathPrefix && { path: { startsWith: filters.pathPrefix } }),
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
        orderBy: [{ depth: 'asc' }, { order: 'asc' }, { createdAt: 'desc' }],
        include: {
          site: {
            select: {
              id: true,
              name: true,
            },
          },
          parent: {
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
   * Get asset hierarchy (arbitrary depth recursive tree)
   */
  async getHierarchy(siteId: number, rootAssetId?: string) {
    let rootAsset: { id: string; path: string | null } | null = null;

    if (rootAssetId) {
      rootAsset = await prisma.asset.findUnique({
        where: { id: rootAssetId, deletedAt: null },
        select: { id: true, path: true },
      });
      if (!rootAsset) {
        return [];
      }
    }

    const rootPath = rootAsset?.path || (rootAssetId ? `/${rootAssetId}` : null);

    const where: Prisma.AssetWhereInput = {
      siteId,
      deletedAt: null,
      ...(rootPath
        ? {
            OR: [
              { id: rootAssetId },
              { path: { startsWith: `${rootPath}/` } },
            ],
          }
        : {}),
    };

    const allAssets = await prisma.asset.findMany({
      where,
      include: {
        devices: {
          where: { isActive: true },
          select: {
            id: true,
            name: true,
            category: true,
            bmsDeviceId: true,
            isActive: true,
          },
        },
      },
      orderBy: [{ depth: 'asc' }, { order: 'asc' }, { name: 'asc' }],
    });

    // Build in-memory recursive tree supporting unlimited nesting levels
    const nodeMap = new Map<string, any>();
    allAssets.forEach((asset) => {
      nodeMap.set(asset.id, { ...asset, children: [] });
    });

    const rootNodes: any[] = [];

    allAssets.forEach((asset) => {
      const currentNode = nodeMap.get(asset.id);
      if (asset.parentId && nodeMap.has(asset.parentId) && asset.id !== rootAssetId) {
        const parentNode = nodeMap.get(asset.parentId);
        parentNode.children.push(currentNode);
      } else {
        rootNodes.push(currentNode);
      }
    });

    return rootNodes;
  }

  /**
   * Update asset with subtree path/depth cascade when hierarchy moves
   */
  async update(assetId: string, data: UpdateAssetInput) {
    const currentAsset = await prisma.asset.findUnique({
      where: { id: assetId },
    });

    if (!currentAsset) {
      throw new Error(`Asset ${assetId} not found`);
    }

    const hasNewParent = data.parentId !== undefined || data.parentAssetId !== undefined;
    const newParentId = data.parentId !== undefined ? data.parentId : (data.parentAssetId ?? undefined);

    let newDepth = currentAsset.depth;
    let newPath = currentAsset.path || `/${currentAsset.id}`;
    let hierarchyChanged = false;

    if (hasNewParent && newParentId !== currentAsset.parentId) {
      hierarchyChanged = true;
      if (newParentId) {
        const parent = await prisma.asset.findUnique({
          where: { id: newParentId },
          select: { id: true, depth: true, path: true },
        });
        if (parent) {
          newDepth = parent.depth + 1;
          const pPath = parent.path || `/${parent.id}`;
          newPath = `${pPath}/${assetId}`;
        }
      } else {
        newDepth = 0;
        newPath = `/${assetId}`;
      }
    }

    const updateData: Prisma.AssetUpdateInput = {
      ...(data.name && { name: data.name }),
      ...(data.assetType && { assetType: data.assetType }),
      ...(data.description !== undefined && { description: data.description }),
      ...(data.status && { status: data.status }),
      ...(data.order !== undefined && { order: data.order }),
      ...(data.metadata !== undefined && {
        metadata: data.metadata ? (data.metadata as Prisma.InputJsonValue) : Prisma.JsonNull,
      }),
      ...(hasNewParent && { parent: newParentId ? { connect: { id: newParentId } } : { disconnect: true } }),
      ...(hierarchyChanged && { depth: newDepth, path: newPath }),
      ...(data.installDate !== undefined && {
        installDate: data.installDate ? new Date(data.installDate) : null,
      }),
      ...(data.installBy !== undefined && { installBy: data.installBy }),
      ...(data.lastVisitDate !== undefined && {
        lastVisitDate: data.lastVisitDate ? new Date(data.lastVisitDate) : null,
      }),
      ...(data.firmware !== undefined && { firmware: data.firmware }),
      ...(data.serialNumber !== undefined && { serialNumber: data.serialNumber }),
      ...(data.sochiotDeviceIds !== undefined && { sochiotDeviceIds: data.sochiotDeviceIds }),
      ...(data.widgetConfig !== undefined && {
        widgetConfig: data.widgetConfig ? (data.widgetConfig as Prisma.InputJsonValue) : Prisma.JsonNull,
      }),
    };

    const updated = await prisma.asset.update({
      where: { id: assetId },
      data: updateData,
      include: {
        parent: {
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
            depth: true,
            order: true,
          },
        },
      },
    });

    // If hierarchy path changed, cascade updates to all descendants
    if (hierarchyChanged && currentAsset.path) {
      const oldPath = currentAsset.path;
      const descendants = await prisma.asset.findMany({
        where: {
          siteId: currentAsset.siteId,
          deletedAt: null,
          path: { startsWith: `${oldPath}/` },
        },
        select: { id: true, depth: true, path: true },
      });

      for (const descendant of descendants) {
        if (descendant.path) {
          const relativeSubpath = descendant.path.slice(oldPath.length);
          const updatedDescendantPath = `${newPath}${relativeSubpath}`;
          const updatedDescendantDepth = newDepth + (descendant.depth - currentAsset.depth);

          await prisma.asset.update({
            where: { id: descendant.id },
            data: {
              path: updatedDescendantPath,
              depth: updatedDescendantDepth,
            },
          });
        }
      }
    }

    return updated;
  }

  /**
   * Soft delete asset and all descendants
   */
  async softDelete(assetId: string) {
    const asset = await prisma.asset.findUnique({
      where: { id: assetId },
      select: { id: true, path: true, siteId: true },
    });

    if (!asset) {
      throw new Error(`Asset ${assetId} not found`);
    }

    const path = asset.path || `/${assetId}`;

    // Soft delete descendants first
    await prisma.asset.updateMany({
      where: {
        siteId: asset.siteId,
        path: { startsWith: `${path}/` },
        deletedAt: null,
      },
      data: {
        deletedAt: new Date(),
        status: AssetStatus.INACTIVE,
      },
    });

    // Soft delete target asset
    return prisma.asset.update({
      where: { id: assetId },
      data: {
        deletedAt: new Date(),
        status: AssetStatus.INACTIVE,
      },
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
      orderBy: [{ depth: 'asc' }, { order: 'asc' }, { name: 'asc' }],
      include: {
        parent: {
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
    });
  }

  /**
   * Get asset stats
   */
  async getStats(siteId: number) {
    const [total, byType, byStatus, byDepth, devices] = await Promise.all([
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
      prisma.asset.groupBy({
        by: ['depth'],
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
      byDepth: byDepth.reduce((acc, curr) => {
        acc[`level_${curr.depth}`] = curr._count;
        return acc;
      }, {} as Record<string, number>),
      devices,
    };
  }
}