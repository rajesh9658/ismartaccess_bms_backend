import { prisma } from '../../config/prisma';
import { CreateDeviceInput, UpdateDeviceInput } from './device.dto';
import { Prisma } from '../../generated/prisma/client';

/**
 * Device repository - data access layer
 */
export class DeviceRepository {
  async create(siteId: number, data: CreateDeviceInput) {
    return prisma.device.create({
      data: {
        siteId,
        sochiotDeviceId: data.sochiotDeviceId,
        sochiotPanelId: data.sochiotPanelId,
        sochiotModuleId: data.sochiotModuleId,
        name: data.name,
        description: data.description,
        serialNumber: data.serialNumber,
        category: data.category,
        profileId: data.profileId,
        areaId: data.areaId,
        buildingId: data.buildingId,
        energyGroupId: data.energyGroupId,
        displayOrder: data.displayOrder,
        isActive: data.isActive,
        installedAt: data.installedAt ? new Date(data.installedAt) : undefined,
      },
      include: {
        profile: true,
        area: true,
        building: true,
        energyGroup: true,
      },
    });
  }

  async findAll(
    siteId: number,
    skip: number,
    take: number,
    filters?: {
      category?: any;
      areaId?: number;
      buildingId?: number;
      functionalSystem?: string;
      isActive?: boolean;
      search?: string;
    }
  ) {
    const where: Prisma.DeviceWhereInput = {
      siteId,
      ...(filters?.category && { category: filters.category }),
      ...(filters?.areaId && { areaId: filters.areaId }),
      ...(filters?.buildingId && { buildingId: filters.buildingId }),
      ...(filters?.isActive !== undefined && { isActive: filters.isActive }),
      ...(filters?.functionalSystem && {
        profile: { functionalSystem: filters.functionalSystem as any }
      }),
      ...(filters?.search && {
        OR: [
          { name: { contains: filters.search, mode: 'insensitive' } },
          { description: { contains: filters.search, mode: 'insensitive' } },
          { serialNumber: { contains: filters.search, mode: 'insensitive' } },
        ],
      }),
    };
    
    const [data, total] = await Promise.all([
      prisma.device.findMany({
        where,
        skip,
        take,
        orderBy: { displayOrder: 'asc' },
        include: {
          profile: true,
          area: true,
          building: true,
          energyGroup: true,
        },
      }),
      prisma.device.count({ where }),
    ]);

    return { data, total };
  }

  async findById(siteId: number, deviceId: number) {
    return prisma.device.findFirst({
      where: {
        id: deviceId,
        siteId,
      },
      include: {
        profile: true,
        area: true,
        building: true,
        energyGroup: true,
      },
    });
  }

  async findBySochiotDeviceId(sochiotDeviceId: number) {
    return prisma.device.findUnique({
      where: { sochiotDeviceId },
      include: {
        profile: true,
        site: true,
      },
    });
  }

  async update(siteId: number, deviceId: number, data: UpdateDeviceInput) {
    const updateData: any = { ...data };
    if (data.installedAt !== undefined) {
      updateData.installedAt = data.installedAt ? new Date(data.installedAt) : null;
    }
    
    return prisma.device.updateMany({
      where: {
        id: deviceId,
        siteId,
      },
      data: updateData,
    });
  }

  async updateLiveFields(deviceId: number, liveFields: any, lastSeenAt?: Date) {
    return prisma.device.update({
      where: { id: deviceId },
      data: {
        liveFields: liveFields as any,
        ...(lastSeenAt && { lastSeenAt }),
      },
    });
  }

  async updateThresholdConfig(deviceId: number, thresholdConfig: any) {
    return prisma.device.update({
      where: { id: deviceId },
      data: {
        thresholdConfig: thresholdConfig as any,
      },
    });
  }

  async updateSochiotMeta(deviceId: number, sochiotMeta: any, sochiotPanelId?: number, sochiotModuleId?: number) {
    return prisma.device.update({
      where: { id: deviceId },
      data: {
        sochiotMeta: sochiotMeta as any,
        ...(sochiotPanelId !== undefined && { sochiotPanelId }),
        ...(sochiotModuleId !== undefined && { sochiotModuleId }),
      },
    });
  }

  async softDelete(siteId: number, deviceId: number) {
    return prisma.device.updateMany({
      where: {
        id: deviceId,
        siteId,
      },
      data: { isActive: false },
    });
  }

  async getSummary(siteId: number) {
    const devices = await prisma.device.findMany({
      where: { siteId, isActive: true },
      include: { profile: true },
    });

    const now = new Date();
    const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);
    
    const online = devices.filter((d: { lastSeenAt: Date | null }) => d.lastSeenAt && d.lastSeenAt > fiveMinutesAgo).length;
    const offline = devices.length - online;
    
    const alarmDevices = devices.filter((device: { liveFields: unknown }) => {
      const liveFields = device.liveFields as any;
      if (!liveFields) return false;
      return Object.values(liveFields).some((field: any) => field.alarmState !== 'NORMAL');
    }).length;
    
    const byCategory: Record<string, number> = {};
    const byFunctionalSystem: Record<string, number> = {};
    const byAlarmState: Record<string, number> = { NORMAL: 0, WARNING: 0, ALARM: 0, CRITICAL: 0, MAINTENANCE: 0, INACTIVE: 0, SENSOR_FAULT: 0 };
    
    for (const device of devices) {
      byCategory[device.category] = (byCategory[device.category] || 0) + 1;
      byFunctionalSystem[device.profile.functionalSystem] = (byFunctionalSystem[device.profile.functionalSystem] || 0) + 1;
      
      const liveFields = device.liveFields as any;
      if (liveFields) {
        const states = Object.values(liveFields).map((f: any) => f.alarmState);
        const worstState = states.includes('CRITICAL') ? 'CRITICAL' :
                          states.includes('ALARM') ? 'ALARM' :
                          states.includes('WARNING') ? 'WARNING' :
                          states.includes('MAINTENANCE') ? 'MAINTENANCE' :
                          states.includes('SENSOR_FAULT') ? 'SENSOR_FAULT' :
                          states.includes('INACTIVE') ? 'INACTIVE' : 'NORMAL';
        byAlarmState[worstState] = (byAlarmState[worstState] || 0) + 1;
      } else {
        byAlarmState.NORMAL++;
      }
    }
    
    return {
      total: devices.length,
      online,
      offline,
      alarmDevices,
      byCategory,
      byFunctionalSystem,
      byAlarmState,
    };
  }

  async getAuditLogs(deviceId: number, from?: Date, to?: Date, source?: string, skip: number = 0, take: number = 20) {
    const where: any = { deviceId };
    if (from) where.createdAt = { ...where.createdAt, gte: from };
    if (to) where.createdAt = { ...where.createdAt, lte: to };
    if (source) where.source = source;
    
    const [data, total] = await Promise.all([
      prisma.moduleActionLog.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.moduleActionLog.count({ where }),
    ]);
    
    return { data, total };
  }
}

