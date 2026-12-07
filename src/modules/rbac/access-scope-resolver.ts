import { redis, redisKey } from '../../config/redis';
import logger from '../../common/utils/logger';
import { BMSUser, isSuperAdminUser } from '../../common/utils/api-client';
import { ForbiddenError, NotFoundError } from '../../common/errors/HttpErrors';
import { userLocationMappingRepository } from '../location/user-location-mapping.repository';
import { apiKeyRepository } from '../identity/infrastructure/repositories/api-key.repository';

export interface AccessScope {
  all: boolean;
  operationalSiteIds: number[] | null; // null = unrestricted in tenant; [] = device/asset-only or zero access
  navSiteIds: number[];                // site IDs visible for hierarchy tree navigation only
  assetIds: string[] | null;           // null = all assets within accessible sites; [] = device-only
  deviceIds: number[] | null;          // null = all devices within accessible sites/assets
}

export type ScopedResource =
  | { type: 'site'; id: number }
  | { type: 'area'; id: number }
  | { type: 'asset'; id: string }
  | { type: 'device'; id: number }
  | { type: 'zone'; id: string }
  | { type: 'tenantArea'; id: string };

const SCOPE_CACHE_TTL = 60; // 60 seconds

export class AccessScopeResolver {
  /**
   * In-flight promise registry to collapse concurrent resolution calls (thundering herd protection)
   */
  private inFlightResolutions = new Map<string, Promise<AccessScope>>();

  /**
   * Resolve effective access scope for a user with singleflight deduplication and Redis caching
   */
  resolve(userId: string): Promise<AccessScope> {
    const inFlight = this.inFlightResolutions.get(userId);
    if (inFlight) {
      return inFlight;
    }

    const task = this.executeResolve(userId).finally(() => {
      this.inFlightResolutions.delete(userId);
    });

    this.inFlightResolutions.set(userId, task);
    return task;
  }

  private async executeResolve(userId: string): Promise<AccessScope> {
    const cacheKey = redisKey('user', 'sites', userId);

    try {
      const cached = await redis.get(cacheKey);
      if (cached) {
        return JSON.parse(cached) as AccessScope;
      }
    } catch (err) {
      logger.warn(`Redis error fetching scope for user ${userId}:`, err);
    }

    const scope = await this.computeScope(userId);

    try {
      await redis.set(cacheKey, JSON.stringify(scope), 'EX', SCOPE_CACHE_TTL);
    } catch (err) {
      logger.warn(`Redis error caching scope for user ${userId}:`, err);
    }

    return scope;
  }

