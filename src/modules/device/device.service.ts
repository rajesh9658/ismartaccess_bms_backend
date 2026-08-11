import { prisma } from '../../config/prisma';
import { DeviceRepository } from './device.repository';
import {
    CreateDeviceInput,
    UpdateDeviceInput,
    UpdateThresholdsInput,
    DeviceTemplateInput,
    DeviceSettingInput,
    UpdateDeviceSettingsInput
} from './device.dto';
import { NotFoundError, ConflictError, BadRequestError } from '../../common/errors/HttpErrors';
import { SiteService } from '../site/site.service';
import { ProfileService } from '../profile/profile.service';
import { BuildingService } from '../building/building.service';
import { AreaService } from '../area/area.service';
import { EnergyGroupService } from '../energy-group/energy-group.service';
import { ActionSource } from '../../generated/prisma/client';
import logger from '../../common/utils/logger';
import { resolveThreshold } from '../../common/utils/thresholdResolver';
import { redis, redisKey } from '../../config/redis';
import { getDeviceById, getDeviceDetails, extractAccessibleLocationIds, BMSUser } from '../../common/utils/api-client';
import { DeviceEventModel } from '../../mongo/models/deviceEvent.model';

const siteService = new SiteService();
const profileService = new ProfileService();
const buildingService = new BuildingService();
const areaService = new AreaService();
const energyGroupService = new EnergyGroupService();

/**
 * Device service - business logic layer
 */
export class DeviceService {
    private repository: DeviceRepository;

    constructor() {
        this.repository = new DeviceRepository();
    }

    private async validateSite(siteId: number) {
        const site = await siteService.findById(siteId);
        if (!site) {
            throw new NotFoundError(`Site with id ${siteId} not found`, 'SITE_NOT_FOUND');
        }
        return site;
    }

    private async validateProfile(profileId: string) {
        const profile = await profileService.findById(profileId);
        if (!profile) {
            throw new NotFoundError(`Profile with id ${profileId} not found`, 'PROFILE_NOT_FOUND');
        }
        return profile;
    }

    private async validateRelations(siteId: number, data: CreateDeviceInput | UpdateDeviceInput) {
        if (data.profileId) {
            await this.validateProfile(data.profileId);
        }
        if (data.areaId) {
            await areaService.findById(siteId, data.areaId);
        }
        if (data.buildingId) {
            await buildingService.findById(siteId, data.buildingId);
        }
        if (data.energyGroupId) {
            await energyGroupService.findById(siteId, data.energyGroupId);
        }
    }

    private async validateUniqueSochiotDeviceId(sochiotDeviceIds: number | number[], excludeId?: number) {
        const ids = Array.isArray(sochiotDeviceIds) ? sochiotDeviceIds : [sochiotDeviceIds];
        for (const id of ids) {
            const existing = await this.repository.findBySochiotDeviceId(id);
            if (existing && (!excludeId || existing.id !== excludeId)) {
                throw new ConflictError(
                    `Device with sochiotDeviceId ${id} already exists`,
                    'DUPLICATE_SOCHIOT_DEVICE_ID'
                );
            }
        }
    }

    private async logModuleAction(
        siteId: number,
        deviceId: number,
        action: string,
        source: ActionSource,
        performedByUserId: string | undefined,
        previousValue: string | null,
        newValue: string,
        succeeded: boolean,
        failureReason: string | null = null,
        ipAddress?: string,
        userAgent?: string,
        metadata?: any
    ) {
        try {
            await prisma.moduleActionLog.create({
                data: {
                    siteId,
                    deviceId,
                    action,
                    source,
                    performedByUserId,
                    previousValue,
                    newValue,
                    ipAddress,
                    userAgent,
                    metadata: metadata || undefined,
                    succeededAt: succeeded ? new Date() : undefined,
                    failedAt: !succeeded ? new Date() : undefined,
                    failureReason,
                },
            });
        } catch (logError) {
            logger.error(`Failed to log module action`, { deviceId, action, error: logError });
        }
    }

