import { SiteRepository } from './site.repository';
import { CreateSiteInput, UpdateSiteInput, SiteQueryParams } from './site.dto';
import { ConflictError, NotFoundError, ForbiddenError, BadRequestError } from '../../common/errors/HttpErrors';
import { TenantService } from '../tenant/tenant.service';
import { ZoneService } from '../zone/zone.service';
import { TenantAreaService } from '../tenant-area/tenant-area.service';
import { CompanyService } from '../company/company.service';
import { prisma } from '../../config/prisma';
import { redis, redisKey } from '../../config/redis';
import logger from '../../common/utils/logger';

const tenantService = new TenantService();
const zoneService = new ZoneService();
const areaService = new TenantAreaService();
const companyService = new CompanyService();

import {
  SiteTemplate,
  SiteFeature,
  SITE_TEMPLATES_METADATA,
  SITE_FEATURES_METADATA,
} from './site.enums';

/**
 * Sanitize site object to remove sensitive and unnecessary fields from API response
 */
export function sanitizeSite<T extends Record<string, any>>(site: T | null): any {
  if (!site) return site;
  const {
    sochiotLocationId,
    tenantId,
    zoneId,
    areaId,
    organizationId,
    organizationType,
    contacts,
    feature_permissions,
    ...cleanSite
  } = site;

  let selectedTemplates: string[] = [];
  let selectedFeatures: string[] = [];

  if (feature_permissions && typeof feature_permissions === 'object') {
    if (Array.isArray((feature_permissions as any).selectedTemplates)) {
      selectedTemplates = (feature_permissions as any).selectedTemplates;
    }
    if (Array.isArray((feature_permissions as any).selectedFeatures)) {
      selectedFeatures = (feature_permissions as any).selectedFeatures;
    }
  }

  return {
    ...cleanSite,
    selectedTemplates: cleanSite.selectedTemplates || selectedTemplates,
    selectedFeatures: cleanSite.selectedFeatures || selectedFeatures,
    contacts: contacts || [],
  };
}

/**
 * Site service - business logic layer
 */
export class SiteService {
  private repository: SiteRepository;

  constructor() {
    this.repository = new SiteRepository();
  }