  /**
   * Compute scope from database
   */
  private async computeScope(userId: string): Promise<AccessScope> {
    if (userId.startsWith('svc:')) {
      return this.computeServiceKeyScope(userId.slice(4));
    }

    const user = await userLocationMappingRepository.getUserLocationContext(userId);

    if (!user || user.status !== 'ACTIVE' || user.deletedAt !== null) {
      return {
        all: false,
        operationalSiteIds: [],
        navSiteIds: [],
        assetIds: [],
        deviceIds: [],
      };
    }

    // 1. SuperAdmin has unrestricted access to all entities
    if (user.role === 'SUPER_ADMIN') {
      return {
        all: true,
        operationalSiteIds: null,
        navSiteIds: [],
        assetIds: null,
        deviceIds: null,
      };
    }

    const tenantId = user.tenantId;
    const companyId = user.companyId;

    // 2. Unrestricted user (locationRestricted = false): all active sites in tenant or company
    if (!user.locationRestricted) {
      const activeSites = tenantId
        ? await userLocationMappingRepository.getActiveSiteIdsByTenant(tenantId)
        : companyId
        ? await userLocationMappingRepository.getActiveSiteIdsByCompany(companyId)
        : [];
      return {
        all: false,
        operationalSiteIds: null,
        navSiteIds: activeSites,
        assetIds: null,
        deviceIds: null,
      };
    }

    // 3. Restricted user (locationRestricted = true)
    if (!tenantId && !companyId) {
      return {
        all: false,
        operationalSiteIds: [],
        navSiteIds: [],
        assetIds: [],
        deviceIds: [],
      };
    }

    const mappings = user.locationMappings || [];

    // Zero valid mappings = empty access lockout (never tenant-wide)
    if (mappings.length === 0) {
      return {
        all: false,
        operationalSiteIds: [],
        navSiteIds: [],
        assetIds: [],
        deviceIds: [],
      };
    }

    const operationalSites = new Set<number>();
    const navSites = new Set<number>();
    const accessibleAssets = new Set<string>();
    const accessibleDevices = new Set<number>();

    let hasSiteLevelGrants = false;
    let hasGranularGrants = false;

    for (const m of mappings) {
      // (a) Company grant -> active sites in user's tenant or company
      if (m.companyId) {
        if (!companyId || m.companyId === companyId) {
          const sIds = await userLocationMappingRepository.getActiveSiteIdsByCompany(m.companyId, tenantId);
          sIds.forEach((id) => {
            operationalSites.add(id);
            navSites.add(id);
          });
          hasSiteLevelGrants = true;
        }
      }

      // (b) Tenant grant -> active sites in tenant
      if (m.tenantId) {
        if (!tenantId || m.tenantId === tenantId) {
          const sIds = await userLocationMappingRepository.getActiveSiteIdsByTenant(m.tenantId);
          sIds.forEach((id) => {
            operationalSites.add(id);
            navSites.add(id);
          });
          hasSiteLevelGrants = true;
        }
      }

      // (c) Zone grant -> active sites in zone within user's tenant or company
      if (m.zoneId) {
        const sIds = await userLocationMappingRepository.getActiveSiteIdsByZone(m.zoneId, tenantId, companyId);
        sIds.forEach((id) => {
          operationalSites.add(id);
          navSites.add(id);
        });
        hasSiteLevelGrants = true;
      }

      // (d) TenantArea grant -> active sites in tenantArea within user's tenant or company
      if (m.tenantAreaId) {
        const sIds = await userLocationMappingRepository.getActiveSiteIdsByTenantArea(m.tenantAreaId, tenantId, companyId);
        sIds.forEach((id) => {
          operationalSites.add(id);
          navSites.add(id);
        });
        hasSiteLevelGrants = true;
      }

      // (e) Site grant -> specific active site within user's tenant or company
      if (m.siteId !== null && m.siteId !== undefined) {
        const s = await userLocationMappingRepository.getActiveSite(m.siteId, tenantId, companyId);
        if (s) {
          operationalSites.add(s.id);
          navSites.add(s.id);
          hasSiteLevelGrants = true;
        }
      }

      // (f) Physical Area grant -> expands into attached devices
      if (m.areaId !== null && m.areaId !== undefined) {
        const areaContext = await userLocationMappingRepository.getPhysicalAreaContext(m.areaId, tenantId, companyId);
        if (areaContext) {
          navSites.add(areaContext.siteId);
          areaContext.deviceIds.forEach((d) => accessibleDevices.add(d));
          hasGranularGrants = true;
        }
      }

      // (g) Asset grant -> expands recursively into descendants & attached devices
      if (m.assetId) {
        const assetContext = await userLocationMappingRepository.getAssetWithDescendantsAndDevices(m.assetId, tenantId, companyId);
        if (assetContext) {
          navSites.add(assetContext.siteId);
          assetContext.assetIds.forEach((id) => accessibleAssets.add(id));
          assetContext.deviceIds.forEach((d) => accessibleDevices.add(d));
          hasGranularGrants = true;
        }
      }

      // (h) Device grant -> specific active device
      if (m.deviceId !== null && m.deviceId !== undefined) {
        const devContext = await userLocationMappingRepository.getDeviceContext(m.deviceId, tenantId, companyId);
        if (devContext) {
          accessibleDevices.add(devContext.id);
          if (devContext.siteId) navSites.add(devContext.siteId);
          if (devContext.assetId) accessibleAssets.add(devContext.assetId);
          hasGranularGrants = true;
        }
      }
    }

    // Determine final shape based on whether site-level vs device-only grants were given
    if (hasSiteLevelGrants && !hasGranularGrants) {
      return {
        all: false,
        operationalSiteIds: Array.from(operationalSites),
        navSiteIds: Array.from(navSites),
        assetIds: null,
        deviceIds: null,
      };
    }

    if (!hasSiteLevelGrants && hasGranularGrants) {
      // Device-only or asset-only user: operationalSiteIds is empty array []
      return {
        all: false,
        operationalSiteIds: [],
        navSiteIds: Array.from(navSites),
        assetIds: Array.from(accessibleAssets),
        deviceIds: Array.from(accessibleDevices),
      };
    }

    if (hasSiteLevelGrants && hasGranularGrants) {
      return {
        all: false,
        operationalSiteIds: Array.from(operationalSites),
        navSiteIds: Array.from(navSites),
        assetIds: Array.from(accessibleAssets),
        deviceIds: Array.from(accessibleDevices),
      };
    }

    return {
      all: false,
      operationalSiteIds: [],
      navSiteIds: [],
      assetIds: [],
      deviceIds: [],
    };
  }