    /**
     * Get or create device profile based on template name and category
     */
    private async getOrCreateProfile(templateName: string, category?: any) {
        const deviceCategory = category || 'OTHER';

        try {
            // Try to find existing profile by category
            const existingProfiles = await prisma.deviceProfile.findMany({
                where: { category: deviceCategory, isActive: true },
                take: 1,
            });

            if (existingProfiles.length > 0) {
                return existingProfiles[0];
            }
        } catch (error) {
            logger.warn('Error finding existing profile', { error });
        }

        // Create a new profile for this type
        const newProfile = await prisma.deviceProfile.create({
            data: {
                name: `${templateName} Profile`,
                category: deviceCategory,
                functionalSystem: 'GENERIC',
                description: `Auto-generated profile for ${templateName}`,
                fieldMappings: {},
                defaultThresholds: {},
                isActive: true,
            },
        });

        logger.info(`Created new device profile`, { profileId: newProfile.id, category: deviceCategory });
        return newProfile;
    }

    /**
     * Create device from frontend template payload
     * Frontend sends complete device data with settings and thresholds
     * No automatic field import - use exactly what frontend provides
     */
    async createFromTemplate(
        siteId: number,
        template: DeviceTemplateInput,
        userId: string,
        ipAddress?: string,
        userAgent?: string
    ) {
        // Validate site exists
        await this.validateSite(siteId);

        // Validate deviceIds exists
        if (!template.sochiotDeviceIds || template.sochiotDeviceIds.length === 0) {
            throw new BadRequestError('sochiotDeviceIds is required', 'MISSING_DEVICE_ID');
        }

        // Check if device already exists
        await this.validateUniqueSochiotDeviceId(template.sochiotDeviceIds);

        // STEP 1: Fetch device details from config engine to get module information
        const modules: any[] = [];
        let firstDeviceDetails: any = null;
        let sochiotMeta = null;

        try {
            for (const id of template.sochiotDeviceIds) {
                const details = await getDeviceDetails(id);
                if (!firstDeviceDetails) firstDeviceDetails = details;
                if (details.modules) {
                    modules.push(...details.modules);
                }
            }

            if (firstDeviceDetails) {
                sochiotMeta = {
                    deviceId: firstDeviceDetails.id,
                    deviceName: firstDeviceDetails.name,
                    locationId: firstDeviceDetails.locationId,
                    locationName: firstDeviceDetails.locationName,
                    mode: firstDeviceDetails.mode?.name,
                    modules: modules.map((module: any) => ({
                        id: module.id,
                        name: module.name,
                        moduleNumber: module.moduleNumber,
                    })),
                };

                logger.info(`Fetched device details from config engine`, {
                    sochiotDeviceIds: template.sochiotDeviceIds,
                    deviceName: firstDeviceDetails.name,
                    modulesCount: modules.length,
                });
            }
        } catch (error) {
            logger.warn(`Failed to fetch device details from config engine, continuing without module info`, {
                sochiotDeviceIds: template.sochiotDeviceIds,
                error: error instanceof Error ? error.message : String(error),
            });
            // Continue without module info - don't block device creation
        }

        // Find or create device profile or validate the provided one
        let profileId: string;
        if (template.profileId) {
            const profile = await this.validateProfile(template.profileId);
            profileId = profile.id;
        } else {
            const profile = await this.getOrCreateProfile(template.name, template.category);
            profileId = profile.id;
        }

        // Build settings from template_settings - use EXACTLY what frontend sends
        const settings: DeviceSettingInput[] = template.template_settings.map(setting => ({
            fieldId: setting.fieldId || null,
            moduleId: setting.moduleId,
            sochiotFieldName: setting.sochiotFieldName,
            displayName: setting.displayName,
            dataType: setting.dataType,
            unit: setting.unit || null,
            enumValues: setting.enumValues || [],
            // Use thresholds from frontend if provided
            warningHigh: setting.defaultThresholds?.warningHigh || setting.warningHigh || null,
            criticalHigh: setting.defaultThresholds?.criticalHigh || setting.criticalHigh || null,
            warningLow: setting.defaultThresholds?.warningLow || setting.warningLow || null,
            criticalLow: setting.defaultThresholds?.criticalLow || setting.criticalLow || null,
            isCommand: setting.isCommand || false,
            commandAlias: setting.commandAlias || null,
            isReadable: setting.isReadable !== undefined ? setting.isReadable : true,
            isDisplayed: setting.isDisplayed !== undefined ? setting.isDisplayed : true,
            graphable: setting.graphable !== undefined ? setting.graphable : true,
            displayOrder: setting.displayOrder || 0,
            moduleName: setting.moduleName || null,
            meta: setting.meta || {},
        }));

        // Build device create input
        const deviceInput: CreateDeviceInput = {
            sochiotDeviceIds: template.sochiotDeviceIds,
            name: template.name,
            description: template.description || null,
            serialNumber: template.serialNumber || null,
            category: template.category,
            profileId: profileId,
            areaId: template.areaId || null,
            buildingId: template.buildingId || null,
            roomNo: template.roomNo || null,
            floorNo: template.floorNo || null,
            energyGroupId: template.energyGroupId || null,
            sochiotTemplateId: template.sochiotTemplateId || null,
            templateName: template.templateName || template.name,
            displayOrder: template.displayOrder || 0,
            isActive: template.isActive !== undefined ? template.isActive : true,
            installedAt: template.installedAt || null,
        };

        // Create device with settings
        const device = await this.repository.create(siteId, deviceInput, settings);
        if (!device) throw new Error('Device creation failed');

        // STEP 2: Update sochiotMeta with module information if we have it
        if (sochiotMeta) {
            await this.repository.updateSochiotMeta(
                device.id,
                sochiotMeta,
                template.sochiotTemplateId ?? undefined,
                template.templateName || template.name
            );
            logger.info(`Updated device sochiotMeta with module info`, {
                deviceId: device.id,
                modulesCount: sochiotMeta.modules.length,
            });
        }

        // Log action
        await this.logModuleAction(
            siteId,
            device.id,
            'DEVICE_CREATE_FROM_TEMPLATE',
            ActionSource.USER,
            userId,
            null,
            JSON.stringify({
                templateName: template.name,
                sochiotDeviceIds: template.sochiotDeviceIds,
                settingsCount: settings.length,
                hasModuleInfo: !!sochiotMeta,
            }),
            true,
            null,
            ipAddress,
            userAgent,
            { template: template }
        );

        logger.info(`Device created from template`, {
            deviceId: device.id,
            deviceName: device.name,
            templateName: template.name,
            sochiotDeviceIds: template.sochiotDeviceIds,
            userId,
        });

        return device;
    }

