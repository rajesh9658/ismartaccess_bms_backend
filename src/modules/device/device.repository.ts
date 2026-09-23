import { prisma } from '../../config/prisma';
import { CreateDeviceInput, UpdateDeviceInput, DeviceSettingInput, RuleInput } from './device.dto';
import { Prisma } from '../../generated/prisma/client';

/**
 * Device repository - data access layer with new Int IDs
 */
export class DeviceRepository {
  // ============================================================
  // DEVICE CRUD OPERATIONS
  // ============================================================

  async create(siteId: number, data: CreateDeviceInput, settings?: DeviceSettingInput[], rules?: RuleInput[]) {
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
        assetId: data.assetId || undefined,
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
        asset: true,
        energyGroup: true,
        settings: true,
      },
    });

    // Create device settings if provided
    if (settings && settings.length > 0) {
      await this.createSettings(device.id, settings);
    }

    // Create device rules if provided
    if (rules && rules.length > 0) {
      await this.createRules(device.id, rules);
    }

    return this.findById(device.id, device.siteId ?? undefined);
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
        asset: true,
        energyGroup: true,
        settings: {
          orderBy: { displayOrder: 'asc' },
        },
        site: true,
        rules: {
          where: { isActive: true },
          include: {
            fields: {
              orderBy: { displayOrder: 'asc' },
            },
          },
        },
      },
    });
  }

  async findByIdOrBmsId(idOrBmsId: string | number) {
    const isNum = typeof idOrBmsId === 'number' || /^\d+$/.test(String(idOrBmsId));
    const where: any = isNum
      ? { OR: [{ id: Number(idOrBmsId) }, { bmsDeviceId: String(idOrBmsId) }] }
      : { bmsDeviceId: String(idOrBmsId) };

    return prisma.device.findFirst({
      where,
      include: {
        profile: true,
        area: true,
        building: true,
        asset: true,
        energyGroup: true,
        settings: {
          orderBy: { displayOrder: 'asc' },
        },
        site: true,
        rules: {
          where: { isActive: true },
          include: {
            fields: {
              orderBy: { displayOrder: 'asc' },
            },
          },
        },
      },
    });
  }

  async findBySochiotDeviceId(sochiotDeviceId: number) {
    return prisma.device.findFirst({
      where: {
        sochiotDeviceIds: {
          has: sochiotDeviceId,
        },
      },
      include: {
        profile: true,
        site: true,
        asset: true,
        settings: true,
        rules: {
          where: { isActive: true },
          include: {
            fields: true,
          },
        },
      },
    });
  }

  async update(siteId: number | undefined | null, deviceId: number, data: UpdateDeviceInput) {
    const { settings, template_settings, moduleIds, siteId: _bodySiteId, ...deviceFields } = data as any;
    const updateData: any = { ...deviceFields };
    delete updateData.default_values;
    delete updateData.rules;
    if (updateData.installedAt !== undefined) {
      updateData.installedAt = updateData.installedAt ? new Date(updateData.installedAt) : null;
    }

    const where: any = { id: deviceId };
    if (siteId) where.siteId = siteId;

    await prisma.device.update({
      where,
      data: updateData,
    });

    const incomingSettings = settings || template_settings;
    if (incomingSettings && Array.isArray(incomingSettings) && incomingSettings.length > 0) {
      await this.updateSettings(deviceId, incomingSettings);
    }

    return this.findById(deviceId, siteId ?? undefined);
  }

  async softDelete(deviceId: number, siteId?: number) {
    const where: any = { id: deviceId };
    if (siteId) where.siteId = siteId;

    return prisma.device.update({
      where,
      data: { isActive: false },
    });
  }

  // ============================================================
  // DEVICE SETTINGS OPERATIONS
  // ============================================================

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
          isTelemetry: setting.isTelemetry !== undefined ? setting.isTelemetry : (setting.isCommand ? false : true),
          isCumulative: setting.isCumulative !== undefined ? setting.isCumulative : false,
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
          isTelemetry: setting.isTelemetry !== undefined ? setting.isTelemetry : (setting.isCommand ? false : true),
          isCumulative: setting.isCumulative !== undefined ? setting.isCumulative : false,
          displayOrder: setting.displayOrder,
          moduleName: setting.moduleName,
          meta: setting.meta as any,
        },
      });
    }
  }

  async getSettings(deviceId: number, includeInactive = false) {
    return prisma.deviceSetting.findMany({
      where: {
        deviceId,
        ...(includeInactive ? {} : { isActive: true }),
      },
      orderBy: { displayOrder: 'asc' },
    });
  }

  async updateSettings(deviceId: number, settings: Partial<DeviceSettingInput>[], meta?: any) {
    return prisma.$transaction(async (tx) => {
      if (meta !== undefined) {
        await tx.device.update({
          where: { id: deviceId },
          data: { sochiotMeta: meta },
        });
      }

      // Soft-delete settings omitted from the update list (preserves setting identity and snapshot links)
      const incomingIds = new Set(
        settings.filter(s => s.id !== undefined && s.id !== null).map(s => s.id!)
      );
      const incomingFieldNames = new Set(
        settings
          .map(s => s.sochiotFieldName)
          .filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
      );

      const excludeWhere: any = { deviceId };
      if (incomingIds.size > 0 && incomingFieldNames.size > 0) {
        excludeWhere.id = { notIn: Array.from(incomingIds) };
        excludeWhere.sochiotFieldName = { notIn: Array.from(incomingFieldNames) };
      } else if (incomingIds.size > 0) {
        excludeWhere.id = { notIn: Array.from(incomingIds) };
      } else if (incomingFieldNames.size > 0) {
        excludeWhere.sochiotFieldName = { notIn: Array.from(incomingFieldNames) };
      }

      await tx.deviceSetting.updateMany({
        where: excludeWhere,
        data: {
          isActive: false,
          isDisplayed: false,
          graphable: false,
        },
      });

      // Upsert each setting (ensuring isActive is true)
      for (const setting of settings) {
        const dataPayload: any = {
          isActive: true,
        };
        if (setting.fieldId !== undefined) dataPayload.sochiotFieldId = setting.fieldId || null;
        if (setting.moduleId !== undefined) dataPayload.moduleId = setting.moduleId;
        if (setting.sochiotFieldName !== undefined) dataPayload.sochiotFieldName = setting.sochiotFieldName;
        if (setting.displayName !== undefined) dataPayload.displayName = setting.displayName;
        if (setting.dataType !== undefined) dataPayload.dataType = setting.dataType;
        if (setting.unit !== undefined) dataPayload.unit = setting.unit || null;
        if (setting.enumValues !== undefined) dataPayload.enumValues = setting.enumValues || [];
        if (setting.warningHigh !== undefined) dataPayload.warningHigh = setting.warningHigh;
        if (setting.criticalHigh !== undefined) dataPayload.criticalHigh = setting.criticalHigh;
        if (setting.warningLow !== undefined) dataPayload.warningLow = setting.warningLow;
        if (setting.criticalLow !== undefined) dataPayload.criticalLow = setting.criticalLow;
        if (setting.isCommand !== undefined) dataPayload.isCommand = setting.isCommand;
        if (setting.commandAlias !== undefined) dataPayload.commandAlias = setting.commandAlias || null;
        if (setting.isReadable !== undefined) dataPayload.isReadable = setting.isReadable;
        if (setting.isDisplayed !== undefined) dataPayload.isDisplayed = setting.isDisplayed;
        if (setting.graphable !== undefined) dataPayload.graphable = setting.graphable;
        if (setting.isTelemetry !== undefined) dataPayload.isTelemetry = setting.isTelemetry;
        if (setting.isCumulative !== undefined) dataPayload.isCumulative = setting.isCumulative;
        if (setting.displayOrder !== undefined) dataPayload.displayOrder = setting.displayOrder;
        if (setting.moduleName !== undefined) dataPayload.moduleName = setting.moduleName || null;
        if (setting.meta !== undefined) dataPayload.meta = setting.meta;

        if (setting.id) {
          // Direct update by primary key ID (preserves identity and historical links)
          await tx.deviceSetting.update({
            where: { id: setting.id },
            data: dataPayload,
          });
        } else if (setting.sochiotFieldName) {
          await tx.deviceSetting.upsert({
            where: {
              deviceId_sochiotFieldName: {
                deviceId,
                sochiotFieldName: setting.sochiotFieldName,
              },
            },
            update: dataPayload,
            create: {
              deviceId,
              sochiotFieldName: setting.sochiotFieldName,
              displayName: setting.displayName || setting.sochiotFieldName,
              dataType: setting.dataType || 'STRING',
              ...dataPayload,
            },
          });
        }
      }

      return tx.deviceSetting.findMany({
        where: { deviceId, isActive: true },
        orderBy: { displayOrder: 'asc' },
      });
    });
  }

  // ============================================================
  // RULE OPERATIONS (NEW)
  // ============================================================

  async createRules(deviceId: number, rules: RuleInput[]) {
    for (const ruleData of rules) {
      await prisma.deviceRule.create({
        data: {
          deviceId,
          name: ruleData.name,
          description: ruleData.description,
          ruleType: ruleData.ruleType || 'CONDITION',
          priority: ruleData.priority || 0,
          isActive: ruleData.isActive !== undefined ? ruleData.isActive : true,
          sochiotModuleId: ruleData.sochiotModuleId || 0,
          fields: {
            create: ruleData.fields.map((field, index) => ({
              fieldName: field.fieldName,
              displayName: field.displayName,
              fieldGroup: field.fieldGroup || this.getFieldGroup(field.fieldName),
              value: field.value || null,
              dataType: field.dataType || 'TEXT_SHORT',
              supportedValues: field.supportedValues || [],
              displayOrder: field.displayOrder || index,
              isRequired: field.isRequired !== undefined ? field.isRequired : true,
              moduleFieldMappingId: field.moduleFieldMappingId || null,
              settingFieldId: field.settingFieldId || null,
              sochiotFieldName: field.sochiotFieldName || field.fieldName,
            })),
          },
        },
      });
    }
  }

  async getDeviceRules(deviceId: number) {
    return prisma.deviceRule.findMany({
      where: { deviceId, isActive: true },
      include: {
        fields: {
          orderBy: { displayOrder: 'asc' },
        },
      },
      orderBy: { priority: 'desc' },
    });
  }

  async getDeviceRule(ruleId: number, deviceId?: number) {
    const where: any = { id: ruleId };
    if (deviceId) where.deviceId = deviceId;

    return prisma.deviceRule.findFirst({
      where,
      include: {
        fields: {
          orderBy: { displayOrder: 'asc' },
        },
      },
    });
  }

  async updateRule(ruleId: number, data: {
    name?: string;
    description?: string;
    ruleType?: string;
    priority?: number;
    isActive?: boolean;
  }) {
    return prisma.deviceRule.update({
      where: { id: ruleId },
      data,
      include: {
        fields: true,
      },
    });
  }

  async updateRuleField(fieldId: number, value: string | null) {
    return prisma.deviceRuleField.update({
      where: { id: fieldId },
      data: { value },
    });
  }

  async updateRuleFieldByName(ruleId: number, fieldName: string, value: string | null) {
    return prisma.deviceRuleField.update({
      where: {
        ruleId_fieldName: {
          ruleId,
          fieldName,
        },
      },
      data: { value },
    });
  }

  async deleteRule(ruleId: number, softDelete: boolean = true) {
    if (softDelete) {
      return prisma.deviceRule.update({
        where: { id: ruleId },
        data: { isActive: false },
      });
    }
    return prisma.deviceRule.delete({
      where: { id: ruleId },
    });
  }

  async deleteRuleField(fieldId: number) {
    return prisma.deviceRuleField.delete({
      where: { id: fieldId },
    });
  }

  /**
   * Helper to get field group based on field name
   */
  private getFieldGroup(fieldName: string): string {
    if (fieldName.includes('condition')) return 'CONDITION';
    if (fieldName.includes('comparison')) return 'COMPARISON';
    if (fieldName.includes('consequence')) return 'CONSEQUENCE';
    return 'GENERAL';
  }

  // ============================================================
  // DEVICE OTHER OPERATIONS
  // ============================================================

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

  // ============================================================
  // QUERY OPERATIONS
  // ============================================================

  private buildDeviceInclude(includeParam?: string) {
    if (!includeParam) {
      // Default: lightweight relations for list view
      return {
        profile: {
          select: {
            id: true,
            name: true,
            category: true,
            functionalSystem: true,
          },
        },
        area: {
          select: {
            id: true,
            name: true,
          },
        },
        building: {
          select: {
            id: true,
            name: true,
          },
        },
        asset: {
          select: {
            id: true,
            name: true,
            assetType: true,
            serialNumber: true,
          },
        },
        energyGroup: {
          select: {
            id: true,
            name: true,
          },
        },
      };
    }

    const parts = includeParam.toLowerCase().split(',').map(s => s.trim());
    if (parts.includes('none')) {
      return undefined;
    }

    const inc: any = {};
    if (parts.includes('profile')) inc.profile = true;
    if (parts.includes('area')) inc.area = true;
    if (parts.includes('building')) inc.building = true;
    if (parts.includes('asset')) inc.asset = true;
    if (parts.includes('energygroup')) inc.energyGroup = true;
    if (parts.includes('settings')) {
      inc.settings = { orderBy: { displayOrder: 'asc' as const } };
    }
    if (parts.includes('rules')) {
      inc.rules = {
        where: { isActive: true },
        include: {
          fields: {
            orderBy: { displayOrder: 'asc' as const },
          },
        },
      };
    }

    return Object.keys(inc).length > 0 ? inc : undefined;
  }

  async findAll(
    siteId: number,
    skip: number,
    take: number,
    filters?: {
      category?: any;
      areaId?: number;
      buildingId?: number;
      assetId?: string;
      functionalSystem?: string;
      isActive?: boolean;
      search?: string;
      templateName?: string;
      include?: string;
    }
  ) {
    const where: Prisma.DeviceWhereInput = {
      siteId,
      ...(filters?.category && { category: filters.category }),
      ...(filters?.areaId && { areaId: filters.areaId }),
      ...(filters?.buildingId && { buildingId: filters.buildingId }),
      ...(filters?.assetId && { assetId: filters.assetId }),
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

    const include = this.buildDeviceInclude(filters?.include);

    const [data, total] = await Promise.all([
      prisma.device.findMany({
        where,
        skip,
        take,
        orderBy: { displayOrder: 'asc' },
        ...(include ? { include } : {}),
      }),
      prisma.device.count({ where }),
    ]);

    return { data, total };
  }

  async findAllCrossSite(
    skip: number,
    take: number,
    filters?: {
      category?: any;
      areaId?: number;
      buildingId?: number;
      assetId?: string;
      functionalSystem?: string;
      isActive?: boolean;
      search?: string;
      templateName?: string;
      siteId?: number;
      include?: string;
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
      ...(filters?.assetId && { assetId: filters.assetId }),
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

    const include = this.buildDeviceInclude(filters?.include);

    const [data, total] = await Promise.all([
      prisma.device.findMany({
        where,
        skip,
        take,
        orderBy: { displayOrder: 'asc' },
        ...(include ? { include } : {}),
      }),
      prisma.device.count({ where }),
    ]);

    return { data, total };
  }

  async getSummary(siteId: number) {
    const devices = await prisma.device.findMany({
      where: { siteId, isActive: true },
      include: { profile: true, settings: true, rules: true },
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
    const byRuleCount: Record<string, number> = {};

    for (const device of devices) {
      byCategory[device.category] = (byCategory[device.category] || 0) + 1;
      if (device.profile) {
        byFunctionalSystem[device.profile.functionalSystem] = (byFunctionalSystem[device.profile.functionalSystem] || 0) + 1;
      }

      if (device.templateName) {
        byTemplate[device.templateName] = (byTemplate[device.templateName] || 0) + 1;
      }

      // Count rules per device
      const ruleCount = device.rules?.length || 0;
      byRuleCount[`${ruleCount}_rules`] = (byRuleCount[`${ruleCount}_rules`] || 0) + 1;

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
      byRuleCount,
      totalRules: devices.reduce((sum, d) => sum + (d.rules?.length || 0), 0),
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