  private async computeServiceKeyScope(keyId: string): Promise<AccessScope> {
    const emptyScope: AccessScope = {
      all: false,
      operationalSiteIds: [],
      navSiteIds: [],
      assetIds: [],
      deviceIds: [],
    };

    const keyRecord = await apiKeyRepository.findActiveScopeById(keyId);
    if (
      !keyRecord ||
      !keyRecord.serviceIdentity ||
      !keyRecord.isActive ||
      keyRecord.revokedAt !== null ||
      (keyRecord.expiresAt && keyRecord.expiresAt.getTime() <= Date.now()) ||
      !keyRecord.tenantId ||
      !keyRecord.tenant ||
      keyRecord.tenant.deletedAt !== null ||
      keyRecord.tenant.status !== 'ACTIVE'
    ) {
      return emptyScope;
    }

    const activeTenantSites = await userLocationMappingRepository.getActiveSiteIdsByTenant(keyRecord.tenantId);

    if (keyRecord.allTenantSites) {
      return {
        all: false,
        operationalSiteIds: activeTenantSites,
        navSiteIds: [...activeTenantSites],
        assetIds: null,
        deviceIds: null,
      };
    }

    if (keyRecord.siteIds.length > 0) {
      const permittedSites = activeTenantSites.filter((id) => keyRecord.siteIds.includes(id));
      return {
        all: false,
        operationalSiteIds: permittedSites,
        navSiteIds: [...permittedSites],
        assetIds: null,
        deviceIds: null,
      };
    }

    return emptyScope;
  }