    /**
     * Get all template names used in this site
     */
    async getTemplates(siteId: number) {
        await this.validateSite(siteId);

        const devices = await prisma.device.findMany({
            where: {
                siteId,
                isActive: true,
                templateName: { not: null },
            },
            select: {
                id: true,
                name: true,
                templateName: true,
                sochiotTemplateId: true,
                createdAt: true,
                category: true,
            },
            distinct: ['templateName'],
            orderBy: { createdAt: 'desc' },
        });

        return devices.filter(d => d.templateName);
    }

    /**
     * Get devices by template name
     */
    async getDevicesByTemplate(siteId: number, templateName: string) {
        await this.validateSite(siteId);

        const devices = await prisma.device.findMany({
            where: {
                siteId,
                isActive: true,
                templateName,
            },
            include: {
                settings: {
                    orderBy: { displayOrder: 'asc' },
                },
                area: true,
                building: true,
            },
        });

        if (devices.length === 0) {
            throw new NotFoundError(`No devices found with template name: ${templateName}`, 'TEMPLATE_NOT_FOUND');
        }

        return devices;
    }

    /**
     * Get device settings
     */
    async getSettings(siteId: number, deviceId: number) {
        await this.findById(siteId, deviceId);
        return this.repository.getSettings(deviceId);
    }

    /**
     * Update device settings
     */
    async updateSettings(
        siteId: number,
        deviceId: number,
        data: UpdateDeviceSettingsInput,
        userId?: string,
        ipAddress?: string,
        userAgent?: string
    ) {
        const device = await this.findById(siteId, deviceId);

        const updatedSettings = await this.repository.updateSettings(deviceId, data.settings, data.meta);

        // Log action
        await this.logModuleAction(
            siteId,
            deviceId,
            'DEVICE_SETTINGS_UPDATE',
            ActionSource.USER,
            userId,
            JSON.stringify({ oldSettingsCount: device.settings?.length || 0 }),
            JSON.stringify({ newSettingsCount: data.settings.length }),
            true,
            null,
            ipAddress,
            userAgent,
            { settings: data.settings }
        );

        // Invalidate cache
        const ids = (device.sochiotDeviceIds as number[]) || [];
        for (const id of ids) {
            await redis.del(redisKey('dev', String(id)));
        }

        logger.info(`Device settings updated`, { deviceId, settingsCount: data.settings.length });

        return updatedSettings;
    }

