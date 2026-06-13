import { prisma } from '../../config/prisma';
import { CreateEnergyGroupInput, UpdateEnergyGroupInput } from './energy-group.dto';

/**
 * EnergyGroup repository - data access layer
 */
export class EnergyGroupRepository {
  async create(siteId: number, data: CreateEnergyGroupInput) {
    return prisma.energyGroup.create({
      data: {
        siteId,
        ...data,
      },
    });
  }

  async findAll(siteId: number, skip: number, take: number) {
    const [data, total] = await Promise.all([
      prisma.energyGroup.findMany({
        where: { siteId },
        skip,
        take,
        orderBy: { displayOrder: 'asc' },
        include: {
          devices: {
            where: { isActive: true },
            select: { id: true, name: true, category: true },
          },
        },
      }),
      prisma.energyGroup.count({ where: { siteId } }),
    ]);

    return { data, total };
  }

  async findById(siteId: number, groupId: number) {
    return prisma.energyGroup.findFirst({
      where: {
        id: groupId,
        siteId,
      },
      include: {
        devices: {
          where: { isActive: true },
          include: {
            profile: {
              select: { name: true, fieldMappings: true },
            },
          },
        },
      },
    });
  }

  async findByName(siteId: number, name: string) {
    return prisma.energyGroup.findFirst({
      where: {
        siteId,
        name,
      },
    });
  }

  async update(siteId: number, groupId: number, data: UpdateEnergyGroupInput) {
    return prisma.energyGroup.updateMany({
      where: {
        id: groupId,
        siteId,
      },
      data,
    });
  }

  async delete(siteId: number, groupId: number) {
    return prisma.energyGroup.deleteMany({
      where: {
        id: groupId,
        siteId,
      },
    });
  }
}

