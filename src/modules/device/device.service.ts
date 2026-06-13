
import { DeviceRepository } from './device.repository';
import { CreateDeviceInput, UpdateDeviceInput, UpdateThresholdsInput } from './device.dto';
import { NotFoundError, ConflictError, BadRequestError } from '../../common/errors/HttpErrors';
import { SiteService } from '../site/site.service';
import { ProfileService } from '../profile/profile.service';
import { BuildingService } from '../building/building.service';
import { AreaService } from '../area/area.service';
import { EnergyGroupService } from '../energy-group/energy-group.service';

import logger from '../../common/utils/logger';
import { resolveThreshold } from '../../common/utils/thresholdResolver';
import { redis, redisKey } from '../../config/redis';
import { getDeviceById } from '../../common/utils/api-client';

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

    private async validateUniqueSochiotDeviceId(sochiotDeviceId: number, excludeId?: number) {
        const existing = await this.repository.findBySochiotDeviceId(sochiotDeviceId);
        if (existing && (!excludeId || existing.id !== excludeId)) {
            throw new ConflictError(
                `Device with sochiotDeviceId ${sochiotDeviceId} already exists`,
                'DUPLICATE_SOCHIOT_DEVICE_ID'
            );
        }
    }

    async create(siteId: number, data: CreateDeviceInput) {
        await this.validateSite(siteId);
        await this.validateRelations(siteId, data);
        await this.validateUniqueSochiotDeviceId(data.sochiotDeviceId);

        return this.repository.create(siteId, data);
    }

    async findAll(siteId: number, page: number, pageSize: number, filters?: any) {
        await this.validateSite(siteId);
        const skip = (page - 1) * pageSize;
        return this.repository.findAll(siteId, skip, pageSize, filters);
    }

    async findById(siteId: number, deviceId: number) {
        await this.validateSite(siteId);
        const device = await this.repository.findById(siteId, deviceId);
        if (!device) {
            throw new NotFoundError(`Device with id ${deviceId} not found in site ${siteId}`, 'DEVICE_NOT_FOUND');
        }
        return device;
    }

    async update(siteId: number, deviceId: number, data: UpdateDeviceInput) {
        await this.findById(siteId, deviceId);

        if (data.sochiotDeviceId) {
            await this.validateUniqueSochiotDeviceId(data.sochiotDeviceId, deviceId);
        }
        if (data.profileId || data.areaId || data.buildingId || data.energyGroupId) {
            await this.validateRelations(siteId, data);
        }

        const result = await this.repository.update(siteId, deviceId, data);
        if (result.count === 0) {
            throw new NotFoundError(`Device with id ${deviceId} not found`, 'DEVICE_NOT_FOUND');
        }

        // Invalidate cache
        await redis.del(redisKey('dev', String((await this.findById(siteId, deviceId)).sochiotDeviceId)));

        return this.findById(siteId, deviceId);
    }

    async delete(siteId: number, deviceId: number) {
        await this.findById(siteId, deviceId);
        return this.repository.softDelete(siteId, deviceId);
    }

    async getSummary(siteId: number) {
        await this.validateSite(siteId);
        return this.repository.getSummary(siteId);
    }

    async syncWithConfigEngine(siteId: number, deviceId: number): Promise<any> {
        const device = await this.findById(siteId, deviceId);

        try {
            // Call config engine via API Gateway with hardware API key
            const configData = await getDeviceById(device.sochiotDeviceId);

            await this.repository.updateSochiotMeta(
                device.id,
                configData,
                configData.panelId,
                configData.moduleId
            );

            // Invalidate cache
            await redis.del(redisKey('dev', String(device.sochiotDeviceId)));

            logger.info(`Device ${deviceId} synced with config engine`);
            return this.findById(siteId, deviceId);
        } catch (error) {
            logger.error(`Config engine sync failed for device ${deviceId}`, error);
            throw new BadRequestError(
                'Failed to sync with config engine',
                'CONFIG_ENGINE_SYNC_FAILED'
            );
        }
    }

    async getLiveFields(siteId: number, deviceId: number) {
        const device = await this.findById(siteId, deviceId);
        const profile = await profileService.findById(device.profileId);

        const fieldMappings = profile.fieldMappings as Record<string, any>;
        const liveFields = (device.liveFields as Record<string, any>) || {};

        const now = new Date();
        const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);
        const isOnline = device.lastSeenAt ? device.lastSeenAt > fiveMinutesAgo : false;

        const fields = Object.entries(fieldMappings).map(([fieldKey, mapping]: [string, any]) => {
            const liveField = liveFields[fieldKey] || {};
            const thresholds = resolveThreshold(
                device.thresholdConfig as Record<string, unknown> | null,
                profile.defaultThresholds as Record<string, unknown>,
                fieldKey
            );

            return {
                fieldKey,
                displayName: mapping.displayName,
                unit: mapping.unit,
                dataType: mapping.dataType,
                graphable: mapping.graphable,
                isCommand: mapping.isCommand,
                numericValue: liveField.numericValue ?? null,
                rawValue: liveField.rawValue ?? null,
                stringValue: liveField.stringValue ?? null,
                alarmState: liveField.alarmState || 'NORMAL',
                receivedAt: liveField.receivedAt || null,
                thresholds: {
                    warningHigh: thresholds.warningHigh,
                    criticalHigh: thresholds.criticalHigh,
                    warningLow: thresholds.warningLow,
                    criticalLow: thresholds.criticalLow,
                },
            };
        });

        return {
            deviceId: device.id,
            name: device.name,
            category: device.category,
            isOnline,
            lastSeenAt: device.lastSeenAt,
            socketRooms: [
                device.areaId ? `area:${device.areaId}` : null,
                `device:${device.id}`,
            ].filter(Boolean),
            fields,
        };
    }

    async updateThresholds(siteId: number, deviceId: number, data: UpdateThresholdsInput) {
        const device = await this.findById(siteId, deviceId);
        const profile = await profileService.findById(device.profileId);

        const fieldMappings = profile.fieldMappings as Record<string, any>;

        // Validate all field keys exist in profile
        for (const fieldKey of Object.keys(data.thresholds)) {
            if (!fieldMappings[fieldKey]) {
                throw new BadRequestError(
                    `Field key "${fieldKey}" not found in profile field mappings`,
                    'INVALID_FIELD_KEY'
                );
            }
        }

        const currentConfig = (device.thresholdConfig as Record<string, any>) || {};
        const newConfig = { ...currentConfig };

        for (const [fieldKey, thresholds] of Object.entries(data.thresholds)) {
            const thresholdMap = thresholds as Record<string, number | null | undefined>;
            newConfig[fieldKey] = {
                ...(newConfig[fieldKey] || {}),
                ...thresholdMap,
            };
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

        // Invalidate cache
        await redis.del(redisKey('dev', String(device.sochiotDeviceId)));

        return this.getLiveFields(siteId, deviceId);
    }

    async getAuditLogs(siteId: number, deviceId: number, from?: Date, to?: Date, source?: string, page: number = 1, pageSize: number = 20) {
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
}

