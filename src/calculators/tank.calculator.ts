import { ReportCalculator } from '../interfaces/report-calculator.interface';
import { SnapshotInterval } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { TelemetryAggregateRepository } from '../repositories/telemetry-aggregate.repository';

export class TankCalculator implements ReportCalculator {
  private repository: TelemetryAggregateRepository;

  constructor() {
    this.repository = new TelemetryAggregateRepository();
  }

  async generate(
    deviceId: number,
    startDate: Date,
    endDate: Date,
    interval: SnapshotInterval = SnapshotInterval.HOURLY
  ): Promise<any> {
    // 1. Fetch settings for mapping
    const settings = await prisma.deviceSetting.findMany({
      where: { deviceId },
    });

    const isLevelField = (s: any) =>
      /level/i.test(s.displayName) ||
      /level/i.test(s.sochiotFieldName) ||
      ['LEVEL', 'VOLUME'].includes(s.sochiotFieldName || '');

    const isTempField = (s: any) =>
      /temp/i.test(s.displayName) ||
      /temperature/i.test(s.displayName) ||
      /temp/i.test(s.sochiotFieldName) ||
      ['TEMPERATURE', 'TEMP'].includes(s.sochiotFieldName || '');

    const levelKeys = settings.filter(isLevelField).map((s) => s.sochiotFieldName);
    const tempKeys = settings.filter(isTempField).map((s) => s.sochiotFieldName);

    const allKeys = [...new Set([...levelKeys, ...tempKeys])];

    if (allKeys.length === 0) {
      return {
        deviceId,
        startDate,
        endDate,
        interval,
        summary: {
          avgLevel: null,
          minLevel: null,
          maxLevel: null,
          avgTemperature: null,
        },
        data: [],
      };
    }

    const aggregates = await this.repository.findAggregates(
      deviceId,
      allKeys,
      interval,
      startDate,
      endDate
    );

    const groupedByWindow = new Map<string, any[]>();
    for (const agg of aggregates) {
      const timeKey = agg.windowStart.toISOString();
      if (!groupedByWindow.has(timeKey)) {
        groupedByWindow.set(timeKey, []);
      }
      groupedByWindow.get(timeKey)!.push(agg);
    }

    const intervalData: any[] = [];
    
    let sumLevel = 0, countLevel = 0, maxLevel = -Infinity, minLevel = Infinity;
    let sumTemp = 0, countTemp = 0;

    const sortedTimeKeys = Array.from(groupedByWindow.keys()).sort();

    for (const timeKey of sortedTimeKeys) {
      const records = groupedByWindow.get(timeKey) || [];
      const windowStart = new Date(timeKey);
      const windowEnd = records[0]?.windowEnd || new Date(windowStart.getTime());

      const levelRecords = records.filter((r) => levelKeys.includes(r.fieldKey));
      const tempRecords = records.filter((r) => tempKeys.includes(r.fieldKey));

      const levelAverages = levelRecords.map((r) => r.avgValue).filter((v): v is number => v !== null);
      const levelMaxs = levelRecords.map((r) => r.maxValue).filter((v): v is number => v !== null);
      const levelMins = levelRecords.map((r) => r.minValue).filter((v): v is number => v !== null);
      const tempAverages = tempRecords.map((r) => r.avgValue).filter((v): v is number => v !== null);

      const windowLevelAvg = levelAverages.length > 0 ? levelAverages.reduce((a, b) => a + b, 0) / levelAverages.length : null;
      const windowLevelMax = levelMaxs.length > 0 ? Math.max(...levelMaxs) : null;
      const windowLevelMin = levelMins.length > 0 ? Math.min(...levelMins) : null;
      const windowTempAvg = tempAverages.length > 0 ? tempAverages.reduce((a, b) => a + b, 0) / tempAverages.length : null;

      if (windowLevelAvg !== null) {
        sumLevel += windowLevelAvg;
        countLevel++;
      }
      if (windowLevelMax !== null && windowLevelMax > maxLevel) {
        maxLevel = windowLevelMax;
      }
      if (windowLevelMin !== null && windowLevelMin < minLevel) {
        minLevel = windowLevelMin;
      }
      if (windowTempAvg !== null) {
        sumTemp += windowTempAvg;
        countTemp++;
      }

      intervalData.push({
        windowStart,
        windowEnd,
        levelAvg: windowLevelAvg,
        levelMax: windowLevelMax,
        levelMin: windowLevelMin,
        temperatureAvg: windowTempAvg,
      });
    }

    return {
      deviceId,
      startDate,
      endDate,
      interval,
      summary: {
        avgLevel: countLevel > 0 ? sumLevel / countLevel : null,
        maxLevel: maxLevel !== -Infinity ? maxLevel : null,
        minLevel: minLevel !== Infinity ? minLevel : null,
        avgTemperature: countTemp > 0 ? sumTemp / countTemp : null,
      },
      data: intervalData,
    };
  }
}
