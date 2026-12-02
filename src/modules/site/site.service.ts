import { SiteRepository } from './site.repository';
import { CreateSiteInput, UpdateSiteInput, SiteQueryParams } from './site.dto';
import { ConflictError, NotFoundError, ForbiddenError, BadRequestError } from '../../common/errors/HttpErrors';
import { TenantService } from '../tenant/tenant.service';
import { ZoneService } from '../zone/zone.service';
import { TenantAreaService } from '../tenant-area/tenant-area.service';
import { CompanyService } from '../company/company.service';
import { redis, redisKey } from '../../config/redis';
import logger from '../../common/utils/logger';
import { accessScopeResolver } from '../rbac/access-scope-resolver';
import { userLocationMappingRepository } from '../location/user-location-mapping.repository';
import { isSuperAdminUser, BMSUser } from '../../common/utils/api-client';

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

    if (user?.id) {
      const scope = await accessScopeResolver.resolve(user.id);
      if (scope.all) {
        const sites = await this.repository.findAccessibleSites(
          user.tenantId
            ? { tenantIds: [user.tenantId] }
            : user.companyId
            ? { companyIds: [user.companyId] }
            : {},
          true
        );
        return sites.map((s) => ({
          ...sanitizeSite(s),
          status: s.isActive ? 'ACTIVE' : 'INACTIVE',
          ...(s.isActive === false ? { message: 'Site is inactive' } : {}),
        }));
      }

      if (scope.operationalSiteIds !== null) {
        if (scope.operationalSiteIds.length === 0) return [];
        const sites = await this.repository.findAccessibleSites(
          { siteIds: scope.operationalSiteIds },
          true
        );
        return sites.map((s) => ({
          ...sanitizeSite(s),
          status: s.isActive ? 'ACTIVE' : 'INACTIVE',
          ...(s.isActive === false ? { message: 'Site is inactive' } : {}),
        }));
      }

      if (user.tenantId) {
        const sites = await this.repository.findAccessibleSites({ tenantIds: [user.tenantId] }, true);
        return sites.map((s) => ({
          ...sanitizeSite(s),
          status: s.isActive ? 'ACTIVE' : 'INACTIVE',
          ...(s.isActive === false ? { message: 'Site is inactive' } : {}),
        }));
      }

      if (user.companyId) {
        const sites = await this.repository.findAccessibleSites({ companyIds: [user.companyId] }, true);
        return sites.map((s) => ({
          ...sanitizeSite(s),
          status: s.isActive ? 'ACTIVE' : 'INACTIVE',
          ...(s.isActive === false ? { message: 'Site is inactive' } : {}),
        }));
      }
    }

    const locationsFromMe = meResponse ? this.parseAccessibleLocations(meResponse) : [];
    const sochiotLocationIds = locationsFromMe.map((l) => l.locationId);
    if (sochiotLocationIds.length === 0) {
      return [];
    }

    const sites = await this.repository.findAccessibleSites(
      { sochiotLocationIds },
      true
    );
    return sites.map((s) => ({
      ...sanitizeSite(s),
      status: s.isActive ? 'ACTIVE' : 'INACTIVE',
      ...(s.isActive === false ? { message: 'Site is inactive' } : {}),
    }));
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
        if (tenantId && user.tenantId && user.tenantId !== tenantId) {
          throw new ForbiddenError(
            `You do not have permission to access or assign resources under tenant '${tenantId}'`,
            'FORBIDDEN'
          );
        }

        if (user.locationRestricted) {
          if (zoneId) {
            await accessScopeResolver.assertAccess(user, { type: 'zone', id: zoneId });
          }
          if (areaId) {
            await accessScopeResolver.assertAccess(user, { type: 'tenantArea', id: areaId });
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
      if (!isSuperAdminUser(user)) {
        throw new ForbiddenError('Only SuperAdmin can assign an upstream site location', 'SITE_SOURCE_MAPPING_FORBIDDEN');
      }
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
  async findAll(page: number = 1, pageSize: number = 20, filters?: SiteQueryParams, user?: BMSUser) {
    const p = page > 0 ? page : 1;
    const ps = pageSize > 0 ? pageSize : 20;
    const skip = (p - 1) * ps;
    let permittedSiteIds: number[] | undefined;
    let tenantIdFilter: string | undefined = filters?.tenantId;

    if (user && !isSuperAdminUser(user)) {
      if (user.tenantId) {
        tenantIdFilter = user.tenantId;
      }
      const scope = await accessScopeResolver.resolve(user.id);
      if (scope.operationalSiteIds !== null) {
        permittedSiteIds = scope.operationalSiteIds;
      }
    }

    const { data, total } = await this.repository.findAll(skip, pageSize, {
      ...filters,
      tenantId: tenantIdFilter,
    }, permittedSiteIds);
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
  async update(id: number, data: UpdateSiteInput, user: BMSUser) {
    // Read the current ancestry from PostgreSQL for the update predicate.
    const site = await this.repository.findById(id);
    if (!site) {
      throw new NotFoundError(`Site with id ${id} not found`, 'SITE_NOT_FOUND');
    }
    await accessScopeResolver.assertAccess(user, { type: 'site', id });

    // Sync status string ('ACTIVE' | 'INACTIVE') with isActive boolean if provided
    const updatePayload = { ...data };
    if (updatePayload.isActive === undefined && (updatePayload as any).status !== undefined) {
      updatePayload.isActive = (updatePayload as any).status === 'ACTIVE' || (updatePayload as any).status === 'ENABLED';
    }

    const locationId = updatePayload.sochiotLocationId;
    if (locationId !== undefined && locationId !== site.sochiotLocationId) {
      if (!isSuperAdminUser(user)) {
        throw new ForbiddenError('Only SuperAdmin can change an upstream site location', 'SITE_SOURCE_MAPPING_FORBIDDEN');
      }
      if (locationId !== null) {
        const existing = await this.repository.findBySochiotLocationId(locationId);
        if (existing && existing.id !== id) {
          throw new ConflictError(
            `Site with sochiotLocationId ${locationId} already exists`,
            'DUPLICATE_SOCHIOT_LOCATION'
          );
        }
      }
    }

    const tenantId = data.tenantId === undefined ? site.tenantId : data.tenantId;
    const zoneId = data.zoneId === undefined ? site.zoneId : data.zoneId;
    const areaId = data.areaId === undefined ? site.areaId : data.areaId;
    const hierarchyChanged = tenantId !== site.tenantId || zoneId !== site.zoneId || areaId !== site.areaId;

    let previousScopeUsers: string[] = [];
    if (hierarchyChanged) {
      const isSuperAdmin = isSuperAdminUser(user);
      if (tenantId !== site.tenantId && !isSuperAdmin) {
        throw new ForbiddenError('Only SuperAdmin can change a site tenant', 'SITE_TRANSFER_FORBIDDEN');
      }
      if (!isSuperAdmin && zoneId !== site.zoneId && zoneId) {
        await accessScopeResolver.assertAccess(user, { type: 'zone', id: zoneId });
      }
      if (!isSuperAdmin && areaId !== site.areaId && areaId) {
        await accessScopeResolver.assertAccess(user, { type: 'tenantArea', id: areaId });
      }
      if ((zoneId && !tenantId) || (areaId && !zoneId)) {
        throw new BadRequestError('A site zone requires a tenant and a site area requires a zone', 'INVALID_HIERARCHY');
      }

      await this.validateHierarchyAndAccess(tenantId, zoneId, areaId);
      const previousAncestors = await userLocationMappingRepository.getEntityAncestors('site', id);
      previousScopeUsers = await userLocationMappingRepository.findAffectedUserIdsByEntities(previousAncestors);
    }

    const updated = await this.repository.update(id, updatePayload, site);

    await Promise.all([
      this.invalidateCache(id),
      ...previousScopeUsers.map(userId => accessScopeResolver.invalidateUser(userId)),
    ]);

    logger.info(`Site updated: ${updated.name} (${updated.id})`, {
      userId: user.id,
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
  async findByTenant(tenantId: string, user?: BMSUser) {
    await tenantService.findById(tenantId);
    if (user && !isSuperAdminUser(user)) {
      if (user.tenantId && user.tenantId !== tenantId) {
        throw new ForbiddenError('Access denied: You cannot view sites for another tenant', 'CROSS_TENANT_ACCESS_DENIED');
      }
      const scope = await accessScopeResolver.resolve(user.id);
      if (scope.operationalSiteIds !== null) {
        if (scope.operationalSiteIds.length === 0) return [];
        const sites = await this.repository.findAccessibleSites({ siteIds: scope.operationalSiteIds, tenantIds: [tenantId] }, true);
        return sites.map(sanitizeSite);
      }
    }
    const sites = await this.repository.findByTenant(tenantId);
    return sites.map(sanitizeSite);
  }

  /**
   * Get sites by zone
   */
  async findByZone(zoneId: string, user?: BMSUser) {
    const zone = await zoneService.findById(zoneId);
    if (user && !isSuperAdminUser(user)) {
      if (user.tenantId && zone.tenantId !== user.tenantId) {
        throw new ForbiddenError('Access denied: Zone belongs to another tenant', 'CROSS_TENANT_ACCESS_DENIED');
      }
      const scope = await accessScopeResolver.resolve(user.id);
      if (scope.operationalSiteIds !== null) {
        if (scope.operationalSiteIds.length === 0) return [];
        const sites = await this.repository.findByZone(zoneId, scope.operationalSiteIds);
        return sites.map(sanitizeSite);
      }
    }
    const sites = await this.repository.findByZone(zoneId);
    return sites.map(sanitizeSite);
  }

  /**
   * Get sites by area
   */
  async findByArea(areaId: string, user?: BMSUser) {
    const area = await areaService.findById(areaId);
    if (user && !isSuperAdminUser(user)) {
      if (user.tenantId && area.tenantId !== user.tenantId) {
        throw new ForbiddenError('Access denied: Area belongs to another tenant', 'CROSS_TENANT_ACCESS_DENIED');
      }
      const scope = await accessScopeResolver.resolve(user.id);
      if (scope.operationalSiteIds !== null) {
        if (scope.operationalSiteIds.length === 0) return [];
        const sites = await this.repository.findByArea(areaId, scope.operationalSiteIds);
        return sites.map(sanitizeSite);
      }
    }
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
    await accessScopeResolver.evictAffectedUsers('site', siteId);
  }
}
