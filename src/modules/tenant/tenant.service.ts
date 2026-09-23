import { TenantRepository } from './tenant.repository';
import { CreateTenantInput, UpdateTenantInput, createTenantSchema, updateTenantSchema } from './tenant.dto';
import { CompanyService } from '../company/company.service';
import { NotFoundError, ConflictError } from '../../common/errors/HttpErrors';
import { prisma } from '../../config/prisma';
import { redis, redisKey } from '../../config/redis';
import logger from '../../common/utils/logger';
import { BMSUser } from '../../common/utils/api-client';

const companyService = new CompanyService();

export class TenantService {
  private repository: TenantRepository;

  constructor() {
    this.repository = new TenantRepository();
  }

  /**
   * Create a new tenant with default zone and area
   */
  async create(data: CreateTenantInput, userId?: string) {
    const validated = createTenantSchema.parse(data);

    // Ensure companyId is resolved
    if (!validated.companyId) {
      const defaultCompany = await companyService.getOrCreateDefaultCompany();
      validated.companyId = defaultCompany.id;
    } else {
      await companyService.findById(validated.companyId);
    }

    // Check if tenant with same Sochiot org ID exists
    if (validated.sochiotOrgId) {
      const existing = await this.repository.findBySochiotOrgId(validated.sochiotOrgId);
      if (existing) {
        throw new ConflictError(
          `Tenant with Sochiot organization ID ${validated.sochiotOrgId} already exists`,
          'DUPLICATE_SOCHIOT_ORG'
        );
      }
    }

    // Check if tenant with same email exists
    const existing = await prisma.tenant.findFirst({
      where: { email: validated.email, deletedAt: null },
    });
    if (existing) {
      throw new ConflictError(
        `Tenant with email ${validated.email} already exists`,
        'DUPLICATE_EMAIL'
      );
    }

    // Create tenant with default zone and area
    const tenant = await this.repository.create(validated);

    // Create default zone
    const zone = await prisma.zone.create({
      data: {
        tenantId: tenant.id,
        name: `Default Zone - ${tenant.name}`,
        region: 'Default Region',
        timezone: 'Asia/Kolkata',
        status: 'ACTIVE',
      },
    });

    // Create default area
    await prisma.tenantArea.create({
      data: {
        tenantId: tenant.id,
        zoneId: zone.id,
        name: `Default Area - ${tenant.name}`,
        status: 'ACTIVE',
      },
    });

    // Invalidate cache
    await this.invalidateCache(tenant.id);

    logger.info(`Tenant created: ${tenant.name} (${tenant.id})`, {
      userId,
      subscription: data.subscription,
    });

    return this.findById(tenant.id);
  }

  /**
   * Get tenant by ID with cache
   */
  async findById(id: string) {
    // Check cache first
    const cacheKey = redisKey('tenant', id);
    const cached = await redis.get(cacheKey);
    
    if (cached) {
      return JSON.parse(cached);
    }

    const tenant = await this.repository.findById(id);
    if (!tenant) {
      throw new NotFoundError(`Tenant with id ${id} not found`, 'TENANT_NOT_FOUND');
    }

    // Cache for 5 minutes
    await redis.set(cacheKey, JSON.stringify(tenant), 'EX', 300);

    return tenant;
  }

  /**
   * Get all tenants with pagination (Super Admin gets all, non-superadmin gets their tenant/org)
   */
  async findAll(page: number, pageSize: number, filters?: { status?: any; search?: string }, user?: BMSUser) {
    const skip = (page - 1) * pageSize;

    const isSuperAdmin =
      user?.isRootUser ||
      user?.permissions?.includes('PERM_SUPER_ADMIN') ||
      user?.roles?.includes('SUPER_ADMIN');

    // Super admin can see all tenants
    if (isSuperAdmin || !user) {
      return this.repository.findAll(skip, pageSize, filters);
    }

    // For non-superadmin users, collect their accessible tenant IDs / sochiotOrgIds
    const tenantIds: string[] = [];
    const sochiotOrgIds: number[] = [];

    if (user.tenantId) {
      tenantIds.push(user.tenantId);
    }

    if (user.organizationId) {
      sochiotOrgIds.push(user.organizationId);
    }

    // Also fetch DB user details to resolve tenantId / scopeId if present
    if (user.id) {
      const dbUser = await prisma.user.findUnique({
        where: { id: user.id },
        select: { tenantId: true, scopeType: true, scopeId: true },
      });

      if (dbUser) {
        if (dbUser.tenantId && !tenantIds.includes(dbUser.tenantId)) {
          tenantIds.push(dbUser.tenantId);
        }
        if (dbUser.scopeType === 'TENANT' && dbUser.scopeId && !tenantIds.includes(dbUser.scopeId)) {
          tenantIds.push(dbUser.scopeId);
        }
      }
    }

    return this.repository.findAll(skip, pageSize, {
      ...filters,
      tenantIds,
      sochiotOrgIds,
    });
  }

