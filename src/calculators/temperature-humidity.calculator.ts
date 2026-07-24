import { ReportCalculator } from '../interfaces/report-calculator.interface';
import { SnapshotInterval } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { TelemetryAggregateRepository } from '../repositories/telemetry-aggregate.repository';

export class TemperatureHumidityCalculator implements ReportCalculator {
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

    const isTempField = (s: any) =>
      /temperature/i.test(s.displayName) ||
      /temp/i.test(s.displayName) ||
      /temp/i.test(s.sochiotFieldName) ||
      ['TEMPERATURE', 'TEMP'].includes(s.sochiotFieldName || '');

    const isHumidityField = (s: any) =>
      /humidity/i.test(s.displayName) ||
      /humidity/i.test(s.sochiotFieldName) ||
      ['HUMIDITY', 'HUM'].includes(s.sochiotFieldName || '');

    const tempKeys = settings.filter(isTempField).map((s) => s.sochiotFieldName);
    const humidityKeys = settings.filter(isHumidityField).map((s) => s.sochiotFieldName);

    const allKeys = [...new Set([...tempKeys, ...humidityKeys])];

    if (allKeys.length === 0) {
      return {
        deviceId,
        startDate,
        endDate,
        interval,
        summary: {
          avgTemperature: null,
          maxTemperature: null,
          minTemperature: null,
          avgHumidity: null,
        },
        data: [],
      };
    }

    // 2. Fetch aggregate data from database
    const aggregates = await this.repository.findAggregates(
      deviceId,
      allKeys,
      interval,
      startDate,
      endDate
    );

    // 3. Fetch latest AQI deviation range for the device's site
    const device = await prisma.device.findUnique({ where: { id: deviceId }, select: { siteId: true } });
    let targetMinTemp = 4.0;
    let targetMaxTemp = 6.0;
    if (device) {
      const range = device.siteId ? await prisma.aqiDeviationRange.findFirst({
        where: { siteId: device.siteId, createdAt: { lte: endDate } },
        orderBy: { createdAt: 'desc' }
      }) : null;
      if (range) {
        targetMinTemp = range.minTemp;
        targetMaxTemp = range.maxTemp;
      }
    }

    // Group aggregates by windowStart
    const groupedByWindow = new Map<string, any[]>();
    for (const agg of aggregates) {
      const timeKey = agg.windowStart.toISOString();
      if (!groupedByWindow.has(timeKey)) {
        groupedByWindow.set(timeKey, []);
      }
      groupedByWindow.get(timeKey)!.push(agg);
    }

    const intervalData: any[] = [];
    
    // Track metrics for summary
    let sumTemp = 0, countTemp = 0, maxTemp = -Infinity, minTemp = Infinity;
    let sumHumidity = 0, countHumidity = 0;

    const sortedTimeKeys = Array.from(groupedByWindow.keys()).sort();

    for (const timeKey of sortedTimeKeys) {
      const records = groupedByWindow.get(timeKey) || [];
      const windowStart = new Date(timeKey);
      const windowEnd = records[0]?.windowEnd || new Date(windowStart.getTime());

      // Filter by type
      const tempRecords = records.filter((r) => tempKeys.includes(r.fieldKey));
      const humidityRecords = records.filter((r) => humidityKeys.includes(r.fieldKey));

      const tempAverages = tempRecords.map((r) => r.avgValue).filter((v): v is number => v !== null);
      const tempMaxs = tempRecords.map((r) => r.maxValue).filter((v): v is number => v !== null);
      const tempMins = tempRecords.map((r) => r.minValue).filter((v): v is number => v !== null);
      const humidityAverages = humidityRecords.map((r) => r.avgValue).filter((v): v is number => v !== null);

      const windowTempAvg = tempAverages.length > 0 ? tempAverages.reduce((a, b) => a + b, 0) / tempAverages.length : null;
      const windowTempMax = tempMaxs.length > 0 ? Math.max(...tempMaxs) : null;
      const windowTempMin = tempMins.length > 0 ? Math.min(...tempMins) : null;
      const windowHumidityAvg = humidityAverages.length > 0 ? humidityAverages.reduce((a, b) => a + b, 0) / humidityAverages.length : null;

      // Accumulate for summary
      if (windowTempAvg !== null) {
        sumTemp += windowTempAvg;
        countTemp++;
      }
      if (windowTempMax !== null && windowTempMax > maxTemp) {
        maxTemp = windowTempMax;
      }
      if (windowTempMin !== null && windowTempMin < minTemp) {
        minTemp = windowTempMin;
      }
      if (windowHumidityAvg !== null) {
        sumHumidity += windowHumidityAvg;
        countHumidity++;
      }

      let deviationTemp = null;
      if (windowTempAvg !== null) {
        if (windowTempAvg > targetMaxTemp) {
          deviationTemp = windowTempAvg - targetMaxTemp;
        } else if (windowTempAvg < targetMinTemp) {
          deviationTemp = windowTempAvg - targetMinTemp;
        } else {
          deviationTemp = 0;
        }
      }

      intervalData.push({
        windowStart,
        windowEnd,
        temperatureAvg: windowTempAvg,
        temperatureMax: windowTempMax,
        temperatureMin: windowTempMin,
        humidityAvg: windowHumidityAvg,
        deviationTemp,
      });
    }

    return {
      deviceId,
      startDate,
      endDate,
      interval,
      summary: {
        avgTemperature: countTemp > 0 ? sumTemp / countTemp : null,
        maxTemperature: maxTemp !== -Infinity ? maxTemp : null,
        minTemperature: minTemp !== Infinity ? minTemp : null,
        avgHumidity: countHumidity > 0 ? sumHumidity / countHumidity : null,
        targetMinTemp: targetMinTemp,
        targetMaxTemp: targetMaxTemp,
      },
      data: intervalData,
    };
  }
}
