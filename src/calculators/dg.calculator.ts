import { ReportCalculator } from '../interfaces/report-calculator.interface';
import { SnapshotInterval } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { TelemetryAggregateRepository } from '../repositories/telemetry-aggregate.repository';

export class DgCalculator implements ReportCalculator {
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

    const isFuelField = (s: any) =>
      /fuel/i.test(s.displayName) ||
      /fuel/i.test(s.sochiotFieldName) ||
      ['FUEL_LEVEL', 'FUEL'].includes(s.sochiotFieldName || '');

    const isLoadField = (s: any) =>
      /load/i.test(s.displayName) ||
      /active power/i.test(s.displayName) ||
      /load/i.test(s.sochiotFieldName) ||
      ['LOAD'].includes(s.sochiotFieldName || '');

    const isBatteryVoltageField = (s: any) =>
      /battery/i.test(s.displayName) ||
      /battery/i.test(s.sochiotFieldName) ||
      ['BATTERY_VOLTAGE', 'BATTERY'].includes(s.sochiotFieldName || '');

    const isVoltageRField = (s: any) =>
      /voltage r/i.test(s.displayName) || /voltage_r/i.test(s.displayName) || ['VOLTAGE_R', '3168', '3,168'].includes(s.sochiotFieldName || '');

    const isVoltageYField = (s: any) =>
      /voltage y/i.test(s.displayName) || /voltage_y/i.test(s.displayName) || ['VOLTAGE_Y', '3169', '3,169'].includes(s.sochiotFieldName || '');

    const isVoltageBField = (s: any) =>
      /voltage b/i.test(s.displayName) || /voltage_b/i.test(s.displayName) || ['VOLTAGE_B', '3170', '3,170'].includes(s.sochiotFieldName || '');

    const isCurrentL1Field = (s: any) =>
      /current l1/i.test(s.displayName) || /current_l1/i.test(s.displayName) || /current r/i.test(s.displayName) || ['CURRENT_R', 'CURRENT_L1'].includes(s.sochiotFieldName || '');

    const isCurrentL2Field = (s: any) =>
      /current l2/i.test(s.displayName) || /current_l2/i.test(s.displayName) || /current y/i.test(s.displayName) || ['CURRENT_Y', 'CURRENT_L2'].includes(s.sochiotFieldName || '');

    const isCurrentL3Field = (s: any) =>
      /current l3/i.test(s.displayName) || /current_l3/i.test(s.displayName) || /current b/i.test(s.displayName) || ['CURRENT_B', 'CURRENT_L3'].includes(s.sochiotFieldName || '');

    const isKvaField = (s: any) =>
      /kva/i.test(s.displayName) ||
      /kva/i.test(s.sochiotFieldName) ||
      ['KVA'].includes(s.sochiotFieldName || '');

    const isKvarField = (s: any) =>
      /kvar/i.test(s.displayName) ||
      /kvar/i.test(s.sochiotFieldName) ||
      ['KVAR'].includes(s.sochiotFieldName || '');

    const isFrequencyField = (s: any) =>
      /frequency/i.test(s.displayName) ||
      /freq/i.test(s.displayName) ||
      /frequency/i.test(s.sochiotFieldName) ||
      ['FREQUENCY', 'FREQ'].includes(s.sochiotFieldName || '');

    const isCoolantTempField = (s: any) =>
      /coolant/i.test(s.displayName) ||
      /coolant/i.test(s.sochiotFieldName) ||
      ['COOLANT_TEMP', 'COOLANT_TEMPERATURE'].includes(s.sochiotFieldName || '');

    const isOilTempField = (s: any) =>
      /oil temp/i.test(s.displayName) ||
      /oil_temp/i.test(s.displayName) ||
      /oil/i.test(s.sochiotFieldName) && /temp/i.test(s.sochiotFieldName) ||
      ['OIL_TEMP', 'ENGINE_OIL_TEMP'].includes(s.sochiotFieldName || '');

