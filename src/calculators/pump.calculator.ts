import { ReportCalculator } from '../interfaces/report-calculator.interface';
import { SnapshotInterval } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { TelemetryAggregateRepository } from '../repositories/telemetry-aggregate.repository';

export class PumpCalculator implements ReportCalculator {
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

    const isRunHoursField = (s: any) =>
      /run_hours/i.test(s.displayName) ||
      /run hours/i.test(s.displayName) ||
      /runtime/i.test(s.displayName) ||
      /run_hours/i.test(s.sochiotFieldName) ||
      ['RUN_HOURS', 'RUN_TIME'].includes(s.sochiotFieldName || '');

    const isFlowField = (s: any) =>
      /flow/i.test(s.displayName) ||
      /flow/i.test(s.sochiotFieldName) ||
      ['FLOW_RATE', 'FLOW'].includes(s.sochiotFieldName || '');

    const isCurrentField = (s: any) =>
      /current/i.test(s.displayName) ||
      /current/i.test(s.sochiotFieldName) ||
      ['CURRENT', 'CURRENT_R', 'CURRENT_Y', 'CURRENT_B'].includes(s.sochiotFieldName || '');

    const isPressureField = (s: any) =>
      /pressure/i.test(s.displayName) ||
      /pressure/i.test(s.sochiotFieldName) ||
      ['PRESSURE'].includes(s.sochiotFieldName || '');

    const runHoursKeys = settings.filter(isRunHoursField).map((s) => s.sochiotFieldName);
    const flowKeys = settings.filter(isFlowField).map((s) => s.sochiotFieldName);
    const currentKeys = settings.filter(isCurrentField).map((s) => s.sochiotFieldName);
    const pressureKeys = settings.filter(isPressureField).map((s) => s.sochiotFieldName);

    const allKeys = [...new Set([...runHoursKeys, ...flowKeys, ...currentKeys, ...pressureKeys])];

    if (allKeys.length === 0) {
      return {
        deviceId,
        startDate,
        endDate,
        interval,
        summary: {
          runtimeMinutes: 0,
          avgFlowRate: null,
          avgCurrent: null,
          avgPressure: null,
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
    
    let sumFlow = 0, countFlow = 0;
    let sumCurrent = 0, countCurrent = 0;
    let sumPressure = 0, countPressure = 0;

    const sortedTimeKeys = Array.from(groupedByWindow.keys()).sort();

    for (const timeKey of sortedTimeKeys) {
      const records = groupedByWindow.get(timeKey) || [];
      const windowStart = new Date(timeKey);
      const windowEnd = records[0]?.windowEnd || new Date(windowStart.getTime());

      const runHoursRecords = records.filter((r) => runHoursKeys.includes(r.fieldKey));
      const flowRecords = records.filter((r) => flowKeys.includes(r.fieldKey));
      const currentRecords = records.filter((r) => currentKeys.includes(r.fieldKey));
      const pressureRecords = records.filter((r) => pressureKeys.includes(r.fieldKey));

      const runHoursValues = runHoursRecords.map((r) => r.lastValue).filter((v): v is number => v !== null);
      const flowValues = flowRecords.map((r) => r.avgValue).filter((v): v is number => v !== null);
      const currentValues = currentRecords.map((r) => r.avgValue).filter((v): v is number => v !== null);
      const pressureValues = pressureRecords.map((r) => r.avgValue).filter((v): v is number => v !== null);

      const windowRunHours = runHoursValues.length > 0 ? runHoursValues[runHoursValues.length - 1] : null;
      const windowFlowAvg = flowValues.length > 0 ? flowValues.reduce((a, b) => a + b, 0) / flowValues.length : null;
      const windowCurrentAvg = currentValues.length > 0 ? currentValues.reduce((a, b) => a + b, 0) / currentValues.length : null;
      const windowPressureAvg = pressureValues.length > 0 ? pressureValues.reduce((a, b) => a + b, 0) / pressureValues.length : null;

      if (windowFlowAvg !== null) {
        sumFlow += windowFlowAvg;
        countFlow++;
      }
      if (windowCurrentAvg !== null) {
        sumCurrent += windowCurrentAvg;
        countCurrent++;
      }
      if (windowPressureAvg !== null) {
        sumPressure += windowPressureAvg;
        countPressure++;
      }

      intervalData.push({
        windowStart,
        windowEnd,
        runHours: windowRunHours,
        flowRateAvg: windowFlowAvg,
        currentAvg: windowCurrentAvg,
        pressureAvg: windowPressureAvg,
      });
    }

    // Calculate Runtime: (Last Run Hours - First Run Hours) * 60 minutes
    let runtimeMinutes = 0;
    const runHoursAggregates = aggregates.filter((r) => runHoursKeys.includes(r.fieldKey));
    if (runHoursAggregates.length > 0) {
      const sortedRunHours = [...runHoursAggregates].sort((a, b) => a.windowStart.getTime() - b.windowStart.getTime());
      const firstRunHours = sortedRunHours.find((r) => r.firstValue !== null)?.firstValue ?? null;
      const lastRunHours = [...sortedRunHours].reverse().find((r) => r.lastValue !== null)?.lastValue ?? null;

      if (firstRunHours !== null && lastRunHours !== null) {
        runtimeMinutes = Math.max(0, (lastRunHours - firstRunHours) * 60);
      }
    }

    return {
      deviceId,
      startDate,
      endDate,
      interval,
      summary: {
        runtimeMinutes,
        avgFlowRate: countFlow > 0 ? sumFlow / countFlow : null,
        avgCurrent: countCurrent > 0 ? sumCurrent / countCurrent : null,
        avgPressure: countPressure > 0 ? sumPressure / countPressure : null,
      },
      data: intervalData,
    };
  }
}
