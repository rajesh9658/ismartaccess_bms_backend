import { ZoneRepository } from './zone.repository';
import { createZoneSchema, UpdateZoneInput } from './zone.dto';
import { NotFoundError, ConflictError, BadRequestError, ForbiddenError } from '../../common/errors/HttpErrors';
import { TenantService } from '../tenant/tenant.service';
import { redisKey, safeRedisDel, safeRedisGet, safeRedisSet } from '../../config/redis';
import logger from '../../common/utils/logger';
import { accessScopeResolver } from '../rbac/access-scope-resolver';

import { BMSUser, isSuperAdminUser } from '../../common/utils/api-client';

const tenantService = new TenantService();

export class ZoneService {
  private repository: ZoneRepository;

  constructor() {
    this.repository = new ZoneRepository();
  }

  /**
   * Create a new zone with tenant boundary validation and pinning
   */
  async create(tenantIdParam: string | undefined, data: any, callerOrUserId?: BMSUser | string) {
    const caller = typeof callerOrUserId === 'object' ? callerOrUserId : undefined;
    const userId = typeof callerOrUserId === 'string' ? callerOrUserId : caller?.id;

    let tenantId = tenantIdParam;
    if (caller && !isSuperAdminUser(caller)) {
      if (tenantIdParam && caller.tenantId !== tenantIdParam) {
        throw new ForbiddenError('Access denied: You cannot create zones for another tenant', 'CROSS_TENANT_ACCESS_DENIED');
      }
      if (data?.tenantId && caller.tenantId && data.tenantId !== caller.tenantId) {
        throw new ForbiddenError('Access denied: You cannot create zones for another tenant', 'CROSS_TENANT_ACCESS_DENIED');
      }
      tenantId = caller.tenantId || tenantIdParam;
    } else {
      tenantId = (tenantIdParam || data?.tenantId || caller?.tenantId) as string;
    }

    if (!tenantId) {
      throw new BadRequestError('tenantId is required to create a zone', 'TENANT_ID_REQUIRED');
    }

    const validated = createZoneSchema.parse({
      ...data,
      tenantId,
    });

    // Validate tenant exists
    await tenantService.findById(tenantId);

    // Check if zone with same name exists
    const existing = await this.repository.findByName(tenantId, validated.name);

    if (existing) {
      throw new ConflictError(
        `Zone with name "${validated.name}" already exists in this tenant`,
        'DUPLICATE_ZONE_NAME'
      );
    }

    const zone = await this.repository.create(tenantId, validated);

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
    const cached = await safeRedisGet(cacheKey);
    
    if (cached) {
      return JSON.parse(cached);
    }

    const zone = await this.repository.findById(zoneId);
    if (!zone) {
      throw new NotFoundError(`Zone with id ${zoneId} not found`, 'ZONE_NOT_FOUND');
    }

    // Cache for 5 minutes
    await safeRedisSet(cacheKey, JSON.stringify(zone), 300);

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
      const existing = await this.repository.findByName(zone.tenantId, data.name);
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
   * Delete zone (soft delete with areas)
   */
  async delete(zoneId: string, userId?: string) {
    const zone = await this.findById(zoneId);

    const deleted = await this.repository.softDeleteWithAreas(zoneId);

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
    const zone = await this.repository.findById(zoneId);

    if (!zone) {
      throw new NotFoundError(`Zone ${zoneId} not found`, 'ZONE_NOT_FOUND');
    }

    const reactivated = await this.repository.reactivateWithAreas(zoneId);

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
    await safeRedisDel(redisKey('zone', zoneId));
    await accessScopeResolver.evictAffectedUsers('zone', zoneId);
  }
}
