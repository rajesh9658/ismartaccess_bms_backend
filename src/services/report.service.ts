import { SnapshotInterval, DeviceCategory } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { redis, redisKey } from '../config/redis';
import { ReportCalculatorFactory } from '../factories/report-calculator.factory';
import { NotFoundError } from '../common/errors/HttpErrors';
import logger from '../common/utils/logger';
import * as XLSX from 'xlsx';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export class ReportService {
  /**
   * Helper to retrieve report with Redis caching
   */
  private async getCachedReport(
    type: 'energy' | 'dg' | 'temperature-humidity',
    deviceId: number,
    startDate: Date,
    endDate: Date,
    interval: SnapshotInterval
  ): Promise<any> {
    const startStr = startDate.toISOString();
    const endStr = endDate.toISOString();
    // Version the cache when report calculation semantics change.
    const cacheKey = redisKey('report', 'v4', type, String(deviceId), startStr, endStr, interval);

    try {
      // 1. Try to read from cache
      const cached = await redis.get(cacheKey);
      if (cached) {
        logger.debug(`Cache hit for key: ${cacheKey}`);
        return JSON.parse(cached);
      }
    } catch (err) {
      logger.error('Failed to read from Redis cache:', err);
    }

    // 2. Cache miss, fetch device and run calculator strategy
    const device = await prisma.device.findUnique({
      where: { id: deviceId },
      include: { profile: true },
    });

    if (!device) {
      throw new NotFoundError(`Device with id ${deviceId} not found`, 'DEVICE_NOT_FOUND');
    }

    const calculator = ReportCalculatorFactory.getCalculator(device.category);
    const calculatedReport = await calculator.generate(deviceId, startDate, endDate, interval);
    const reportData = this.convertReportDatesToIST(calculatedReport);

    try {
      // 3. Save to cache with 15 minutes TTL
      await redis.set(cacheKey, JSON.stringify(reportData), 'EX', 15 * 60);
      logger.debug(`Cached report for key: ${cacheKey}`);
    } catch (err) {
      logger.error('Failed to write to Redis cache:', err);
    }

    return reportData;
  }

  async getEnergyReport(
    deviceId: number,
    startDate: Date,
    endDate: Date,
    interval: SnapshotInterval
  ): Promise<any> {
    return this.getCachedReport('energy', deviceId, startDate, endDate, interval);
  }

  async getDgReport(
    deviceId: number,
    startDate: Date,
    endDate: Date,
    interval: SnapshotInterval
  ): Promise<any> {
    return this.getCachedReport('dg', deviceId, startDate, endDate, interval);
  }

  async getTemperatureHumidityReport(
    deviceId: number,
    startDate: Date,
    endDate: Date,
    interval: SnapshotInterval
  ): Promise<any> {
    return this.getCachedReport('temperature-humidity', deviceId, startDate, endDate, interval);
  }

  // ==================== CSV and Excel Export Utilities ====================

  /** Format an instant as ISO-8601 with the explicit IST offset. */
  private toISTISOString(value: Date | string): string {
    const date = value instanceof Date ? value : new Date(value);
    const shifted = new Date(date.getTime() + IST_OFFSET_MS);
    return shifted.toISOString().replace('Z', '+05:30');
  }

  /** Convert report boundary and row timestamps before caching/responding. */
  private convertReportDatesToIST(reportData: any): any {
    return {
      ...reportData,
      startDate: this.toISTISOString(reportData.startDate),
      endDate: this.toISTISOString(reportData.endDate),
      data: Array.isArray(reportData.data)
        ? reportData.data.map((item: any) => ({
            ...item,
            windowStart: this.toISTISOString(item.windowStart),
            windowEnd: this.toISTISOString(item.windowEnd),
          }))
        : reportData.data,
    };
  }

  /**
   * Helper to format an instant as its YYYY-MM-DD date in IST.
   */
  private formatDate(d: Date): string {
    const ist = new Date(d.getTime() + IST_OFFSET_MS);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())}`;
  }

  /**
   * Helper to format a time range as HH:mm - HH:mm in IST.
   */
  private formatTimeRange(start: Date, end: Date): string {
    const startIST = new Date(start.getTime() + IST_OFFSET_MS);
    const endIST = new Date(end.getTime() + IST_OFFSET_MS);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(startIST.getUTCHours())}:${pad(startIST.getUTCMinutes())} - ${pad(endIST.getUTCHours())}:${pad(endIST.getUTCMinutes())}`;
  }

  /**
   * General helper to convert array of arrays (AOA) to CSV string
   */
  private convertToCsv(aoa: any[][]): string {
    return aoa
      .map((row) =>
        row
          .map((cell) => {
            if (cell === null || cell === undefined) return '';
            const cellStr = String(cell).replace(/"/g, '""');
            if (cellStr.includes(',') || cellStr.includes('\n') || cellStr.includes('"')) {
              return `"${cellStr}"`;
            }
            return cellStr;
          })
          .join(',')
      )
      .join('\r\n');
  }

  /**
   * General helper to convert array of arrays (AOA) to Excel xlsx Buffer
   */
  private convertToExcel(aoa: any[][], sheetName: string = 'Sheet1'): Buffer {
    const worksheet = XLSX.utils.aoa_to_sheet(aoa);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
    return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  }

  /**
   * Export Energy Metering Report (CSV/Excel)
   */
  async exportEnergyReport(
    reportData: any,
    format: 'csv' | 'excel' | 'xlsx'
  ): Promise<{ filename: string; contentType: string; data: Buffer | string }> {
    const device = await prisma.device.findUnique({
      where: { id: reportData.deviceId },
      include: { area: true, building: true },
    });

    const rows: any[][] = [];

    // Table Headers (Row 1)
    rows.push([
      'Date',
      'Time',
      'Equipment',
      'Location',
      'Total (KWH)',
      'Total (KVAH)',
      'Maximum Demand',
      'VMax',
      'VMin',
      'IMax',
      'IMIN',
      'Avg. Pf',
      'On Time',
      'Off Time',
      'Closing Reading\r\n(KWH)',
      'Opening Reading\r\n(KWH)',
      'Closing Reading\r\n(KVAH)',
      'Opening Reading\r\n(KVAH)',
      'Status',
    ]);

    // Data rows
    for (const item of reportData.data) {
      const start = new Date(item.windowStart);
      const end = new Date(item.windowEnd);
      
      const totalKwh = item.closingEnergy !== null && item.openingEnergy !== null
        ? Math.max(0, item.closingEnergy - item.openingEnergy)
        : null;

      const totalKvah = item.closingKvah !== null && item.openingKvah !== null
        ? Math.max(0, item.closingKvah - item.openingKvah)
        : null;

      rows.push([
        this.formatDate(start),
        this.formatTimeRange(start, end),
        device?.name || '',
        device?.area?.name || device?.building?.name || '',
        totalKwh !== null ? Number(totalKwh.toFixed(2)) : '',
        totalKvah !== null ? Number(totalKvah.toFixed(2)) : '',
        item.demandMax !== null ? Number(item.demandMax.toFixed(2)) : '',
        item.voltageMax !== null ? Number(item.voltageMax.toFixed(2)) : '',
        item.voltageMin !== null ? Number(item.voltageMin.toFixed(2)) : '',
        item.currentMax !== null ? Number(item.currentMax.toFixed(2)) : '',
        item.currentMin !== null ? Number(item.currentMin.toFixed(2)) : '',
        item.pfAvg !== null ? Number(item.pfAvg.toFixed(4)) : '',
        '60', // Mock 60 mins uptime for HOURLY
        '0',
        item.closingEnergy !== null ? Number(item.closingEnergy.toFixed(2)) : '',
        item.openingEnergy !== null ? Number(item.openingEnergy.toFixed(2)) : '',
        item.closingKvah !== null ? Number(item.closingKvah.toFixed(2)) : '',
        item.openingKvah !== null ? Number(item.openingKvah.toFixed(2)) : '',
        'NORMAL',
      ]);
    }

    const filename = `energy_metering_report_${reportData.deviceId}_${this.formatDate(new Date(reportData.startDate))}`;
    
    if (format === 'csv') {
      return {
        filename: `${filename}.csv`,
        contentType: 'text/csv',
        data: this.convertToCsv(rows),
      };
    } else {
      return {
        filename: `${filename}.xlsx`,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        data: this.convertToExcel(rows, 'Sheet1'),
      };
    }
  }

  /**
   * Export Diesel Generator Report (CSV/Excel)
   */
  async exportDgReport(
    reportData: any,
    reportType: 'summary' | 'parameters',
    format: 'csv' | 'excel' | 'xlsx'
  ): Promise<{ filename: string; contentType: string; data: Buffer | string }> {
    const device = await prisma.device.findUnique({
      where: { id: reportData.deviceId },
      include: { profile: true },
    });

    const rows: any[][] = [];

    // Metadata Headers (Rows 1-5)
    const sochiotId = Array.isArray(device?.sochiotDeviceIds)
      ? (device.sochiotDeviceIds as number[]).join(', ')
      : '';
    rows.push(['Asset ID', device?.serialNumber || sochiotId || '']);
    rows.push(['Genset Name', device?.name || '']);
    rows.push(['Make', device?.profile?.name || '']);
    rows.push(['Capacity', device?.description || '500kVA']);
    rows.push(['Report Type:', reportData.interval]);
    rows.push([]); // Row 6 empty

    if (reportType === 'summary') {
      // Table Headers (Row 7)
      rows.push([
        'Date',
        'Time',
        'Total Run Time (Mins)',
        'Energy Generated(kWH)',
        'Opening (KWH)',
        'Closing (KWH)',
        'Average Loading',
        'No.of Start ',
        'No.of Stop',
        'Total Fuel Consumed',
        'Refill',
        'Opening Fuel reading',
        'Closing Fuel Reading',
        'Specific Fuel consumption',
        'Fuel Pilferage ',
      ]);

      // Data rows
      for (const item of reportData.data) {
        const start = new Date(item.windowStart);
        const end = new Date(item.windowEnd);

        const runtime = item.runHours !== null && item.runHoursOpening !== null
          ? Math.max(0, (item.runHours - item.runHoursOpening) * 60)
          : 0;

        const energyGen = item.closingEnergy !== null && item.openingEnergy !== null
          ? Math.max(0, item.closingEnergy - item.openingEnergy)
          : 0;

        const fuelConsumed = item.fuelLevelOpening !== null && item.fuelLevel !== null
          ? Math.max(0, item.fuelLevelOpening - item.fuelLevel)
          : 0;

        const sfc = fuelConsumed > 0 && energyGen > 0 ? fuelConsumed / energyGen : 0;

        rows.push([
          this.formatDate(start),
          this.formatTimeRange(start, end),
          Math.round(runtime),
          Number(energyGen.toFixed(2)),
          item.openingEnergy !== null ? Number(item.openingEnergy.toFixed(2)) : '',
          item.closingEnergy !== null ? Number(item.closingEnergy.toFixed(2)) : '',
          item.loadAvg !== null ? Number(item.loadAvg.toFixed(2)) : '',
          '0',
          '0',
          Number(fuelConsumed.toFixed(2)),
          '0',
          item.fuelLevelOpening !== null ? Number(item.fuelLevelOpening.toFixed(2)) : '',
          item.fuelLevel !== null ? Number(item.fuelLevel.toFixed(2)) : '',
          Number(sfc.toFixed(2)),
          '0',
        ]);
      }
    } else {
      // Parameters report (Row 7 headers)
      rows.push([
        'Date ',
        'Time',
        'Battery Voltage',
        'Voltage R-Phase',
        'Voltage Y-Phase',
        'Voltage B-Phase',
        'Current L1 ',
        'Current L2',
        'Current L3',
        'Avg. PowerkVA',
        'Avg. kVAR',
        'Frequency',
        'Coolant Temp',
        'Engine Oil Temp.',
        'Oil Pressure',
      ]);

      // Data rows
      for (const item of reportData.data) {
        const start = new Date(item.windowStart);
        const end = new Date(item.windowEnd);

        rows.push([
          this.formatDate(start),
          this.formatTimeRange(start, end),
          item.batteryVoltage !== null ? Number(item.batteryVoltage.toFixed(2)) : '',
          item.voltageR !== null ? Number(item.voltageR.toFixed(2)) : '',
          item.voltageY !== null ? Number(item.voltageY.toFixed(2)) : '',
          item.voltageB !== null ? Number(item.voltageB.toFixed(2)) : '',
          item.currentL1 !== null ? Number(item.currentL1.toFixed(2)) : '',
          item.currentL2 !== null ? Number(item.currentL2.toFixed(2)) : '',
          item.currentL3 !== null ? Number(item.currentL3.toFixed(2)) : '',
          item.powerKva !== null ? Number(item.powerKva.toFixed(2)) : '',
          item.powerKvar !== null ? Number(item.powerKvar.toFixed(2)) : '',
          item.frequency !== null ? Number(item.frequency.toFixed(2)) : '',
          item.coolantTemp !== null ? Number(item.coolantTemp.toFixed(2)) : '',
          item.oilTemp !== null ? Number(item.oilTemp.toFixed(2)) : '',
          item.oilPressureAvg !== null ? Number(item.oilPressureAvg.toFixed(2)) : '',
        ]);
      }
    }

    const filename = `dg_${reportType}_report_${reportData.deviceId}_${this.formatDate(new Date(reportData.startDate))}`;

    if (format === 'csv') {
      return {
        filename: `${filename}.csv`,
        contentType: 'text/csv',
        data: this.convertToCsv(rows),
      };
    } else {
      return {
        filename: `${filename}.xlsx`,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        data: this.convertToExcel(rows, 'Sheet1'),
      };
    }
  }

  /**
   * Export Temperature and Humidity Report (CSV/Excel)
   */
  async exportTemperatureHumidityReport(
    reportData: any,
    format: 'csv' | 'excel' | 'xlsx'
  ): Promise<{ filename: string; contentType: string; data: Buffer | string }> {
    const device = await prisma.device.findUnique({
      where: { id: reportData.deviceId },
      include: { site: true, area: true },
    });

    const rows: any[][] = [];

    // Metadata Headers (Row 1)
    rows.push([
      'Site Name:',
      device?.site?.name || '',
      '',
      'Site Address:',
      device?.site?.address || '',
      'Target Temp:',
      `${reportData.summary?.targetMinTemp ?? 4}°C - ${reportData.summary?.targetMaxTemp ?? 6}°C`,
      '',
      'Target Humidity:',
      '50%',
    ]);

    rows.push([]); // Row 2 empty

    // Table Headers (Row 3)
    rows.push([
      'Sr.No',
      'Zone ',
      'Node',
      'Date',
      'Time',
      'Avg.Temp.',
      'Avg. Humidity',
      'Deviation. Temp',
      'Deviation. Humidity',
    ]);

    // Data rows
    let srNo = 1;
    for (const item of reportData.data) {
      const start = new Date(item.windowStart);
      const end = new Date(item.windowEnd);

      const devTemp = item.deviationTemp;
      const devHum = item.humidityAvg !== null ? item.humidityAvg - 50 : null;

      rows.push([
        srNo++,
        device?.area?.name || '',
        device?.name || '',
        this.formatDate(start),
        this.formatTimeRange(start, end),
        item.temperatureAvg !== null ? Number(item.temperatureAvg.toFixed(2)) : '',
        item.humidityAvg !== null ? Number(item.humidityAvg.toFixed(2)) : '',
        devTemp !== null ? Number(devTemp.toFixed(2)) : '',
        devHum !== null ? Number(devHum.toFixed(2)) : '',
      ]);
    }

    const filename = `temp_humidity_report_${reportData.deviceId}_${this.formatDate(new Date(reportData.startDate))}`;

    if (format === 'csv') {
      return {
        filename: `${filename}.csv`,
        contentType: 'text/csv',
        data: this.convertToCsv(rows),
      };
    } else {
      return {
        filename: `${filename}.xlsx`,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        data: this.convertToExcel(rows, 'Sheet1'),
      };
    }
  }

  /**
   * Resolve deviceId for report categories filtered by scoped sites or devices
   */
  async resolveDeviceIdForCategories(
    categories: DeviceCategory[],
    filter: { siteIds?: number[]; deviceIds?: number[] }
  ): Promise<number | null> {
    const dev = await prisma.device.findFirst({
      where: {
        category: { in: categories },
        isActive: true,
        ...(filter.deviceIds ? { id: { in: filter.deviceIds } } : {}),
        ...(filter.siteIds ? { siteId: { in: filter.siteIds } } : {}),
      },
      select: { id: true },
    });
    return dev?.id ?? null;
  }

  /**
   * Get active site IDs belonging to tenant
   */
  async getSiteIdsForTenant(tenantId: string): Promise<number[]> {
    const sites = await prisma.site.findMany({
      where: { tenantId, isActive: true },
      select: { id: true },
    });
    return sites.map((s) => s.id);
  }
}
