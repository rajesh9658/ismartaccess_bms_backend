import { LocationRepository } from './location.repository';
import { LocationTreeNode, LocationTreeQueryParams, mapAssetTypeToLocationNodeType } from './location.dto';
import { isSuperAdminUser, BMSUser } from '../../common/utils/api-client';
import { ForbiddenError } from '../../common/errors/HttpErrors';
import logger from '../../common/utils/logger';
import { accessScopeResolver } from '../rbac/access-scope-resolver';
import { userLocationMappingRepository } from './user-location-mapping.repository';

interface RawAsset {
  id: string;
  name: string;
  assetType: string;
  parentId: string | null;
  depth: number;
  order: number;
}

interface RawSite {
  id: number;
  name: string;
  sochiotLocationId: number | null;
  address: string | null;
  city: string | null;
  assets: RawAsset[];
}

interface RawTenantArea {
  id: string;
  name: string;
  sites: RawSite[];
}

interface RawZone {
  id: string;
  name: string;
  tenantAreas: RawTenantArea[];
  sites: RawSite[];
}

interface RawTenant {
  id: string;
  name: string;
  companyId: string | null;
  company?: {
    id: string;
    name: string;
    code: string | null;
  } | null;
  zones: RawZone[];
  sites: RawSite[];
}

export class LocationService {
  private repository: LocationRepository;

  constructor() {
    this.repository = new LocationRepository();
  }

  async resolveAuthorizedSite(caller: BMSUser, siteId: number) {
    await accessScopeResolver.assertAccess(caller, { type: 'site', id: siteId });
    return userLocationMappingRepository.getActiveSite(
      siteId,
      isSuperAdminUser(caller) ? undefined : caller.tenantId,
      isSuperAdminUser(caller) ? undefined : caller.companyId
    );
  }

  async assertTenantSiteOwnership(tenantId: string, siteIds: number[]): Promise<void> {
    for (const siteId of siteIds) {
      const site = await userLocationMappingRepository.getActiveSite(siteId, tenantId);
      if (!site) {
        throw new ForbiddenError(
          `Site ${siteId} does not exist, is inactive, or does not belong to tenant ${tenantId}`,
          'FORBIDDEN_SITE_ACCESS'
        );
      }
    }
  }

  /**
   * Assemble recursive multi-level spatial and organizational hierarchy tree.
   * 
   * Hierarchy:
   * Company (when requested or company-scoped)
   *  └── Tenant
   *       └── Zone
   *            └── TenantArea (organizational area)
   *                 └── Site
   *                      └── Asset (Building -> Floor -> Room -> Equipment...)
   * 
   * CRITICAL ARCHITECTURAL CONSTRAINT:
   * Legacy `Building` model (`Site.buildings`) is DEPRECATED and strictly excluded.
   * Physical spatial hierarchy below `Site` is derived exclusively from `Site.assets`.
   */
  async getHierarchyTree(
    caller: BMSUser,
    queryParam?: string | Partial<LocationTreeQueryParams>
  ): Promise<LocationTreeNode[]> {
    const isSuper = isSuperAdminUser(caller);

    // Normalize query arguments (supports legacy signature where second param was queryTenantId string)
    const query: Partial<LocationTreeQueryParams> =
      typeof queryParam === 'string'
        ? { tenantId: queryParam }
        : queryParam || {};

    const callerCompanyId = (caller as any).companyId;
    const isCompanyAdmin = !isSuper && Boolean(callerCompanyId) && !caller.tenantId;

    // Multi-tenant isolation: non-superadmin without a tenant or company receives an empty tree
    if (!isSuper && !caller.tenantId && !callerCompanyId) {
      return [];
    }

    if (!isSuper) {
      if (query.tenantId && caller.tenantId && query.tenantId !== caller.tenantId) {
        throw new ForbiddenError('Access denied to requested tenant hierarchy', 'FORBIDDEN_TENANT_ACCESS');
      }
      if (query.companyId && callerCompanyId && query.companyId !== callerCompanyId) {
        throw new ForbiddenError('Access denied to requested company hierarchy', 'FORBIDDEN_COMPANY_ACCESS');
      }
    }

    // Resolve effective scopes
    const effectiveCompanyId = isSuper
      ? query.companyId
      : callerCompanyId;

    const effectiveTenantId = isSuper
      ? query.tenantId
      : caller.tenantId;

    // Determine if response should be rooted at Company level
    const shouldIncludeCompany =
      query.includeCompany === true || (isCompanyAdmin && !query.tenantId);

    // Resolve user granular access permissions via AccessScopeResolver
    const granularScope = await this.extractGranularScope(caller, isSuper);

    if (shouldIncludeCompany) {
      return this.buildCompanyRootedTree(
        effectiveCompanyId,
        effectiveTenantId,
        granularScope
      );
    }

    return this.buildTenantRootedTree(
      effectiveTenantId,
      effectiveCompanyId,
      granularScope
    );
  }

