import { prisma } from '../../config/prisma';
import { DeviceRepository } from './device.repository';
import {
    CreateDeviceInput,
    UpdateDeviceInput,
    UpdateThresholdsInput,
    DeviceTemplateInput,
    DeviceSettingInput,
    UpdateDeviceSettingsInput,
    RuleInput,
    UpdateRuleInput
} from './device.dto';
import { NotFoundError, BadRequestError, ForbiddenError } from '../../common/errors/HttpErrors';
import { SiteService } from '../site/site.service';
import { ProfileService } from '../profile/profile.service';
import { BuildingService } from '../building/building.service';
import { AreaService } from '../area/area.service';
import { EnergyGroupService } from '../energy-group/energy-group.service';
import { ActionSource } from '../../generated/prisma/client';
import logger from '../../common/utils/logger';
import { resolveThreshold } from '../../common/utils/thresholdResolver';
import { redis, redisKey } from '../../config/redis';
import { accessScopeResolver } from '../rbac/access-scope-resolver';
import { getDeviceById, getDeviceDetails, BMSUser } from '../../common/utils/api-client';
import { DeviceEventModel } from '../../mongo/models/deviceEvent.model';
import { isCumulativeEnergyField } from '../../common/utils/energyAggregation';
import dayjs from 'dayjs';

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
        const checks: Promise<any>[] = [];
        if (data.profileId) {
            checks.push(this.validateProfile(data.profileId));
        }
        if (data.areaId) {
            checks.push(areaService.findById(siteId, data.areaId));
        }
        if (data.buildingId) {
            checks.push(buildingService.findById(siteId, data.buildingId));
        }
        if (data.energyGroupId) {
            checks.push(energyGroupService.findById(siteId, data.energyGroupId));
        }
        if (data.assetId) {
            checks.push(
                prisma.asset.findFirst({
                    where: { id: data.assetId, siteId, deletedAt: null },
                }).then((asset) => {
                    if (!asset) {
                        throw new NotFoundError(`Asset with id ${data.assetId} not found in site ${siteId}`, 'ASSET_NOT_FOUND');
                    }
                    return asset;
                })
            );
        }
        await Promise.all(checks);
    }

    private async validateUniqueSochiotDeviceId(_sochiotDeviceIds: number | number[], _excludeId?: number) {
        // ponytail: A single sochiotDeviceId can be common across multiple devices (e.g. multi-channel meters, modular sensors, shared hardware gateways)
        return;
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
     * Get field group based on field name
     */
    private getFieldGroup(fieldName: string): string {
        if (fieldName.includes('condition')) return 'CONDITION';
        if (fieldName.includes('comparison')) return 'COMPARISON';
        if (fieldName.includes('consequence')) return 'CONSEQUENCE';
        return 'GENERAL';
    }

    // ============================================================
    // RULE ENGINE METHODS (NEW)
    // ============================================================

    /**
     * Create rules for a device
     */
    async createRules(deviceId: number, rules: RuleInput[]): Promise<void> {
        for (const ruleData of rules) {
            const rule = await prisma.deviceRule.create({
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
                include: {
                    fields: true,
                },
            });

            logger.info(`Rule created: ${rule.name} for device ${deviceId}`);
        }
    }

    /**
     * Get all rules for a device
     */
    async getDeviceRules(deviceId: number) {
        const rules = await prisma.deviceRule.findMany({
            where: { deviceId, isActive: true },
            include: {
                fields: {
                    orderBy: { displayOrder: 'asc' },
                },
            },
            orderBy: { priority: 'desc' },
        });

        return rules;
    }

    /**
     * Get a single rule by ID
     */
    async getDeviceRule(deviceId: number, ruleId: number) {
        const rule = await prisma.deviceRule.findFirst({
            where: { id: ruleId, deviceId },
            include: {
                fields: {
                    orderBy: { displayOrder: 'asc' },
                },
            },
        });

        if (!rule) {
            throw new NotFoundError(`Rule ${ruleId} not found for device ${deviceId}`);
        }

        return rule;
    }

    /**
     * Update a rule (including condition type and consequence type)
     */
    async updateRule(
        deviceId: number,
        ruleId: number,
        data: UpdateRuleInput,
        userId?: string
    ) {
        // Verify rule belongs to device
        const rule = await prisma.deviceRule.findFirst({
            where: { id: ruleId, deviceId },
        });

        if (!rule) {
            throw new NotFoundError(`Rule ${ruleId} not found for device ${deviceId}`);
        }

        // Update rule metadata
        const updatedRule = await prisma.deviceRule.update({
            where: { id: ruleId },
            data: {
                name: data.name,
                description: data.description,
                ruleType: data.ruleType,
                priority: data.priority,
                isActive: data.isActive,
            },
        });

        // Update fields if provided
        if (data.fields && data.fields.length > 0) {
            for (const fieldData of data.fields) {
                if (fieldData.id) {
                    // Update existing field
                    await prisma.deviceRuleField.update({
                        where: { id: fieldData.id },
                        data: {
                            value: fieldData.value !== undefined ? fieldData.value : undefined,
                            displayName: fieldData.displayName,
                            fieldGroup: fieldData.fieldGroup,
                            dataType: fieldData.dataType,
                            supportedValues: fieldData.supportedValues,
                            displayOrder: fieldData.displayOrder,
                        },
                    });
                } else {
                    // Create new field
                    await prisma.deviceRuleField.create({
                        data: {
                            ruleId,
                            fieldName: fieldData.fieldName,
                            displayName: fieldData.displayName || fieldData.fieldName,
                            fieldGroup: fieldData.fieldGroup || this.getFieldGroup(fieldData.fieldName),
                            value: fieldData.value || null,
                            dataType: fieldData.dataType || 'TEXT_SHORT',
                            supportedValues: fieldData.supportedValues || [],
                            displayOrder: fieldData.displayOrder || 0,
                            isRequired: true,
                        },
                    });
                }
            }
        }

        // Log action
        if (userId) {
            await this.logModuleAction(
                await this.getDeviceSiteId(deviceId),
                deviceId,
                'RULE_UPDATE',
                ActionSource.USER,
                userId,
                JSON.stringify({ oldRule: rule }),
                JSON.stringify({ newRule: updatedRule }),
                true,
                null
            );
        }

        return this.getDeviceRule(deviceId, ruleId);
    }

    /**
     * Update a single rule field (condition type, consequence type, etc.)
     */
    async updateRuleField(
        deviceId: number,
        ruleId: number,
        fieldName: string,
        value: string | null,
        userId?: string
    ) {
        // Verify rule belongs to device
        const rule = await prisma.deviceRule.findFirst({
            where: { id: ruleId, deviceId },
        });

        if (!rule) {
            throw new NotFoundError(`Rule ${ruleId} not found for device ${deviceId}`);
        }

        const updatedField = await prisma.deviceRuleField.update({
            where: {
                ruleId_fieldName: {
                    ruleId,
                    fieldName,
                },
            },
            data: { value },
        });

        // Log action
        if (userId) {
            await this.logModuleAction(
                await this.getDeviceSiteId(deviceId),
                deviceId,
                'RULE_FIELD_UPDATE',
                ActionSource.USER,
                userId,
                JSON.stringify({ fieldName, oldValue: updatedField.value }),
                JSON.stringify({ fieldName, newValue: value }),
                true,
                null
            );
        }

        return updatedField;
    }

    /**
     * Delete a rule (soft delete)
     */
    async deleteRule(deviceId: number, ruleId: number, userId?: string) {
        // Verify rule belongs to device
        const rule = await prisma.deviceRule.findFirst({
            where: { id: ruleId, deviceId },
        });

        if (!rule) {
            throw new NotFoundError(`Rule ${ruleId} not found for device ${deviceId}`);
        }

        // Soft delete
        await prisma.deviceRule.update({
            where: { id: ruleId },
            data: { isActive: false },
        });

        // Log action
        if (userId) {
            await this.logModuleAction(
                await this.getDeviceSiteId(deviceId),
                deviceId,
                'RULE_DELETE',
                ActionSource.USER,
                userId,
                JSON.stringify({ ruleName: rule.name }),
                'DELETED',
                true,
                null
            );
        }

        return { success: true, message: `Rule ${ruleId} deleted` };
    }

    /**
     * Sync rules from Sochiot device data
     */
    async syncRulesFromSochiot(deviceId: number, sochiotDeviceData: any, userId?: string) {
        // Find rule modules in Sochiot data
        const ruleModules = sochiotDeviceData.modules?.filter((m: any) =>
            m.moduleTemplateVO?.moduleTypeVO?.name === 'RULE_ENGINE'
        ) || [];

        if (ruleModules.length === 0) {
            logger.info(`No rule modules found in Sochiot data for device ${deviceId}`);
            return [];
        }

        const syncedRules = [];

        for (const ruleModule of ruleModules) {
            // Extract fields from moduleFieldMappingVOS
            const fields = (ruleModule.moduleFieldMappingVOS || []).map((mapping: any) => {
                const settingField = mapping.settingFieldVO;
                return {
                    fieldName: settingField?.fieldName || mapping.fieldName,
                    displayName: settingField?.displayName || mapping.displayName,
                    fieldGroup: this.getFieldGroup(settingField?.fieldName || ''),
                    value: mapping.currentValue,
                    dataType: settingField?.dataType?.name || 'TEXT_SHORT',
                    supportedValues: settingField?.supportedValues || [],
                    moduleFieldMappingId: mapping.moduleFieldMappingId,
                    settingFieldId: settingField?.id,
                    sochiotFieldName: settingField?.fieldName,
                    displayOrder: settingField?.displayOrder || 0,
                };
            });

            // Create or update rule
            const rule = await prisma.deviceRule.upsert({
                where: {
                    deviceId_name: {
                        deviceId,
                        name: ruleModule.name,
                    },
                },
                update: {
                    description: `Rule: ${ruleModule.name}`,
                    ruleType: this.determineRuleType(ruleModule),
                    sochiotModuleId: ruleModule.id,
                    isActive: true,
                },
                create: {
                    deviceId,
                    name: ruleModule.name,
                    description: `Rule: ${ruleModule.name}`,
                    ruleType: this.determineRuleType(ruleModule),
                    sochiotModuleId: ruleModule.id,
                    isActive: true,
                },
            });

            // Sync fields (upsert each field)
            for (const fieldData of fields) {
                await prisma.deviceRuleField.upsert({
                    where: {
                        ruleId_fieldName: {
                            ruleId: rule.id,
                            fieldName: fieldData.fieldName,
                        },
                    },
                    update: {
                        value: fieldData.value,
                        displayName: fieldData.displayName,
                        fieldGroup: fieldData.fieldGroup,
                        dataType: fieldData.dataType,
                        supportedValues: fieldData.supportedValues,
                        moduleFieldMappingId: fieldData.moduleFieldMappingId,
                        settingFieldId: fieldData.settingFieldId,
                        sochiotFieldName: fieldData.sochiotFieldName,
                        displayOrder: fieldData.displayOrder,
                    },
                    create: {
                        ruleId: rule.id,
                        fieldName: fieldData.fieldName,
                        displayName: fieldData.displayName,
                        fieldGroup: fieldData.fieldGroup,
                        value: fieldData.value,
                        dataType: fieldData.dataType,
                        supportedValues: fieldData.supportedValues,
                        moduleFieldMappingId: fieldData.moduleFieldMappingId,
                        settingFieldId: fieldData.settingFieldId,
                        sochiotFieldName: fieldData.sochiotFieldName,
                        displayOrder: fieldData.displayOrder,
                        isRequired: true,
                    },
                });
            }

            syncedRules.push(rule);
        }

        // Log action
        if (userId) {
            await this.logModuleAction(
                await this.getDeviceSiteId(deviceId),
                deviceId,
                'RULES_SYNC',
                ActionSource.USER,
                userId,
                null,
                JSON.stringify({ syncedCount: syncedRules.length }),
                true,
                null
            );
        }

        logger.info(`Synced ${syncedRules.length} rules for device ${deviceId}`);
        return syncedRules;
    }

    /**
     * Helper to determine rule type from module data
     */
    private determineRuleType(module: any): string {
        const moduleName = module.name?.toLowerCase() || '';
        if (moduleName.includes('schedule')) return 'SCHEDULE';
        if (moduleName.includes('alarm')) return 'ALARM';
        if (moduleName.includes('auto')) return 'AUTOMATION';
        return 'CONDITION';
    }

    /**
     * Helper to get device siteId
     */
    private async getDeviceSiteId(deviceId: number): Promise<number> {
        const device = await prisma.device.findUnique({
            where: { id: deviceId },
            select: { siteId: true },
        });
        return device?.siteId || 0;
    }

    // ============================================================
    // UPDATED EXISTING METHODS WITH RULE SUPPORT
    // ============================================================

    /**
     * Create device from frontend template payload with rules
     * Frontend sends complete device data with settings, thresholds, and rules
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

        // Build settings from template_settings
        const settings: DeviceSettingInput[] = template.template_settings.map(setting => ({
            fieldId: setting.fieldId || null,
            moduleId: setting.moduleId,
            sochiotFieldName: setting.sochiotFieldName,
            displayName: setting.displayName,
            dataType: setting.dataType,
            unit: setting.unit || null,
            enumValues: setting.enumValues || [],
            warningHigh: setting.defaultThresholds?.warningHigh || setting.warningHigh || null,
            criticalHigh: setting.defaultThresholds?.criticalHigh || setting.criticalHigh || null,
            warningLow: setting.defaultThresholds?.warningLow || setting.warningLow || null,
            criticalLow: setting.defaultThresholds?.criticalLow || setting.criticalLow || null,
            isCommand: setting.isCommand || false,
            commandAlias: setting.commandAlias || null,
            isReadable: setting.isReadable !== undefined ? setting.isReadable : true,
            isDisplayed: setting.isDisplayed !== undefined ? setting.isDisplayed : true,
            graphable: setting.graphable !== undefined ? setting.graphable : true,
            isTelemetry: setting.isTelemetry !== undefined ? setting.isTelemetry : (setting.isCommand ? false : true),
            isCumulative: setting.isCumulative !== undefined ? setting.isCumulative : false,
            displayOrder: setting.displayOrder || 0,
            moduleName: setting.moduleName || null,
            meta: setting.meta || {},
        }));

        // Validate relations if passed
        if (template.areaId || template.buildingId || template.energyGroupId || template.assetId) {
            await this.validateRelations(siteId, {
                profileId,
                areaId: template.areaId || undefined,
                buildingId: template.buildingId || undefined,
                assetId: template.assetId || undefined,
                energyGroupId: template.energyGroupId || undefined,
            } as any);
        }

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
            assetId: template.assetId || null,
            roomNo: template.roomNo || null,
            floorNo: template.floorNo || null,
            energyGroupId: template.energyGroupId || null,
            sochiotTemplateId: template.sochiotTemplateId || null,
            templateName: template.templateName || template.name,
            displayOrder: template.displayOrder || 0,
            isActive: template.isActive !== undefined ? template.isActive : true,
            installedAt: template.installedAt || null,
        };

        // Create device with settings and rules
        const device = await this.repository.create(siteId, deviceInput, settings, template.rules);
        if (!device) throw new Error('Device creation failed');


        // STEP 3: Update sochiotMeta with module information if we have it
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
                rulesCount: template.rules?.length || 0,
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
            rulesCount: template.rules?.length || 0,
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
        await accessScopeResolver.evictAffectedUsers('device', device.id);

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
        siteId: number | undefined | null,
        deviceId: number,
        data: UpdateDeviceInput,
        userOrUserId?: BMSUser | string,
        ipAddress?: string,
        userAgent?: string
    ) {
        const userId = typeof userOrUserId === 'string' ? userOrUserId : userOrUserId?.id;
        const user = typeof userOrUserId === 'object' ? userOrUserId : undefined;

        // Fetch old device to verify existence and resolve siteId
        let oldDevice: any;
        if (siteId) {
            oldDevice = await this.findById(siteId, deviceId);
        } else {
            oldDevice = await this.repository.findById(deviceId);
            if (!oldDevice) {
                throw new NotFoundError(`Device with id ${deviceId} not found`, 'DEVICE_NOT_FOUND');
            }
        }

        const resolvedSiteId = siteId || oldDevice.siteId;

        // Multi-tenant permission check: Ensure non-superadmin user has access to device's site
        if (user && resolvedSiteId) {
            const isSuperAdmin =
                user.isRootUser ||
                user.permissions?.includes('PERM_SUPER_ADMIN') ||
                user.roles?.includes('SUPER_ADMIN') ||
                (user as any).role === 'SUPER_ADMIN';

            if (!isSuperAdmin) {
                const accessibleSites = await siteService.getAccessibleSites(null, user);
                const permittedSiteIds = new Set(accessibleSites.map((s: any) => s.id));
                if (!permittedSiteIds.has(resolvedSiteId)) {
                    throw new ForbiddenError('You do not have access to this device or its site', 'FORBIDDEN_SITE_ACCESS');
                }
            }
        }

        if (data.sochiotDeviceIds) {
            await this.validateUniqueSochiotDeviceId(data.sochiotDeviceIds, deviceId);
        }
        if (resolvedSiteId && (data.profileId || data.areaId || data.buildingId || data.energyGroupId || data.assetId)) {
            await this.validateRelations(resolvedSiteId, data);
        }

        const updatedDevice = await this.repository.update(resolvedSiteId, deviceId, data);
        if (!updatedDevice) {
            throw new NotFoundError(`Device with id ${deviceId} not found`, 'DEVICE_NOT_FOUND');
        }

        // Process settings or template_settings update if provided
        const rawSettings = data.template_settings || data.settings;
        if (rawSettings && Array.isArray(rawSettings)) {
            const settingsToUpdate: DeviceSettingInput[] = rawSettings.map(setting => ({
                id: setting.id,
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
                isTelemetry: setting.isTelemetry !== undefined ? setting.isTelemetry : (setting.isCommand ? false : true),
                isCumulative: setting.isCumulative !== undefined ? setting.isCumulative : false,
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

        if (changes.length > 0 && resolvedSiteId) {
            await this.logModuleAction(
                resolvedSiteId,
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
        const allIds = new Set<number>([
            ...((oldDevice.sochiotDeviceIds as number[]) || []),
            ...((updatedDevice?.sochiotDeviceIds as number[]) || []),
            ...((data.sochiotDeviceIds as number[]) || []),
        ]);
        for (const id of allIds) {
            await redis.del(redisKey('dev', String(id)));
        }

        logger.info(`Device updated`, { deviceId, changes: changes.join(', '), userId, siteId: resolvedSiteId });
        await accessScopeResolver.evictAffectedUsers('device', deviceId);

        return resolvedSiteId ? this.findById(resolvedSiteId, deviceId) : this.repository.findById(deviceId);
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
        const deleteIds = (device.sochiotDeviceIds as number[]) || [];
        for (const id of deleteIds) {
            await redis.del(redisKey('dev', String(id)));
        }
        await accessScopeResolver.evictAffectedUsers('device', deviceId);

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
                        // Check if this field already exists in settings - prefer stable hardware key (moduleId, eventField.id), fallback to fieldName
                        const existingSetting = device.settings?.find(
                            s => (eventField.id && s.sochiotFieldId === eventField.id && s.moduleId === module.id) ||
                                 s.sochiotFieldName === eventField.fieldName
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
                            isTelemetry: existingSetting?.isTelemetry !== undefined ? existingSetting.isTelemetry : true,
                            isCumulative: existingSetting?.isCumulative !== undefined ? existingSetting.isCumulative : isCumulativeEnergyField(eventField.fieldName, { displayName: eventField.displayName, unit: eventField.unit }),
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
                            s => (settingField.id && s.sochiotFieldId === settingField.id && s.moduleId === module.id) ||
                                 s.sochiotFieldName === settingField.fieldName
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
                            isTelemetry: existingSetting?.isTelemetry !== undefined ? existingSetting.isTelemetry : false,
                            isCumulative: existingSetting?.isCumulative !== undefined ? existingSetting.isCumulative : false,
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
        const profile = device.profileId ? await profileService.findById(device.profileId) : null;
        const settings = await this.repository.getSettings(deviceId);

        const fieldMappings = (profile?.fieldMappings || {}) as Record<string, any>;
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
                (profile?.defaultThresholds || {}) as Record<string, unknown>,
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
        const profile = device.profileId ? await profileService.findById(device.profileId) : null;
        const settings = await this.repository.getSettings(deviceId);

        const settingsMap = new Map();
        for (const setting of settings) {
            settingsMap.set(setting.sochiotFieldName, setting);
        }

        const fieldMappings = (profile?.fieldMappings || {}) as Record<string, any>;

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
            const isSuperAdmin =
                user.isRootUser ||
                user.permissions?.includes('PERM_SUPER_ADMIN') ||
                user.roles?.includes('SUPER_ADMIN') ||
                (user as any).role === 'SUPER_ADMIN';

            if (!isSuperAdmin) {
                // Fetch accessible sites for user based on role, tenant, zone, area, site, and zoneLocations
                const accessibleSites = await siteService.getAccessibleSites(null, user);
                permittedSiteIds = accessibleSites.map((s: any) => s.id);
            }
        }
        
        return this.repository.findAllCrossSite(skip, pageSize, filters, permittedSiteIds);
    }

    async findByIdCrossSite(idOrBmsId: string | number, user?: BMSUser) {
        const device = await this.repository.findByIdOrBmsId(idOrBmsId);
        if (!device) {
            throw new NotFoundError(`Device ${idOrBmsId} not found`, 'DEVICE_NOT_FOUND');
        }

        if (user && device.siteId) {
            const isSuperAdmin =
                user.isRootUser ||
                user.permissions?.includes('PERM_SUPER_ADMIN') ||
                user.roles?.includes('SUPER_ADMIN') ||
                (user as any).role === 'SUPER_ADMIN';

            if (!isSuperAdmin) {
                const accessibleSites = await siteService.getAccessibleSites(null, user);
                const permittedSiteIds = accessibleSites.map((s: any) => s.id);
                if (!permittedSiteIds.includes(device.siteId)) {
                    throw new ForbiddenError('You do not have access to this device', 'SITE_ACCESS_DENIED');
                }
            }
        }

        return device;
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

    /**
     * Get latest event telemetry for a specific device formatted with its settings.
     * Matches the device by bmsDeviceId, numeric ID, or sochiotDeviceIds,
     * extracts unique moduleIds using a Set, batch fetches the latest event for each moduleId from MongoDB,
     * parses the values with device settings, and returns a single-device response.
     */
    async getLatestDeviceEvents(deviceIdOrSochiotId: number | string, siteId?: number, user?: BMSUser) {
        // Fast-path Redis cache check at entry point (sub-millisecond return for polling)
        const cacheKey = redisKey('dev_latest_events', `${siteId || 'all'}_${deviceIdOrSochiotId}`);
        try {
            const cached = await redis.get(cacheKey);
            if (cached) {
                return JSON.parse(cached);
            }
        } catch (cacheErr) {
            logger.warn('Redis cache get error in getLatestDeviceEvents', { error: cacheErr });
        }

        const numericId = Number(deviceIdOrSochiotId);
        const isNumeric = !isNaN(numericId);

        // Find device by bmsDeviceId, numeric internal ID, or sochiotDeviceIds
        const device = await prisma.device.findFirst({
            where: {
                OR: [
                    { bmsDeviceId: String(deviceIdOrSochiotId) },
                    ...(isNumeric ? [{ id: numericId }, { sochiotDeviceIds: { has: numericId } }] : []),
                ],
                ...(siteId ? { siteId } : {}),
                isActive: true,
            },
            select: {
                id: true,
                bmsDeviceId: true,
                name: true,
                category: true,
                templateName: true,
                buildingId: true,
                assetId: true,
                siteId: true,
                sochiotMeta: true,
                site: { select: { sochiotLocationId: true } },
                building: { select: { name: true } },
                asset: { select: { id: true, name: true, assetType: true } },
                settings: {
                    where: { isDisplayed: true },
                    orderBy: { displayOrder: 'asc' },
                },
            },
        });

        if (!device) {
            throw new NotFoundError(`Device with identifier ${deviceIdOrSochiotId} not found`, 'DEVICE_NOT_FOUND');
        }

        // Multi-tenant permission check: Ensure non-superadmin user has access to device's site
        if (user && device.siteId) {
            const isSuperAdmin =
                user.isRootUser ||
                user.permissions?.includes('PERM_SUPER_ADMIN') ||
                user.roles?.includes('SUPER_ADMIN') ||
                (user as any).role === 'SUPER_ADMIN';

            if (!isSuperAdmin) {
                const accessibleSites = await siteService.getAccessibleSites(null, user);
                const permittedSiteIds = new Set(accessibleSites.map((s: any) => s.id));
                if (!permittedSiteIds.has(device.siteId)) {
                    throw new ForbiddenError('You do not have access to this device or its site', 'FORBIDDEN_SITE_ACCESS');
                }
            }
        }

        // 1. Collect settings for this device (prefer displayed settings, fall back to all settings)
        let settings = device.settings || [];
        if (settings.length === 0) {
            settings = await prisma.deviceSetting.findMany({
                where: { deviceId: device.id },
                orderBy: { displayOrder: 'asc' },
            });
        }

        // 2. Module IDs repeat in multiple settings -> extract unique moduleIds using a Set
        const moduleIdSet = new Set<number>();
        for (const setting of settings) {
            if (setting.moduleId != null) {
                moduleIdSet.add(setting.moduleId);
            }
        }

        // Also check sochiotMeta.modules in case settings were not yet configured in DB
        const meta = device.sochiotMeta as Record<string, any> | null;
        if (moduleIdSet.size === 0 && meta?.modules && Array.isArray(meta.modules)) {
            for (const mod of meta.modules) {
                if (mod?.id != null) {
                    moduleIdSet.add(Number(mod.id));
                }
            }
        }

        const moduleIds = Array.from(moduleIdSet);
        const buildingName = device.building?.name || device.asset?.name || null;
        const fallbackLocationId = device.site?.sochiotLocationId || 0;

        // 3. Batch fetch latest event for each unique moduleId from MongoDB in parallel (leveraging { module_id: 1, createdAt: -1 } index)
        const eventMap = new Map<number, Record<string, any>>();
        if (moduleIds.length > 0) {
            let projection: Record<string, 1> | undefined;
            if (settings.length > 0) {
                projection = { module_id: 1, createdAt: 1, generated_at: 1, module_type: 1 };
                for (const setting of settings) {
                    if (setting.sochiotFieldName) {
                        projection[setting.sochiotFieldName] = 1;
                    }
                }
            }

            const eventDocs = await Promise.all(
                moduleIds.map((mId) =>
                    DeviceEventModel.findOne({ module_id: mId }, projection)
                        .sort({ createdAt: -1 })
                        .lean()
                        .exec()
                )
            );

            eventDocs.forEach((doc, idx) => {
                if (doc) {
                    eventMap.set(moduleIds[idx], doc as Record<string, any>);
                }
            });
        }

        // 4. Parse settings with latest MongoDB events
        let latestOverallTimestamp = 0;
        let parsedFields: any[] = [];

        if (settings.length > 0) {
            parsedFields = settings.map((setting) => {
                const event = setting.moduleId ? eventMap.get(setting.moduleId) : null;
                const eventTime = event
                    ? (event.generated_at || (event.createdAt ? new Date(event.createdAt).getTime() : 0))
                    : 0;

                if (eventTime > latestOverallTimestamp) {
                    latestOverallTimestamp = eventTime;
                }

                const hasValue = event && event[setting.sochiotFieldName] !== undefined && event[setting.sochiotFieldName] !== null;
                const currentValue = hasValue ? event[setting.sochiotFieldName] : null;

                return {
                    id: setting.id,
                    moduleId: setting.moduleId,
                    moduleName: setting.moduleName || null,
                    fieldName: setting.sochiotFieldName,
                    displayName: setting.displayName,
                    dataType: setting.dataType,
                    unit: setting.unit ?? null,
                    currentValue,
                    time: hasValue ? eventTime : null,
                    timeFormatted: hasValue && eventTime ? dayjs(eventTime).format('DD MMM YYYY hh:mm a') : null,
                };
            });
        } else {
            // Fallback: If no settings configured in DB, parse fields directly from raw events
            for (const mId of moduleIds) {
                const event = eventMap.get(mId);
                if (!event) continue;

                const eventTime = event.generated_at || (event.createdAt ? new Date(event.createdAt).getTime() : 0);
                if (eventTime > latestOverallTimestamp) {
                    latestOverallTimestamp = eventTime;
                }

                const dynamicKeys = Object.keys(event).filter((k) => /^\d+,\d+/.test(k));
                for (const key of dynamicKeys) {
                    parsedFields.push({
                        id: null,
                        moduleId: mId,
                        moduleName: event.module_type || null,
                        fieldName: key,
                        displayName: key,
                        dataType: 'NUMBER',
                        unit: null,
                        currentValue: event[key],
                        time: eventTime || null,
                        timeFormatted: eventTime ? dayjs(eventTime).format('DD MMM YYYY hh:mm a') : null,
                    });
                }
            }
        }

        // Summary of modules
        const moduleSummaries = moduleIds.map((mId) => {
            const event = eventMap.get(mId);
            const mTime = event
                ? (event.generated_at || (event.createdAt ? new Date(event.createdAt).getTime() : 0))
                : 0;
            return {
                moduleId: mId,
                moduleType: event?.module_type || 'general',
                lastModuleEvent: mTime || null,
                lastModuleEventTimeFormatted: mTime ? dayjs(mTime).format('DD MMM YYYY hh:mm a') : null,
            };
        });

        const resultData = {
            deviceId: device.id,
            bmsDeviceId: device.bmsDeviceId || null,
            name: device.name,
            category: device.category,
            templateName: device.templateName,
            buildingId: device.buildingId || null,
            buildingName,
            assetId: device.assetId || null,
            assetName: device.asset?.name || null,
            asset: device.asset
                ? {
                    id: device.asset.id,
                    name: device.asset.name,
                    assetType: device.asset.assetType,
                }
                : null,
            locationId: fallbackLocationId || null,
            lastEventTime: latestOverallTimestamp || null,
            lastEventTimeFormatted: latestOverallTimestamp ? dayjs(latestOverallTimestamp).format('DD MMM YYYY hh:mm a') : null,
            fields: parsedFields,
            modules: moduleSummaries,
        };

        // Cache result in Redis for 30 seconds
        const CACHE_TTL = 30;
        try {
            await redis.set(cacheKey, JSON.stringify(resultData), 'EX', CACHE_TTL);
            // Also cache by internal device ID and bmsDeviceId
            if (device?.id) {
                const altKeyId = redisKey('dev_latest_events', `${siteId || 'all'}_${device.id}`);
                await redis.set(altKeyId, JSON.stringify(resultData), 'EX', CACHE_TTL);
            }
            if (device?.bmsDeviceId) {
                const altKeyBms = redisKey('dev_latest_events', `${siteId || 'all'}_${device.bmsDeviceId}`);
                await redis.set(altKeyBms, JSON.stringify(resultData), 'EX', CACHE_TTL);
            }
        } catch (cacheErr) {
            logger.warn('Redis cache set error in getLatestDeviceEvents', { error: cacheErr });
        }

        return resultData;
    }
}