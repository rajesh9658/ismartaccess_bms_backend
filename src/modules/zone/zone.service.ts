import { ZoneRepository } from './zone.repository';
import { CreateZoneInput, UpdateZoneInput } from './zone.dto';
import { NotFoundError, ConflictError, BadRequestError } from '../../common/errors/HttpErrors';
import { TenantService } from '../tenant/tenant.service';
import { prisma } from '../../config/prisma';
import { redis, redisKey } from '../../config/redis';
import logger from '../../common/utils/logger';

import { BMSUser } from '../../common/utils/api-client';

const tenantService = new TenantService();

export class ZoneService {
  private repository: ZoneRepository;

  constructor() {
    this.repository = new ZoneRepository();
  }

  /**
   * Create a new zone
   */
  async create(tenantId: string, data: CreateZoneInput, userId?: string) {
    if (!tenantId) {
      throw new BadRequestError('tenantId is required to create a zone', 'TENANT_ID_REQUIRED');
    }
    // Validate tenant exists
    await tenantService.findById(tenantId);

    // Check if zone with same name exists
    const existing = await prisma.zone.findFirst({
      where: {
        tenantId,
        name: data.name,
        deletedAt: null,
      },
    });

    if (existing) {
      throw new ConflictError(
        `Zone with name "${data.name}" already exists in this tenant`,
        'DUPLICATE_ZONE_NAME'
      );
    }

    const zone = await this.repository.create(tenantId, data);

    // Invalidate cache
    await this.invalidateCache(zone.id);

    logger.info(`Zone created: ${zone.name} (${zone.id})`, {
      tenantId,
      userId,
    });

    return zone;
  }

  /**
   * Get zone by ID with cache
   */
  async findById(zoneId: string) {
    // Check cache
    const cacheKey = redisKey('zone', zoneId);
    const cached = await redis.get(cacheKey);
    
    if (cached) {
      return JSON.parse(cached);
    }

    const zone = await this.repository.findById(zoneId);
    if (!zone) {
      throw new NotFoundError(`Zone with id ${zoneId} not found`, 'ZONE_NOT_FOUND');
    }

    // Cache for 5 minutes
    await redis.set(cacheKey, JSON.stringify(zone), 'EX', 300);

    return zone;
  }

  /**
   * Get zones with optional tenantId filtering and user scoping
   */
  async findAll(
    tenantId: string | undefined,
    page: number,
    pageSize: number,
    filters?: any,
    user?: BMSUser
  ) {
    if (tenantId) {
      await tenantService.findById(tenantId);
    }
    const skip = (page - 1) * pageSize;
    return this.repository.findAll(tenantId, skip, pageSize, filters, user);
  }

  /**
   * Update zone
   */
  async update(zoneId: string, data: UpdateZoneInput, userId?: string) {
    const zone = await this.findById(zoneId);

    // Check name uniqueness if changing
    if (data.name && data.name !== zone.name) {
      const existing = await prisma.zone.findFirst({
        where: {
          tenantId: zone.tenantId,
          name: data.name,
          deletedAt: null,
        },
      });
      if (existing && existing.id !== zoneId) {
        throw new ConflictError(
          `Zone with name "${data.name}" already exists in this tenant`,
          'DUPLICATE_ZONE_NAME'
        );
      }
    }

    if (data.status === 'ACTIVE') {
      (data as any).deletedAt = null;
    }

    const updated = await this.repository.update(zoneId, data);

    // Invalidate cache
    await this.invalidateCache(zoneId);

    logger.info(`Zone updated: ${updated.name} (${updated.id})`, {
      tenantId: zone.tenantId,
      userId,
      changes: Object.keys(data),
    });

    return updated;
  }

  /**
   * Delete zone (soft delete)
   */
  async delete(zoneId: string, userId?: string) {
    const zone = await this.findById(zoneId);

    // Check if zone has active areas
    const areas = await prisma.tenantArea.findMany({
      where: { zoneId, status: 'ACTIVE' },
    });

    if (areas.length > 0) {
      // Soft delete all areas first
      for (const area of areas) {
        await prisma.tenantArea.update({
          where: { id: area.id },
          data: { status: 'INACTIVE' },
        });
      }
    }

    const deleted = await this.repository.softDelete(zoneId);

    // Invalidate cache
    await this.invalidateCache(zoneId);

    logger.info(`Zone deleted: ${zone.name} (${zone.id})`, {
      tenantId: zone.tenantId,
      userId,
    });

    return deleted;
  }

  /**
   * Reactivate zone (clears deletedAt, sets status to ACTIVE, and restores areas)
   */
  async reactivate(zoneId: string, userId?: string) {
    const zone = await prisma.zone.findUnique({
      where: { id: zoneId },
    });

    if (!zone) {
      throw new NotFoundError(`Zone ${zoneId} not found`, 'ZONE_NOT_FOUND');
    }

    const reactivated = await prisma.zone.update({
      where: { id: zoneId },
      data: { deletedAt: null, status: 'ACTIVE' },
    });

    // Reactivate associated areas
    await prisma.tenantArea.updateMany({
      where: { zoneId },
      data: { status: 'ACTIVE' },
    });

    await this.invalidateCache(zoneId);

    logger.info(`Zone reactivated: ${reactivated.name} (${reactivated.id})`, {
      tenantId: zone.tenantId,
      userId,
    });

    return reactivated;
  }

  /**
   * Get zone hierarchy
   */
  async getHierarchy(zoneId: string) {
    await this.findById(zoneId);
    return this.repository.getHierarchy(zoneId);
  }

  /**
   * Get zone stats
   */
  async getStats(zoneId: string) {
    await this.findById(zoneId);
    return this.repository.getStats(zoneId);
  }

  /**
   * Invalidate zone cache
   */
  private async invalidateCache(zoneId: string) {
    await redis.del(redisKey('zone', zoneId));
  }
}