  /**
   * Builds tenant-rooted hierarchy tree (Default mode — 100% backward compatible)
   */
  private async buildTenantRootedTree(
    tenantId?: string,
    companyId?: string,
    granularScope?: GranularScope
  ): Promise<LocationTreeNode[]> {
    const rawTenants = await this.repository.getHierarchyData(tenantId, companyId);

    const tree = rawTenants.map((tenant) => this.mapTenantNode(tenant, granularScope));

    // Filter out tenants that have no accessible sites when granular restrictions apply
    if (granularScope?.hasRestrictions) {
      return tree.filter((t) => (t.children && t.children.length > 0) || granularScope.allowedTenantIds.has(t.id));
    }

    return tree;
  }

  /**
   * Builds company-rooted hierarchy tree
   */
  private async buildCompanyRootedTree(
    companyId?: string,
    tenantId?: string,
    granularScope?: GranularScope
  ): Promise<LocationTreeNode[]> {
    const [rawCompanies, standaloneTenants] = await Promise.all([
      this.repository.getCompanyHierarchyData(companyId, tenantId),
      !companyId ? this.repository.getStandaloneTenantsData(tenantId) : Promise.resolve([]),
    ]);

    const companyNodes: LocationTreeNode[] = rawCompanies.map((company) => {
      const tenantNodes = (company.tenants || [])
        .map((tenant) => this.mapTenantNode(tenant, granularScope, company.id))
        .filter((t) => {
          if (!granularScope?.hasRestrictions) return true;
          return (t.children && t.children.length > 0) || granularScope.allowedTenantIds.has(t.id);
        });

      return {
        id: company.id,
        name: company.name,
        type: 'COMPANY',
        children: tenantNodes,
      };
    });

    // Handle standalone tenants (companyId = null)
    if (standaloneTenants.length > 0) {
      const standaloneTenantNodes = standaloneTenants
        .map((tenant) => this.mapTenantNode(tenant, granularScope))
        .filter((t) => {
          if (!granularScope?.hasRestrictions) return true;
          return (t.children && t.children.length > 0) || granularScope.allowedTenantIds.has(t.id);
        });

      if (standaloneTenantNodes.length > 0) {
        companyNodes.push({
          id: 'default-organization',
          name: 'Default Organization',
          type: 'COMPANY',
          children: standaloneTenantNodes,
        });
      }
    }

    // Filter companies with no accessible children when granular scoping applies
    if (granularScope?.hasRestrictions) {
      return companyNodes.filter((c) => c.children && c.children.length > 0);
    }

    return companyNodes;
  }