  /**
   * Update tenant
   */
  async update(id: string, data: UpdateTenantInput, userId?: string) {
    await this.findById(id);
    const validated = updateTenantSchema.parse(data);

    if (validated.email) {
      const existing = await prisma.tenant.findFirst({
        where: { email: validated.email, id: { not: id }, deletedAt: null },
      });
      if (existing) {
        throw new ConflictError(
          `Tenant with email ${validated.email} already exists`,
          'DUPLICATE_EMAIL'
        );
      }
    }

    if (validated.status === 'ACTIVE') {
      (validated as any).deletedAt = null;
    }

    const updated = await this.repository.update(id, validated);

    // Invalidate cache
    await this.invalidateCache(id);

    logger.info(`Tenant updated: ${updated.name} (${updated.id})`, {
      userId,
      changes: Object.keys(data),
    });

    return updated;
  }

  /**
   * Delete tenant (soft delete)
   */
  async delete(id: string, userId?: string) {
    const tenant = await this.findById(id);
    
    // Check if tenant has active zones
    const zones = await prisma.zone.findMany({
      where: { tenantId: id, status: 'ACTIVE' },
    });
    if (zones.length > 0) {
      // Soft delete all zones and areas first
      for (const zone of zones) {
        await prisma.zone.update({
          where: { id: zone.id },
          data: { status: 'INACTIVE' },
        });
        await prisma.tenantArea.updateMany({
          where: { zoneId: zone.id },
          data: { status: 'INACTIVE' },
        });
      }
    }

    const deleted = await this.repository.softDelete(id);

    // Invalidate cache
    await this.invalidateCache(id);

    logger.info(`Tenant deleted: ${tenant.name} (${tenant.id})`, { userId });

    return deleted;
  }

  /**
   * Reactivate tenant (clears deletedAt, sets status to ACTIVE, and restores zones & areas)
   */
  async reactivate(id: string, userId?: string) {
    const tenant = await prisma.tenant.findUnique({
      where: { id },
    });

    if (!tenant) {
      throw new NotFoundError(`Tenant ${id} not found`, 'TENANT_NOT_FOUND');
    }

    const reactivated = await prisma.tenant.update({
      where: { id },
      data: { deletedAt: null, status: 'ACTIVE' },
    });

    // Reactivate associated zones and areas
    const zones = await prisma.zone.findMany({
      where: { tenantId: id },
    });
    for (const zone of zones) {
      await prisma.zone.update({
        where: { id: zone.id },
        data: { status: 'ACTIVE' },
      });
      await prisma.tenantArea.updateMany({
        where: { zoneId: zone.id },
        data: { status: 'ACTIVE' },
      });
    }

    await this.invalidateCache(id);

    logger.info(`Tenant reactivated: ${reactivated.name} (${reactivated.id})`, { userId });

    return reactivated;
  }

  /**
   * Update tenant features
   */
  async updateFeatures(id: string, features: Record<string, boolean>, userId?: string) {
    await this.findById(id);
    const updated = await this.repository.updateFeatures(id, features);

    // Invalidate cache
    await this.invalidateCache(id);

    logger.info(`Tenant features updated: ${id}`, {
      userId,
      features,
    });

    return updated;
  }

  /**
   * Update tenant subscription
   */
  async updateSubscription(
    id: string,
    data: {
      subscription: any;
      subscriptionPeriod: any;
      licenseValidity?: Date;
    },
    userId?: string
  ) {
    await this.findById(id);
    const updated = await this.repository.updateSubscription(id, data);

    // Invalidate cache
    await this.invalidateCache(id);

    logger.info(`Tenant subscription updated: ${id}`, {
      userId,
      subscription: data.subscription,
    });

    return updated;
  }

  /**
   * Get tenant dashboard data
   */
  async getDashboard(tenantId: string) {
    const [tenant, devices, alarmResult] = await Promise.all([
      this.findById(tenantId),
      prisma.device.count({
        where: {
          site: { tenantId, isActive: true },
          isActive: true,
        },
      }),
      prisma.$queryRaw<[{ count: bigint }]>`
        SELECT COUNT(d.id)::bigint as count
        FROM devices d
        JOIN sites s ON d."siteId" = s.id
        WHERE s."tenantId" = ${tenantId}
          AND s."isActive" = true
          AND d."isActive" = true
          AND d."liveFields" IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM jsonb_each(d."liveFields") AS f
            WHERE f.value->>'alarmState' IS NOT NULL
              AND f.value->>'alarmState' != 'NORMAL'
          )
      `,
    ]);

    const alarms = Number(alarmResult[0]?.count || 0);

    return {
      tenant: {
        id: tenant.id,
        name: tenant.name,
        subscription: tenant.subscription,
        status: tenant.status,
      },
      stats: {
        totalDevices: devices,
        activeAlarms: alarms,
        zones: tenant.zones?.length || 0,
        sites: tenant.sites?.length || 0,
        users: tenant.users?.length || 0,
      },
    };
  }

  /**
   * Invalidate tenant cache
   */
  private async invalidateCache(tenantId: string) {
    await redis.del(redisKey('tenant', tenantId));
  }
}