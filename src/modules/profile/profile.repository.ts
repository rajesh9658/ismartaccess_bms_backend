import { prisma } from '../../config/prisma';
import { CreateProfileInput, UpdateProfileInput } from './profile.dto';
import { DeviceCategory } from '../../generated/prisma/client';

/**
 * DeviceProfile repository - data access layer
 * Only accessible by super admin
 */
export class ProfileRepository {
  async create(data: CreateProfileInput) {
    return prisma.deviceProfile.create({
      data: {
        name: data.name,
        category: data.category,
        functionalSystem: data.functionalSystem!,
        description: data.description,
        fieldMappings: data.fieldMappings,
        defaultThresholds: data.defaultThresholds,
        dashboardConfig: data.dashboardConfig,
        isActive: data.isActive,
      },
    });
  }

  async findAll(skip: number, take: number, isActive?: boolean, category?: string) {
    const where = {
      ...(isActive !== undefined ? { isActive } : {}),
      ...(category ? { category: category as any } : {}),
    };
    
    const [data, total] = await Promise.all([
      prisma.deviceProfile.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          devices: {
            where: { isActive: true },
            select: { id: true, name: true, sochiotDeviceIds: true },
          },
        },
      }),
      prisma.deviceProfile.count({ where }),
    ]);

    return { data, total };
  }

  async findById(id: string) {
    return prisma.deviceProfile.findUnique({
      where: { id },
      include: {
        devices: {
          where: { isActive: true },
          select: { id: true, name: true, sochiotDeviceIds: true, siteId: true },
        },
      },
    });
  }

  async findByCategory(category: DeviceCategory) {
    return prisma.deviceProfile.findUnique({
      where: { category },
    });
  }

  async update(id: string, data: UpdateProfileInput) {
    return prisma.deviceProfile.update({
      where: { id },
      data: {
        name: data.name,
        category: data.category,
        functionalSystem: data.functionalSystem,
        description: data.description,
        fieldMappings: data.fieldMappings as any,
        defaultThresholds: data.defaultThresholds as any,
        dashboardConfig: data.dashboardConfig as any,
        isActive: data.isActive,
      },
    });
  }

  async softDelete(id: string) {
    return prisma.deviceProfile.update({
      where: { id },
      data: { isActive: false },
    });
  }

  async hardDelete(id: string) {
    // Check if profile has associated devices
    const profile = await prisma.deviceProfile.findUnique({
      where: { id },
      include: { devices: { take: 1 } },
    });
    
    if (profile?.devices.length) {
      throw new Error('Cannot delete profile with associated devices');
    }
    
    return prisma.deviceProfile.delete({
      where: { id },
    });
  }
}

