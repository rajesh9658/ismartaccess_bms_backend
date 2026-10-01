import { prisma } from '../../config/prisma';

export class LocationRepository {
  /**
   * Fetch complete multi-level location tree data scoped by tenant
   */
  async getHierarchyData(tenantId?: string) {
    return prisma.tenant.findMany({
      where: {
        deletedAt: null,
        ...(tenantId ? { id: tenantId } : {}),
      },
      select: {
        id: true,
        name: true,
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
                  select: {
                    id: true,
                    name: true,
                    sochiotLocationId: true,
                    address: true,
                    city: true,
                    buildings: {
                      where: { isActive: true },
                      select: {
                        id: true,
                        name: true,
                        totalFloors: true,
                      },
                      orderBy: { displayOrder: 'asc' },
                    },
                  },
                  orderBy: { name: 'asc' },
                },
              },
              orderBy: { name: 'asc' },
            },
            sites: {
              where: { isActive: true, areaId: null },
              select: {
                id: true,
                name: true,
                sochiotLocationId: true,
                address: true,
                city: true,
                buildings: {
                  where: { isActive: true },
                  select: {
                    id: true,
                    name: true,
                    totalFloors: true,
                  },
                  orderBy: { displayOrder: 'asc' },
                },
              },
              orderBy: { name: 'asc' },
            },
          },
          orderBy: { name: 'asc' },
        },
        sites: {
          where: { isActive: true, zoneId: null, areaId: null },
          select: {
            id: true,
            name: true,
            sochiotLocationId: true,
            address: true,
            city: true,
            buildings: {
              where: { isActive: true },
              select: {
                id: true,
                name: true,
                totalFloors: true,
              },
              orderBy: { displayOrder: 'asc' },
            },
          },
          orderBy: { name: 'asc' },
        },
      },
      orderBy: { name: 'asc' },
    });
  }
}
