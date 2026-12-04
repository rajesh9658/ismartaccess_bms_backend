import { TenantAreaRepository } from './tenant-area.repository';
import { UpdateTenantAreaInput, createTenantAreaSchema } from './tenant-area.dto';
import { NotFoundError, ConflictError, ForbiddenError, BadRequestError } from '../../common/errors/HttpErrors';
import { TenantService } from '../tenant/tenant.service';
import { ZoneService } from '../zone/zone.service';
import { redisKey, safeRedisDel, safeRedisGet, safeRedisSet } from '../../config/redis';
import logger from '../../common/utils/logger';
import { accessScopeResolver } from '../rbac/access-scope-resolver';
import { BMSUser, isSuperAdminUser } from '../../common/utils/api-client';

const tenantService = new TenantService();
const zoneService = new ZoneService();

export class TenantAreaService {
  private repository: TenantAreaRepository;

  constructor() {
    this.repository = new TenantAreaRepository();
  }

  /**
   * Create a new area with tenant boundary validation and pinning
   */
  async create(tenantIdParam: string | undefined, zoneIdParam: string | undefined, data: any, callerOrUserId?: BMSUser | string) {
    const caller = typeof callerOrUserId === 'object' ? callerOrUserId : undefined;
    const userId = typeof callerOrUserId === 'string' ? callerOrUserId : caller?.id;

    let tenantId: string = tenantIdParam || '';
    if (caller && !isSuperAdminUser(caller)) {
      if (tenantIdParam && caller.tenantId !== tenantIdParam) {
        throw new ForbiddenError('Access denied: You cannot create areas for another tenant', 'CROSS_TENANT_ACCESS_DENIED');
      }
      if (data?.tenantId && caller.tenantId && data.tenantId !== caller.tenantId) {
        throw new ForbiddenError('Access denied: You cannot create areas for another tenant', 'CROSS_TENANT_ACCESS_DENIED');
      }
      tenantId = (caller.tenantId || tenantIdParam) as string;
    } else {
      tenantId = (tenantIdParam || data?.tenantId || caller?.tenantId) as string;
    }

    const zoneId = (zoneIdParam || data?.zoneId) as string;
    if (!zoneId) {
      throw new BadRequestError('zoneId is required to create an area', 'ZONE_ID_REQUIRED');
    }

    const zone = await zoneService.findById(zoneId);
    if (!tenantId) {
      tenantId = zone.tenantId;
    }

    if (zone.tenantId !== tenantId) {
      throw new ForbiddenError(
        'Access denied: Zone does not belong to the specified tenant',
        'CROSS_TENANT_ACCESS_DENIED'
      );
    }

    const validated = createTenantAreaSchema.parse({
      ...data,
      tenantId,
      zoneId,
    });

    // Validate tenant exists
    await tenantService.findById(tenantId);

    // Check if area with same name exists in zone
    const existing = await this.repository.findByName(zoneId, validated.name);

    if (existing) {
      throw new ConflictError(
        `Area with name "${validated.name}" already exists in this zone`,
        'DUPLICATE_AREA_NAME'
      );
    }

    const area = await this.repository.create(tenantId, zoneId, validated);

    // Invalidate cache
    await this.invalidateCache(area.id);

    logger.info(`Area created: ${area.name} (${area.id})`, {
      tenantId,
      zoneId,
      userId,
    });

    return area;
  }

  /**
   * Get area by ID with cache
   */
  async findById(areaId: string) {
    // Check cache
    const cacheKey = redisKey('area', areaId);
    const cached = await safeRedisGet(cacheKey);
    
    if (cached) {
      return JSON.parse(cached);
    }

    const area = await this.repository.findById(areaId);
    if (!area) {
      throw new NotFoundError(`Area with id ${areaId} not found`, 'AREA_NOT_FOUND');
    }

    // Cache for 5 minutes
    await safeRedisSet(cacheKey, JSON.stringify(area), 300);

    return area;
  }

  /**
   * Get all areas with optional zoneId
   */
  async findAll(zoneId: string | undefined, page: number, pageSize: number, filters?: any, user?: BMSUser) {
    if (zoneId) {
      await zoneService.findById(zoneId);
    }
    const skip = (page - 1) * pageSize;
    return this.repository.findAll(zoneId, skip, pageSize, filters, user);
  }

  /**
   * Get all areas for a tenant
   */
  async findAllByTenant(tenantId: string, page: number, pageSize: number, filters?: any, user?: BMSUser) {
    await tenantService.findById(tenantId);
    const skip = (page - 1) * pageSize;
    return this.repository.findAll(undefined, skip, pageSize, { ...filters, tenantId }, user);
  }

  /**
   * Update area
   */
  async update(areaId: string, data: UpdateTenantAreaInput, userId?: string) {
    const area = await this.findById(areaId);

    // Check name uniqueness if changing
    if (data.name && data.name !== area.name) {
      const existing = await this.repository.findByName(area.zoneId, data.name);
      if (existing && existing.id !== areaId) {
        throw new ConflictError(
          `Area with name "${data.name}" already exists in this zone`,
          'DUPLICATE_AREA_NAME'
        );
      }
    }

    if (data.status === 'ACTIVE') {
      (data as any).deletedAt = null;
    }

    const updated = await this.repository.update(areaId, data);

    // Invalidate cache
    await this.invalidateCache(areaId);

    logger.info(`Area updated: ${updated.name} (${updated.id})`, {
      tenantId: area.tenantId,
      zoneId: area.zoneId,
      userId,
      changes: Object.keys(data),
    });

    return updated;
  }

  /**
   * Delete area (soft delete with sites)
   */
  async delete(areaId: string, userId?: string) {
    const area = await this.findById(areaId);

    const deleted = await this.repository.softDeleteWithSites(areaId);

    // Invalidate cache
    await this.invalidateCache(areaId);

    logger.info(`Area deleted: ${area.name} (${area.id})`, {
      tenantId: area.tenantId,
      zoneId: area.zoneId,
      userId,
    });

    return deleted;
  }

  /**
   * Reactivate area (clears deletedAt, sets status to ACTIVE, and restores sites)
   */
  async reactivate(areaId: string, userId?: string) {
    const area = await this.repository.findById(areaId);

    if (!area) {
      throw new NotFoundError(`Area ${areaId} not found`, 'AREA_NOT_FOUND');
    }

    const reactivated = await this.repository.reactivateWithSites(areaId);

    await this.invalidateCache(areaId);

    logger.info(`Area reactivated: ${reactivated.name} (${reactivated.id})`, {
      tenantId: area.tenantId,
      zoneId: area.zoneId,
      userId,
    });

    return reactivated;
  }

  /**
   * Get area hierarchy
   */
  async getHierarchy(areaId: string) {
    await this.findById(areaId);
    return this.repository.getHierarchy(areaId);
  }

  /**
   * Get area stats
   */
  async getStats(areaId: string) {
    await this.findById(areaId);
    return this.repository.getStats(areaId);
  }

  /**
   * Invalidate area cache
   */
  private async invalidateCache(areaId: string) {
    await safeRedisDel(redisKey('area', areaId));
    await accessScopeResolver.evictAffectedUsers('tenantArea', areaId);
  }
}