  /**
   * Get accessible sites for a user based on Sochiot response and/or user's BMS scope & zoneLocations
   */
  async getAccessibleSites(meResponse: any, user?: any) {
    const isSuperAdmin =
      user?.isRootUser ||
      user?.permissions?.includes('PERM_SUPER_ADMIN') ||
      user?.roles?.includes('SUPER_ADMIN') ||
      user?.role === 'SUPER_ADMIN' ||
      meResponse?.userZoneLocationVO?.rootUser;

    if (isSuperAdmin) {
      const sites = await this.repository.findAllSites();
      return sites.map((s) => ({
        ...sanitizeSite(s),
        status: s.isActive ? 'ACTIVE' : 'INACTIVE',
      }));
    }

    const locationsFromMe = meResponse ? this.parseAccessibleLocations(meResponse) : [];
    const sochiotLocationIds = locationsFromMe.map(l => l.locationId);

    const tenantIds = new Set<string>();
    const zoneIds = new Set<string>();
    const areaIds = new Set<string>();
    const siteIds = new Set<number>();
    const extraSochiotLocIds = new Set<number>(sochiotLocationIds);

    const processUserObj = (u: any) => {
      if (!u) return;

      if (u.tenantId) {
        tenantIds.add(u.tenantId);
      }

      if (u.scopeType && u.scopeId) {
        const scopeStr = String(u.scopeType).toUpperCase();
        switch (scopeStr) {
          case 'TENANT':
            tenantIds.add(u.scopeId);
            break;
          case 'ZONE':
            zoneIds.add(u.scopeId);
            break;
          case 'AREA':
            areaIds.add(u.scopeId);
            break;
          case 'SITE':
            const sid = Number(u.scopeId);
            if (!isNaN(sid)) {
              siteIds.add(sid);
              extraSochiotLocIds.add(sid);
            }
            break;
        }
      }

      const rawZoneLocations = u.zoneLocations || u.zoneList;
      if (Array.isArray(rawZoneLocations)) {
        for (const item of rawZoneLocations) {
          if (!item) continue;
          const type = (item.zoneNodeType || item.type || '').toUpperCase();
          const nodeId = item.zoneNodeId || item.id;
          if (!nodeId) continue;

          if (type === 'TENANT' || type === 'CLIENT' || type === 'COMPANY') {
            tenantIds.add(String(nodeId));
          } else if (type === 'ZONE') {
            zoneIds.add(String(nodeId));
          } else if (type === 'AREA') {
            areaIds.add(String(nodeId));
          } else if (type === 'SITE' || type === 'LOCATION') {
            const sid = Number(nodeId);
            if (!isNaN(sid)) {
              siteIds.add(sid);
              extraSochiotLocIds.add(sid);
            }
          }
        }
      }
    };

    processUserObj(user);

    if (user?.id || user?.email || user?.sochiotUserId) {
      const dbUser = await prisma.user.findFirst({
        where: {
          deletedAt: null,
          OR: [
            ...(user.id ? [{ id: user.id }] : []),
            ...(user.email ? [{ email: user.email }] : []),
            ...(user.sochiotUserId ? [{ sochiotUserId: Number(user.sochiotUserId) }] : []),
          ],
        },
      });
      if (dbUser) {
        processUserObj(dbUser);
      }
    }

    if (
      tenantIds.size === 0 &&
      zoneIds.size === 0 &&
      areaIds.size === 0 &&
      siteIds.size === 0 &&
      extraSochiotLocIds.size === 0
    ) {
      return [];
    }

    const sites = await this.repository.findAccessibleSites(
      {
        tenantIds: Array.from(tenantIds),
        zoneIds: Array.from(zoneIds),
        areaIds: Array.from(areaIds),
        siteIds: Array.from(siteIds),
        sochiotLocationIds: Array.from(extraSochiotLocIds),
      },
      true
    );

    return sites.map((s) => {
      const clean = sanitizeSite(s);
      const isInactive = s.isActive === false;
      return {
        ...clean,
        status: isInactive ? 'INACTIVE' : 'ACTIVE',
        ...(isInactive ? { message: 'Site is inactive' } : {}),
      };
    });
  }

  /**
   * Parse /me response to collect all locations
   */
  parseAccessibleLocations(meResponse: any) {
    const locations: any[] = [];

    function traverse(node: any) {
      if (!node) return;
      
      if (Array.isArray(node.companyList)) node.companyList.forEach(traverse);
      if (Array.isArray(node.clientList)) node.clientList.forEach(traverse);
      if (Array.isArray(node.consumers)) node.consumers.forEach(traverse);
      if (Array.isArray(node.zoneVOS)) node.zoneVOS.forEach(traverse);
      if (Array.isArray(node.zoneList)) node.zoneList.forEach(traverse);
      if (Array.isArray(node.subZones)) node.subZones.forEach(traverse);
      if (Array.isArray(node.locationList)) node.locationList.forEach(traverse);
      
      if (Array.isArray(node.locations)) {
        node.locations.forEach((loc: any) => {
          if (loc && loc.id !== undefined) {
            locations.push({
              locationId: loc.id,
              name: loc.name,
              organizationId: meResponse?.organizationId || node.organizationId,
              organizationType: meResponse?.organizationType,
              address: loc.address,
              city: loc.city,
              state: loc.state
            });
          }
        });
      }
    }

    if (meResponse?.userZoneLocationVO) {
      traverse(meResponse.userZoneLocationVO);
    }
    if (meResponse?.zoneList) {
      traverse({ zoneList: meResponse.zoneList });
    }
    return locations;
  }