    const isOilPressureField = (s: any) =>
      /oil pressure/i.test(s.displayName) ||
      /oil_pressure/i.test(s.displayName) ||
      /pressure/i.test(s.displayName) && !/coolant/i.test(s.displayName) ||
      ['OIL_PRESSURE'].includes(s.sochiotFieldName || '');

    const runHoursKeys = settings.filter(isRunHoursField).map((s) => s.sochiotFieldName);
    const fuelKeys = settings.filter(isFuelField).map((s) => s.sochiotFieldName);
    const loadKeys = settings.filter(isLoadField).map((s) => s.sochiotFieldName);
    const batteryKeys = settings.filter(isBatteryVoltageField).map((s) => s.sochiotFieldName);
    const vRKeys = settings.filter(isVoltageRField).map((s) => s.sochiotFieldName);
    const vYKeys = settings.filter(isVoltageYField).map((s) => s.sochiotFieldName);
    const vBKeys = settings.filter(isVoltageBField).map((s) => s.sochiotFieldName);
    const iL1Keys = settings.filter(isCurrentL1Field).map((s) => s.sochiotFieldName);
    const iL2Keys = settings.filter(isCurrentL2Field).map((s) => s.sochiotFieldName);
    const iL3Keys = settings.filter(isCurrentL3Field).map((s) => s.sochiotFieldName);
    const kvaKeys = settings.filter(isKvaField).map((s) => s.sochiotFieldName);
    const kvarKeys = settings.filter(isKvarField).map((s) => s.sochiotFieldName);
    const freqKeys = settings.filter(isFrequencyField).map((s) => s.sochiotFieldName);
    const coolantTempKeys = settings.filter(isCoolantTempField).map((s) => s.sochiotFieldName);
    const oilTempKeys = settings.filter(isOilTempField).map((s) => s.sochiotFieldName);
    const oilPressureKeys = settings.filter(isOilPressureField).map((s) => s.sochiotFieldName);

    const allKeys = [
      ...new Set([
        ...runHoursKeys,
        ...fuelKeys,
        ...loadKeys,
        ...batteryKeys,
        ...vRKeys,
        ...vYKeys,
        ...vBKeys,
        ...iL1Keys,
        ...iL2Keys,
        ...iL3Keys,
        ...kvaKeys,
        ...kvarKeys,
        ...freqKeys,
        ...coolantTempKeys,
        ...oilTempKeys,
        ...oilPressureKeys,
      ]),
    ];

