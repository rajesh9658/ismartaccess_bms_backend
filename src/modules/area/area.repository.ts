import { prisma } from '../../config/prisma';
import { CreateAreaInput, UpdateAreaInput } from './area.dto';
import { AreaScope, FunctionalSystem } from '../../generated/prisma/client';

/**
 * Area repository - data access layer
 */
export class AreaRepository {
  async create(siteId: number, data: CreateAreaInput) {
    return prisma.area.create({
      data: {
        siteId,
        ...data,
      },
    });
  }

  async findAll(
    siteId: number,
    skip: number,
    take: number,
    filters?: {
      scope?: AreaScope;
      functionalSystem?: FunctionalSystem;
      buildingId?: number;
      isActive?: boolean;
    },
    deviceIds: number[] | null = null,
  ) {
    const where = {
      siteId,
      ...(filters?.scope && { scope: filters.scope }),
      ...(filters?.functionalSystem && { functionalSystem: filters.functionalSystem }),
      ...(filters?.buildingId !== undefined && { buildingId: filters.buildingId }),
      ...(filters?.isActive !== undefined && { isActive: filters.isActive }),
    };
    
    const [data, total] = await Promise.all([
      prisma.area.findMany({
        where,
        skip,
        take,
        orderBy: { displayOrder: 'asc' },
        include: {
          building: {
            select: { id: true, name: true },
          },
          devices: {
            where: { siteId, isActive: true, ...(deviceIds !== null ? { id: { in: deviceIds } } : {}) },
            select: { id: true, name: true, category: true },
          },
        },
      }),
      prisma.area.count({ where }),
    ]);

    return { data, total };
  }

  async findById(siteId: number, areaId: number, deviceIds: number[] | null = null) {
    return prisma.area.findFirst({
      where: {
        id: areaId,
        siteId,
      },
      include: {
        building: {
          select: { id: true, name: true },
        },
        devices: {
          where: { siteId, isActive: true, ...(deviceIds !== null ? { id: { in: deviceIds } } : {}) },
          include: {
            profile: {
              select: { name: true, fieldMappings: true },
            },
          },
        },
      },
    });
  }

  async update(siteId: number, areaId: number, data: UpdateAreaInput) {
    return prisma.area.updateMany({
      where: {
        id: areaId,
        siteId,
      },
      data,
    });
  }

  async softDelete(siteId: number, areaId: number) {
    return prisma.area.updateMany({
      where: {
        id: areaId,
        siteId,
      },
      data: { isActive: false },
    });
  }

  async hardDelete(siteId: number, areaId: number) {
    return prisma.area.deleteMany({
      where: {
        id: areaId,
        siteId,
      },
    });
  }
}