  /**
   * Validate parent-child ownership relationship & user scope authorization
   */
  async validateHierarchyAndAccess(
    tenantId?: string | null,
    zoneId?: string | null,
    areaId?: string | null,
    user?: any
  ) {
    if (tenantId) await tenantService.findById(tenantId);
    const zone = zoneId ? await zoneService.findById(zoneId) : null;
    const area = areaId ? await areaService.findById(areaId) : null;

    // 1. Cross-entity hierarchy validation (strict parent-child ownership)
    if (zone && tenantId && zone.tenantId !== tenantId) {
      throw new BadRequestError(
        `Zone '${zoneId}' does not belong to tenant '${tenantId}'`,
        'INVALID_HIERARCHY'
      );
    }

    if (area && zoneId && area.zoneId !== zoneId) {
      throw new BadRequestError(
        `Area '${areaId}' does not belong to zone '${zoneId}'`,
        'INVALID_HIERARCHY'
      );
    }

    if (area && tenantId && area.tenantId !== tenantId) {
      throw new BadRequestError(
        `Area '${areaId}' does not belong to tenant '${tenantId}'`,
        'INVALID_HIERARCHY'
      );
    }

    // 2. User authorization & scope check (if user object is provided)
    if (user) {
      const isSuperAdmin =
        user.isRootUser ||
        user.permissions?.includes('PERM_SUPER_ADMIN') ||
        user.roles?.includes('SUPER_ADMIN') ||
        user.role === 'SUPER_ADMIN';

      if (!isSuperAdmin) {
        const accessibleTenantIds = new Set<string>();
        const accessibleZoneIds = new Set<string>();
        const accessibleAreaIds = new Set<string>();

        const processUserObj = (u: any) => {
          if (!u) return;
          if (u.tenantId) accessibleTenantIds.add(u.tenantId);
          if (u.scopeType && u.scopeId) {
            const scopeStr = String(u.scopeType).toUpperCase();
            if (scopeStr === 'TENANT') accessibleTenantIds.add(u.scopeId);
            if (scopeStr === 'ZONE') accessibleZoneIds.add(u.scopeId);
            if (scopeStr === 'AREA') accessibleAreaIds.add(u.scopeId);
          }
          const rawZoneLocations = u.zoneLocations || u.zoneList;
          if (Array.isArray(rawZoneLocations)) {
            for (const item of rawZoneLocations) {
              if (!item) continue;
              const type = (item.zoneNodeType || item.type || '').toUpperCase();
              const nodeId = item.zoneNodeId || item.id;
              if (!nodeId) continue;
              if (type === 'TENANT' || type === 'CLIENT' || type === 'COMPANY') accessibleTenantIds.add(String(nodeId));
              if (type === 'ZONE') accessibleZoneIds.add(String(nodeId));
              if (type === 'AREA') accessibleAreaIds.add(String(nodeId));
            }
          }
        };

        processUserObj(user);

        if (user.id || user.email) {
          const dbUser = await prisma.user.findFirst({
            where: {
              deletedAt: null,
              OR: [
                ...(user.id ? [{ id: user.id }] : []),
                ...(user.email ? [{ email: user.email }] : []),
              ],
            },
          });
          if (dbUser) processUserObj(dbUser);
        }

        const hasAnyScope = accessibleTenantIds.size > 0 || accessibleZoneIds.size > 0 || accessibleAreaIds.size > 0;
        if (!hasAnyScope) {
          throw new ForbiddenError(
            'You do not have permission to access or assign resources under any tenant, zone, or area',
            'FORBIDDEN'
          );
        }

        // Verify user has access to target tenantId
        if (tenantId) {
          const tenantAllowed = accessibleTenantIds.has(tenantId) ||
            (zone && accessibleZoneIds.has(zone.id) && zone.tenantId === tenantId) ||
            (area && accessibleAreaIds.has(area.id) && area.tenantId === tenantId);
          if (!tenantAllowed) {
            throw new ForbiddenError(
              `You do not have permission to access or assign resources under tenant '${tenantId}'`,
              'FORBIDDEN'
            );
          }
        }

        // Verify user has access to target zoneId
        if (zoneId && (accessibleZoneIds.size > 0 || accessibleTenantIds.size > 0)) {
          const hasAccess = accessibleZoneIds.has(zoneId) || (zone && accessibleTenantIds.has(zone.tenantId));
          if (!hasAccess) {
            throw new ForbiddenError(
              `You do not have permission to access or assign resources under zone '${zoneId}'`,
              'FORBIDDEN'
            );
          }
        }

        // Verify user has access to target areaId
        if (areaId && (accessibleAreaIds.size > 0 || accessibleZoneIds.size > 0 || accessibleTenantIds.size > 0)) {
          const hasAccess =
            accessibleAreaIds.has(areaId) ||
            (area && accessibleZoneIds.has(area.zoneId)) ||
            (area && accessibleTenantIds.has(area.tenantId));
          if (!hasAccess) {
            throw new ForbiddenError(
              `You do not have permission to access or assign resources under area '${areaId}'`,
              'FORBIDDEN'
            );
          }
        }
      }
    }
  }

