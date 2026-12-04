//src/modules/raw-telemetry/raw-telemetry.repository.ts
import { prisma } from '../../config/prisma';
import { Prisma } from '../../generated/prisma/client';
import { EXCLUDED_MODULE_TYPES } from './raw-telemetry.dto';
import { isTelemetrySourceId } from '../../mongo/telemetry-source';
import { BadRequestError } from '../../common/errors/HttpErrors';

const MAX_RAW_OFFSET = 10_000;

export function encodeRawTelemetryCursor(createdAt: Date, id: number): string {
  return Buffer.from(JSON.stringify({ t: createdAt.toISOString(), id }), 'utf8').toString('base64url');
}

export function decodeRawTelemetryCursor(cursor: string): { createdAt: Date; id: number } {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      t?: unknown;
      id?: unknown;
    };
    const date = typeof parsed.t === 'string' ? new Date(parsed.t) : new Date(NaN);
    const id = typeof parsed.id === 'number' ? parsed.id : NaN;
    if (Number.isNaN(date.getTime()) || !Number.isInteger(id) || id <= 0) {
      throw new Error('Invalid cursor fields');
    }
    return { createdAt: date, id };
  } catch {
    throw new BadRequestError('Invalid raw telemetry pagination cursor', 'INVALID_CURSOR');
  }
}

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
   * Get raw telemetry with keyset cursor or bounded offset pagination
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
      cursor?: string;
    }
  ) {
    const createdAtFilter: Prisma.DateTimeFilter | undefined =
      filters?.from || filters?.to
        ? {
            ...(filters.from && { gte: filters.from }),
            ...(filters.to && { lte: filters.to }),
          }
        : undefined;

    const baseWhere: Prisma.RawTelemetryWhereInput = {
      siteId,
      ...(filters?.deviceId && { deviceId: filters.deviceId }),
      ...(filters?.moduleId && { moduleId: filters.moduleId }),
      ...(createdAtFilter && { createdAt: createdAtFilter }),
    };

    if (filters?.cursor) {
      const { createdAt: cursorDate, id: cursorId } = decodeRawTelemetryCursor(filters.cursor);
      const rows = await prisma.rawTelemetry.findMany({
        where: {
          AND: [
            baseWhere,
            {
              OR: [
                { createdAt: { lt: cursorDate } },
                { createdAt: cursorDate, id: { lt: cursorId } },
              ],
            },
          ],
        },
        take: take + 1,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });

      const hasMore = rows.length > take;
      const data = hasMore ? rows.slice(0, take) : rows;
      const last = data[data.length - 1];
      const nextCursor = hasMore && last ? encodeRawTelemetryCursor(last.createdAt, last.id) : null;
      return { data, total: null as number | null, nextCursor, hasMore };
    }

    if (skip > MAX_RAW_OFFSET) {
      throw new BadRequestError(
        `Offset pagination is capped at ${MAX_RAW_OFFSET} rows; pass cursor for deeper history`,
        'OFFSET_LIMIT_EXCEEDED'
      );
    }

    const [data, total] = await Promise.all([
      prisma.rawTelemetry.findMany({
        where: baseWhere,
        skip,
        take,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
      prisma.rawTelemetry.count({ where: baseWhere }),
    ]);

    const hasMore = skip + data.length < total;
    const last = data[data.length - 1];
    const nextCursor = hasMore && last ? encodeRawTelemetryCursor(last.createdAt, last.id) : null;
    return { data, total, nextCursor, hasMore };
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