  /**
   * Maps a Tenant entity to a LocationTreeNode
   */
  private mapTenantNode(
    tenant: RawTenant,
    granularScope?: GranularScope,
    parentCompanyId?: string
  ): LocationTreeNode {
    // 1. Zone branches
    const zoneNodes: LocationTreeNode[] = (tenant.zones || [])
      .map((zone): LocationTreeNode => {
        // Area sub-branches (TenantArea - organizational regional area)
        const areaNodes: LocationTreeNode[] = (zone.tenantAreas || [])
          .map((area): LocationTreeNode => {
            const areaSites: LocationTreeNode[] = (area.sites || [])
              .filter((site) => !granularScope?.hasRestrictions || this.isSitePermitted(site.id, granularScope))
              .map((site) => this.mapSiteNode(site, area.id, granularScope));

            return {
              id: area.id,
              name: area.name,
              type: 'AREA' as const,
              parentId: zone.id,
              children: areaSites,
            };
          })
          .filter((areaNode) => {
            if (!granularScope?.hasRestrictions) return true;
            return (areaNode.children && areaNode.children.length > 0) || granularScope.allowedAreaIds.has(areaNode.id);
          });

        // Direct sites under zone (areaId = null)
        const directZoneSites: LocationTreeNode[] = (zone.sites || [])
          .filter((site) => !granularScope?.hasRestrictions || this.isSitePermitted(site.id, granularScope))
          .map((site) => this.mapSiteNode(site, zone.id, granularScope));

        return {
          id: zone.id,
          name: zone.name,
          type: 'ZONE' as const,
          parentId: tenant.id,
          children: [...areaNodes, ...directZoneSites],
        };
      })
      .filter((zoneNode) => {
        if (!granularScope?.hasRestrictions) return true;
        return (zoneNode.children && zoneNode.children.length > 0) || granularScope.allowedZoneIds.has(zoneNode.id);
      });

    // 2. Direct sites under tenant (zoneId = null, areaId = null)
    const directTenantSites: LocationTreeNode[] = (tenant.sites || [])
      .filter((site) => !granularScope?.hasRestrictions || this.isSitePermitted(site.id, granularScope))
      .map((site) => this.mapSiteNode(site, tenant.id, granularScope));

    return {
      id: tenant.id,
      name: tenant.name,
      type: 'TENANT',
      parentId: parentCompanyId || tenant.companyId || null,
      children: [...zoneNodes, ...directTenantSites],
    };
  }

  /**
   * Maps a Site entity to a LocationTreeNode with its nested Asset hierarchy.
   * 
   * ARCHITECTURAL REQUIREMENT:
   * Uses `site.assets` exclusively. Legacy `Building` model is not queried or referenced.
   */
  private mapSiteNode(
    site: RawSite,
    parentId: string,
    granularScope?: GranularScope
  ): LocationTreeNode {
    const assetTree = this.buildSubSiteAssetTree(site.id, site.assets || [], granularScope);

    return {
      id: String(site.id),
      siteId: site.id,
      sochiotLocationId: site.sochiotLocationId,
      name: site.name,
      address: site.address,
      city: site.city,
      type: 'SITE',
      parentId,
      children: assetTree,
    };
  }

  /**
   * O(N) In-memory recursive asset tree assembly.
   * Handles self-referencing assets (Building -> Floor -> Room -> Equipment -> etc.)
   * Includes production guards for cycles and orphan recovery.
   */
  private buildSubSiteAssetTree(
    siteId: number,
    rawAssets: RawAsset[],
    granularScope?: GranularScope
  ): LocationTreeNode[] {
    if (!rawAssets || rawAssets.length === 0) {
      return [];
    }

    const nodeMap = new Map<string, LocationTreeNode>();
    const parentMap = new Map<string, string | null>();

    // Step 1: Initialize all tree nodes
    for (const asset of rawAssets) {
      const mappedType = mapAssetTypeToLocationNodeType(asset.assetType);
      const node: LocationTreeNode = {
        id: asset.id,
        name: asset.name,
        type: mappedType,
        parentId: asset.parentId || String(siteId),
        assetType: asset.assetType,
        depth: asset.depth,
        children: [],
      };
      nodeMap.set(asset.id, node);
      parentMap.set(asset.id, asset.parentId || null);
    }

    // Step 2: Helper to detect circular references in asset parent chains
    const isDescendant = (ancestorId: string, targetId: string): boolean => {
      let current = parentMap.get(targetId);
      const visited = new Set<string>();
      while (current) {
        if (current === ancestorId) return true;
        if (visited.has(current)) break;
        visited.add(current);
        current = parentMap.get(current);
      }
      return false;
    };

    // Step 3: Link children to parents with cycle and orphan protection
    const rootAssets: LocationTreeNode[] = [];

    for (const asset of rawAssets) {
      const node = nodeMap.get(asset.id)!;
      const parentId = asset.parentId;

      if (!parentId) {
        // Natural root asset of the site
        rootAssets.push(node);
      } else if (!nodeMap.has(parentId)) {
        // Orphan asset: Parent ID not found in this site
        // Recover safely by attaching to Site root
        logger.warn(`Orphan asset detected: ${asset.id} references missing parent ${parentId}; attaching to site ${siteId}`);
        node.parentId = String(siteId);
        rootAssets.push(node);
      } else if (isDescendant(node.id, parentId)) {
        // Circular relationship detected: A -> B -> A
        // Break cycle safely by attaching node to site root
        logger.warn(`Circular asset hierarchy detected: ${node.id} references parent ${parentId}; breaking cycle`);
        node.parentId = String(siteId);
        rootAssets.push(node);
      } else {
        // Valid child attachment
        const parentNode = nodeMap.get(parentId)!;
        parentNode.children!.push(node);
      }
    }

    // Step 4: Optional asset-level granular filtering
    if (granularScope?.hasRestrictions && granularScope.allowedAssetIds.size > 0) {
      return rootAssets.filter((node) => this.filterAssetSubtree(node, granularScope.allowedAssetIds));
    }

    return rootAssets;
  }

