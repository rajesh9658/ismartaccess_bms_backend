import { AssetRepository } from './asset.repository';
import { CreateAssetInput, UpdateAssetInput, AssetQueryParams } from './asset.dto';
import { NotFoundError, ConflictError, BadRequestError } from '../../common/errors/HttpErrors';
import { prisma } from '../../config/prisma';
import { AssetType } from '../../generated/prisma/client';
import { SiteService } from '../site/site.service';
import { redisKey, safeRedisDel, safeRedisGet, safeRedisSet } from '../../config/redis';
import logger from '../../common/utils/logger';
import { accessScopeResolver } from '../rbac/access-scope-resolver';

const siteService = new SiteService();

export class AssetService {
  private repository: AssetRepository;

  constructor() {
    this.repository = new AssetRepository();
  }

  /**
   * Create a new asset
   */
  async create(siteId: number, data: CreateAssetInput, userId?: string) {
    // Validate site exists
    const site = await siteService.findById(siteId);
    if (!site.isActive) {
      throw new BadRequestError('Cannot create asset in an inactive site', 'SITE_INACTIVE');
    }

    const parentId = data.parentId !== undefined ? data.parentId : (data.parentAssetId ?? null);

    // Validate parent asset if provided
    if (parentId) {
      const parent = await this.repository.findById(parentId);
      if (!parent) {
        throw new NotFoundError(`Parent asset ${parentId} not found`, 'PARENT_ASSET_NOT_FOUND');
      }
      if (parent.siteId !== siteId) {
        throw new BadRequestError('Parent asset does not belong to this site', 'PARENT_NOT_IN_SITE');
      }
    }

    // Check for duplicate name within same parent
    const existing = await prisma.asset.findFirst({
      where: {
        siteId,
        name: data.name,
        parentId: parentId || null,
        deletedAt: null,
      },
    });

    if (existing) {
      throw new ConflictError(
        `Asset with name "${data.name}" already exists${parentId ? ' in this parent' : ''}`,
        'DUPLICATE_ASSET_NAME'
      );
    }

    // Auto-generate serial number if not provided
    const serialNumber = (data.serialNumber && data.serialNumber.trim().length > 0)
      ? data.serialNumber.trim()
      : this.generateSerialNumber(siteId, data.assetType);

    const asset = await this.repository.create(siteId, {
      ...data,
      parentId,
      serialNumber,
    });

    // Invalidate cache
    await this.invalidateCache(asset.id);

    logger.info(`Asset created: ${asset.name} (${asset.id})`, {
      siteId,
      assetType: data.assetType,
      serialNumber: asset.serialNumber,
      depth: asset.depth,
      path: asset.path,
      userId,
    });

    return asset;
  }

  /**
   * Auto-generate a unique asset serial number
   * Format: AST-{TYPE_SHORT}-{SITE_ID}-{TIMESTAMP_HEX}{RANDOM}
   */
  generateSerialNumber(siteId: number, assetType: string): string {
    const typePrefix = assetType ? assetType.replace(/_/g, '').substring(0, 3).toUpperCase() : 'GEN';
    const timestamp = Date.now().toString(36).toUpperCase();
    const randomSuffix = Math.random().toString(36).substring(2, 6).toUpperCase();
    return `AST-${typePrefix}-${siteId}-${timestamp}${randomSuffix}`;
  }

  /**
   * Get asset by ID with cache
   */
  async findById(assetId: string) {
    // Check cache
    const cacheKey = redisKey('asset', assetId);
    const cached = await safeRedisGet(cacheKey);

    if (cached) {
      return JSON.parse(cached);
    }

    const asset = await this.repository.findById(assetId);
    if (!asset) {
      throw new NotFoundError(`Asset with id ${assetId} not found`, 'ASSET_NOT_FOUND');
    }

    // Cache for 5 minutes
    await safeRedisSet(cacheKey, JSON.stringify(asset), 300);

    return asset;
  }

  /**
   * Get all assets for a site or across permitted sites
   */
  async findAll(
    siteId: number | undefined,
    page: number,
    pageSize: number,
    filters?: AssetQueryParams,
    permittedSiteIds?: number[],
    permittedAssetIds?: string[]
  ) {
    if (siteId) {
      await siteService.findById(siteId);
    }
    const skip = (page - 1) * pageSize;
    return this.repository.findAll(siteId, skip, pageSize, filters, permittedSiteIds, permittedAssetIds);
  }

  /**
   * Get asset hierarchy tree
   */
  async getHierarchy(siteId: number, rootAssetId?: string) {
    await siteService.findById(siteId);
    return this.repository.getHierarchy(siteId, rootAssetId);
  }

