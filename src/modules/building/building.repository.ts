import { prisma } from '../../config/prisma';
import { CreateBuildingInput, UpdateBuildingInput } from './building.dto';

/**
 * Building repository - data access layer
 */
export class BuildingRepository {
  async create(siteId: number, data: CreateBuildingInput) {
    return prisma.building.create({
      data: {
        siteId,
        ...data,
      },
    });
  }

  async findAll(siteId: number, skip: number, take: number, isActive?: boolean) {
    const where = {
      siteId,
      ...(isActive !== undefined ? { isActive } : {}),
    };
    
    const [data, total] = await Promise.all([
      prisma.building.findMany({
        where,
        skip,
        take,
        orderBy: { displayOrder: 'asc' },
      }),
      prisma.building.count({ where }),
    ]);

    return { data, total };
  }

  async findById(siteId: number, buildingId: number) {
    return prisma.building.findFirst({
      where: {
        id: buildingId,
        siteId,
      },
      include: {
        areas: {
          where: { isActive: true },
          orderBy: { displayOrder: 'asc' },
        },
        devices: {
          where: { isActive: true },
          take: 10,
        },
      },
    });
  }

  async update(siteId: number, buildingId: number, data: UpdateBuildingInput) {
    return prisma.building.updateMany({
      where: {
        id: buildingId,
        siteId,
      },
      data,
    });
  }

  async softDelete(siteId: number, buildingId: number) {
    return prisma.building.updateMany({
      where: {
        id: buildingId,
        siteId,
      },
      data: { isActive: false },
    });
  }

  async hardDelete(siteId: number, buildingId: number) {
    return prisma.building.deleteMany({
      where: {
        id: buildingId,
        siteId,
      },
    });
  }
}

