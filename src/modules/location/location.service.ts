import { LocationRepository } from './location.repository';
import { LocationTreeNode, LocationTreeQueryParams, mapAssetTypeToLocationNodeType } from './location.dto';
import { isSuperAdminUser, BMSUser } from '../../common/utils/api-client';
import logger from '../../common/utils/logger';
import { accessScopeResolver } from '../rbac/access-scope-resolver';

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
   * Extracts user granular location scopes via AccessScopeResolver and zoneLocations/zoneList
   */
  private async extractGranularScope(user: BMSUser, isSuper: boolean): Promise<GranularScope> {
    if (isSuper || !user?.id) {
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

    const isAdmin =
      user.roles && (user.roles.includes('ADMIN') || user.roles.includes('SUPER_ADMIN'));

    if (isAdmin) {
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

    const rawList = (user as any).zoneLocations || user.zoneList;
    if (Array.isArray(rawList) && rawList.length > 0) {
      const scope: GranularScope = {
        hasRestrictions: true,
        allowedCompanyIds: new Set(),
        allowedTenantIds: new Set(user.tenantId ? [user.tenantId] : []),
        allowedZoneIds: new Set(),
        allowedAreaIds: new Set(),
        allowedSiteIds: new Set(),
        allowedAssetIds: new Set(),
      };

      for (const item of rawList) {
        if (!item) continue;
        const type = (item.zoneNodeType || item.type || '').toUpperCase();
        const id = String(item.zoneNodeId || item.id || '');
        if (!id) continue;

        switch (type) {
          case 'COMPANY':
            scope.allowedCompanyIds.add(id);
            break;
          case 'TENANT':
          case 'CLIENT':
            scope.allowedTenantIds.add(id);
            break;
          case 'ZONE':
            scope.allowedZoneIds.add(id);
            break;
          case 'AREA':
            scope.allowedAreaIds.add(id);
            break;
          case 'SITE':
          case 'LOCATION':
            const num = Number(id);
            if (!isNaN(num)) scope.allowedSiteIds.add(num);
            break;
          case 'ASSET':
            scope.allowedAssetIds.add(id);
            break;
        }
      }
      return scope;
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

