//src/modules/raw-telemetry/raw-telemetry.repository.ts
import { prisma } from '../../config/prisma';
import { Prisma } from '../../generated/prisma/client';
import { EXCLUDED_MODULE_TYPES } from './raw-telemetry.dto';
import { isTelemetrySourceId } from '../../mongo/telemetry-source';

export interface DeviceModule {
  deviceId: number;
  sochiotDeviceIds: number[];
  siteId: number | null;
  moduleId: number;
  moduleName?: string;
  moduleNumber?: string | number | null;
}

interface RawTelemetryBatch {
  siteId: number;
  deviceId: number;
  moduleId: number;
  createdAt: Date;
  data: Prisma.InputJsonObject;
  events: ReadonlyMap<string, Prisma.InputJsonObject>;
}

/**
 * Raw Telemetry repository - data access layer
 */
export class RawTelemetryRepository {
  /**
   * Get all devices with their module IDs from sochiotMeta
   * Filters out excluded module types
   */
  async getDevicesWithModules(siteId: number): Promise<DeviceModule[]> {
    const devices = await prisma.device.findMany({
      where: {
        siteId,
        site: { isActive: true },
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
      where: { id: deviceId, siteId, site: { isActive: true } },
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

  async saveRawTelemetryBatch(batch: RawTelemetryBatch): Promise<number> {
    const { siteId, deviceId, moduleId, createdAt, data, events } = batch;
    if (events.size === 0) return 0;

    const scope = { siteId, deviceId, moduleId };
    const sourceEventIds = [...events.keys()].sort();
    return prisma.$transaction(async tx => {
      const { id } = await tx.rawTelemetry.create({
        data: { ...scope, createdAt, data },
        select: { id: true },
      });
      const insertedIds = new Set<string>();
      for (let offset = 0; offset < sourceEventIds.length; offset += 1000) {
        const inserted = await tx.rawTelemetrySourceEvent.createManyAndReturn({
          data: sourceEventIds.slice(offset, offset + 1000)
            .map(sourceEventId => ({ ...scope, sourceEventId, rawTelemetryId: id })),
          select: { sourceEventId: true },
          skipDuplicates: true,
        });
        for (const { sourceEventId } of inserted) insertedIds.add(sourceEventId);
      }

      if (insertedIds.size === 0) {
        await tx.rawTelemetry.delete({ where: { id } });
        return 0;
      }

      const readings = [...events].filter(([sourceEventId]) => insertedIds.has(sourceEventId))
        .map(([, event]) => event);
      await tx.rawTelemetry.update({
        where: { id },
        data: { data: { ...data, eventCount: readings.length, events: readings } },
      });
      return readings.length;
    });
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

}
