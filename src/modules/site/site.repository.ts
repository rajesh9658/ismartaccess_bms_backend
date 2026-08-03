import { prisma } from '../../config/prisma';
import { CreateSiteInput, UpdateSiteInput } from './site.dto';
import { Prisma } from '../../generated/prisma/client';
import type { Area, Building, Device } from '../../generated/prisma/client';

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
   * Create a new site
   */
  async create(data: CreateSiteInput) {
    return prisma.site.create({
      data: {
        sochiotLocationId: data.sochiotLocationId,
        organizationType: data.organizationType,
        organizationId: data.organizationId,
        name: data.name,
        address: data.address,
        city: data.city,
        state: data.state,
        contacts: data.contacts === null ? Prisma.DbNull : (data.contacts as Prisma.InputJsonValue),
        feature_permissions: data.featurePermissions === null ? Prisma.DbNull : (data.featurePermissions as Prisma.InputJsonValue),
        pincode: data.pincode,
        latitude: data.latitude,
        longitude: data.longitude,
        timezone: data.timezone,
        isActive: data.isActive,
      },
    });
  }

  /**
   * Get all sites with pagination
   */
  async findAll(skip: number, take: number, isActive?: boolean) {
    const where = isActive !== undefined ? { isActive } : {};
    
    const [data, total] = await Promise.all([
      prisma.site.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.site.count({ where }),
    ]);

    return { data, total };
  }

  /**
   * Get sites by Sochiot location IDs
   */
  async findBySochiotLocationIds(locationIds: number[]) {
    return prisma.site.findMany({
      where: {
        sochiotLocationId: { in: locationIds },
        isActive: true,
      },
    });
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
   * Find site by ID
   */
  async findById(id: number) {
    return prisma.site.findUnique({
      where: { id },
      include: {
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
      },
    });
  }

  /**
   * Find site by Sochiot location ID
   */
  async findBySochiotLocationId(sochiotLocationId: number) {
    return prisma.site.findUnique({
      where: { sochiotLocationId },
    });
  }

  /**
   * Update site by ID
   */
  async update(id: number, data: UpdateSiteInput) {
    const updateData: Prisma.SiteUpdateInput = {
      sochiotLocationId: data.sochiotLocationId,
      name: data.name,
      organizationId: data.organizationId,
      organizationType: data.organizationType,
      address: data.address,
      city: data.city,
      state: data.state,
      pincode: data.pincode,
      latitude: data.latitude,
      longitude: data.longitude,
      timezone: data.timezone,
      isActive: data.isActive,
    };

    if (data.contacts !== undefined) {
      updateData.contacts = data.contacts === null ? Prisma.DbNull : (data.contacts as Prisma.InputJsonValue);
    }

    if (data.featurePermissions !== undefined) {
      updateData.feature_permissions = data.featurePermissions === null ? Prisma.DbNull : (data.featurePermissions as Prisma.InputJsonValue);
    }

    return prisma.site.update({
      where: { id },
      data: updateData,
    });
  }

  /**
   * Delete site by ID (soft delete - sets isActive false)
   */
  async softDelete(id: number) {
    return prisma.site.update({
      where: { id },
      data: { isActive: false },
    });
  }

  /**
   * Hard delete site (use with caution, only for testing)
   */
  async hardDelete(id: number) {
    return prisma.site.delete({
      where: { id },
    });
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
}