    async create(siteId: number, data: CreateDeviceInput, userId?: string, ipAddress?: string, userAgent?: string) {
        await this.validateSite(siteId);
        await this.validateRelations(siteId, data);
        await this.validateUniqueSochiotDeviceId(data.sochiotDeviceIds);

        const device = await this.repository.create(siteId, data);
        if (!device) throw new Error('Device creation failed');

        // Log action
        await this.logModuleAction(
            siteId,
            device.id,
            'DEVICE_CREATE',
            ActionSource.USER,
            userId,
            null,
            JSON.stringify({ name: device.name, category: device.category }),
            true,
            null,
            ipAddress,
            userAgent
        );

        logger.info(`Device created`, { deviceId: device.id, deviceName: device.name, userId });

        return device;
    }

    async findAll(siteId: number, page: number, pageSize: number, filters?: any) {
        await this.validateSite(siteId);
        const skip = (page - 1) * pageSize;
        return this.repository.findAll(siteId, skip, pageSize, filters);
    }

    async findById(siteId: number, deviceId: number) {
        await this.validateSite(siteId);
        const device = await this.repository.findById(deviceId, siteId);
        if (!device) {
            throw new NotFoundError(`Device with id ${deviceId} not found in site ${siteId}`, 'DEVICE_NOT_FOUND');
        }
        return device;
    }

    async update(
        siteId: number,
        deviceId: number,
        data: UpdateDeviceInput,
        userId?: string,
        ipAddress?: string,
        userAgent?: string
    ) {
        const oldDevice = await this.findById(siteId, deviceId);

        if (data.sochiotDeviceIds) {
            await this.validateUniqueSochiotDeviceId(data.sochiotDeviceIds, deviceId);
        }
        if (data.profileId || data.areaId || data.buildingId || data.energyGroupId) {
            await this.validateRelations(siteId, data);
        }

        const updatedDevice = await this.repository.update(siteId, deviceId, data);
        if (!updatedDevice) {
            throw new NotFoundError(`Device with id ${deviceId} not found`, 'DEVICE_NOT_FOUND');
        }

        // Process settings or template_settings update if provided
        const rawSettings = data.template_settings || data.settings;
        if (rawSettings && Array.isArray(rawSettings)) {
            const settingsToUpdate: DeviceSettingInput[] = rawSettings.map(setting => ({
                fieldId: setting.fieldId || null,
                moduleId: setting.moduleId,
                sochiotFieldName: setting.sochiotFieldName,
                displayName: setting.displayName,
                dataType: setting.dataType,
                unit: setting.unit || null,
                enumValues: setting.enumValues || [],
                warningHigh: setting.defaultThresholds?.warningHigh ?? setting.warningHigh ?? null,
                criticalHigh: setting.defaultThresholds?.criticalHigh ?? setting.criticalHigh ?? null,
                warningLow: setting.defaultThresholds?.warningLow ?? setting.warningLow ?? null,
                criticalLow: setting.defaultThresholds?.criticalLow ?? setting.criticalLow ?? null,
                isCommand: setting.isCommand || false,
                commandAlias: setting.commandAlias || null,
                isReadable: setting.isReadable !== undefined ? setting.isReadable : true,
                isDisplayed: setting.isDisplayed !== undefined ? setting.isDisplayed : true,
                graphable: setting.graphable !== undefined ? setting.graphable : true,
                displayOrder: setting.displayOrder || 0,
                moduleName: setting.moduleName || null,
                meta: setting.meta || {},
            }));

            await this.repository.updateSettings(deviceId, settingsToUpdate);
        }

        // Log changes
        const changes: string[] = [];
        if (data.name && data.name !== oldDevice.name) changes.push(`name: ${oldDevice.name} -> ${data.name}`);
        if (data.category && data.category !== oldDevice.category) changes.push(`category: ${oldDevice.category} -> ${data.category}`);
        if (data.isActive !== undefined && data.isActive !== oldDevice.isActive) {
            changes.push(`isActive: ${oldDevice.isActive} -> ${data.isActive}`);
        }

        if (changes.length > 0) {
            await this.logModuleAction(
                siteId,
                deviceId,
                'DEVICE_UPDATE',
                ActionSource.USER,
                userId,
                JSON.stringify({ old: oldDevice, changes }),
                JSON.stringify({ new: updatedDevice }),
                true,
                null,
                ipAddress,
                userAgent
            );
        }

        // Invalidate cache
        // Invalidate cache
        const oldIds = (oldDevice.sochiotDeviceIds as number[]) || [];
        for (const id of oldIds) {
            await redis.del(redisKey('dev', String(id)));
        }

        logger.info(`Device updated`, { deviceId, changes: changes.join(', '), userId });

        return this.findById(siteId, deviceId);
    }