  /**
   * Assert operational access to a specific resource
   */
  async assertAccess(user: BMSUser, resource: ScopedResource): Promise<void> {
    if (isSuperAdminUser(user)) {
      return;
    }

    const tenantId = user.tenantId;
    const companyId = user.companyId;
    if (!tenantId && !companyId) {
      throw new ForbiddenError('Organization context required to access resources', 'TENANT_REQUIRED');
    }

    const scope = await this.resolve(user.id);

    // If completely locked out (restricted with zero grants)
    if (user.locationRestricted && scope.operationalSiteIds?.length === 0 && scope.deviceIds?.length === 0) {
      throw new ForbiddenError(
        'Access denied: You have no assigned locations or devices',
        'LOCATION_ACCESS_DENIED'
      );
    }

    switch (resource.type) {
      case 'site': {
        const site = await userLocationMappingRepository.getActiveSite(resource.id, tenantId, companyId);
        if (!site) {
          throw new NotFoundError(`Site ${resource.id} not found in your organization`, 'SITE_NOT_FOUND');
        }

        // Operational access requires site to be in operationalSiteIds
        if (scope.operationalSiteIds !== null && !scope.operationalSiteIds.includes(resource.id)) {
          throw new ForbiddenError(
            `Access denied: No operational access to site ${resource.id}`,
            'SITE_ACCESS_DENIED'
          );
        }
        break;
      }

      case 'device': {
        const dev = await userLocationMappingRepository.getDeviceContext(resource.id, tenantId, companyId);
        if (!dev) {
          throw new NotFoundError(`Device ${resource.id} not found in your organization`, 'DEVICE_NOT_FOUND');
        }

        if (scope.deviceIds !== null) {
          if (!scope.deviceIds.includes(resource.id)) {
            throw new ForbiddenError(
              `Access denied: Device ${resource.id} is outside your assigned device scope`,
              'DEVICE_ACCESS_DENIED'
            );
          }
        } else if (scope.operationalSiteIds !== null) {
          if (!dev.siteId || !scope.operationalSiteIds.includes(dev.siteId)) {
            throw new ForbiddenError(
              `Access denied: Device belongs to site outside your operational scope`,
              'DEVICE_ACCESS_DENIED'
            );
          }
        }
        break;
      }

      case 'asset': {
        const asset = await userLocationMappingRepository.getAssetWithDescendantsAndDevices(resource.id, tenantId, companyId);
        if (!asset) {
          throw new NotFoundError(`Asset ${resource.id} not found in your organization`, 'ASSET_NOT_FOUND');
        }

        if (scope.assetIds !== null) {
          if (!scope.assetIds.includes(resource.id)) {
            throw new ForbiddenError(
              `Access denied: Asset ${resource.id} is outside your assigned asset scope`,
              'ASSET_ACCESS_DENIED'
            );
          }
        } else if (scope.operationalSiteIds !== null) {
          if (!scope.operationalSiteIds.includes(asset.siteId)) {
            throw new ForbiddenError(
              `Access denied: Asset belongs to site outside your operational scope`,
              'ASSET_ACCESS_DENIED'
            );
          }
        }
        break;
      }

      case 'area': {
        const area = await userLocationMappingRepository.getPhysicalAreaContext(resource.id, tenantId, companyId);
        if (!area) {
          throw new NotFoundError(`Area ${resource.id} not found in your organization`, 'AREA_NOT_FOUND');
        }

        if (scope.operationalSiteIds !== null && !scope.operationalSiteIds.includes(area.siteId)) {
          throw new ForbiddenError(
            `Access denied: Area belongs to site outside your operational scope`,
            'AREA_ACCESS_DENIED'
          );
        }
        break;
      }

      case 'zone': {
        const sitesInZone = await userLocationMappingRepository.getActiveSiteIdsByZone(resource.id, tenantId, companyId);
        if (sitesInZone.length === 0) {
          // If zone has no sites yet, confirm zone exists under tenant/company
          const ancestors = await userLocationMappingRepository.getEntityAncestors('zone', resource.id);
          const tenantMatch = tenantId && ancestors.tenantIds?.includes(tenantId);
          const companyMatch = companyId && ancestors.companyIds?.includes(companyId);
          if (!tenantMatch && !companyMatch) {
            throw new NotFoundError(`Zone ${resource.id} not found in your organization`, 'ZONE_NOT_FOUND');
          }
        } else if (scope.operationalSiteIds !== null) {
          const hasCommonSite = sitesInZone.some((sId) => scope.navSiteIds.includes(sId) || scope.operationalSiteIds?.includes(sId));
          if (!hasCommonSite) {
            throw new ForbiddenError(
              `Access denied: Zone contains no sites within your assigned scope`,
              'ZONE_ACCESS_DENIED'
            );
          }
        }
        break;
      }

      case 'tenantArea': {
        const sitesInArea = await userLocationMappingRepository.getActiveSiteIdsByTenantArea(resource.id, tenantId, companyId);
        if (sitesInArea.length === 0) {
          const ancestors = await userLocationMappingRepository.getEntityAncestors('tenantArea', resource.id);
          const tenantMatch = tenantId && ancestors.tenantIds?.includes(tenantId);
          const companyMatch = companyId && ancestors.companyIds?.includes(companyId);
          if (!tenantMatch && !companyMatch) {
            throw new NotFoundError(`Tenant area ${resource.id} not found in your organization`, 'AREA_NOT_FOUND');
          }
        } else if (scope.operationalSiteIds !== null) {
          const hasCommonSite = sitesInArea.some((sId) => scope.navSiteIds.includes(sId) || scope.operationalSiteIds?.includes(sId));
          if (!hasCommonSite) {
            throw new ForbiddenError(
              `Access denied: Area contains no sites within your assigned scope`,
              'AREA_ACCESS_DENIED'
            );
          }
        }
        break;
      }
    }
  }

  /**
   * Invalidate scope cache for a user
   */
  async invalidateUser(userId: string): Promise<void> {
    this.inFlightResolutions.delete(userId);
    const key = redisKey('user', 'sites', userId);
    try {
      await redis.del(key);
      logger.debug(`Invalidated access scope cache for user ${userId}`);
    } catch (err) {
      logger.warn(`Failed to invalidate access scope cache for user ${userId}:`, err);
    }
  }

  /**
   * Reverse eviction: evict all users whose location grants match the entity or its ancestors
   */
  async evictAffectedUsers(
    entityType: 'device' | 'asset' | 'area' | 'site' | 'tenantArea' | 'zone',
    entityId: string | number
  ): Promise<void> {
    try {
      const ancestors = await userLocationMappingRepository.getEntityAncestors(entityType, entityId);
      const userIds = await userLocationMappingRepository.findAffectedUserIdsByEntities(ancestors);

      if (userIds.length > 0) {
        await Promise.all(userIds.map((uid) => this.invalidateUser(uid)));
        logger.info(`Evicted access scope cache for ${userIds.length} users affected by ${entityType}:${entityId}`);
      }
    } catch (err) {
      logger.warn(`Failed to reverse evict users for ${entityType}:${entityId}:`, err);
    }
  }
}

export const accessScopeResolver = new AccessScopeResolver();