    if (allKeys.length === 0) {
      return {
        deviceId,
        startDate,
        endDate,
        interval,
        summary: {
          runtimeMinutes: 0,
          fuelConsumption: 0,
          avgLoad: 0,
          peakLoad: 0,
          oilPressureAvg: 0,
          coolantTempAvg: 0,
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
    
    let sumLoad = 0, countLoad = 0, peakLoad = 0;
    let sumOilPressure = 0, countOilPressure = 0;
    let sumCoolantTemp = 0, countCoolantTemp = 0;
    
    let prevRunHours: number | null = null;
    let prevFuelLevel: number | null = null;

    const sortedTimeKeys = Array.from(groupedByWindow.keys()).sort();

    for (const timeKey of sortedTimeKeys) {
      const records = groupedByWindow.get(timeKey) || [];
      const windowStart = new Date(timeKey);
      const windowEnd = records[0]?.windowEnd || new Date(windowStart.getTime());

      // Filter by type
      const runHoursRecords = records.filter((r) => runHoursKeys.includes(r.fieldKey));
      const fuelRecords = records.filter((r) => fuelKeys.includes(r.fieldKey));
      const loadRecords = records.filter((r) => loadKeys.includes(r.fieldKey));
      const batteryRecords = records.filter((r) => batteryKeys.includes(r.fieldKey));
      const vrRecords = records.filter((r) => vRKeys.includes(r.fieldKey));
      const vyRecords = records.filter((r) => vYKeys.includes(r.fieldKey));
      const vbRecords = records.filter((r) => vBKeys.includes(r.fieldKey));
      const iL1Records = records.filter((r) => iL1Keys.includes(r.fieldKey));
      const iL2Records = records.filter((r) => iL2Keys.includes(r.fieldKey));
      const iL3Records = records.filter((r) => iL3Keys.includes(r.fieldKey));
      const kvaRecords = records.filter((r) => kvaKeys.includes(r.fieldKey));
      const kvarRecords = records.filter((r) => kvarKeys.includes(r.fieldKey));
      const freqRecords = records.filter((r) => freqKeys.includes(r.fieldKey));
      const coolantTempRecords = records.filter((r) => coolantTempKeys.includes(r.fieldKey));
      const oilTempRecords = records.filter((r) => oilTempKeys.includes(r.fieldKey));
      const oilPressureRecords = records.filter((r) => oilPressureKeys.includes(r.fieldKey));

      const runHoursValues = runHoursRecords.map((r) => r.lastValue).filter((v): v is number => v !== null);
      const runHoursOpeningValues = runHoursRecords.map((r) => r.firstValue).filter((v): v is number => v !== null);
      const fuelValues = fuelRecords.map((r) => r.lastValue).filter((v): v is number => v !== null);
      const fuelOpeningValues = fuelRecords.map((r) => r.firstValue).filter((v): v is number => v !== null);
      
      const loadValues = loadRecords.map((r) => r.avgValue).filter((v): v is number => v !== null);
      const loadMaxs = loadRecords.map((r) => r.maxValue).filter((v): v is number => v !== null);
      
      const batteryValues = batteryRecords.map((r) => r.avgValue).filter((v): v is number => v !== null);
      const vrValues = vrRecords.map((r) => r.avgValue).filter((v): v is number => v !== null);
      const vyValues = vyRecords.map((r) => r.avgValue).filter((v): v is number => v !== null);
      const vbValues = vbRecords.map((r) => r.avgValue).filter((v): v is number => v !== null);
      const iL1Values = iL1Records.map((r) => r.avgValue).filter((v): v is number => v !== null);
      const iL2Values = iL2Records.map((r) => r.avgValue).filter((v): v is number => v !== null);
      const iL3Values = iL3Records.map((r) => r.avgValue).filter((v): v is number => v !== null);
      const kvaValues = kvaRecords.map((r) => r.avgValue).filter((v): v is number => v !== null);
      const kvarValues = kvarRecords.map((r) => r.avgValue).filter((v): v is number => v !== null);
      const freqValues = freqRecords.map((r) => r.avgValue).filter((v): v is number => v !== null);
      const coolantValues = coolantTempRecords.map((r) => r.avgValue).filter((v): v is number => v !== null);
      const oilTempValues = oilTempRecords.map((r) => r.avgValue).filter((v): v is number => v !== null);
      const oilValues = oilPressureRecords.map((r) => r.avgValue).filter((v): v is number => v !== null);

      const windowRunHours = runHoursValues.length > 0 ? runHoursValues[runHoursValues.length - 1] : null;
      let windowRunHoursOpening = prevRunHours !== null ? prevRunHours : (runHoursOpeningValues.length > 0 ? runHoursOpeningValues[0] : null);
      const windowFuelLevel = fuelValues.length > 0 ? fuelValues[fuelValues.length - 1] : null;
      let windowFuelLevelOpening = prevFuelLevel !== null ? prevFuelLevel : (fuelOpeningValues.length > 0 ? fuelOpeningValues[0] : null);
      
      if (windowRunHours !== null) prevRunHours = windowRunHours;
      if (windowFuelLevel !== null) prevFuelLevel = windowFuelLevel;
      const windowLoadAvg = loadValues.length > 0 ? loadValues.reduce((a, b) => a + b, 0) / loadValues.length : null;
      const windowLoadMax = loadMaxs.length > 0 ? Math.max(...loadMaxs) : null;
      
      const windowBattery = batteryValues.length > 0 ? batteryValues[0] : null;
      const windowVR = vrValues.length > 0 ? vrValues[0] : null;
      const windowVY = vyValues.length > 0 ? vyValues[0] : null;
      const windowVB = vbValues.length > 0 ? vbValues[0] : null;
      const windowIL1 = iL1Values.length > 0 ? iL1Values[0] : null;
      const windowIL2 = iL2Values.length > 0 ? iL2Values[0] : null;
      const windowIL3 = iL3Values.length > 0 ? iL3Values[0] : null;
      const windowKva = kvaValues.length > 0 ? kvaValues[0] : null;
      const windowKvar = kvarValues.length > 0 ? kvarValues[0] : null;
      const windowFreq = freqValues.length > 0 ? freqValues[0] : null;
      const windowCoolant = coolantValues.length > 0 ? coolantValues[0] : null;
      const windowOilTemp = oilTempValues.length > 0 ? oilTempValues[0] : null;
      const windowOilAvg = oilValues.length > 0 ? oilValues.reduce((a, b) => a + b, 0) / oilValues.length : null;

      // Accumulate for summary
      if (windowLoadAvg !== null) {
        sumLoad += windowLoadAvg;
        countLoad++;
      }
      if (windowLoadMax !== null && windowLoadMax > peakLoad) {
        peakLoad = windowLoadMax;
      }
      if (windowOilAvg !== null) {
        sumOilPressure += windowOilAvg;
        countOilPressure++;
      }
      if (windowCoolant !== null) {
        sumCoolantTemp += windowCoolant;
        countCoolantTemp++;
      }

      intervalData.push({
        windowStart,
        windowEnd,
        runHours: windowRunHours,
        runHoursOpening: windowRunHoursOpening,
        fuelLevel: windowFuelLevel,
        fuelLevelOpening: windowFuelLevelOpening,
        loadAvg: windowLoadAvg,
        loadMax: windowLoadMax,
        batteryVoltage: windowBattery,
        voltageR: windowVR,
        voltageY: windowVY,
        voltageB: windowVB,
        currentL1: windowIL1,
        currentL2: windowIL2,
        currentL3: windowIL3,
        powerKva: windowKva,
        powerKvar: windowKvar,
        frequency: windowFreq,
        coolantTemp: windowCoolant,
        oilTemp: windowOilTemp,
        oilPressureAvg: windowOilAvg,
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

    // Calculate Fuel Consumption: First Fuel Level - Last Fuel Level (can be liters or %)
    let fuelConsumption = 0;
    const fuelAggregates = aggregates.filter((r) => fuelKeys.includes(r.fieldKey));
    if (fuelAggregates.length > 0) {
      const sortedFuel = [...fuelAggregates].sort((a, b) => a.windowStart.getTime() - b.windowStart.getTime());
      const firstFuel = sortedFuel.find((r) => r.firstValue !== null)?.firstValue ?? null;
      const lastFuel = [...sortedFuel].reverse().find((r) => r.lastValue !== null)?.lastValue ?? null;

      if (firstFuel !== null && lastFuel !== null) {
        fuelConsumption = Math.max(0, firstFuel - lastFuel);
      }
    }

    return {
      deviceId,
      startDate,
      endDate,
      interval,
      summary: {
        runtimeMinutes,
        fuelConsumption,
        avgLoad: countLoad > 0 ? sumLoad / countLoad : null,
        peakLoad: peakLoad !== 0 ? peakLoad : null,
        oilPressureAvg: countOilPressure > 0 ? sumOilPressure / countOilPressure : null,
        coolantTempAvg: countCoolantTemp > 0 ? sumCoolantTemp / countCoolantTemp : null,
      },
      data: intervalData,
    };
  }
}