    async delete(siteId: number, deviceId: number, userId?: string, ipAddress?: string, userAgent?: string) {
        const device = await this.findById(siteId, deviceId);
        const result = await this.repository.softDelete(deviceId, siteId);

        // Log action
        await this.logModuleAction(
            siteId,
            deviceId,
            'DEVICE_DELETE',
            ActionSource.USER,
            userId,
            JSON.stringify({ name: device.name, category: device.category }),
            'DELETED',
            true,
            null,
            ipAddress,
            userAgent
        );

        // Invalidate cache
        // Invalidate cache
        const deleteIds = (device.sochiotDeviceIds as number[]) || [];
        for (const id of deleteIds) {
            await redis.del(redisKey('dev', String(id)));
        }

        logger.info(`Device soft deleted`, { deviceId, deviceName: device.name, userId });

        return result;
    }

    async getSummary(siteId: number) {
        await this.validateSite(siteId);
        return this.repository.getSummary(siteId);
    }

    /**
     * Sync device with config engine and store modules in sochiotMeta
     * Also creates/updates device settings from event fields
     */
    async syncWithConfigEngine(siteId: number, deviceId: number, userId?: string): Promise<any> {
        const device = await this.findById(siteId, deviceId);

        try {
            const ids = (device.sochiotDeviceIds as number[]) || [];
            if (ids.length === 0) {
                throw new Error('No sochiotDeviceIds associated with this device');
            }

            const modulesData: any[] = [];
            const settingsToUpsert: DeviceSettingInput[] = [];
            let mainConfigData: any = null;

            for (const id of ids) {
                // Call config engine via API Gateway with hardware API key
                const configData = await getDeviceById(id);
                if (!mainConfigData) mainConfigData = configData;

                // Extract modules data for sochiotMeta
                const devModulesData = (configData.modules || []).map((module: any) => ({
                    id: module.id,
                    name: module.name,
                    moduleNumber: module.moduleNumber,
                    sochiotDeviceId: id,
                }));
                modulesData.push(...devModulesData);

                // Create/Update device settings from modules' event fields
                for (const module of (configData.modules || [])) {
                    // Process eventFieldVOs (telemetry fields)
                    for (const eventField of (module.eventFieldVOS || [])) {
                        // Check if this field already exists in settings
                        const existingSetting = device.settings?.find(
                            s => s.sochiotFieldName === eventField.fieldName
                        );

                        settingsToUpsert.push({
                            id: existingSetting?.id,
                            fieldId: eventField.id,
                            moduleId: module.id,
                            sochiotFieldName: eventField.fieldName,
                            displayName: eventField.displayName,
                            dataType: this.mapDataType(eventField.dataType?.name),
                            unit: eventField.unit || null,
                            enumValues: eventField.supportedValues || [],
                            warningHigh: existingSetting?.warningHigh || null,
                            criticalHigh: existingSetting?.criticalHigh || null,
                            warningLow: existingSetting?.warningLow || null,
                            criticalLow: existingSetting?.criticalLow || null,
                            isCommand: false,
                            commandAlias: null,
                            isReadable: true,
                            isDisplayed: true,
                            graphable: true,
                            displayOrder: existingSetting?.displayOrder || 0,
                            moduleName: module.name,
                            meta: {
                                multiplier: eventField.multiplier,
                                required: eventField.required,
                                moduleTemplateId: eventField.moduleTemplateId,
                            },
                        });
                    }

                    // Process settingFieldVOList (configurable/setting fields)
                    for (const settingField of (module.settingFieldVOList || [])) {
                        const existingSetting = device.settings?.find(
                            s => s.sochiotFieldName === settingField.fieldName
                        );

                        settingsToUpsert.push({
                            id: existingSetting?.id,
                            fieldId: settingField.id,
                            moduleId: module.id,
                            sochiotFieldName: settingField.fieldName,
                            displayName: settingField.displayName,
                            dataType: this.mapDataType(settingField.dataType?.name),
                            unit: settingField.unit || null,
                            enumValues: settingField.supportedValues || [],
                            warningHigh: existingSetting?.warningHigh || null,
                            criticalHigh: existingSetting?.criticalHigh || null,
                            warningLow: existingSetting?.warningLow || null,
                            criticalLow: existingSetting?.criticalLow || null,
                            isCommand: settingField.command || false,
                            commandAlias: settingField.commandAlias,
                            isReadable: true,
                            isDisplayed: true,
                            graphable: true,
                            displayOrder: existingSetting?.displayOrder || 0,
                            moduleName: module.name,
                            meta: {
                                multiplier: settingField.multiplier,
                                command: settingField.command,
                                defaultValue: settingField.defaultValue,
                            },
                        });
                    }
                }
            }

            if (!mainConfigData) {
                throw new Error('Failed to fetch details for any associated device ID');
            }

            // Build sochiotMeta with device info and modules
            const sochiotMeta = {
                deviceId: mainConfigData.id,
                deviceName: mainConfigData.name,
                locationId: mainConfigData.locationId,
                locationName: mainConfigData.locationName,
                deviceTemplateVO: mainConfigData.deviceTemplateVO ? {
                    id: mainConfigData.deviceTemplateVO.id,
                    name: mainConfigData.deviceTemplateVO.name,
                } : null,
                modules: modulesData,
                lastSyncedAt: new Date().toISOString(),
            };

            // Update device with meta data
            await this.repository.updateSochiotMeta(
                device.id,
                sochiotMeta,
                mainConfigData.deviceTemplateVO?.id,
                mainConfigData.deviceTemplateVO?.name
            );

            // Update all settings in batch
            if (settingsToUpsert.length > 0) {
                await this.repository.updateSettings(device.id, settingsToUpsert);
            }

            // Log action
            await this.logModuleAction(
                siteId,
                deviceId,
                'DEVICE_SYNC',
                ActionSource.USER,
                userId,
                JSON.stringify({ oldMeta: device.sochiotMeta }),
                JSON.stringify({ newMeta: sochiotMeta }),
                true,
                null
            );

            // Invalidate cache
            const syncIds = (device.sochiotDeviceIds as number[]) || [];
            for (const id of syncIds) {
                await redis.del(redisKey('dev', String(id)));
            }

            logger.info(`Device ${deviceId} synced with config engine`, {
                modulesCount: modulesData.length,
                settingsCount: settingsToUpsert.length,
            });

            return this.findById(siteId, deviceId);
        } catch (error) {
            logger.error(`Config engine sync failed for device ${deviceId}`, error);

            await this.logModuleAction(
                siteId,
                deviceId,
                'DEVICE_SYNC_FAILED',
                ActionSource.USER,
                userId,
                JSON.stringify({ sochiotDeviceIds: device.sochiotDeviceIds }),
                error instanceof Error ? error.message : 'Unknown error',
                false,
                error instanceof Error ? error.message : 'Unknown error'
            );

            throw new BadRequestError(
                'Failed to sync with config engine',
                'CONFIG_ENGINE_SYNC_FAILED'
            );
        }
    }

