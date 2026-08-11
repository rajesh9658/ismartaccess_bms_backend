import { prisma } from '../../config/prisma';
import { CreateDeviceInput, UpdateDeviceInput, DeviceSettingInput } from './device.dto';
import { Prisma } from '../../generated/prisma/client';

/**
 * Device repository - data access layer with new Int IDs
 */
export class DeviceRepository {
  // async create(siteId: number, data: CreateDeviceInput, settings?: DeviceSettingInput[]) {
  //   const device = await prisma.device.create({
  //     data: {
  //       siteId,
  //       sochiotDeviceId: data.sochiotDeviceId,
  //       sochiotPanelId: data.sochiotPanelId,
  //       sochiotModuleId: data.sochiotModuleId,
  //       sochiotTemplateId: data.sochiotTemplateId,
  //       templateName: data.templateName,
  //       name: data.name,
  //       description: data.description,
  //       serialNumber: data.serialNumber,
  //       category: data.category,
  //       profileId: data.profileId,
  //       areaId: data.areaId,
  //       buildingId: data.buildingId,
  //       energyGroupId: data.energyGroupId,
  //       displayOrder: data.displayOrder,
  //       isActive: data.isActive,
  //       installedAt: data.installedAt ? new Date(data.installedAt) : undefined,
  //     },
  //     include: {
  //       profile: true,
  //       area: true,
  //       building: true,
  //       energyGroup: true,
  //       settings: true,
  //     },
  //   });

  //   // Create device settings if provided
  //   if (settings && settings.length > 0) {
  //     await this.createSettings(device.id, settings);
  //   }

  //   return this.findById(device.id, device.siteId);
  // }


  async create(siteId: number, data: CreateDeviceInput, settings?: DeviceSettingInput[]) {
    const device = await prisma.device.create({
      data: {
        siteId,
        sochiotDeviceIds: data.sochiotDeviceIds,
        sochiotTemplateId: data.sochiotTemplateId,
        templateName: data.templateName,
        name: data.name,
        description: data.description,
        serialNumber: data.serialNumber,
        category: data.category,
        profileId: data.profileId,
        areaId: data.areaId,
        buildingId: data.buildingId,
        roomNo: data.roomNo,
        floorNo: data.floorNo,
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
        settings: true,
      },
    });

    // Create device settings if provided
    if (settings && settings.length > 0) {
      await this.createSettings(device.id, settings);
    }

    return this.findById(device.id, device.siteId);
  }

  async createSettings(deviceId: number, settings: DeviceSettingInput[]) {
    for (const setting of settings) {
      await prisma.deviceSetting.upsert({
        where: {
          deviceId_sochiotFieldName: {
            deviceId,
            sochiotFieldName: setting.sochiotFieldName,
          },
        },
        update: {
          sochiotFieldId: setting.fieldId,
          moduleId: setting.moduleId,
          displayName: setting.displayName,
          dataType: setting.dataType,
          unit: setting.unit,
          enumValues: setting.enumValues,
          warningHigh: setting.warningHigh,
          criticalHigh: setting.criticalHigh,
          warningLow: setting.warningLow,
          criticalLow: setting.criticalLow,
          isCommand: setting.isCommand,
          commandAlias: setting.commandAlias,
          isReadable: setting.isReadable,
          isDisplayed: setting.isDisplayed,
          graphable: setting.graphable,
          displayOrder: setting.displayOrder,
          moduleName: setting.moduleName,
          meta: setting.meta as any,
        },
        create: {
          deviceId,
          sochiotFieldId: setting.fieldId,
          moduleId: setting.moduleId,
          sochiotFieldName: setting.sochiotFieldName,
          displayName: setting.displayName,
          dataType: setting.dataType,
          unit: setting.unit,
          enumValues: setting.enumValues,
          warningHigh: setting.warningHigh,
          criticalHigh: setting.criticalHigh,
          warningLow: setting.warningLow,
          criticalLow: setting.criticalLow,
          isCommand: setting.isCommand,
          commandAlias: setting.commandAlias,
          isReadable: setting.isReadable,
          isDisplayed: setting.isDisplayed,
          graphable: setting.graphable,
          displayOrder: setting.displayOrder,
          moduleName: setting.moduleName,
          meta: setting.meta as any,
        },
      });
    }
  }