  /**
   * Recursively filters an asset subtree so only permitted assets or branches leading to them remain
   */
  private filterAssetSubtree(node: LocationTreeNode, allowedAssetIds: Set<string>): boolean {
    if (allowedAssetIds.has(node.id)) {
      return true;
    }
    if (node.children && node.children.length > 0) {
      node.children = node.children.filter((child) => this.filterAssetSubtree(child, allowedAssetIds));
      return node.children.length > 0;
    }
    return false;
  }

  /**
   * Helper to check if a site is permitted under granular scope
   */
  private isSitePermitted(siteId: number, scope: GranularScope): boolean {
    if (!scope.hasRestrictions) return true;
    return scope.allowedSiteIds.has(siteId);
  }

  /**
   * Extracts user granular location scopes via AccessScopeResolver
   */
  private async extractGranularScope(user: BMSUser, isSuper: boolean): Promise<GranularScope> {
    if (isSuper) {
      return {
        hasRestrictions: false,
        allowedCompanyIds: new Set(),
        allowedTenantIds: new Set(),
        allowedZoneIds: new Set(),
        allowedAreaIds: new Set(),
        allowedSiteIds: new Set(),
        allowedAssetIds: new Set(),
      };
    }

    const scope = await accessScopeResolver.resolve(user.id);
    if (scope.all || scope.operationalSiteIds === null) {
      return {
        hasRestrictions: false,
        allowedCompanyIds: new Set(),
        allowedTenantIds: new Set(user.tenantId ? [user.tenantId] : []),
        allowedZoneIds: new Set(),
        allowedAreaIds: new Set(),
        allowedSiteIds: new Set(),
        allowedAssetIds: new Set(),
      };
    }

    return {
      hasRestrictions: true,
      allowedCompanyIds: new Set(),
      allowedTenantIds: new Set(user.tenantId ? [user.tenantId] : []),
      allowedZoneIds: new Set(),
      allowedAreaIds: new Set(),
      allowedSiteIds: new Set(scope.navSiteIds),
      allowedAssetIds: new Set(scope.assetIds || []),
    };
  }

