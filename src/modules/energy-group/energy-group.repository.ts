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

  async findAll(siteId: number, skip: number, take: number, permittedDeviceIds?: number[]) {
    if (permittedDeviceIds !== undefined && permittedDeviceIds.length === 0) {
      return { data: [], total: 0 };
    }

    const where: any = { siteId };
    if (permittedDeviceIds !== undefined) {
      where.devices = { some: { id: { in: permittedDeviceIds } } };
    }

    const deviceWhere: any = { isActive: true };
    if (permittedDeviceIds !== undefined) {
      deviceWhere.id = { in: permittedDeviceIds };
    }

    const [data, total] = await Promise.all([
      prisma.energyGroup.findMany({
        where,
        skip,
        take,
        orderBy: { displayOrder: 'asc' },
        include: {
          devices: {
            where: deviceWhere,
            select: { id: true, name: true, category: true },
          },
        },
      }),
      prisma.energyGroup.count({ where }),
    ]);

    return { data, total };
  }

  async findById(siteId: number, groupId: number, permittedDeviceIds?: number[]) {
    if (permittedDeviceIds !== undefined && permittedDeviceIds.length === 0) {
      return null;
    }

    const where: any = {
      id: groupId,
      siteId,
    };
    if (permittedDeviceIds !== undefined) {
      where.devices = { some: { id: { in: permittedDeviceIds } } };
    }

    const deviceWhere: any = { isActive: true };
    if (permittedDeviceIds !== undefined) {
      deviceWhere.id = { in: permittedDeviceIds };
    }

    return prisma.energyGroup.findFirst({
      where,
      include: {
        devices: {
          where: deviceWhere,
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

