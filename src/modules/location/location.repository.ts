import { prisma } from '../../config/prisma';

/**
 * Projection for Site entity.
 * 
 * CRITICAL ARCHITECTURAL REQUIREMENT:
 * The legacy `Building` model (`Site.buildings`) is DEPRECATED and intentionally excluded.
 * Physical spatial hierarchy (Building, Floor, Room, Cubicle, Equipment, etc.) is derived
 * exclusively from `Site.assets` using self-referencing parent/child relationships.
 * 
 * DO NOT reintroduce `buildings` or fallback logic to `Building`.
 */
const SITE_SELECT = {
  id: true,
  name: true,
  sochiotLocationId: true,
  address: true,
  city: true,
  assets: {
    where: { deletedAt: null },
    select: {
      id: true,
      name: true,
      assetType: true,
      parentId: true,
      depth: true,
      order: true,
    },
    orderBy: [
      { depth: 'asc' as const },
      { order: 'asc' as const },
      { name: 'asc' as const },
    ],
  },
};

const TENANT_SELECT = {
  id: true,
  name: true,
  companyId: true,
  company: {
    select: {
      id: true,
      name: true,
      code: true,
    },
  },
  zones: {
    where: { deletedAt: null },
    select: {
      id: true,
      name: true,
      tenantAreas: {
        where: { deletedAt: null },
        select: {
          id: true,
          name: true,
          sites: {
            where: { isActive: true },
            select: SITE_SELECT,
            orderBy: { name: 'asc' as const },
          },
        },
        orderBy: { name: 'asc' as const },
      },
      sites: {
        where: { isActive: true, areaId: null },
        select: SITE_SELECT,
        orderBy: { name: 'asc' as const },
      },
    },
    orderBy: { name: 'asc' as const },
  },
  sites: {
    where: { isActive: true, zoneId: null, areaId: null },
    select: SITE_SELECT,
    orderBy: { name: 'asc' as const },
  },
};

export class LocationRepository {
  /**
   * Fetch complete multi-level location tree data scoped by tenant or company.
   * Uses `Asset` exclusively for sub-site hierarchy. Legacy `Building` model is excluded.
   */
  async getHierarchyData(tenantId?: string, companyId?: string) {
    return prisma.tenant.findMany({
      where: {
        deletedAt: null,
        ...(tenantId ? { id: tenantId } : {}),
        ...(companyId ? { companyId } : {}),
      },
      select: TENANT_SELECT,
      orderBy: { name: 'asc' },
    });
  }

  /**
   * Fetch company-rooted multi-tenant hierarchy with nested tenants, zones, areas, sites, and assets.
   */
  async getCompanyHierarchyData(companyId?: string, tenantId?: string) {
    return prisma.company.findMany({
      where: {
        deletedAt: null,
        ...(companyId ? { id: companyId } : {}),
        ...(tenantId ? { tenants: { some: { id: tenantId, deletedAt: null } } } : {}),
      },
      select: {
        id: true,
        name: true,
        code: true,
        tenants: {
          where: {
            deletedAt: null,
            ...(tenantId ? { id: tenantId } : {}),
          },
          select: TENANT_SELECT,
          orderBy: { name: 'asc' },
        },
      },
      orderBy: { name: 'asc' },
    });
  }

  /**
   * Fetch tenants that do not have an associated company (companyId = null).
   */
  async getStandaloneTenantsData(tenantId?: string) {
    return prisma.tenant.findMany({
      where: {
        deletedAt: null,
        companyId: null,
        ...(tenantId ? { id: tenantId } : {}),
      },
      select: TENANT_SELECT,
      orderBy: { name: 'asc' },
    });
  }
}