  /**
   * Update asset
   */
  async update(assetId: string, data: UpdateAssetInput, userId?: string) {
    const asset = await this.findById(assetId);

    const hasNewParent = data.parentId !== undefined || data.parentAssetId !== undefined;
    const newParentId = data.parentId !== undefined ? data.parentId : (data.parentAssetId ?? undefined);

    // Validate parent asset if changing
    if (hasNewParent && newParentId !== asset.parentId) {
      if (newParentId) {
        if (newParentId === assetId) {
          throw new BadRequestError('Asset cannot be its own parent', 'CIRCULAR_REFERENCE');
        }

        const parent = await this.repository.findById(newParentId);
        if (!parent) {
          throw new NotFoundError(`Parent asset ${newParentId} not found`, 'PARENT_ASSET_NOT_FOUND');
        }
        if (parent.siteId !== asset.siteId) {
          throw new BadRequestError('Parent asset does not belong to this site', 'PARENT_NOT_IN_SITE');
        }

        // Circular reference prevention using materialized path
        const assetPath = asset.path || `/${assetId}`;
        if (parent.path && (parent.path === assetPath || parent.path.startsWith(`${assetPath}/`))) {
          throw new BadRequestError(
            'Cannot set parent to a descendant asset (circular hierarchy)',
            'CIRCULAR_REFERENCE'
          );
        }
      }
    }

    // Check name uniqueness if changing name or moving parent
    const targetName = data.name || asset.name;
    const targetParentId = hasNewParent ? (newParentId || null) : asset.parentId;

    if (data.name || hasNewParent) {
      const existing = await prisma.asset.findFirst({
        where: {
          siteId: asset.siteId,
          name: targetName,
          parentId: targetParentId,
          deletedAt: null,
          id: { not: assetId },
        },
      });

      if (existing) {
        throw new ConflictError(
          `Asset with name "${targetName}" already exists in this parent`,
          'DUPLICATE_ASSET_NAME'
        );
      }
    }

    const updated = await this.repository.update(assetId, data);

    // Invalidate cache
    await this.invalidateCache(assetId);

    logger.info(`Asset updated: ${updated.name} (${updated.id})`, {
      siteId: asset.siteId,
      userId,
      changes: Object.keys(data),
    });

    return updated;
  }

  /**
   * Delete asset (soft delete asset and subtree)
   */
  async delete(assetId: string, userId?: string) {
    const asset = await this.findById(assetId);
    const assetPath = asset.path || `/${assetId}`;

    // Find all subtree asset IDs
    const subtreeAssets = await prisma.asset.findMany({
      where: {
        siteId: asset.siteId,
        deletedAt: null,
        OR: [
          { id: assetId },
          { path: { startsWith: `${assetPath}/` } },
        ],
      },
      select: { id: true },
    });

    const subtreeIds = subtreeAssets.map((a: { id: string }) => a.id);

    // Check if asset or any of its children have active devices
    const devicesCount = await prisma.device.count({
      where: {
        assetId: { in: subtreeIds },
        isActive: true,
      },
    });

    if (devicesCount > 0) {
      throw new BadRequestError(
        `Cannot delete asset with ${devicesCount} active associated devices in its subtree. Remove devices first.`,
        'ASSET_HAS_DEVICES'
      );
    }

    const deleted = await this.repository.softDelete(assetId);

    // Invalidate caches
    for (const sub of subtreeAssets) {
      await this.invalidateCache(sub.id);
    }

    logger.info(`Asset deleted: ${asset.name} (${asset.id})`, {
      siteId: asset.siteId,
      subtreeDeletedCount: subtreeIds.length,
      userId,
    });

    return deleted;
  }

  /**
   * Get assets by type
   */
  async findByType(siteId: number, assetType: string) {
    await siteService.findById(siteId);
    return this.repository.findByType(siteId, assetType as AssetType);
  }

  /**
   * Get asset stats
   */
  async getStats(siteId: number) {
    await siteService.findById(siteId);
    return this.repository.getStats(siteId);
  }

  /**
   * Get devices under an asset (including all sub-assets in subtree)
   */
  async getDevicesUnderAsset(assetId: string) {
    const asset = await this.findById(assetId);
    const assetPath = asset.path || `/${assetId}`;

    // Get all descendant asset IDs using materialized path
    const subtreeAssets = await prisma.asset.findMany({
      where: {
        siteId: asset.siteId,
        deletedAt: null,
        OR: [
          { id: assetId },
          { path: { startsWith: `${assetPath}/` } },
        ],
      },
      select: { id: true },
    });

    const assetIds = subtreeAssets.map((a: { id: string }) => a.id);

    // Get devices for all assets
    const devices = await prisma.device.findMany({
      where: {
        assetId: { in: assetIds },
        isActive: true,
      },
      include: {
        profile: {
          select: {
            id: true,
            name: true,
            category: true,
          },
        },
      },
    });

    return devices;
  }

  /**
   * Invalidate asset cache
   */
  private async invalidateCache(assetId: string) {
    await safeRedisDel(redisKey('asset', assetId));
    await accessScopeResolver.evictAffectedUsers('asset', assetId);
  }
}