  /**
   * Create a new site with multi-tenant support
   */
  async create(data: CreateSiteInput, userId?: string, user?: any) {
    // Check for duplicate sochiotLocationId if provided
    if (data.sochiotLocationId) {
      const existing = await this.repository.findBySochiotLocationId(data.sochiotLocationId);
      if (existing) {
        throw new ConflictError(
          `Site with sochiotLocationId ${data.sochiotLocationId} already exists`,
          'DUPLICATE_SOCHIOT_LOCATION'
        );
      }
    }

    // Handle multi-tenant hierarchy
    let tenantId = data.tenantId;
    let zoneId = data.zoneId;
    let areaId = data.areaId;

    if (data.autoCreateHierarchy) {
      // Auto-create tenant if not provided
      if (!tenantId) {
        const defaultCompany = await companyService.getOrCreateDefaultCompany();
        const tenant = await tenantService.create({
          companyId: defaultCompany.id,
          name: `${data.name} Tenant`,
          email: `tenant-${data.sochiotLocationId}@bms.local`,
          sochiotOrgId: data.organizationId,
          subscription: 'BASIC',
          subscriptionPeriod: 'MONTHLY',
          status: 'ACTIVE',
        }, userId);
        tenantId = tenant.id;
      }

      // Auto-create zone if not provided
      if (!zoneId && tenantId) {
        const zone = await zoneService.create(tenantId, {
          tenantId,
          name: `Zone - ${data.name}`,
          region: data.city || 'Default',
          timezone: data.timezone || 'Asia/Kolkata',
          status: 'ACTIVE',
        }, userId);
        zoneId = zone.id;
      }

      // Auto-create area if not provided
      if (!areaId && zoneId) {
        const area = await areaService.create(tenantId!, zoneId, {
          tenantId: tenantId!,
          zoneId,
          name: `Area - ${data.name}`,
          dashboardTemplate: 'DEFAULT',
          status: 'ACTIVE',
        }, userId);
        areaId = area.id;
      }
    } else {
      // Validate tenant/zone/area parent-child relationship & user access permissions
      await this.validateHierarchyAndAccess(tenantId, zoneId, areaId, user);
    }

    // Create site with hierarchy
    const site = await this.repository.create({
      ...data,
      tenantId,
      zoneId,
      areaId,
    });

    // Invalidate cache
    if (site.id) {
      await this.invalidateCache(site.id);
    }

    logger.info(`Site created: ${site.name} (${site.id})`, {
      sochiotLocationId: data.sochiotLocationId,
      tenantId,
      zoneId,
      areaId,
      userId,
    });

    return site;
  }

  /**
   * Get all sites with pagination
   */
  async findAll(page: number, pageSize: number, filters?: SiteQueryParams) {
    const skip = (page - 1) * pageSize;
    const { data, total } = await this.repository.findAll(skip, pageSize, filters);
    return { data: data.map(sanitizeSite), total };
  }

  /**
   * Find site by ID
   */
  async findById(id: number, includeInactive: boolean = false) {
    if (!id || isNaN(id) || id <= 0) {
      throw new BadRequestError('Valid site ID is required', 'INVALID_SITE_ID');
    }

    // Check cache
    const cacheKey = redisKey('site', String(id));
    const cached = await redis.get(cacheKey);
    
    if (cached) {
      const site = JSON.parse(cached);
      if (!site) {
        throw new NotFoundError(`Site with id ${id} not found`, 'SITE_NOT_FOUND');
      }
      if (!includeInactive && site.isActive === false) {
        throw new BadRequestError('Site is inactive', 'SITE_INACTIVE');
      }
      return site;
    }

    const site = await this.repository.findById(id);
    if (!site) {
      throw new NotFoundError(`Site with id ${id} not found`, 'SITE_NOT_FOUND');
    }
    if (!includeInactive && site.isActive === false) {
      throw new BadRequestError('Site is inactive', 'SITE_INACTIVE');
    }

    // Cache for 5 minutes
    await redis.set(cacheKey, JSON.stringify(site), 'EX', 300);

    return site;
  }

