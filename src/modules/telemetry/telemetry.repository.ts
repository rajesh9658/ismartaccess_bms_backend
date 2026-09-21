import { prisma } from '../../config/prisma';
import { SnapshotInterval } from '../../generated/prisma/client';

/**
 * Telemetry repository - data access layer
 * Reads aggregated telemetry snapshots
 */
export class TelemetryRepository {
  async getSnapshots(
    deviceId: number,
    fieldKey?: string,
    interval: SnapshotInterval = SnapshotInterval.HOURLY,
    from?: Date,
    to?: Date,
    settingId?: number,
    settingIds?: number[]
  ) {
    const orClauses: any[] = [];
    if (settingIds && settingIds.length > 0) {
      orClauses.push({ settingId: { in: settingIds } });
    } else if (settingId) {
      orClauses.push({ settingId });
    }
    if (fieldKey) {
      orClauses.push({ fieldKey });
    }

    const snapshots = await prisma.telemetrySnapshot.findMany({
      where: {
        deviceId: String(deviceId),
        interval,
        ...(from && to ? { windowStart: { gte: from, lte: to } } : {}),
        ...(orClauses.length > 0 ? { OR: orClauses } : {}),
      },
      orderBy: { windowStart: 'asc' },
    });
    
    return snapshots;
  }

  async getAreaSummary(areaId: number) {
    const area = await prisma.area.findUnique({
      where: { id: areaId, isActive: true },
      include: {
        devices: {
          where: { isActive: true },
          include: {
            profile: {
              select: { fieldMappings: true },
            },
            settings: {
              where: { isActive: true, isTelemetry: true, isCommand: false },
              select: { id: true, sochiotFieldName: true, displayName: true, unit: true, isCumulative: true },
            },
          },
        },
      },
    });
    
    return area;
  }

  async getSystemSummary(siteId: number, functionalSystem: string) {
    const devices = await prisma.device.findMany({
      where: {
        siteId,
        isActive: true,
        profile: { functionalSystem: functionalSystem as any },
      },
      include: {
        profile: {
          select: { fieldMappings: true },
        },
        settings: {
          where: { isActive: true, isTelemetry: true, isCommand: false },
          select: { id: true, sochiotFieldName: true, displayName: true, unit: true, isCumulative: true },
        },
        area: {
          select: { id: true, name: true },
        },
      },
    });
    
    return devices;
  }

  async getEnergySummary(
    siteId: number,
    from: Date,
    to: Date
  ) {
    // Get all energy groups with their devices
    const energyGroups = await prisma.energyGroup.findMany({
      where: { siteId },
      include: {
        devices: {
          where: {
            isActive: true,
            category: 'ENERGY_METER',
          },
          select: {
            id: true,
            name: true,
            sochiotDeviceIds: true,
            settings: {
              where: {
                isActive: true,
                isCommand: false,
                isTelemetry: true,
                OR: [
                  { isCumulative: true },
                  { unit: { equals: 'KWH', mode: 'insensitive' } },
                  { sochiotFieldName: { equals: 'KWH', mode: 'insensitive' } },
                ],
              },
              select: {
                id: true,
                sochiotFieldName: true,
                isCumulative: true,
              },
            },
          },
        },
      },
      orderBy: { displayOrder: 'asc' },
    });

    const settingIds: number[] = [];
    for (const group of energyGroups) {
      for (const device of group.devices) {
        for (const s of (device as any).settings || []) {
          settingIds.push(s.id);
        }
      }
    }
    
    // Get telemetry snapshots for KWH field or cumulative settingIds
    const snapshots = await prisma.telemetrySnapshot.findMany({
      where: {
        siteId: String(siteId),
        interval: SnapshotInterval.DAILY,
        windowStart: { gte: from, lte: to },
        OR: [
          { fieldKey: { equals: 'KWH', mode: 'insensitive' } },
          ...(settingIds.length > 0 ? [{ settingId: { in: settingIds } }] : []),
        ],
      },
    });
    
    return { energyGroups, snapshots };
  }


  
}

