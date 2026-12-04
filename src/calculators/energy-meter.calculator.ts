import { ReportCalculator } from '../interfaces/report-calculator.interface';
import { SnapshotInterval } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { TelemetrySnapshotRepository } from '../repositories/telemetry-snapshot.repository';

export class EnergyMeterCalculator implements ReportCalculator {
  private repository: TelemetrySnapshotRepository;

  constructor(repository = new TelemetrySnapshotRepository()) {
    this.repository = repository;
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

    const isVoltageRField = (s: any) =>
      /voltage r/i.test(s.displayName) || /voltage_r/i.test(s.displayName) || ['3168', '3,168'].includes(s.sochiotFieldName || '');

    const isVoltageYField = (s: any) =>
      /voltage y/i.test(s.displayName) || /voltage_y/i.test(s.displayName) || ['3169', '3,169'].includes(s.sochiotFieldName || '');

    const isVoltageBField = (s: any) =>
      /voltage b/i.test(s.displayName) || /voltage_b/i.test(s.displayName) || ['3170', '3,170'].includes(s.sochiotFieldName || '');

    const isCurrentRField = (s: any) =>
      /current r/i.test(s.displayName) || /current_r/i.test(s.displayName) || /current l1/i.test(s.displayName) || ['CURRENT_R', 'CURRENT_L1'].includes(s.sochiotFieldName || '');

    const isCurrentYField = (s: any) =>
      /current y/i.test(s.displayName) || /current_y/i.test(s.displayName) || /current l2/i.test(s.displayName) || ['CURRENT_Y', 'CURRENT_L2'].includes(s.sochiotFieldName || '');

    const isCurrentBField = (s: any) =>
      /current b/i.test(s.displayName) || /current_b/i.test(s.displayName) || /current l3/i.test(s.displayName) || ['CURRENT_B', 'CURRENT_L3'].includes(s.sochiotFieldName || '');

    const isVoltageGeneralField = (s: any) =>
      /voltage/i.test(s.displayName) || /voltage/i.test(s.sochiotFieldName) || ['VOLTAGE'].includes(s.sochiotFieldName || '');

    const isCurrentGeneralField = (s: any) =>
      /current/i.test(s.displayName) || /current/i.test(s.sochiotFieldName) || ['CURRENT', '3173', '3,173'].includes(s.sochiotFieldName || '');

    const isPfField = (s: any) =>
      /power factor/i.test(s.displayName) ||
      /pf/i.test(s.displayName) ||
      /power factor/i.test(s.sochiotFieldName) ||
      ['3174', '3,174'].includes(s.sochiotFieldName || '');

    const normalizedSettingText = (s: any) =>
      `${s.displayName || ''} ${s.sochiotFieldName || ''} ${s.unit || ''}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();

    const isMaximumDemandField = (s: any) =>
      /\b(max|maximum)\b.*\b(dmd|demand)\b/.test(normalizedSettingText(s));

    const isKvahField = (s: any) => {
      if (isMaximumDemandField(s)) return false;
      const text = normalizedSettingText(s);
      const unit = String(s.unit || '').trim().toUpperCase();
      // Display-name semantics win when legacy settings contain an incorrect unit.
      if (/\breactive energy\b/.test(text)) return false;
      return /\bapparent energy\b/.test(text) || unit === 'KVAH' || /\bkvah\b/.test(text) ||
        ['3184', '3,184', 'KVAH'].includes(s.sochiotFieldName || '');
    };

    const isEnergyField = (s: any) => {
      if (isMaximumDemandField(s) || isKvahField(s)) return false;
      const text = normalizedSettingText(s);
      const unit = String(s.unit || '').trim().toUpperCase();
      if (/\b(reactive|apparent) energy\b/.test(text) || unit === 'KVARH') return false;
      return unit === 'KWH' || /\bactive energy\b/.test(text) ||
        ['3151', '3,151', 'KWH'].includes(s.sochiotFieldName || '');
    };

    const isDemandField = (s: any) =>
      isMaximumDemandField(s) ||
      /demand/i.test(s.displayName) ||
      /\bdmd\b/.test(normalizedSettingText(s)) ||
      /power/i.test(s.displayName) ||
      /load/i.test(s.displayName) ||
      ['ACTIVE_POWER', 'LOAD'].includes(s.sochiotFieldName || '');

    const vRKeys = settings.filter(isVoltageRField).map((s) => s.sochiotFieldName);
    const vYKeys = settings.filter(isVoltageYField).map((s) => s.sochiotFieldName);
    const vBKeys = settings.filter(isVoltageBField).map((s) => s.sochiotFieldName);
    
    const iRKeys = settings.filter(isCurrentRField).map((s) => s.sochiotFieldName);
    const iYKeys = settings.filter(isCurrentYField).map((s) => s.sochiotFieldName);
    const iBKeys = settings.filter(isCurrentBField).map((s) => s.sochiotFieldName);

    const vGenKeys = settings.filter(isVoltageGeneralField).map((s) => s.sochiotFieldName);
    const iGenKeys = settings.filter(isCurrentGeneralField).map((s) => s.sochiotFieldName);

    const pfKeys = settings.filter(isPfField).map((s) => s.sochiotFieldName);
    const energyKeys = settings.filter(isEnergyField).map((s) => s.sochiotFieldName);
    const kvahKeys = settings.filter(isKvahField).map((s) => s.sochiotFieldName);
    const demandKeys = settings.filter(isDemandField).map((s) => s.sochiotFieldName);

    const allKeys = [
      ...new Set([
        ...vRKeys, ...vYKeys, ...vBKeys, ...vGenKeys,
        ...iRKeys, ...iYKeys, ...iBKeys, ...iGenKeys,
        ...pfKeys, ...energyKeys, ...kvahKeys, ...demandKeys,
      ]),
    ];

    if (allKeys.length === 0) {
      return {
        deviceId,
        startDate,
        endDate,
        interval,
        summary: {
          voltageAvg: 0,
          voltageMin: 0,
          voltageMax: 0,
          currentAvg: 0,
          pfAvg: 0,
          totalEnergyConsumed: 0,
        },
        data: [],
      };
    }

    // 2. Fetch aggregate data from database
    const aggregates = await this.repository.findSnapshots(
      deviceId,
      allKeys,
      interval,
      startDate,
      endDate
    );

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
    
    let sumVoltageAvg = 0, countVoltageAvg = 0;
    let absoluteVoltageMin = Infinity, absoluteVoltageMax = -Infinity;
    let sumCurrentAvg = 0, countCurrentAvg = 0;
    let sumPfAvg = 0, countPfAvg = 0;

    let previousEnergyClosing: number | null = null;
    let previousKvahClosing: number | null = null;

    const sortedTimeKeys = Array.from(groupedByWindow.keys()).sort();

    for (const timeKey of sortedTimeKeys) {
      const records = groupedByWindow.get(timeKey) || [];
      const windowStart = new Date(timeKey);
      const windowEnd = records[0]?.windowEnd || new Date(windowStart.getTime());

      // Filter by type
      const vrRecs = records.filter((r) => vRKeys.includes(r.fieldKey));
      const vyRecs = records.filter((r) => vYKeys.includes(r.fieldKey));
      const vbRecs = records.filter((r) => vBKeys.includes(r.fieldKey));
      const vGenRecs = records.filter((r) => vGenKeys.includes(r.fieldKey));

      const irRecs = records.filter((r) => iRKeys.includes(r.fieldKey));
      const iyRecs = records.filter((r) => iYKeys.includes(r.fieldKey));
      const ibRecs = records.filter((r) => iBKeys.includes(r.fieldKey));
      const iGenRecs = records.filter((r) => iGenKeys.includes(r.fieldKey));

      const pfRecs = records.filter((r) => pfKeys.includes(r.fieldKey));
      const eRecs = records.filter((r) => energyKeys.includes(r.fieldKey));
      const kvahRecs = records.filter((r) => kvahKeys.includes(r.fieldKey));
      const demandRecs = records.filter((r) => demandKeys.includes(r.fieldKey));

      // Calculate values
      const valR = vrRecs[0]?.avgValue ?? null;
      const valY = vyRecs[0]?.avgValue ?? null;
      const valB = vbRecs[0]?.avgValue ?? null;
      const valVGen = vGenRecs[0]?.avgValue ?? null;

      const valIR = irRecs[0]?.avgValue ?? null;
      const valIY = iyRecs[0]?.avgValue ?? null;
      const valIB = ibRecs[0]?.avgValue ?? null;
      const valIGen = iGenRecs[0]?.avgValue ?? null;

      const pfVal = pfRecs[0]?.avgValue ?? null;
      const energyClosing = eRecs[0]?.lastValue ?? null;
      const energyOpening = energyClosing !== null
        ? (previousEnergyClosing ?? eRecs[0]?.firstValue ?? null)
        : null;
      
      const kvahClosing = kvahRecs[0]?.lastValue ?? null;
      const kvahOpening = kvahClosing !== null
        ? (previousKvahClosing ?? kvahRecs[0]?.firstValue ?? null)
        : null;

      if (energyClosing !== null) previousEnergyClosing = energyClosing;
      if (kvahClosing !== null) previousKvahClosing = kvahClosing;

      const energyDelta = eRecs[0]?.sumValue ??
        (energyClosing !== null && energyOpening !== null
          ? (energyClosing < energyOpening ? energyClosing : energyClosing - energyOpening)
          : null);
      const kvahDelta = kvahRecs[0]?.sumValue ??
        (kvahClosing !== null && kvahOpening !== null
          ? (kvahClosing < kvahOpening ? kvahClosing : kvahClosing - kvahOpening)
          : null);

      const demandMax = demandRecs.length > 0 ? Math.max(...demandRecs.map((r) => r.maxValue || 0)) : null;

      // Extract general min/max voltages and currents across all records in this window
      const vAllRecs = [...vrRecs, ...vyRecs, ...vbRecs, ...vGenRecs];
      const iAllRecs = [...irRecs, ...iyRecs, ...ibRecs, ...iGenRecs];

      const vMins = vAllRecs.map((r) => r.minValue).filter((v): v is number => v !== null);
      const vMaxs = vAllRecs.map((r) => r.maxValue).filter((v): v is number => v !== null);
      const iMins = iAllRecs.map((r) => r.minValue).filter((v): v is number => v !== null);
      const iMaxs = iAllRecs.map((r) => r.maxValue).filter((v): v is number => v !== null);

      const windowVoltageAvg = valVGen ?? (valR !== null || valY !== null || valB !== null
        ? ([valR, valY, valB].filter((v) => v !== null) as number[]).reduce((a, b) => a + b, 0) / 3
        : null);

      const windowVoltageMin = vMins.length > 0 ? Math.min(...vMins) : null;
      const windowVoltageMax = vMaxs.length > 0 ? Math.max(...vMaxs) : null;
      
      const windowCurrentAvg = valIGen ?? (valIR !== null || valIY !== null || valIB !== null
        ? ([valIR, valIY, valIB].filter((v) => v !== null) as number[]).reduce((a, b) => a + b, 0) / 3
        : null);

      const windowCurrentMin = iMins.length > 0 ? Math.min(...iMins) : null;
      const windowCurrentMax = iMaxs.length > 0 ? Math.max(...iMaxs) : null;

      // Accumulate for summary
      if (windowVoltageAvg !== null) {
        sumVoltageAvg += windowVoltageAvg;
        countVoltageAvg++;
      }
      if (windowVoltageMin !== null && windowVoltageMin < absoluteVoltageMin) {
        absoluteVoltageMin = windowVoltageMin;
      }
      if (windowVoltageMax !== null && windowVoltageMax > absoluteVoltageMax) {
        absoluteVoltageMax = windowVoltageMax;
      }
      if (windowCurrentAvg !== null) {
        sumCurrentAvg += windowCurrentAvg;
        countCurrentAvg++;
      }
      if (pfVal !== null) {
        sumPfAvg += pfVal;
        countPfAvg++;
      }

      intervalData.push({
        windowStart,
        windowEnd,
        voltageAvg: windowVoltageAvg,
        voltageMin: windowVoltageMin,
        voltageMax: windowVoltageMax,
        voltageR: valR,
        voltageY: valY,
        voltageB: valB,
        currentAvg: windowCurrentAvg,
        currentMin: windowCurrentMin,
        currentMax: windowCurrentMax,
        currentR: valIR,
        currentY: valIY,
        currentB: valIB,
        pfAvg: pfVal,
        closingEnergy: energyClosing,
        openingEnergy: energyOpening,
        energyDelta,
        closingKvah: kvahClosing,
        openingKvah: kvahOpening,
        kvahDelta,
        demandMax,
      });
    }

    // Sum each window's counter change; never add cumulative meter readings.
    const totalEnergyConsumed = intervalData.reduce(
      (total, item) => total + (item.energyDelta ?? 0),
      0
    );

    return {
      deviceId,
      startDate,
      endDate,
      interval,
      summary: {
        voltageAvg: countVoltageAvg > 0 ? sumVoltageAvg / countVoltageAvg : null,
        voltageMin: absoluteVoltageMin !== Infinity ? absoluteVoltageMin : null,
        voltageMax: absoluteVoltageMax !== -Infinity ? absoluteVoltageMax : null,
        currentAvg: countCurrentAvg > 0 ? sumCurrentAvg / countCurrentAvg : null,
        pfAvg: countPfAvg > 0 ? sumPfAvg / countPfAvg : null,
        totalEnergyConsumed,
      },
      data: intervalData,
    };
  }
}
