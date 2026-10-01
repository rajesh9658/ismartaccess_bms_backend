import { LocationRepository } from './location.repository';
import { LocationTreeNode } from './location.dto';
import { isSuperAdminUser, BMSUser } from '../../common/utils/api-client';

export class LocationService {
  private repository: LocationRepository;

  constructor() {
    this.repository = new LocationRepository();
  }

  /**
   * Assemble recursive multi-level spatial hierarchy tree
   */
  async getHierarchyTree(caller: BMSUser, queryTenantId?: string): Promise<LocationTreeNode[]> {
    const isSuper = isSuperAdminUser(caller);

    // Multi-tenant isolation: non-superadmin without a tenant receives an empty tree
    if (!isSuper && !caller.tenantId) {
      return [];
    }

    const effectiveTenantId = isSuper
      ? queryTenantId || caller.tenantId
      : caller.tenantId;

    const rawTenants = await this.repository.getHierarchyData(effectiveTenantId || undefined);

    return rawTenants.map((tenant) => {
      // 1. Zone branches
      const zoneNodes: LocationTreeNode[] = tenant.zones.map((zone) => {
        // Area sub-branches
        const areaNodes: LocationTreeNode[] = zone.tenantAreas.map((area) => {
          const areaSites: LocationTreeNode[] = area.sites.map((site) => ({
            id: String(site.id),
            siteId: site.id,
            sochiotLocationId: site.sochiotLocationId,
            name: site.name,
            address: site.address,
            city: site.city,
            type: 'SITE',
            parentId: area.id,
            children: site.buildings.map((b) => ({
              id: String(b.id),
              name: b.name,
              type: 'BUILDING',
              parentId: String(site.id),
            })),
          }));

          return {
            id: area.id,
            name: area.name,
            type: 'AREA',
            parentId: zone.id,
            children: areaSites,
          };
        });

        // Direct sites under zone
        const directZoneSites: LocationTreeNode[] = zone.sites.map((site) => ({
          id: String(site.id),
          siteId: site.id,
          sochiotLocationId: site.sochiotLocationId,
          name: site.name,
          address: site.address,
          city: site.city,
          type: 'SITE',
          parentId: zone.id,
          children: site.buildings.map((b) => ({
            id: String(b.id),
            name: b.name,
            type: 'BUILDING',
            parentId: String(site.id),
          })),
        }));

        return {
          id: zone.id,
          name: zone.name,
          type: 'ZONE',
          parentId: tenant.id,
          children: [...areaNodes, ...directZoneSites],
        };
      });

      // 2. Direct sites under tenant
      const directTenantSites: LocationTreeNode[] = tenant.sites.map((site) => ({
        id: String(site.id),
        siteId: site.id,
        sochiotLocationId: site.sochiotLocationId,
        name: site.name,
        address: site.address,
        city: site.city,
        type: 'SITE',
        parentId: tenant.id,
        children: site.buildings.map((b) => ({
          id: String(b.id),
          name: b.name,
          type: 'BUILDING',
          parentId: String(site.id),
        })),
      }));

      return {
        id: tenant.id,
        name: tenant.name,
        type: 'TENANT',
        children: [...zoneNodes, ...directTenantSites],
      };
    });
  }
}