  /**
   * Update site by ID
   */
  async update(id: number, data: UpdateSiteInput, userId?: string) {
    // Verify site exists (include inactive sites so admin can re-enable)
    const site = await this.findById(id, true);

    // Sync status string ('ACTIVE' | 'INACTIVE') with isActive boolean if provided
    const updatePayload = { ...data };
    if (updatePayload.isActive === undefined && (updatePayload as any).status !== undefined) {
      updatePayload.isActive = (updatePayload as any).status === 'ACTIVE' || (updatePayload as any).status === 'ENABLED';
    }

    // If updating sochiotLocationId, check for duplicate
    if (updatePayload.sochiotLocationId && updatePayload.sochiotLocationId !== site.sochiotLocationId) {
      const existing = await this.repository.findBySochiotLocationId(updatePayload.sochiotLocationId);
      if (existing && existing.id !== id) {
        throw new ConflictError(
          `Site with sochiotLocationId ${updatePayload.sochiotLocationId} already exists`,
          'DUPLICATE_SOCHIOT_LOCATION'
        );
      }
    }

    // Validate hierarchy if updating
    if (updatePayload.tenantId) {
      await tenantService.findById(updatePayload.tenantId);
    }
    if (updatePayload.zoneId) {
      await zoneService.findById(updatePayload.zoneId);
    }
    if (updatePayload.areaId) {
      await areaService.findById(updatePayload.areaId);
    }

    const updated = await this.repository.update(id, updatePayload);

    // Invalidate cache
    await this.invalidateCache(id);

    logger.info(`Site updated: ${updated.name} (${updated.id})`, {
      userId,
      changes: Object.keys(data),
    });

    return {
      ...sanitizeSite(updated),
      status: updated.isActive ? 'ACTIVE' : 'INACTIVE',
    };
  }

  /**
   * Delete site (soft delete)
   */
  async delete(id: number, userId?: string) {
    const site = await this.findById(id);

    // Check if site has active devices
    const devices = await prisma.device.count({
      where: { siteId: id, isActive: true },
    });

    if (devices > 0) {
      // Soft delete all devices first
      await prisma.device.updateMany({
        where: { siteId: id, isActive: true },
        data: { isActive: false },
      });
    }

    const deleted = await this.repository.softDelete(id);

    // Invalidate cache
    await this.invalidateCache(id);

    logger.info(`Site deleted: ${site.name} (${site.id})`, { userId });

    return deleted;
  }

  /**
   * Get complete site hierarchy
   */
  async getHierarchy(id: number) {
    await this.findById(id);
    const hierarchy = await this.repository.getHierarchy(id);
    if (!hierarchy) {
      throw new NotFoundError(`Site ${id} exists but hierarchy could not be built`, 'HIERARCHY_ERROR');
    }
    return hierarchy;
  }

  /**
   * Get sites by tenant
   */
  async findByTenant(tenantId: string) {
    await tenantService.findById(tenantId);
    const sites = await this.repository.findByTenant(tenantId);
    return sites.map(sanitizeSite);
  }

  /**
   * Get sites by zone
   */
  async findByZone(zoneId: string) {
    await zoneService.findById(zoneId);
    const sites = await this.repository.findByZone(zoneId);
    return sites.map(sanitizeSite);
  }

  /**
   * Get sites by area
   */
  async findByArea(areaId: string) {
    await areaService.findById(areaId);
    const sites = await this.repository.findByArea(areaId);
    return sites.map(sanitizeSite);
  }

  /**
   * Get site stats
   */
  async getStats(id: number) {
    await this.findById(id);
    return this.repository.getStats(id);
  }

  /**
   * Get available site templates and features metadata
   */
  getTemplatesAndFeatures() {
    return {
      templates: SITE_TEMPLATES_METADATA,
      features: SITE_FEATURES_METADATA,
      rawTemplateEnums: Object.values(SiteTemplate),
      rawFeatureEnums: Object.values(SiteFeature),
    };
  }

  /**
   * Invalidate site cache
   */
  private async invalidateCache(siteId: number) {
    await redis.del(redisKey('site', String(siteId)));
  }
}