  /**
   * Build userZoneLocationVO for user profile (/auth/me and /users/me).
   * Follows strict modular monolith design: spatial hierarchy is owned by LocationService.
   *
   * Formats hierarchy with explicit `type` at every level ('COMPANY', 'TENANT', 'ZONE', 'SITE').
   * If a permitted site has no zone (or user is directly mapped to a site without zones),
   * the site is placed directly under the tenant/company with NO dummy middle zone.
   */
  buildUserZoneLocationVO(
    accessibleSites: Array<{
      id: number;
      name: string;
      city?: string | null;
      state?: string | null;
      timezone?: string;
      companyId?: string | null;
      companyName?: string | null;
      tenantId?: string | null;
      tenantName?: string | null;
      zoneId?: string | null;
      zoneName?: string | null;
    }>,
    caller: {
      companyId?: string | null;
      companyName?: string | null;
      tenantId?: string | null;
      tenantName?: string | null;
      isRootUser?: boolean;
    }
  ): { companyList: any[]; rootUser?: boolean } {
    const isRoot = Boolean(caller.isRootUser);

    if (!accessibleSites || accessibleSites.length === 0) {
      const fallbackCompanyId = caller.companyId || null;
      const fallbackCompanyName = caller.companyName || null;
      return {
        companyList: fallbackCompanyId
          ? [
              {
                id: fallbackCompanyId,
                name: fallbackCompanyName,
                type: 'COMPANY',
                consumers: caller.tenantId
                  ? [
                      {
                        id: caller.tenantId,
                        name: caller.tenantName || 'Default Tenant',
                        type: 'TENANT',
                        locations: [],
                      },
                    ]
                  : [],
              },
            ]
          : [],
        rootUser: isRoot,
      };
    }

    interface ZoneEntry {
      id: string;
      name: string;
      type: 'ZONE';
      locations: any[];
    }

    interface ConsumerEntry {
      id: string | null;
      name: string;
      type: 'TENANT';
      locations: any[];
      zoneVOS: Map<string, ZoneEntry>;
    }

    interface CompanyEntry {
      id: string | null;
      name: string;
      type: 'COMPANY';
      consumers: Map<string, ConsumerEntry>;
    }

    const companyMap = new Map<string, CompanyEntry>();

    for (const site of accessibleSites) {
      const compId = site.companyId || caller.companyId || 'company-default';
      const compName = site.companyName || caller.companyName || 'Default Organization';

      if (!companyMap.has(compId)) {
        companyMap.set(compId, {
          id: site.companyId || (compId !== 'company-default' ? compId : null),
          name: compName,
          type: 'COMPANY',
          consumers: new Map(),
        });
      }

      const compEntry = companyMap.get(compId)!;
      const tenantKey = site.tenantId || caller.tenantId || 'tenant-default';
      const tenantName = site.tenantName || caller.tenantName || 'Default Client';

      if (!compEntry.consumers.has(tenantKey)) {
        compEntry.consumers.set(tenantKey, {
          id: site.tenantId || (tenantKey !== 'tenant-default' ? tenantKey : null),
          name: tenantName,
          type: 'TENANT',
          locations: [],
          zoneVOS: new Map(),
        });
      }

      const tenantEntry = compEntry.consumers.get(tenantKey)!;
      const siteObject = {
        id: site.id,
        name: site.name,
        type: 'SITE' as const,
        city: site.city ?? null,
        state: site.state ?? null,
        timezone: site.timezone || 'Asia/Kolkata',
      };

      if (site.zoneId) {
        // Site belongs to a designated zone
        const zId = site.zoneId;
        const zName = site.zoneName || 'Zone';

        if (!tenantEntry.zoneVOS.has(zId)) {
          tenantEntry.zoneVOS.set(zId, {
            id: zId,
            name: zName,
            type: 'ZONE',
            locations: [],
          });
        }

        tenantEntry.zoneVOS.get(zId)!.locations.push(siteObject);
      } else {
        // Permitted site has no zone: attach DIRECTLY under tenant with NO fake middle layer
        tenantEntry.locations.push(siteObject);
      }
    }

    const companyList = Array.from(companyMap.values()).map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      consumers: Array.from(c.consumers.values()).map((con) => {
        const result: any = {
          id: con.id,
          name: con.name,
          type: con.type,
        };

        // Direct sites under tenant
        if (con.locations.length > 0) {
          result.locations = con.locations;
          result.sites = con.locations;
        }

        // Zone-grouped sites (only if real zones exist)
        if (con.zoneVOS.size > 0) {
          result.zoneVOS = Array.from(con.zoneVOS.values());
        }

        return result;
      }),
    }));

    return {
      companyList,
      rootUser: isRoot,
    };
  }
}

interface GranularScope {
  hasRestrictions: boolean;
  allowedCompanyIds: Set<string>;
  allowedTenantIds: Set<string>;
  allowedZoneIds: Set<string>;
  allowedAreaIds: Set<string>;
  allowedSiteIds: Set<number>;
  allowedAssetIds: Set<string>;
}

export const locationService = new LocationService();

