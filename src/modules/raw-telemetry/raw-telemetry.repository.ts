//src/modules/raw-telemetry/raw-telemetry.repository.ts
import { prisma } from '../../config/prisma';
import { Prisma } from '../../generated/prisma/client';
import { EXCLUDED_MODULE_TYPES } from './raw-telemetry.dto';
import { isTelemetrySourceId } from '../../mongo/telemetry-source';

interface DeviceModule {
  deviceId: number;
  sochiotDeviceIds: number[];
  siteId: number | null;
  moduleId: number;
  moduleName?: string;
  moduleNumber?: string | number | null;
}

/**
 * Raw Telemetry repository - data access layer
 */
export class RawTelemetryRepository {
  async getTelemetryLocationId(siteId: number) {
    const site = await prisma.site.findUnique({
      where: { id: siteId, isActive: true },
      select: { sochiotLocationId: true },
    });
    return site?.sochiotLocationId ?? null;
  }

  /**
   * Get all devices with their module IDs from sochiotMeta
   * Filters out excluded module types
   */
  async getDevicesWithModules(siteId: number): Promise<DeviceModule[]> {
    const devices = await prisma.device.findMany({
      where: {
        siteId,
        isActive: true,
        sochiotMeta: { not: Prisma.DbNull },
      },
      select: {
        id: true,
        sochiotDeviceIds: true,
        sochiotMeta: true,
        siteId: true,
      },
    });

    const deviceModules = devices
      .map(device => {
        const meta = device.sochiotMeta as any;
        if (!Array.isArray(meta?.modules)) return null;

        const modules = meta.modules
          .filter((module: any) => {
            const moduleName = module.name || '';
            return isTelemetrySourceId(Number(module.id)) && !EXCLUDED_MODULE_TYPES.some(excluded =>
              moduleName.includes(excluded) || moduleName === excluded
            );
          })
          .map((module: any) => ({
            deviceId: device.id,
            sochiotDeviceIds: device.sochiotDeviceIds,
            siteId: device.siteId,
            moduleId: Number(module.id),
            moduleName: module.name,
            moduleNumber: module.moduleNumber,
          }));

        return modules;
      })
      .filter(Boolean)
      .flat();

    return deviceModules;
  }

  /**
   * Get modules for a specific device
   */
  async getDeviceModules(deviceId: number, siteId: number): Promise<DeviceModule[]> {
    const device = await prisma.device.findUnique({
      where: { id: deviceId, siteId },
      select: {
        id: true,
        sochiotDeviceIds: true,
        siteId: true,
        sochiotMeta: true,
      },
    });

    if (!device?.sochiotMeta) return [];

    const meta = device.sochiotMeta as any;
    if (!Array.isArray(meta.modules)) return [];

    return meta.modules
      .filter((module: any) => {
        const moduleName = module.name || '';
        return isTelemetrySourceId(Number(module.id)) && !EXCLUDED_MODULE_TYPES.some(excluded =>
          moduleName.includes(excluded) || moduleName === excluded
        );
      })
      .map((module: any) => ({
        deviceId: device.id,
        sochiotDeviceIds: device.sochiotDeviceIds,
        siteId: device.siteId,
        moduleId: Number(module.id),
        moduleName: module.name,
        moduleNumber: module.moduleNumber,
      }));
  }

  /**
   * Check if raw telemetry already exists for a time window
   */
  async rawTelemetryExists(
    siteId: number,
    deviceId: number,
    moduleId: number,
    windowStart: Date,
    windowEnd: Date
  ): Promise<boolean> {
    const count = await prisma.rawTelemetry.count({
      where: {
        siteId,
        deviceId,
        moduleId,
        createdAt: {
          gt: windowStart,
          lte: windowEnd,
        },
      },
    });
    return count > 0;
  }

  /**
   * Save raw telemetry data in batch
   */
  async saveRawTelemetryBatch(data: Array<{
    siteId: number;
    deviceId: number;
    moduleId: number;
    data: any;
    createdAt: Date;
  }>) {
    if (data.length === 0) return { count: 0 };

    const result = await prisma.rawTelemetry.createMany({
      data: data.map(item => ({
        siteId: item.siteId,
        deviceId: item.deviceId,
        moduleId: item.moduleId,
        data: item.data,
        createdAt: item.createdAt,
      })),
      skipDuplicates: true,
    });

    return result;
  }

  /**
   * Get raw telemetry with pagination
   */
  async getRawTelemetry(
    siteId: number,
    skip: number,
    take: number,
    filters?: {
      deviceId?: number;
      moduleId?: number;
      from?: Date;
      to?: Date;
    }
  ) {
    const where: Prisma.RawTelemetryWhereInput = {
      siteId,
      ...(filters?.deviceId && { deviceId: filters.deviceId }),
      ...(filters?.moduleId && { moduleId: filters.moduleId }),
      ...(filters?.from && { createdAt: { gte: filters.from } }),
      ...(filters?.to && { createdAt: { lte: filters.to } }),
    };

    const [data, total] = await Promise.all([
      prisma.rawTelemetry.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.rawTelemetry.count({ where }),
    ]);

    return { data, total };
  }

  /**
   * Get raw telemetry by ID
   */
  async getRawTelemetryById(id: number, siteId?: number) {
    const where: any = { id };
    if (siteId) where.siteId = siteId;
    
    return prisma.rawTelemetry.findFirst({ where });
  }

  /**
   * Delete raw telemetry older than specified date
   */
  async deleteOldRawTelemetry(olderThan: Date) {
    return prisma.rawTelemetry.deleteMany({
      where: {
        createdAt: { lt: olderThan },
      },
    });
  }

  /**
   * Count raw telemetry records for a device in a time range
   */
  async countRawTelemetryByDevice(
    deviceId: number,
    from: Date,
    to: Date
  ): Promise<number> {
    return prisma.rawTelemetry.count({
      where: {
        deviceId,
        createdAt: { gte: from, lte: to },
      },
    });
  }

  /**
   * Delete raw telemetry for a specific device in a time range
   */
  async deleteDeviceRawTelemetry(
    siteId: number,
    deviceId: number,
    from: Date,
    to: Date
  ) {
    return prisma.rawTelemetry.deleteMany({
      where: {
        siteId,
        deviceId,
        createdAt: {
          gte: from,
          lte: to,
        },
      },
    });
  }
}
