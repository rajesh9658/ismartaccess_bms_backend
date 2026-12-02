import { prisma } from '../../config/prisma';
import { CreateSiteInput, UpdateSiteInput } from './site.dto';
import { Prisma } from '../../generated/prisma/client';
import type { Area, Building, Device, Site } from '../../generated/prisma/client';

type HierarchyDevice = Device;
type HierarchyArea = Area & { devices: HierarchyDevice[] };
type HierarchyBuilding = Building & { areas: HierarchyArea[] };
type LiveField = { alarmState?: string };

function getLiveFields(device: HierarchyDevice): Record<string, LiveField> | null {
  return device.liveFields as Record<string, LiveField> | null;
}

function hasNonNormalAlarm(device: HierarchyDevice): boolean {
  const liveFields = getLiveFields(device);
  if (!liveFields) return false;

  return Object.values(liveFields).some((field) => field.alarmState !== 'NORMAL');
}

function countActiveAlarms(device: HierarchyDevice): number {
  const liveFields = getLiveFields(device);
  if (!liveFields) return 0;

  return Object.values(liveFields).filter((field) => field.alarmState !== 'NORMAL').length;
}

/**
 * Site repository - data access layer
 * All Prisma operations for Site entity
 */
export class SiteRepository {
  /**
   * Create a new site with multi-tenant support
   */
  async create(data: CreateSiteInput) {
    const featurePermissionsData = {
      ...(data.featurePermissions && typeof data.featurePermissions === 'object' && !Array.isArray(data.featurePermissions)
        ? data.featurePermissions
        : {}),
      ...(Array.isArray(data.selectedTemplates) ? { selectedTemplates: data.selectedTemplates } : {}),
      ...(Array.isArray(data.selectedFeatures) ? { selectedFeatures: data.selectedFeatures } : {}),
      ...(Array.isArray(data.featurePermissions) ? { legacyPermissions: data.featurePermissions } : {}),
    };
    const hasFeaturePermissions = Object.keys(featurePermissionsData).length > 0;

    return prisma.site.create({
      data: {
        sochiotLocationId: data.sochiotLocationId as any,
        organizationType: data.organizationType,
        organizationId: data.organizationId as any,
        name: data.name,
        address: data.address,
        city: data.city,
        state: data.state,
        contacts: data.contacts === null ? Prisma.DbNull : (data.contacts as Prisma.InputJsonValue),
        feature_permissions: hasFeaturePermissions ? (featurePermissionsData as Prisma.InputJsonValue) : Prisma.DbNull,
        pincode: data.pincode,
        latitude: data.latitude,
        longitude: data.longitude,
        timezone: data.timezone,
        isActive: data.isActive,
        // Multi-tenant fields
        tenantId: data.tenantId,
        zoneId: data.zoneId,
        areaId: data.areaId,
      },
      include: {
        tenant: true,
        zone: true,
        areaRef: true,
      },
    });
  }

  /**
   * Get all sites with pagination and multi-tenant filters
   */
  async findAll(skip: number, take: number, filters?: {
    isActive?: boolean;
    tenantId?: string;
    zoneId?: string;
    areaId?: string;
    search?: string;
  }, permittedSiteIds?: number[]) {
    if (permittedSiteIds !== undefined && permittedSiteIds.length === 0) {
      return { data: [], total: 0 };
    }

    const where: Prisma.SiteWhereInput = {
      ...(permittedSiteIds !== undefined && { id: { in: permittedSiteIds } }),
      ...(filters?.isActive !== undefined && { isActive: filters.isActive }),
      ...(filters?.tenantId && { tenantId: filters.tenantId }),
      ...(filters?.zoneId && { zoneId: filters.zoneId }),
      ...(filters?.areaId && { areaId: filters.areaId }),
      ...(filters?.search && {
        OR: [
          { name: { contains: filters.search, mode: 'insensitive' } },
          { city: { contains: filters.search, mode: 'insensitive' } },
          { state: { contains: filters.search, mode: 'insensitive' } },
        ],
      }),
      // Filter active sites
      isActive: true,
    };
    
    const [data, total] = await Promise.all([
      prisma.site.findMany({
        where,
        ...(skip !== undefined ? { skip } : {}),
        ...(take !== undefined ? { take } : {}),
        orderBy: { createdAt: 'desc' },
        include: {
          tenant: {
            select: {
              id: true,
              name: true,
            },
          },
          zone: {
            select: {
              id: true,
              name: true,
            },
          },
          areaRef: {
            select: {
              id: true,
              name: true,
            },
          },
          _count: {
            select: {
              devices: { where: { isActive: true } },
              buildings: { where: { isActive: true } },
              areas: { where: { isActive: true } },
            },
          },
        },
      }),
      prisma.site.count({ where }),
    ]);

    return { data, total };
  }