    /**
     * Map data type from config engine to FieldDataType enum
     */
    private mapDataType(dataTypeName: string): any {
        const typeMap: Record<string, any> = {
            'INTEGER': 'INTEGER',
            'FLOAT': 'FLOAT',
            'DOUBLE': 'FLOAT',
            'STRING': 'STRING',
            'BOOLEAN': 'BOOLEAN',
            'ENUM': 'ENUM',
        };
        return typeMap[dataTypeName] || 'STRING';
    }

    async getLiveFields(siteId: number, deviceId: number) {
        const device = await this.findById(siteId, deviceId);
        const profile = await profileService.findById(device.profileId);
        const settings = await this.repository.getSettings(deviceId);

        const fieldMappings = profile.fieldMappings as Record<string, any>;
        const liveFields = (device.liveFields as Record<string, any>) || {};

        // Create a map of settings by sochiotFieldName for quick lookup
        const settingsMap = new Map();
        for (const setting of settings) {
            settingsMap.set(setting.sochiotFieldName, setting);
        }

        const now = new Date();
        const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);
        const isOnline = device.lastSeenAt ? device.lastSeenAt > fiveMinutesAgo : false;

        const fields = Object.entries(fieldMappings).map(([fieldKey, mapping]: [string, any]) => {
            const liveField = liveFields[fieldKey] || {};
            const deviceSetting = settingsMap.get(fieldKey);

            const thresholds = resolveThreshold(
                device.thresholdConfig as Record<string, unknown> | null,
                profile.defaultThresholds as Record<string, unknown>,
                fieldKey
            );

            return {
                fieldKey,
                displayName: deviceSetting?.displayName || mapping.displayName,
                unit: deviceSetting?.unit || mapping.unit,
                dataType: deviceSetting?.dataType || mapping.dataType,
                graphable: deviceSetting?.graphable ?? mapping.graphable,
                isCommand: deviceSetting?.isCommand ?? mapping.isCommand,
                numericValue: liveField.numericValue ?? null,
                rawValue: liveField.rawValue ?? null,
                stringValue: liveField.stringValue ?? null,
                alarmState: liveField.alarmState || 'NORMAL',
                receivedAt: liveField.receivedAt || null,
                thresholds: {
                    warningHigh: deviceSetting?.warningHigh ?? thresholds.warningHigh,
                    criticalHigh: deviceSetting?.criticalHigh ?? thresholds.criticalHigh,
                    warningLow: deviceSetting?.warningLow ?? thresholds.warningLow,
                    criticalLow: deviceSetting?.criticalLow ?? thresholds.criticalLow,
                },
            };
        });

