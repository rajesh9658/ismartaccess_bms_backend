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
import { redisKey, safeRedisDel, safeRedisGet, safeRedisSet } from '../../config/redis';
import { accessScopeResolver } from '../rbac/access-scope-resolver';
import { getDeviceById, getDeviceDetails, BMSUser, isSuperAdminUser } from '../../common/utils/api-client';
import { DeviceEventModel } from '../../mongo/models/deviceEvent.model';
import { telemetryClockStages } from '../../mongo/telemetry-clock';
import type { ClockedDeviceEvent } from '../../mongo/telemetry-clock';
import { isTelemetrySourceId } from '../../mongo/telemetry-source';
import { isCumulativeEnergyField } from '../../common/utils/energyAggregation';
import { mapWithConcurrency } from '../../common/utils/concurrency';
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
    private inFlightLatest = new Map<string, Promise<any>>();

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
                this.repository.findAssetByIdAndSite(data.assetId, siteId).then((asset) => {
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
            await this.repository.createActionLog({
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
            const existing = await this.repository.findFirstProfileByCategory(deviceCategory);
            if (existing) {
                return existing;
            }
        } catch (error) {
            logger.warn('Error finding existing profile', { error });
        }

        // Create a new profile for this type
        const newProfile = await this.repository.createProfile({
            name: `${templateName} Profile`,
            category: deviceCategory,
            functionalSystem: 'GENERIC',
            description: `Auto-generated profile for ${templateName}`,
            fieldMappings: {},
            defaultThresholds: {},
            isActive: true,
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
        await this.repository.createRules(deviceId, rules);
        for (const ruleData of rules) {
            logger.info(`Rule created: ${ruleData.name} for device ${deviceId}`);
        }
    }

    /**
     * Get all rules for a device
     */
    async getDeviceRules(deviceId: number) {
        return this.repository.getDeviceRules(deviceId);
    }

    /**
     * Get a single rule by ID
     */
    async getDeviceRule(deviceId: number, ruleId: number) {
        const rule = await this.repository.getDeviceRule(ruleId, deviceId);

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
        const rule = await this.repository.getDeviceRule(ruleId, deviceId);

        if (!rule) {
            throw new NotFoundError(`Rule ${ruleId} not found for device ${deviceId}`);
        }

        const updatedRule = await this.repository.updateRuleWithFields(ruleId, data);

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
        const rule = await this.repository.getDeviceRule(ruleId, deviceId);

        if (!rule) {
            throw new NotFoundError(`Rule ${ruleId} not found for device ${deviceId}`);
        }

        const updatedField = await this.repository.updateRuleFieldByName(ruleId, fieldName, value);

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
        const rule = await this.repository.getDeviceRule(ruleId, deviceId);

        if (!rule) {
            throw new NotFoundError(`Rule ${ruleId} not found for device ${deviceId}`);
        }

        // Soft delete
        await this.repository.deleteRule(ruleId, true);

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

            const rule = await this.repository.syncRuleWithFields(
                deviceId,
                {
                    name: ruleModule.name,
                    description: `Rule: ${ruleModule.name}`,
                    ruleType: this.determineRuleType(ruleModule),
                    sochiotModuleId: ruleModule.id,
                },
                fields
            );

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
        const siteId = await this.repository.findSiteId(deviceId);
        return siteId || 0;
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

        const devices = await this.repository.findDistinctTemplatesBySite(siteId);

        return devices.filter(d => d.templateName);
    }

    /**
     * Get devices by template name
     */
    async getDevicesByTemplate(siteId: number, templateName: string) {
        await this.validateSite(siteId);

        const devices = await this.repository.findBySiteAndTemplate(siteId, templateName);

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
        await safeRedisDel(...ids.map((id) => redisKey('dev', String(id))));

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

    async findAll(siteId: number, page: number, pageSize: number, filters?: any, permittedDeviceIds?: number[]) {
        await this.validateSite(siteId);
        const skip = (page - 1) * pageSize;
        return this.repository.findAll(siteId, skip, pageSize, filters, permittedDeviceIds);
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
            await safeRedisDel(redisKey('dev', String(id)));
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
        await safeRedisDel(...deleteIds.map((id) => redisKey('dev', String(id))));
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
            await safeRedisDel(...syncIds.map((id) => redisKey('dev', String(id))));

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
        await safeRedisDel(...thresholdIds.map((id) => redisKey('dev', String(id))));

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
        const cached = await safeRedisGet(cacheKey);

        if (cached) {
            return JSON.parse(cached);
        }

        const device = await this.repository.findBySochiotDeviceId(sochiotDeviceId);
        if (device) {
            await safeRedisSet(cacheKey, JSON.stringify(device), 60);
        }
        return device;
    }

    async findAllCrossSite(page: number, pageSize: number, filters?: any, user?: BMSUser) {
        const skip = (page - 1) * pageSize;
        
        let permittedSiteIds: number[] | undefined = undefined;
        let permittedDeviceIds: number[] | undefined = undefined;
        
        if (user) {
            const isSuperAdmin = isSuperAdminUser(user);

            if (!isSuperAdmin) {
                const scope = await accessScopeResolver.resolve(user.id);
                if (scope.deviceIds !== null) {
                    permittedDeviceIds = scope.deviceIds;
                    if (permittedDeviceIds.length === 0) {
                        return { data: [], total: 0 };
                    }
                } else if (scope.operationalSiteIds !== null) {
                    permittedSiteIds = scope.operationalSiteIds;
                    if (permittedSiteIds.length === 0) {
                        return { data: [], total: 0 };
                    }
                } else if (user.tenantId || user.companyId) {
                    const accessibleSites = await siteService.getAccessibleSites(null, user);
                    permittedSiteIds = accessibleSites.map((s: any) => s.id);
                }
            }
        }
        
        return this.repository.findAllCrossSite(skip, pageSize, filters, permittedSiteIds, permittedDeviceIds);
    }

    async findByIdCrossSite(idOrBmsId: string | number, user?: BMSUser) {
        const device = await this.repository.findByIdOrBmsId(idOrBmsId);
        if (!device) {
            throw new NotFoundError(`Device ${idOrBmsId} not found`, 'DEVICE_NOT_FOUND');
        }

        if (user) {
            const isSuperAdmin = isSuperAdminUser(user);
            if (!isSuperAdmin) {
                await accessScopeResolver.assertAccess(user, { type: 'device', id: device.id });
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
    async getRecentEvents(siteId: number, page = 1, pageSize = 100) {
        await this.validateSite(siteId);
        const safePage = Math.max(1, Math.floor(page));
        const safePageSize = Math.min(100, Math.max(1, Math.floor(pageSize)));
        const skip = (safePage - 1) * safePageSize;

        // Step 1: Get all devices for this site with their settings and sochiotMeta
        const devices = await this.repository.findDevicesForRecentEvents(siteId);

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

        const allModuleIds = Array.from(moduleIdSet).filter(isTelemetrySourceId);

        if (allModuleIds.length === 0) {
            logger.info(`No moduleIds found for site ${siteId}`);
            return { data: [], total: 0 };
        }

        logger.info(`Fetching recent events for site ${siteId}`, {
            moduleIdCount: allModuleIds.length,
            deviceCount: devices.length,
        });

        // Step 3: Query MongoDB for recent events matching these moduleIds
        // Cache event count in Redis for 60s and bound cold count scans.
        const filter = { module_id: { $in: allModuleIds } };
        const countCacheKey = redisKey('site_events_count', 'v3', String(siteId));
        let cachedTotal: number | null = null;
        const countStr = await safeRedisGet(countCacheKey);
        if (countStr !== null) {
            cachedTotal = parseInt(countStr, 10);
        }

        let dataQuery: any = DeviceEventModel.find(filter).sort({ createdAt: -1 });
        if (skip > 0 && typeof dataQuery.skip === 'function') {
            dataQuery = dataQuery.skip(skip);
        }
        const dataPromise = dataQuery
            .limit(safePageSize)
            .lean()
            .exec();

        const totalPromise = cachedTotal !== null
            ? Promise.resolve(cachedTotal)
            : DeviceEventModel.countDocuments(filter, { limit: 10000, maxTimeMS: 1500 } as any)
                .then(async (cnt) => {
                    await safeRedisSet(countCacheKey, String(cnt), 60);
                    return cnt;
                })
                .catch(async (err) => {
                    logger.warn('Bounded recent event count failed, using page lower bound', { siteId, error: err });
                    return null;
                });

        const [data, countedTotal] = await Promise.all([dataPromise, totalPromise]);
        const total = countedTotal ?? (skip + data.length);

        return { data, total };
    }

    /**
     * Get latest event telemetry for a specific device formatted with its settings.
     * Matches the device by bmsDeviceId, numeric ID, or sochiotDeviceIds,
     * extracts unique moduleIds using a Set, batch fetches the latest event for each moduleId from MongoDB,
     * parses the values with device settings, and returns a single-device response.
     */
    async getLatestDeviceEvents(deviceIdOrSochiotId: number | string, siteId?: number, user?: BMSUser) {
        // Find device by bmsDeviceId, numeric internal ID, or sochiotDeviceIds
        const device = await this.repository.findDeviceForLatestEvents(deviceIdOrSochiotId, siteId);

        if (!device) {
            throw new NotFoundError(`Device with identifier ${deviceIdOrSochiotId} not found`, 'DEVICE_NOT_FOUND');
        }

        // Multi-tenant & scope check: Ensure user has access to device
        if (user && device.id) {
            await accessScopeResolver.assertAccess(user, { type: 'device', id: device.id });
        }

        // Redis cache check after access authorization
        const cacheKey = redisKey('dev_latest_events', 'v4', String(device.siteId), String(device.id));
        const cached = await safeRedisGet(cacheKey);
        if (cached) {
            return JSON.parse(cached);
        }

        const flightKey = `${device.siteId}:${device.id}`;
        const existingFlight = this.inFlightLatest.get(flightKey);
        if (existingFlight) {
            return existingFlight;
        }

        const computePromise = this.computeLatestDeviceEvents(device, cacheKey).finally(() => {
            this.inFlightLatest.delete(flightKey);
        });
        this.inFlightLatest.set(flightKey, computePromise);
        return computePromise;
    }

    private async computeLatestDeviceEvents(
        device: NonNullable<Awaited<ReturnType<DeviceRepository['findDeviceForLatestEvents']>>>,
        cacheKey: string
    ) {

        // 1. Collect settings for this device (prefer displayed settings, fall back to all settings)
        let settings = device.settings || [];
        if (settings.length === 0) {
            settings = await this.repository.getSettings(device.id);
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

        const moduleIds = Array.from(moduleIdSet).filter(isTelemetrySourceId);
        const buildingName = device.building?.name || device.asset?.name || null;

        // 3. Fetch each module's latest event by its upstream module ID.
        const eventMap = new Map<number, ClockedDeviceEvent>();
        if (moduleIds.length > 0) {
            let projection: Record<string, 1> | undefined;
            if (settings.length > 0) {
                projection = { module_id: 1, eventTimeMs: 1, arrivalTimeMs: 1, module_type: 1, location_id: 1 };
                for (const setting of settings) {
                    if (setting.sochiotFieldName) {
                        projection[setting.sochiotFieldName] = 1;
                        projection[setting.sochiotFieldName.replace(/E$/, '')] = 1;
                    }
                }
            }

            const moduleChunks: number[][] = [];
            for (let offset = 0; offset < moduleIds.length; offset += 20) {
                moduleChunks.push(moduleIds.slice(offset, offset + 20));
            }
            const chunkResults = await mapWithConcurrency(moduleChunks, 4, async (chunk) => {
                const query = DeviceEventModel.aggregate<ClockedDeviceEvent>([
                    { $match: { module_id: { $in: chunk } } },
                    ...telemetryClockStages,
                    { $match: { eventTimeMs: { $gt: 0 } } },
                    ...(projection ? [{ $project: projection }] : []),
                    { $sort: { eventTimeMs: -1, arrivalTimeMs: -1, _id: -1 } },
                    { $group: { _id: '$module_id', event: { $first: '$$ROOT' } } },
                    { $replaceRoot: { newRoot: '$event' } },
                ]);
                return query.allowDiskUse(true).exec();
            });
            for (const events of chunkResults) {
                for (const event of events) {
                    eventMap.set(event.module_id, event);
                }
            }
        }

        const sourceLocations = new Set([...eventMap.values()].map(event => event.location_id));
        const sourceLocation = sourceLocations.size === 1 ? sourceLocations.values().next().value : null;

        // 4. Parse settings with latest MongoDB events
        let latestOverallTimestamp = 0;
        let parsedFields: any[] = [];

        if (settings.length > 0) {
            parsedFields = settings.map((setting) => {
                const event = setting.moduleId ? eventMap.get(setting.moduleId) : null;
                const eventTime = event?.eventTimeMs ?? 0;

                if (eventTime > latestOverallTimestamp) {
                    latestOverallTimestamp = eventTime;
                }

                const currentValue = event?.[setting.sochiotFieldName] ?? event?.[setting.sochiotFieldName?.replace(/E$/, '')] ?? null;
                const hasValue = currentValue !== null;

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

                const eventTime = event.eventTimeMs;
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
            const mTime = event?.eventTimeMs ?? 0;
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
            locationId: isTelemetrySourceId(sourceLocation) ? sourceLocation : null,
            lastEventTime: latestOverallTimestamp || null,
            lastEventTimeFormatted: latestOverallTimestamp ? dayjs(latestOverallTimestamp).format('DD MMM YYYY hh:mm a') : null,
            fields: parsedFields,
            modules: moduleSummaries,
        };

        // Cache result in Redis for 30 seconds
        const CACHE_TTL = 30;
        await safeRedisSet(cacheKey, JSON.stringify(resultData), CACHE_TTL);

        return resultData;
    }
}