  /**
   * Get sites by Sochiot organization ID
   */
  async findByOrganizationId(organizationId: number) {
    return prisma.site.findMany({
      where: {
        organizationId,
        isActive: true,
      },
    });
  }

  /**
   * Find site by ID with full details
   */
  async findById(id: number) {
    return prisma.site.findUnique({
      where: { id },
      include: {
        tenant: true,
        zone: true,
        areaRef: true,
        buildings: {
          where: { isActive: true },
          orderBy: { displayOrder: 'asc' },
        },
        areas: {
          where: { isActive: true },
          orderBy: { displayOrder: 'asc' },
        },
        energyGroups: {
          where: { devices: { some: {} } },
          orderBy: { displayOrder: 'asc' },
        },
        devices: {
          where: { isActive: true },
          take: 10,
        },
        _count: {
          select: {
            devices: { where: { isActive: true } },
            buildings: { where: { isActive: true } },
            areas: { where: { isActive: true } },
          },
        },
      },
    });
  }

  /**
   * Find sites by Sochiot Location IDs
   */
  async findBySochiotLocationIds(locationIds: number[]) {
    return prisma.site.findMany({
      where: {
        sochiotLocationId: {
          in: locationIds
        },
        isActive: true,
      },
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
          },
        },
        zone: {
          select: {
            id: true,
            name: true,
          },
        },
        areaRef: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });
  }

  /**
   * Find site by Sochiot location ID
   */
  async findBySochiotLocationId(sochiotLocationId: number) {
    return prisma.site.findUnique({
      where: { sochiotLocationId },
      include: {
        tenant: true,
        zone: true,
        areaRef: true,
      },
    });
  }

  /**
   * Update site by ID
   */
  async update(
    id: number,
    data: UpdateSiteInput,
    source: Pick<Site, 'tenantId' | 'zoneId' | 'areaId' | 'sochiotLocationId'>,
  ) {
    const updateData: Prisma.SiteUncheckedUpdateInput = {
      sochiotLocationId: data.sochiotLocationId as any,
      name: data.name,
      organizationId: data.organizationId as any,
      organizationType: data.organizationType,
      address: data.address,
      city: data.city,
      state: data.state,
      pincode: data.pincode,
      latitude: data.latitude,
      longitude: data.longitude,
      timezone: data.timezone,
      isActive: data.isActive,
      // Multi-tenant fields
      tenantId: data.tenantId,
      zoneId: data.zoneId,
      areaId: data.areaId,
    };

    if (data.contacts !== undefined) {
      updateData.contacts = data.contacts === null ? Prisma.DbNull : (data.contacts as Prisma.InputJsonValue);
    }

    if (data.featurePermissions !== undefined || data.selectedTemplates !== undefined || data.selectedFeatures !== undefined) {
      const featurePermissionsData = {
        ...(data.featurePermissions && typeof data.featurePermissions === 'object' && !Array.isArray(data.featurePermissions)
          ? data.featurePermissions
          : {}),
        ...(Array.isArray(data.selectedTemplates) ? { selectedTemplates: data.selectedTemplates } : {}),
        ...(Array.isArray(data.selectedFeatures) ? { selectedFeatures: data.selectedFeatures } : {}),
        ...(Array.isArray(data.featurePermissions) ? { legacyPermissions: data.featurePermissions } : {}),
      };
      const hasFeaturePermissions = Object.keys(featurePermissionsData).length > 0;
      updateData.feature_permissions = hasFeaturePermissions ? (featurePermissionsData as Prisma.InputJsonValue) : Prisma.DbNull;
    }

    return prisma.site.update({
      where: {
        id,
        tenantId: source.tenantId,
        zoneId: source.zoneId,
        areaId: source.areaId,
        AND: [{ sochiotLocationId: source.sochiotLocationId }],
      },
      data: updateData,
      include: {
        tenant: true,
        zone: true,
        areaRef: true,
      },
    });
  }

  /**
   * Delete site by ID (soft delete) and deactivate its devices atomically
   */
  async softDelete(id: number, tx?: Prisma.TransactionClient) {
    const run = async (client: Prisma.TransactionClient) => {
      const devices = await client.device.count({
        where: { siteId: id, isActive: true },
      });

      if (devices > 0) {
        await client.device.updateMany({
          where: { siteId: id, isActive: true },
          data: { isActive: false },
        });
      }

      return client.site.update({
        where: { id },
        data: { 
          isActive: false,
        },
      });
    };

    return tx ? run(tx) : prisma.$transaction(run);
  }

  /**
   * Get complete hierarchy for a site
   * Includes buildings with their areas, and site-level areas
   * All with device counts and alarm counts
   */
  async getHierarchy(siteId: number) {
    const site = await prisma.site.findUnique({
      where: { id: siteId, isActive: true },
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
          },
        },
        zone: {
          select: {
            id: true,
            name: true,
          },
        },
        areaRef: {
          select: {
            id: true,
            name: true,
          },
        },
        buildings: {
          where: { isActive: true },
          orderBy: { displayOrder: 'asc' },
          include: {
            areas: {
              where: { isActive: true, scope: 'BUILDING' },
              orderBy: { displayOrder: 'asc' },
              include: {
                devices: {
                  where: { isActive: true },
                  include: {
                    profile: {
                      select: { fieldMappings: true },
                    },
                  },
                },
              },
            },
          },
        },
        areas: {
          where: { isActive: true, scope: 'SITE' },
          orderBy: { displayOrder: 'asc' },
          include: {
            devices: {
              where: { isActive: true },
              include: {
                profile: {
                  select: { fieldMappings: true },
                },
              },
            },
          },
        },
      },
    });

    if (!site) return null;

    // Transform to expected hierarchy format
    const now = new Date();
    const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);

    return {
      id: site.id,
      name: site.name,
      sochiotLocationId: site.sochiotLocationId,
      tenant: site.tenant,
      zone: site.zone,
      area: site.areaRef,
      buildings: (site.buildings as HierarchyBuilding[]).map((building) => ({
        id: building.id,
        name: building.name,
        areas: building.areas.map((area: HierarchyArea) => {
          const devices = area.devices.filter((d: HierarchyDevice) => d.isActive);
          const deviceCount = devices.length;
          const alarmCount = devices.filter(hasNonNormalAlarm).length;
          
          return {
            id: area.id,
            name: area.name,
            scope: area.scope,
            functionalSystem: area.functionalSystem,
            socketRoom: `area:${area.id}`,
            deviceCount,
            alarmCount,
            devices: devices.map((device: HierarchyDevice) => {
              const hasAlarm = hasNonNormalAlarm(device);
              const activeAlarms = countActiveAlarms(device);
              
              return {
                id: device.id,
                name: device.name,
                category: device.category,
                sochiotDeviceIds: device.sochiotDeviceIds,
                isOnline: device.lastSeenAt ? device.lastSeenAt > fiveMinutesAgo : false,
                activeAlarms,
                hasAlarm,
              };
            }),
          };
        }),
      })),
      siteAreas: (site.areas as HierarchyArea[]).map((area) => {
        const devices = area.devices.filter((d: HierarchyDevice) => d.isActive);
        const deviceCount = devices.length;
        const alarmCount = devices.filter(hasNonNormalAlarm).length;
        
        return {
          id: area.id,
          name: area.name,
          scope: area.scope,
          functionalSystem: area.functionalSystem,
          socketRoom: `area:${area.id}`,
          deviceCount,
          alarmCount,
          devices: devices.map((device: HierarchyDevice) => {
            const hasAlarm = hasNonNormalAlarm(device);
            const activeAlarms = countActiveAlarms(device);
            
            return {
              id: device.id,
              name: device.name,
              category: device.category,
              sochiotDeviceIds: device.sochiotDeviceIds,
              isOnline: device.lastSeenAt ? device.lastSeenAt > fiveMinutesAgo : false,
              activeAlarms,
              hasAlarm,
            };
          }),
        };
      }),
    };
  }

  /**
   * Get sites by tenant ID
   */
  async findByTenant(tenantId: string) {
    return prisma.site.findMany({
      where: {
        tenantId,
        isActive: true,
      },
      include: {
        zone: {
          select: {
            id: true,
            name: true,
          },
        },
        areaRef: {
          select: {
            id: true,
            name: true,
          },
        },
        _count: {
          select: {
            devices: { where: { isActive: true } },
          },
        },
      },
    });
  }

  /**
   * Get sites by zone ID
   */
  async findByZone(zoneId: string, permittedSiteIds?: number[]) {
    if (permittedSiteIds !== undefined && permittedSiteIds.length === 0) {
      return [];
    }

    return prisma.site.findMany({
      where: {
        zoneId,
        isActive: true,
        ...(permittedSiteIds !== undefined && { id: { in: permittedSiteIds } }),
      },
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
          },
        },
        zone: {
          select: {
            id: true,
            name: true,
          },
        },
        areaRef: {
          select: {
            id: true,
            name: true,
          },
        },
        _count: {
          select: {
            devices: { where: { isActive: true } },
          },
        },
      },
    });
  }

  /**
   * Get sites by area ID
   */
  async findByArea(areaId: string, permittedSiteIds?: number[]) {
    if (permittedSiteIds !== undefined && permittedSiteIds.length === 0) {
      return [];
    }

    return prisma.site.findMany({
      where: {
        areaId,
        isActive: true,
        ...(permittedSiteIds !== undefined && { id: { in: permittedSiteIds } }),
      },
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
          },
        },
        zone: {
          select: {
            id: true,
            name: true,
          },
        },
        areaRef: {
          select: {
            id: true,
            name: true,
          },
        },
        _count: {
          select: {
            devices: { where: { isActive: true } },
          },
        },
      },
    });
  }

  /**
   * Get site summary stats
   */
  async getStats(siteId: number) {
    const [devices, buildings, areas, alarmResult] = await Promise.all([
      prisma.device.count({
        where: { siteId, isActive: true },
      }),
      prisma.building.count({
        where: { siteId, isActive: true },
      }),
      prisma.area.count({
        where: { siteId, isActive: true },
      }),
      prisma.$queryRaw<[{ count: bigint }]>`
        SELECT COUNT(*)::bigint as count
        FROM devices
        WHERE "siteId" = ${siteId}
          AND "isActive" = true
          AND "liveFields" IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM jsonb_each("liveFields") AS f
            WHERE f.value->>'alarmState' IS NOT NULL
              AND f.value->>'alarmState' != 'NORMAL'
          )
      `,
    ]);

    const activeAlarms = Number(alarmResult[0]?.count || 0);
    return { devices, buildings, areas, activeAlarms };
  }

  /**
   * Get all active sites
   */
  async findAllActive() {
    return prisma.site.findMany({
      where: { isActive: true },
      orderBy: { createdAt: 'desc' },
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
          },
        },
        zone: {
          select: {
            id: true,
            name: true,
          },
        },
        areaRef: {
          select: {
            id: true,
            name: true,
          },
        },
        _count: {
          select: {
            devices: { where: { isActive: true } },
          },
        },
      },
    });
  }

  /**
   * Get all sites including inactive (for super admin)
   */
  async findAllSites() {
    return prisma.site.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
          },
        },
        zone: {
          select: {
            id: true,
            name: true,
          },
        },
        areaRef: {
          select: {
            id: true,
            name: true,
          },
        },
        _count: {
          select: {
            devices: { where: { isActive: true } },
          },
        },
      },
    });
  }

  /**
   * Find sites matching any of the given tenantIds, zoneIds, areaIds, siteIds, or sochiotLocationIds
   */
  async findAccessibleSites(
    params: {
      tenantIds?: string[];
      companyIds?: string[];
      zoneIds?: string[];
      areaIds?: string[];
      siteIds?: number[];
      sochiotLocationIds?: number[];
    },
    includeInactive: boolean = true
  ) {
    const orConditions: Prisma.SiteWhereInput[] = [];

    if (params.companyIds && params.companyIds.length > 0) {
      orConditions.push({ tenant: { companyId: { in: params.companyIds } } });
    }
    if (params.tenantIds && params.tenantIds.length > 0) {
      orConditions.push({ tenantId: { in: params.tenantIds } });
    }
    if (params.zoneIds && params.zoneIds.length > 0) {
      orConditions.push({ zoneId: { in: params.zoneIds } });
    }
    if (params.areaIds && params.areaIds.length > 0) {
      orConditions.push({ areaId: { in: params.areaIds } });
    }
    if (params.siteIds && params.siteIds.length > 0) {
      orConditions.push({ id: { in: params.siteIds } });
    }
    if (params.sochiotLocationIds && params.sochiotLocationIds.length > 0) {
      orConditions.push({ sochiotLocationId: { in: params.sochiotLocationIds } });
    }

    if (orConditions.length === 0) {
      return [];
    }

    const where: Prisma.SiteWhereInput = {
      OR: orConditions,
    };

    if (!includeInactive) {
      where.isActive = true;
    }

    return prisma.site.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
          },
        },
        zone: {
          select: {
            id: true,
            name: true,
          },
        },
        areaRef: {
          select: {
            id: true,
            name: true,
          },
        },
        _count: {
          select: {
            devices: { where: { isActive: true } },
          },
        },
      },
    });
  }

  /**
   * Find feature permissions and tenant for site (used by entitlement service)
   */
  async findFeaturePermissionsAndTenant(siteId: number) {
    return prisma.site.findUnique({
      where: { id: siteId },
      select: { feature_permissions: true, tenantId: true },
    });
  }

  /**
   * Find active sites feature permissions by tenant (used by entitlement service)
   */
  async findSitesFeaturePermissionsByTenant(tenantId: string) {
    return prisma.site.findMany({
      where: { tenantId, isActive: true },
      select: { feature_permissions: true },
    });
  }
}

export const siteRepository = new SiteRepository();