  // async createSettings(deviceId: number, settings: DeviceSettingInput[]) {
  //   for (const setting of settings) {
  //     await prisma.deviceSetting.upsert({
  //       where: {
  //         deviceId_sochiotFieldName: {
  //           deviceId,
  //           sochiotFieldName: setting.sochiotFieldName,
  //         },
  //       },
  //       update: {
  //         sochiotFieldId: setting.fieldId,
  //         moduleId: setting.moduleId,
  //         displayName: setting.displayName,
  //         dataType: setting.dataType,
  //         unit: setting.unit,
  //         enumValues: setting.enumValues,
  //         warningHigh: setting.warningHigh,
  //         criticalHigh: setting.criticalHigh,
  //         warningLow: setting.warningLow,
  //         criticalLow: setting.criticalLow,
  //         isCommand: setting.isCommand,
  //         commandAlias: setting.commandAlias,
  //         isReadable: setting.isReadable,
  //         isDisplayed: setting.isDisplayed,
  //         graphable: setting.graphable,
  //         displayOrder: setting.displayOrder,
  //         moduleName: setting.moduleName,
  //         meta: setting.meta as any,
  //       },
  //       create: {
  //         deviceId,
  //         sochiotFieldId: setting.fieldId,
  //         moduleId: setting.moduleId,
  //         sochiotFieldName: setting.sochiotFieldName, //this is field_name like 3,6176
  //         displayName: setting.displayName,
  //         dataType: setting.dataType,
  //         unit: setting.unit,
  //         enumValues: setting.enumValues,
  //         warningHigh: setting.warningHigh,
  //         criticalHigh: setting.criticalHigh,
  //         warningLow: setting.warningLow,
  //         criticalLow: setting.criticalLow,
  //         isCommand: setting.isCommand,
  //         commandAlias: setting.commandAlias,
  //         isReadable: setting.isReadable,
  //         isDisplayed: setting.isDisplayed,
  //         graphable: setting.graphable,
  //         displayOrder: setting.displayOrder,
  //         moduleName: setting.moduleName,
  //         meta: setting.meta as any,
  //       },
  //     });
  //   }
  // }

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
      templateName?: string;
    }
  ) {
    const where: Prisma.DeviceWhereInput = {
      siteId,
      ...(filters?.category && { category: filters.category }),
      ...(filters?.areaId && { areaId: filters.areaId }),
      ...(filters?.buildingId && { buildingId: filters.buildingId }),
      ...(filters?.isActive !== undefined && { isActive: filters.isActive }),
      ...(filters?.templateName && { templateName: { contains: filters.templateName, mode: 'insensitive' } }),
      ...(filters?.functionalSystem && {
        profile: { functionalSystem: filters.functionalSystem as any }
      }),
      ...(filters?.search && {
        OR: [
          { name: { contains: filters.search, mode: 'insensitive' } },
          { description: { contains: filters.search, mode: 'insensitive' } },
          { serialNumber: { contains: filters.search, mode: 'insensitive' } },
          { templateName: { contains: filters.search, mode: 'insensitive' } },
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
          settings: {
            orderBy: { displayOrder: 'asc' },
          },
        },
      }),
      prisma.device.count({ where }),
    ]);

    return { data, total };
  }

  async findById(deviceId: number, siteId?: number) {
    const where: any = { id: deviceId };
    if (siteId) where.siteId = siteId;

    return prisma.device.findFirst({
      where,
      include: {
        profile: true,
        area: true,
        building: true,
        energyGroup: true,
        settings: {
          orderBy: { displayOrder: 'asc' },
        },
        site: true,
      },
    });
  }

  async findBySochiotDeviceId(sochiotDeviceId: number) {
    return prisma.device.findFirst({
      where: {
        sochiotDeviceIds: {
          array_contains: sochiotDeviceId,
        },
      },
      include: {
        profile: true,
        site: true,
        settings: true,
      },
    });
  }

  async update(siteId: number, deviceId: number, data: UpdateDeviceInput) {
    const updateData: any = { ...data };
    delete updateData.settings;
    delete updateData.template_settings;
    delete updateData.default_values;
    delete updateData.rules;

    if (data.installedAt !== undefined) {
      updateData.installedAt = data.installedAt ? new Date(data.installedAt) : null;
    }

    const where: any = { id: deviceId };
    if (siteId) where.siteId = siteId;

    return prisma.device.update({
      where,
      data: updateData,
      include: {
        settings: true,
      },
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

  async updateSochiotMeta(
    deviceId: number,
    sochiotMeta: any,
    sochiotTemplateId?: number,
    templateName?: string
  ) {
    return prisma.device.update({
      where: { id: deviceId },
      data: {
        sochiotMeta: sochiotMeta as any,
        ...(sochiotTemplateId !== undefined && { sochiotTemplateId }),
        ...(templateName !== undefined && { templateName }),
      },
    });
  }

  async softDelete(deviceId: number, siteId?: number) {
    const where: any = { id: deviceId };
    if (siteId) where.siteId = siteId;

    return prisma.device.update({
      where,
      data: { isActive: false },
    });
  }

  async getSummary(siteId: number) {
    const devices = await prisma.device.findMany({
      where: { siteId, isActive: true },
      include: { profile: true, settings: true },
    });

    const now = new Date();
    const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);

    const online = devices.filter(d => d.lastSeenAt && d.lastSeenAt > fiveMinutesAgo).length;
    const offline = devices.length - online;

    const alarmDevices = devices.filter(device => {
      const liveFields = device.liveFields as any;
      if (!liveFields) return false;
      return Object.values(liveFields).some((field: any) => field.alarmState !== 'NORMAL');
    }).length;

    const byCategory: Record<string, number> = {};
    const byFunctionalSystem: Record<string, number> = {};
    const byTemplate: Record<string, number> = {};
    const byAlarmState: Record<string, number> = {
      NORMAL: 0, WARNING: 0, ALARM: 0, CRITICAL: 0,
      MAINTENANCE: 0, INACTIVE: 0, SENSOR_FAULT: 0
    };

    for (const device of devices) {
      byCategory[device.category] = (byCategory[device.category] || 0) + 1;
      byFunctionalSystem[device.profile.functionalSystem] = (byFunctionalSystem[device.profile.functionalSystem] || 0) + 1;

      if (device.templateName) {
        byTemplate[device.templateName] = (byTemplate[device.templateName] || 0) + 1;
      }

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
      byTemplate,
      byAlarmState,
    };
  }

  async getSettings(deviceId: number) {
    return prisma.deviceSetting.findMany({
      where: { deviceId },
      orderBy: { displayOrder: 'asc' },
    });
  }

  async updateSettings(deviceId: number, settings: DeviceSettingInput[], meta?: any) {
    if (meta !== undefined) {
      await prisma.device.update({
        where: { id: deviceId },
        data: { sochiotMeta: meta },
      });
    }

    // Delete settings not in the update list
    const incomingFieldNames = new Set(settings.map(s => s.sochiotFieldName));

    await prisma.deviceSetting.deleteMany({
      where: {
        deviceId,
        sochiotFieldName: { notIn: Array.from(incomingFieldNames) },
      },
    });

    // Upsert each setting
    for (const setting of settings) {
      await prisma.deviceSetting.upsert({
        where: {
          deviceId_sochiotFieldName: {
            deviceId,
            sochiotFieldName: setting.sochiotFieldName,
          },
        },
        update: {
          sochiotFieldId: setting.fieldId,
          moduleId: setting.moduleId,
          displayName: setting.displayName,
          dataType: setting.dataType,
          unit: setting.unit,
          enumValues: setting.enumValues,
          warningHigh: setting.warningHigh,
          criticalHigh: setting.criticalHigh,
          warningLow: setting.warningLow,
          criticalLow: setting.criticalLow,
          isCommand: setting.isCommand,
          commandAlias: setting.commandAlias,
          isReadable: setting.isReadable,
          isDisplayed: setting.isDisplayed,
          graphable: setting.graphable,
          displayOrder: setting.displayOrder,
          moduleName: setting.moduleName,
          meta: setting.meta as any,
        },
        create: {
          deviceId,
          sochiotFieldId: setting.fieldId,
          moduleId: setting.moduleId,
          sochiotFieldName: setting.sochiotFieldName,
          displayName: setting.displayName,
          dataType: setting.dataType,
          unit: setting.unit,
          enumValues: setting.enumValues,
          warningHigh: setting.warningHigh,
          criticalHigh: setting.criticalHigh,
          warningLow: setting.warningLow,
          criticalLow: setting.criticalLow,
          isCommand: setting.isCommand,
          commandAlias: setting.commandAlias,
          isReadable: setting.isReadable,
          isDisplayed: setting.isDisplayed,
          graphable: setting.graphable,
          displayOrder: setting.displayOrder,
          moduleName: setting.moduleName,
          meta: setting.meta as any,
        },
      });
    }

    return this.getSettings(deviceId);
  }

  async findAllCrossSite(
    skip: number,
    take: number,
    filters?: {
      category?: any;
      areaId?: number;
      buildingId?: number;
      functionalSystem?: string;
      isActive?: boolean;
      search?: string;
      templateName?: string;
      siteId?: number;
    },
    permittedSiteIds?: number[]
  ) {
    let siteCondition: any = undefined;

    if (permittedSiteIds !== undefined) {
      if (filters?.siteId) {
        if (permittedSiteIds.includes(filters.siteId)) {
          siteCondition = filters.siteId;
        } else {
          siteCondition = -1;
        }
      } else {
        siteCondition = { in: permittedSiteIds };
      }
    } else if (filters?.siteId) {
      siteCondition = filters.siteId;
    }

    const where: Prisma.DeviceWhereInput = {
      ...(siteCondition !== undefined && { siteId: siteCondition }),
      ...(filters?.category && { category: filters.category }),
      ...(filters?.areaId && { areaId: filters.areaId }),
      ...(filters?.buildingId && { buildingId: filters.buildingId }),
      ...(filters?.isActive !== undefined && { isActive: filters.isActive }),
      ...(filters?.templateName && { templateName: { contains: filters.templateName, mode: 'insensitive' } }),
      ...(filters?.functionalSystem && {
        profile: { functionalSystem: filters.functionalSystem as any }
      }),
      ...(filters?.search && {
        OR: [
          { name: { contains: filters.search, mode: 'insensitive' } },
          { description: { contains: filters.search, mode: 'insensitive' } },
          { serialNumber: { contains: filters.search, mode: 'insensitive' } },
          { templateName: { contains: filters.search, mode: 'insensitive' } },
        ],
      }),
    };

    const [data, total] = await Promise.all([
      prisma.device.findMany({
        where,
        skip,
        take,
        orderBy: { displayOrder: 'asc' },
        select: {
          id: true,
          siteId: true,
          areaId: true,
          buildingId: true,
          sochiotTemplateId: true,
          templateName: true,
          profileId: true,
          energyGroupId: true,
          sochiotDeviceIds: true,
          name: true,
          description: true,
          serialNumber: true,
          category: true,
          displayOrder: true,
          isActive: true,
          installedAt: true,
          lastSeenAt: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      prisma.device.count({ where }),
    ]);

    return { data, total };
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