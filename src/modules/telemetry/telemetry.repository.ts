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
    settingId?: number
  ) {
    const snapshots = await prisma.telemetrySnapshot.findMany({
      where: {
        deviceId: String(deviceId),
        interval,
        ...(from && to ? { windowStart: { gte: from, lte: to } } : {}),
        OR: [
          ...(settingId ? [{ settingId }] : []),
          ...(fieldKey ? [{ fieldKey }] : []),
        ],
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
          },
        },
      },
      orderBy: { displayOrder: 'asc' },
    });
    
    // Get telemetry snapshots for KWH field
    const snapshots = await prisma.telemetrySnapshot.findMany({
      where: {
        siteId: String(siteId),
        fieldKey: { equals: 'KWH', mode: 'insensitive' },
        interval: SnapshotInterval.DAILY,
        windowStart: { gte: from, lte: to },
      },
    });
    
    return { energyGroups, snapshots };
  }


  
}

