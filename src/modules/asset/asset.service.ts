import { AssetRepository } from './asset.repository';
import { CreateAssetInput, UpdateAssetInput } from './asset.dto';
import { NotFoundError, ConflictError, BadRequestError } from '../../common/errors/HttpErrors';
import { prisma } from '../../config/prisma';
import { AssetType } from '../../generated/prisma/client';
import { SiteService } from '../site/site.service';
import { redis, redisKey } from '../../config/redis';
import logger from '../../common/utils/logger';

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

    // Validate parent asset if provided
    if (data.parentAssetId) {
      const parent = await this.repository.findById(data.parentAssetId);
      if (!parent) {
        throw new NotFoundError(`Parent asset ${data.parentAssetId} not found`, 'PARENT_ASSET_NOT_FOUND');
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
        parentAssetId: data.parentAssetId || null,
        deletedAt: null,
      },
    });

    if (existing) {
      throw new ConflictError(
        `Asset with name "${data.name}" already exists${data.parentAssetId ? ' in this parent' : ''}`,
        'DUPLICATE_ASSET_NAME'
      );
    }

    const asset = await this.repository.create(siteId, data);

    // Invalidate cache
    await this.invalidateCache(asset.id);

    logger.info(`Asset created: ${asset.name} (${asset.id})`, {
      siteId,
      assetType: data.assetType,
      userId,
    });

    return asset;
  }

  /**
   * Get asset by ID with cache
   */
  async findById(assetId: string) {
    // Check cache
    const cacheKey = redisKey('asset', assetId);
    const cached = await redis.get(cacheKey);
    
    if (cached) {
      return JSON.parse(cached);
    }

    const asset = await this.repository.findById(assetId);
    if (!asset) {
      throw new NotFoundError(`Asset with id ${assetId} not found`, 'ASSET_NOT_FOUND');
    }

    // Cache for 5 minutes
    await redis.set(cacheKey, JSON.stringify(asset), 'EX', 300);

    return asset;
  }

  /**
   * Get all assets for a site
   */
  async findAll(siteId: number, page: number, pageSize: number, filters?: any) {
    await siteService.findById(siteId);
    const skip = (page - 1) * pageSize;
    return this.repository.findAll(siteId, skip, pageSize, filters);
  }

  /**
   * Get asset hierarchy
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

    // Validate parent asset if changing
    if (data.parentAssetId) {
      const parent = await this.repository.findById(data.parentAssetId);
      if (!parent) {
        throw new NotFoundError(`Parent asset ${data.parentAssetId} not found`, 'PARENT_ASSET_NOT_FOUND');
      }
      if (parent.siteId !== asset.siteId) {
        throw new BadRequestError('Parent asset does not belong to this site', 'PARENT_NOT_IN_SITE');
      }
      // Prevent circular reference
      if (data.parentAssetId === assetId) {
        throw new BadRequestError('Asset cannot be its own parent', 'CIRCULAR_REFERENCE');
      }
    }

    // Check name uniqueness if changing
    if (data.name && data.name !== asset.name) {
      const existing = await prisma.asset.findFirst({
        where: {
          siteId: asset.siteId,
          name: data.name,
          parentAssetId: data.parentAssetId || asset.parentAssetId,
          deletedAt: null,
          id: { not: assetId },
        },
      });

      if (existing) {
        throw new ConflictError(
          `Asset with name "${data.name}" already exists`,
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
   * Delete asset (soft delete)
   */
  async delete(assetId: string, userId?: string) {
    const asset = await this.findById(assetId);

    // Check if asset has children
    const children = await prisma.asset.count({
      where: { parentAssetId: assetId, deletedAt: null },
    });

    if (children > 0) {
      throw new BadRequestError(
        `Cannot delete asset with ${children} child assets. Delete children first.`,
        'ASSET_HAS_CHILDREN'
      );
    }

    // Check if asset has devices
    const devices = await prisma.device.count({
      where: { assetId, isActive: true },
    });

    if (devices > 0) {
      throw new BadRequestError(
        `Cannot delete asset with ${devices} associated devices. Remove devices first.`,
        'ASSET_HAS_DEVICES'
      );
    }

    const deleted = await this.repository.softDelete(assetId);

    // Invalidate cache
    await this.invalidateCache(assetId);

    logger.info(`Asset deleted: ${asset.name} (${asset.id})`, {
      siteId: asset.siteId,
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
   * Get devices under an asset (including sub-assets)
   */
  async getDevicesUnderAsset(assetId: string) {
    await this.findById(assetId);
    
    // Get all child asset IDs recursively
    const childAssetIds = await this.getAllChildAssetIds(assetId);
    
    // Get devices for all assets
    const devices = await prisma.device.findMany({
      where: {
        OR: [
          { assetId },
          { assetId: { in: childAssetIds } },
        ],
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
   * Get all child asset IDs recursively
   */
  private async getAllChildAssetIds(assetId: string): Promise<string[]> {
    const children = await prisma.asset.findMany({
      where: { parentAssetId: assetId, deletedAt: null },
      select: { id: true },
    });

    const childIds = children.map((c: { id: string }) => c.id);
    const grandChildIds = await Promise.all(
      children.map((c: { id: string }) => this.getAllChildAssetIds(c.id))
    );

    return [...childIds, ...grandChildIds.flat()];
  }

  /**
   * Invalidate asset cache
   */
  private async invalidateCache(assetId: string) {
    await redis.del(redisKey('asset', assetId));
  }
}