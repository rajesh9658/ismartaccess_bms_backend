import { TelemetryRepository } from './telemetry.repository';
import { DeviceService } from '../device/device.service';
import { SiteService } from '../site/site.service';
import { AreaService } from '../area/area.service';
import { NotFoundError } from '../../common/errors/HttpErrors';
import { SnapshotInterval } from '../../generated/prisma/client';

const deviceService = new DeviceService();
const siteService = new SiteService();
const areaService = new AreaService();

/**
 * Telemetry service - business logic layer
 */
export class TelemetryService {
  private repository: TelemetryRepository;

  constructor() {
    this.repository = new TelemetryRepository();
  }

  async getDeviceSnapshots(
    siteId: number,
    deviceId: number,
    fieldKey: string,
    interval: SnapshotInterval,
    from: Date,
    to: Date
  ) {
    const device = await deviceService.findById(siteId, deviceId);
    const profile = device.profile;
    const fieldMappings = profile.fieldMappings as Record<string, any>;
    const fieldDef = fieldMappings[fieldKey];
    
    if (!fieldDef) {
      throw new NotFoundError(`Field key "${fieldKey}" not found for device`, 'FIELD_NOT_FOUND');
    }
    
    const snapshots = await this.repository.getSnapshots(deviceId, fieldKey, interval, from, to);
    
    return {
      deviceId: device.id,
      deviceName: device.name,
      fieldKey,
      displayName: fieldDef.displayName,
      unit: fieldDef.unit,
      interval,
      snapshots: snapshots.map((s: {
        windowStart: Date; windowEnd: Date;
        avgValue: number | null; minValue: number | null; maxValue: number | null;
        firstValue: number | null; lastValue: number | null; sumValue: number | null;
        readingCount: number; alarmState: string; alarmCount: number;
      }) => ({
        windowStart: s.windowStart,
        windowEnd: s.windowEnd,
        avgValue: s.avgValue,
        minValue: s.minValue,
        maxValue: s.maxValue,
        firstValue: s.firstValue,
        lastValue: s.lastValue,
        sumValue: s.sumValue,
        readingCount: s.readingCount,
        alarmState: s.alarmState,
        alarmCount: s.alarmCount,
      })),
    };
  }

  async getAreaSummary(siteId: number, areaId: number) {
    // Verify area exists and belongs to site
    await areaService.findById(siteId, areaId);
    
    const area = await this.repository.getAreaSummary(areaId);
    if (!area) {
      throw new NotFoundError(`Area ${areaId} not found`, 'AREA_NOT_FOUND');
    }
    
    const now = new Date();
    const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);
    
    const devices = area.devices.map((device: {
      id: number; name: string; category: string;
      lastSeenAt: Date | null; liveFields: unknown;
      profile: { fieldMappings: unknown };
    }) => {
      const liveFields = device.liveFields as Record<string, any> || {};
      const fieldMappings = device.profile.fieldMappings as Record<string, any>;
      
      const alarmCount = Object.values(liveFields).filter(
        (field: any) => field.alarmState !== 'NORMAL'
      ).length;
      
      const fields = Object.entries(fieldMappings).map(([key, mapping]: [string, any]) => ({
        fieldKey: key,
        displayName: mapping.displayName,
        unit: mapping.unit,
        value: liveFields[key]?.numericValue ?? liveFields[key]?.stringValue ?? null,
        alarmState: liveFields[key]?.alarmState || 'NORMAL',
        receivedAt: liveFields[key]?.receivedAt,
      }));
      
      return {
        deviceId: device.id,
        name: device.name,
        category: device.category,
        isOnline: device.lastSeenAt ? device.lastSeenAt > fiveMinutesAgo : false,
        lastSeenAt: device.lastSeenAt,
        alarmCount,
        fields,
      };
    });
    
    return {
      areaId: area.id,
      areaName: area.name,
      scope: area.scope,
      functionalSystem: area.functionalSystem,
      socketRoom: `area:${area.id}`,
      deviceCount: devices.length,
      totalAlarms: devices.reduce((sum: number, d: { alarmCount: number }) => sum + d.alarmCount, 0),
      devices,
    };
  }

  async getSystemSummary(siteId: number, functionalSystem: string) {
    await siteService.findById(siteId);
    
    const devices = await this.repository.getSystemSummary(siteId, functionalSystem);
    const now = new Date();
    const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);
    
    const summary = devices.map((device: {
      id: number; name: string; category: string;
      lastSeenAt: Date | null; liveFields: unknown;
      profile: { fieldMappings: unknown };
      area: { id: number; name: string } | null;
    }) => {
      const liveFields = device.liveFields as Record<string, any> || {};
      const fieldMappings = device.profile.fieldMappings as Record<string, any>;
      
      const alarmCount = Object.values(liveFields).filter(
        (field: any) => field.alarmState !== 'NORMAL'
      ).length;
      
      // Get critical field for display
      const primaryFieldKey = Object.keys(fieldMappings)[0];
      const primaryField = liveFields[primaryFieldKey];
      
      return {
        deviceId: device.id,
        name: device.name,
        category: device.category,
        areaId: device.area?.id,
        areaName: device.area?.name,
        isOnline: device.lastSeenAt ? device.lastSeenAt > fiveMinutesAgo : false,
        lastSeenAt: device.lastSeenAt,
        alarmCount,
        primaryValue: primaryField?.numericValue ?? primaryField?.stringValue ?? null,
        primaryAlarmState: primaryField?.alarmState || 'NORMAL',
      };
    });
    
    return {
      functionalSystem,
      deviceCount: summary.length,
      onlineCount: summary.filter((d: { isOnline: boolean }) => d.isOnline).length,
      alarmCount: summary.reduce((sum: number, d: { alarmCount: number }) => sum + d.alarmCount, 0),
      devices: summary,
    };
  }

  async getEnergySummary(siteId: number, from: Date, to: Date) {
    await siteService.findById(siteId);
    
    const { energyGroups, snapshots } = await this.repository.getEnergySummary(siteId, from, to);
    
    // Build snapshot map for quick lookup
    const snapshotMap = new Map<string, number>();
    for (const snapshot of snapshots) {
      if (snapshot.sumValue !== null) {
        const key = `${snapshot.deviceId}_${snapshot.windowStart.toISOString().split('T')[0]}`;
        const existing = snapshotMap.get(key) || 0;
        snapshotMap.set(key, existing + snapshot.sumValue);
      }
    }
    
    // Calculate totals per device and per group
    const groups = energyGroups.map((group: { id: number; name: string; devices: { id: number; name: string }[] }) => {
      let groupTotal = 0;
      const groupDevices = group.devices.map((device: { id: number; name: string }) => {
        // Sum all snapshots for this device in the period
        let deviceTotal = 0;
        for (const [key, value] of snapshotMap.entries()) {
          if (key.startsWith(`${device.id}_`)) {
            deviceTotal += value;
          }
        }
        groupTotal += deviceTotal;
        return {
          deviceId: device.id,
          name: device.name,
          totalKwh: deviceTotal,
        };
      }).filter((d: { totalKwh: number }) => d.totalKwh > 0);
      
      return {
        groupId: group.id,
        groupName: group.name,
        totalKwh: groupTotal,
        devices: groupDevices,
      };
    }).filter((g: { devices: unknown[] }) => g.devices.length > 0);
    
    const grandTotal = groups.reduce((sum: number, g: { totalKwh: number }) => sum + g.totalKwh, 0);
    
    return {
      period: {
        from: from.toISOString(),
        to: to.toISOString(),
      },
      grandTotalKwh: grandTotal,
      groups,
    };
  }
}

