import { prisma } from '../../config/prisma';
import { SnapshotInterval } from '../../generated/prisma/client';

/**
 * Telemetry repository - data access layer
 * Reads aggregated telemetry snapshots
 */
/** Fields returned to callers — omits audit/alarm-sub-counts never used in responses */
const SNAPSHOT_SELECT = {
  id: true,
  siteId: true,
  internalDeviceId: true,
  fieldKey: true,
  settingId: true,
  interval: true,
  windowStart: true,
  windowEnd: true,
  avgValue: true,
  minValue: true,
  maxValue: true,
  firstValue: true,
  lastValue: true,
  delta: true,
  sumValue: true,
  readingCount: true,
  alarmState: true,
  alarmCount: true,
  // normalCount / maintenanceCount / sensorFaultCount / createdAt / updatedAt intentionally excluded
} as const;

export class TelemetryRepository {
  async getSnapshots(
    deviceId: number,
    fieldKey?: string,
    interval: SnapshotInterval = SnapshotInterval.HOURLY,
    from?: Date,
    to?: Date,
    settingId?: number,
    settingIds?: number[],
    limit = 2000
  ) {
    const timeFilter = from && to ? { windowStart: { gte: from, lte: to } } : {};
    const base = { internalDeviceId: String(deviceId), interval, ...timeFilter };

    // The single-setting query can use the (internalDeviceId, settingId, interval, windowStart) index.
    // without falling back to a heap scan on an OR clause.
    if (settingId && !settingIds?.length && !fieldKey) {
      return prisma.telemetrySnapshot.findMany({
        select: SNAPSHOT_SELECT,
        where: { ...base, settingId },
        orderBy: { windowStart: 'asc' },
        take: limit,
      });
    }

    // Multi-setting or fieldKey path
    const orClauses: any[] = [];
    if (settingIds && settingIds.length > 0) {
      orClauses.push({ settingId: { in: settingIds } });
    }
    if (fieldKey) {
      orClauses.push({ fieldKey });
    }

    return prisma.telemetrySnapshot.findMany({
      select: SNAPSHOT_SELECT,
      where: {
        ...base,
        ...(orClauses.length > 0 ? { OR: orClauses } : {}),
      },
      orderBy: { windowStart: 'asc' },
      take: limit,
    });
  }

  async getAreaSummary(siteId: number, areaId: number, deviceIds: number[] | null) {
    const area = await prisma.area.findUnique({
      where: { id: areaId, siteId, isActive: true, site: { isActive: true } },
      include: {
        devices: {
          where: { siteId, isActive: true, ...(deviceIds !== null ? { id: { in: deviceIds } } : {}) },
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

