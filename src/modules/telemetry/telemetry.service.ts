import { TelemetryRepository } from './telemetry.repository';
import { DeviceService } from '../device/device.service';
import { SiteService } from '../site/site.service';
import { AreaService } from '../area/area.service';
import { NotFoundError, BadRequestError } from '../../common/errors/HttpErrors';
import { SnapshotInterval } from '../../generated/prisma/client';
import { runTelemetryRollup, getActiveDevicesWithGraphableFields } from '../../scheduler/telemetryRollup';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { ResyncTelemetryInput } from './telemetry.dto';
import logger from '../../common/utils/logger';

/** IST offset: UTC+5:30 in milliseconds */
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

const deviceService = new DeviceService();
const siteService = new SiteService();
const areaService = new AreaService();

/**
 * Telemetry service - business logic layer
 */
export class TelemetryService {
  private repository: TelemetryRepository;
  // private aggregationService: AggregationService;

  constructor() {
    this.repository = new TelemetryRepository();
    // this.aggregationService = new AggregationService();
  }

  async getDeviceSnapshots(
    siteId: number,
    deviceId: number,
    fieldKey: string | undefined,
    interval: SnapshotInterval,
    from: Date,
    to: Date,
    settingId?: number,
    settingIds?: number[],
    limit = 2000
  ) {
    // Lean device fetch — only id, name, and the setting fields we actually use.
    // The full deviceService.findById() joins profile/area/building/asset/rules and
    // all settings without projection, adding ~5-7 unnecessary round-trips.
    const device = await prisma.device.findFirst({
      where: { id: deviceId, siteId, isActive: true },
      select: {
        id: true,
        name: true,
        settings: {
          select: {
            id: true,
            sochiotFieldName: true,
            displayName: true,
            unit: true,
            dataType: true,
            isCumulative: true,
            isActive: true,
            isTelemetry: true,
            isCommand: true,
          },
        },
      },
    });
    if (!device) {
      throw new NotFoundError(`Device with id ${deviceId} not found in site ${siteId}`, 'DEVICE_NOT_FOUND');
    }

    const isSingleQuery = (settingId !== undefined || fieldKey !== undefined) && (!settingIds || settingIds.length === 0);

    // MODE 1: Single setting lookup (by settingId or fieldKey) -> Backwards-compatible single-field payload
    if (isSingleQuery) {
      const fieldDef = (device.settings || []).find((s: any) => 
        (settingId !== undefined && s.id === settingId) ||
        (fieldKey !== undefined && s.sochiotFieldName === fieldKey)
      );
      
      if (!fieldDef) {
        throw new NotFoundError(
          settingId !== undefined
            ? `Setting id "${settingId}" not found for device`
            : `Field key "${fieldKey}" not found for device`,
          'FIELD_NOT_FOUND'
        );
      }

      const resolvedSettingId = fieldDef.id;
      const resolvedFieldKey = fieldDef.sochiotFieldName;
      
      const snapshots = await this.repository.getSnapshots(
        deviceId,
        resolvedFieldKey,
        interval,
        from,
        to,
        resolvedSettingId,
        undefined,
        limit
      );
      
      return {
        deviceId: device.id,
        deviceName: device.name,
        settingId: resolvedSettingId,
        fieldKey: resolvedFieldKey,
        displayName: fieldDef.displayName,
        unit: fieldDef.unit,
        isCumulative: fieldDef.isCumulative ?? false,
        interval,
        period: {
          from: from.toISOString(),
          to: to.toISOString(),
        },
        snapshots: snapshots.map((s: any) => ({
          windowStart: s.windowStart,
          windowEnd: s.windowEnd,
          avgValue: s.avgValue,
          minValue: s.minValue,
          maxValue: s.maxValue,
          firstValue: s.firstValue,
          lastValue: s.lastValue,
          delta: s.delta,
          sumValue: s.sumValue,
          readingCount: s.readingCount,
          alarmState: s.alarmState,
          alarmCount: s.alarmCount,
          settingId: s.settingId ?? resolvedSettingId,
          fieldKey: s.fieldKey ?? resolvedFieldKey,
        })),
      };
    }

    // MODE 2: Device-wide / multi-setting retrieval
    // Target settings: if settingIds specified, filter by them; otherwise all active telemetry fields (excluding commands)
    const activeTelemetrySettings = (device.settings || []).filter(
      (s: any) => s.isActive && s.isTelemetry && !s.isCommand
    );

    const targetSettings = (settingIds && settingIds.length > 0)
      ? (device.settings || []).filter((s: any) => settingIds.includes(s.id))
      : activeTelemetrySettings;

    const targetSettingIds = targetSettings.map((s: any) => s.id);

    const allSnapshots = await this.repository.getSnapshots(
      deviceId,
      undefined,
      interval,
      from,
      to,
      undefined,
      targetSettingIds.length > 0 ? targetSettingIds : undefined,
      limit
    );

    // Group snapshots by settingId with fallback to fieldKey
    const snapshotsBySettingId = new Map<number, any[]>();
    const snapshotsByFieldKey = new Map<string, any[]>();

    for (const s of allSnapshots) {
      if (s.settingId) {
        if (!snapshotsBySettingId.has(s.settingId)) snapshotsBySettingId.set(s.settingId, []);
        snapshotsBySettingId.get(s.settingId)!.push(s);
      } else if (s.fieldKey) {
        if (!snapshotsByFieldKey.has(s.fieldKey)) snapshotsByFieldKey.set(s.fieldKey, []);
        snapshotsByFieldKey.get(s.fieldKey)!.push(s);
      }
    }

    const settingsData = targetSettings.map((setting: any) => {
      const snapshotsForSetting = snapshotsBySettingId.get(setting.id)
        || snapshotsByFieldKey.get(setting.sochiotFieldName)
        || [];

      return {
        settingId: setting.id,
        fieldKey: setting.sochiotFieldName,
        displayName: setting.displayName,
        unit: setting.unit,
        dataType: setting.dataType,
        isCumulative: setting.isCumulative ?? false,
        totalSnapshots: snapshotsForSetting.length,
        snapshots: snapshotsForSetting.map((s: any) => ({
          windowStart: s.windowStart,
          windowEnd: s.windowEnd,
          avgValue: s.avgValue,
          minValue: s.minValue,
          maxValue: s.maxValue,
          firstValue: s.firstValue,
          lastValue: s.lastValue,
          delta: s.delta,
          sumValue: s.sumValue,
          readingCount: s.readingCount,
          alarmState: s.alarmState,
          alarmCount: s.alarmCount,
          settingId: s.settingId ?? setting.id,
          fieldKey: s.fieldKey ?? setting.sochiotFieldName,
        })),
      };
    });

    return {
      deviceId: device.id,
      deviceName: device.name,
      interval,
      period: {
        from: from.toISOString(),
        to: to.toISOString(),
      },
      settingsCount: settingsData.length,
      settings: settingsData,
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
    
    const devices = area.devices.map((device: any) => {
      const liveFields = device.liveFields as Record<string, any> || {};
      const fieldMappings = (device.profile?.fieldMappings || {}) as Record<string, any>;
      const settingsMap = new Map<string, any>(((device as any).settings || []).map((s: any) => [s.sochiotFieldName, s]));
      
      const alarmCount = Object.values(liveFields).filter(
        (field: any) => field.alarmState !== 'NORMAL'
      ).length;
      
      const fields = Object.entries(fieldMappings).map(([key, mapping]: [string, any]) => {
        const setting = settingsMap.get(key);
        return {
          settingId: setting?.id ?? null,
          fieldKey: key,
          displayName: mapping.displayName || setting?.displayName,
          unit: mapping.unit || setting?.unit,
          isCumulative: setting?.isCumulative ?? false,
          value: liveFields[key]?.numericValue ?? liveFields[key]?.stringValue ?? null,
          alarmState: liveFields[key]?.alarmState || 'NORMAL',
          receivedAt: liveFields[key]?.receivedAt,
        };
      });
      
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
    
    const summary = devices.map((device: any) => {
      const liveFields = device.liveFields as Record<string, any> || {};
      const fieldMappings = (device.profile?.fieldMappings || {}) as Record<string, any>;
      const settingsMap = new Map<string, any>(((device as any).settings || []).map((s: any) => [s.sochiotFieldName, s]));
      
      const alarmCount = Object.values(liveFields).filter(
        (field: any) => field.alarmState !== 'NORMAL'
      ).length;
      
      const fields = Object.entries(fieldMappings).map(([key, mapping]: [string, any]) => {
        const setting = settingsMap.get(key);
        return {
          settingId: setting?.id ?? null,
          fieldKey: key,
          displayName: mapping.displayName || setting?.displayName,
          unit: mapping.unit || setting?.unit,
          isCumulative: setting?.isCumulative ?? false,
          value: liveFields[key]?.numericValue ?? liveFields[key]?.stringValue ?? null,
          alarmState: liveFields[key]?.alarmState || 'NORMAL',
          receivedAt: liveFields[key]?.receivedAt,
        };
      });

      // Get critical field for display
      const primaryFieldKey = Object.keys(fieldMappings)[0];
      const primaryField = liveFields[primaryFieldKey];
      const primarySetting = primaryFieldKey ? settingsMap.get(primaryFieldKey) : null;
      
      return {
        deviceId: device.id,
        name: device.name,
        category: device.category,
        areaId: device.area?.id,
        areaName: device.area?.name,
        isOnline: device.lastSeenAt ? device.lastSeenAt > fiveMinutesAgo : false,
        lastSeenAt: device.lastSeenAt,
        alarmCount,
        primarySettingId: primarySetting?.id ?? null,
        primaryFieldKey,
        primaryValue: primaryField?.numericValue ?? primaryField?.stringValue ?? null,
        primaryAlarmState: primaryField?.alarmState || 'NORMAL',
        fields,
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
    
    // Aggregate totals directly by deviceId in O(N) single pass
    const deviceTotals = new Map<string, number>();
    for (const snapshot of snapshots) {
      const val = snapshot.delta !== null && snapshot.delta !== undefined ? snapshot.delta : snapshot.sumValue;
      if (val !== null && val !== undefined) {
        const devId = String(snapshot.deviceId);
        deviceTotals.set(devId, (deviceTotals.get(devId) || 0) + val);
      }
    }
    
    // Calculate totals per device and per group using O(1) map lookups
    const groups = (energyGroups as any[]).map((group: any) => {
      let groupTotal = 0;
      const groupDevices = (group.devices || []).map((device: any) => {
        const deviceTotal = deviceTotals.get(String(device.id)) || 0;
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

  async resyncTelemetry(siteId: number, options: ResyncTelemetryInput & { userId?: string }, targetDeviceId?: number) {
    const { from, to } = options;

    await siteService.findById(siteId);
    if (targetDeviceId) {
      await deviceService.findById(siteId, targetDeviceId);
    }

    const now = new Date();
    const fromDate = from ? new Date(from) : new Date(now.getTime() - env.MAX_BACKFILL_DAYS * 24 * 60 * 60 * 1000);
    // Align fromDate down to nearest 15 minutes boundary in IST
    {
      const fromIST = new Date(fromDate.getTime() + IST_OFFSET_MS);
      fromIST.setUTCMinutes(Math.floor(fromIST.getUTCMinutes() / 15) * 15, 0, 0);
      fromDate.setTime(fromIST.getTime() - IST_OFFSET_MS);
    }

    const requestedToDate = to ? new Date(to) : now;
    // Never create aggregation windows beyond the current time, even when a
    // future `to` value is supplied by the caller.
    const toDate = new Date(Math.min(requestedToDate.getTime(), now.getTime()));
    // Only aggregate completed 15-minute windows. Rounding up would give the
    // current partial window a windowEnd in the future.
    {
      const toIST = new Date(toDate.getTime() + IST_OFFSET_MS);
      toIST.setUTCMinutes(Math.floor(toIST.getUTCMinutes() / 15) * 15, 0, 0);
      toDate.setTime(toIST.getTime() - IST_OFFSET_MS);
    }

    const daysDiff = (toDate.getTime() - fromDate.getTime()) / (1000 * 60 * 60 * 24);
    if (daysDiff > env.MAX_BACKFILL_DAYS) {
      throw new BadRequestError(
        `Date range cannot exceed ${env.MAX_BACKFILL_DAYS} days`,
        'RESYNC_DATE_RANGE_EXCEEDED'
      );
    }

    if (daysDiff < 0) {
      throw new BadRequestError(
        'From date must be before to date',
        'RESYNC_INVALID_DATE_RANGE'
      );
    }

    logger.info(`Starting telemetry resync${targetDeviceId ? ` for device ${targetDeviceId}` : ''} at site ${siteId}`, {
      from: fromDate.toISOString(),
      to: toDate.toISOString(),
      daysDiff: Math.round(daysDiff * 10) / 10,
    });

    // Clean up any premature/future snapshots where windowEnd is beyond now
    await prisma.telemetrySnapshot.deleteMany({
      where: {
        windowEnd: { gt: now },
      },
    });

    // Pre-fetch device-field pairs once
    let deviceFieldPairs = await getActiveDevicesWithGraphableFields();
    deviceFieldPairs = deviceFieldPairs.filter(pair => pair.siteId === siteId);
    if (targetDeviceId) {
      deviceFieldPairs = deviceFieldPairs.filter(pair => pair.deviceId === targetDeviceId);
    }

    const batchSize = 15 * 60 * 1000;
    let currentStart = new Date(fromDate);
    const totalIntervals = Math.ceil((toDate.getTime() - fromDate.getTime()) / batchSize);

    let succeeded = 0;
    let failed = 0;

    for (let i = 0; i < totalIntervals; i++) {
      const intervalStart = new Date(currentStart);
      const intervalEnd = new Date(Math.min(
        currentStart.getTime() + batchSize,
        toDate.getTime()
      ));

      try {
        const rollupResult = await runTelemetryRollup(
          SnapshotInterval.MIN_15,
          intervalStart,
          intervalEnd,
          targetDeviceId,
          deviceFieldPairs
        );
        succeeded += rollupResult.succeeded;
        failed += rollupResult.failed;
      } catch (err) {
        logger.error(`Error during telemetry resync interval batch ${i}`, err);
        failed++;
      }

      currentStart = new Date(intervalEnd);
    }

    try {
      // Align hourly windows to IST boundaries - ONLY completed 1-hour windows
      let hourlyStart = new Date(fromDate);
      {
        const hIST = new Date(hourlyStart.getTime() + IST_OFFSET_MS);
        hIST.setUTCMinutes(0, 0, 0);
        hourlyStart.setTime(hIST.getTime() - IST_OFFSET_MS);
      }
      while (hourlyStart.getTime() + 60 * 60 * 1000 <= toDate.getTime()) {
        const hourlyEnd = new Date(hourlyStart.getTime() + 60 * 60 * 1000);
        await runTelemetryRollup(SnapshotInterval.HOURLY, hourlyStart, hourlyEnd, targetDeviceId, deviceFieldPairs);
        hourlyStart = hourlyEnd;
      }

      // Align daily windows to IST midnight - ONLY completed 24-hour days
      let dailyStart = new Date(fromDate);
      {
        const dIST = new Date(dailyStart.getTime() + IST_OFFSET_MS);
        dIST.setUTCHours(0, 0, 0, 0);
        dailyStart.setTime(dIST.getTime() - IST_OFFSET_MS);
      }
      while (dailyStart.getTime() + 24 * 60 * 60 * 1000 <= toDate.getTime()) {
        const dailyEnd = new Date(dailyStart.getTime() + 24 * 60 * 60 * 1000);
        await runTelemetryRollup(SnapshotInterval.DAILY, dailyStart, dailyEnd, targetDeviceId, deviceFieldPairs);
        dailyStart = dailyEnd;
      }
    } catch (err) {
      logger.error('Error during higher interval telemetry rollup resync', err);
    }

    return {
      message: 'Telemetry resync completed successfully',
      intervalsProcessed: totalIntervals,
      succeeded,
      failed,
      dateRange: {
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
      },
    };
  }

  async resyncDeviceTelemetry(siteId: number, deviceId: number, options: ResyncTelemetryInput & { userId?: string }) {
    return this.resyncTelemetry(siteId, options, deviceId);
  }
}