        return {
            deviceId: device.id,
            name: device.name,
            category: device.category,
            templateName: device.templateName,
            isOnline,
            lastSeenAt: device.lastSeenAt,
            socketRooms: [
                device.areaId ? `area:${device.areaId}` : null,
                `device:${device.id}`,
            ].filter(Boolean),
            fields,
            settings: settings.map(s => ({
                id: s.id,
                sochiotFieldName: s.sochiotFieldName,
                displayName: s.displayName,
                dataType: s.dataType,
                unit: s.unit,
                isCommand: s.isCommand,
                graphable: s.graphable,
                warningHigh: s.warningHigh,
                criticalHigh: s.criticalHigh,
                warningLow: s.warningLow,
                criticalLow: s.criticalLow,
            })),
        };
    }

    async updateThresholds(
        siteId: number,
        deviceId: number,
        data: UpdateThresholdsInput,
        userId?: string,
        ipAddress?: string,
        userAgent?: string
    ) {
        const device = await this.findById(siteId, deviceId);
        const profile = await profileService.findById(device.profileId);
        const settings = await this.repository.getSettings(deviceId);

        const settingsMap = new Map();
        for (const setting of settings) {
            settingsMap.set(setting.sochiotFieldName, setting);
        }

        const fieldMappings = profile.fieldMappings as Record<string, any>;

        // Validate all field keys exist
        for (const fieldKey of Object.keys(data.thresholds)) {
            const fieldExists = fieldMappings[fieldKey] || settingsMap.has(fieldKey);
            if (!fieldExists) {
                throw new BadRequestError(
                    `Field key "${fieldKey}" not found in profile field mappings or device settings`,
                    'INVALID_FIELD_KEY'
                );
            }
        }

        const currentConfig = (device.thresholdConfig as Record<string, any>) || {};
        const newConfig = { ...currentConfig };
        const changes: string[] = [];

        for (const [fieldKey, thresholds] of Object.entries(data.thresholds)) {
            const thresholdMap = thresholds as Record<string, number | null | undefined>;
            const oldThresholds = newConfig[fieldKey] || {};

            newConfig[fieldKey] = {
                ...(newConfig[fieldKey] || {}),
                ...thresholdMap,
            };

            // Track changes
            for (const [key, value] of Object.entries(thresholdMap)) {
                if (value !== undefined && oldThresholds[key] !== value) {
                    changes.push(`${fieldKey}.${key}: ${oldThresholds[key]} -> ${value}`);
                }
            }

            // Remove null values (explicitly delete threshold)
            for (const [key, value] of Object.entries(thresholdMap)) {
                if (value === null) {
                    delete newConfig[fieldKey][key];
                }
            }
            // If field has no thresholds left, delete it
            if (Object.keys(newConfig[fieldKey]).length === 0) {
                delete newConfig[fieldKey];
            }
        }

        await this.repository.updateThresholdConfig(device.id, newConfig);

        // Log action
        if (changes.length > 0) {
            await this.logModuleAction(
                siteId,
                deviceId,
                'THRESHOLD_UPDATE',
                ActionSource.USER,
                userId,
                JSON.stringify({ oldConfig: currentConfig }),
                JSON.stringify({ newConfig }),
                true,
                null,
                ipAddress,
                userAgent,
                { changes }
            );
        }

        // Invalidate cache
        const thresholdIds = (device.sochiotDeviceIds as number[]) || [];
        for (const id of thresholdIds) {
            await redis.del(redisKey('dev', String(id)));
        }

        logger.info(`Device thresholds updated`, { deviceId, changes: changes.length });

        return this.getLiveFields(siteId, deviceId);
    }

    async getAuditLogs(
        siteId: number,
        deviceId: number,
        from?: Date,
        to?: Date,
        source?: string,
        page: number = 1,
        pageSize: number = 20
    ) {
        await this.findById(siteId, deviceId);
        const skip = (page - 1) * pageSize;
        return this.repository.getAuditLogs(deviceId, from, to, source, skip, pageSize);
    }

    async getCachedDevice(sochiotDeviceId: number) {
        const cacheKey = redisKey('dev', String(sochiotDeviceId));
        const cached = await redis.get(cacheKey);

        if (cached) {
            return JSON.parse(cached);
        }

        const device = await this.repository.findBySochiotDeviceId(sochiotDeviceId);
        if (device) {
            await redis.set(cacheKey, JSON.stringify(device), 'EX', 60);
        }
        return device;
    }

    async findAllCrossSite(page: number, pageSize: number, filters?: any, user?: BMSUser) {
        const skip = (page - 1) * pageSize;
        
        let permittedSiteIds: number[] | undefined = undefined;
        
        if (user) {
            const isSuperAdmin = user.permissions.includes('PERM_SUPER_ADMIN') || user.isRootUser;
            if (!isSuperAdmin) {
                // Get permitted Sochiot location IDs
                const locationIds = extractAccessibleLocationIds(user);
                
                // Query database Site table to map Sochiot location IDs to database Site IDs
                const sites = await prisma.site.findMany({
                    where: {
                        sochiotLocationId: { in: locationIds }
                    },
                    select: { id: true }
                });
                
                permittedSiteIds = sites.map(s => s.id);
            }
        }
        
        return this.repository.findAllCrossSite(skip, pageSize, filters, permittedSiteIds);
    }

    /**
     * Get recent events for all devices in a site.
     * 1. Collect all moduleIds from device settings (DeviceSetting.moduleId)
     * 2. Collect all moduleIds from device sochiotMeta (sochiotMeta.modules[].id)
     * 3. Deduplicate the combined list
     * 4. Query MongoDB deviceEvents for recent events matching those moduleIds
     */
    async getRecentEvents(siteId: number) {
        await this.validateSite(siteId);

        // Step 1: Get all devices for this site with their settings and sochiotMeta
        const devices = await prisma.device.findMany({
            where: { siteId, isActive: true },
            select: {
                id: true,
                name: true,
                sochiotDeviceIds: true,
                sochiotMeta: true,
                settings: {
                    select: { moduleId: true },
                },
            },
        });

        // Step 2: Collect moduleIds from device settings
        const moduleIdSet = new Set<number>();

        for (const device of devices) {
            // From device settings
            for (const setting of device.settings) {
                if (setting.moduleId != null) {
                    moduleIdSet.add(setting.moduleId);
                }
            }

            // From sochiotMeta.modules[].id
            const meta = device.sochiotMeta as Record<string, any> | null;
            if (meta?.modules && Array.isArray(meta.modules)) {
                for (const mod of meta.modules) {
                    if (mod?.id != null) {
                        moduleIdSet.add(Number(mod.id));
                    }
                }
            }
        }

        const allModuleIds = Array.from(moduleIdSet);

        if (allModuleIds.length === 0) {
            logger.info(`No moduleIds found for site ${siteId}`);
            return { data: [], total: 0 };
        }

        logger.info(`Fetching recent events for site ${siteId}`, {
            moduleIdCount: allModuleIds.length,
            deviceCount: devices.length,
        });

        // Step 3: Query MongoDB for recent events matching these moduleIds

        const [data, total] = await Promise.all([
            DeviceEventModel.find({ module_id: { $in: allModuleIds } })
                .sort({ createdAt: -1 })
                .limit(100)
                .lean()
                .exec(),
            DeviceEventModel.countDocuments({ module_id: { $in: allModuleIds } }),
        ]);

        return { data, total };
    }
}