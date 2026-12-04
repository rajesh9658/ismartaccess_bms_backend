import { ReportRepository } from './report.repository';
import { CreateReportInput } from './report.dto';
import { SiteService } from '../site/site.service';

import { prisma } from '../../config/prisma';
import { NotFoundError } from '../../common/errors/HttpErrors';
import { ReportScope, SnapshotInterval, ReportStatus } from '../../generated/prisma/client';
import { generatePDF } from './pdf.generator';
import logger from '../../common/utils/logger';
import fs from 'fs';
import path from 'path';
import { env } from '../../config/env';

const siteService = new SiteService();


/**
 * Report service - business logic layer
 */
export class ReportService {
  private repository: ReportRepository;

  constructor() {
    this.repository = new ReportRepository();
  }

  async createReport(siteId: number, data: CreateReportInput, userId?: string) {
    await siteService.findById(siteId);

    // Validate scopeEntityId belongs to this site
    if (data.scope === ReportScope.DEVICE) {
      const dev = await prisma.device.findFirst({
        where: { id: Number(data.scopeEntityId), siteId, isActive: true },
      });
      if (!dev) {
        throw new NotFoundError(`Device ${data.scopeEntityId} does not belong to site ${siteId}`, 'DEVICE_NOT_FOUND');
      }
    } else if (data.scope === ReportScope.BUILDING) {
      const bld = await prisma.building.findFirst({
        where: { id: Number(data.scopeEntityId), siteId },
      });
      if (!bld) {
        throw new NotFoundError(`Building ${data.scopeEntityId} does not belong to site ${siteId}`, 'BUILDING_NOT_FOUND');
      }
    } else if (data.scope === ReportScope.AREA) {
      const ar = await prisma.area.findFirst({
        where: { id: Number(data.scopeEntityId), siteId },
      });
      if (!ar) {
        throw new NotFoundError(`Area ${data.scopeEntityId} does not belong to site ${siteId}`, 'AREA_NOT_FOUND');
      }
    } else if (data.scope === ReportScope.ENERGY_GROUP) {
      const eg = await prisma.energyGroup.findFirst({
        where: { id: Number(data.scopeEntityId), siteId },
      });
      if (!eg) {
        throw new NotFoundError(`Energy group ${data.scopeEntityId} does not belong to site ${siteId}`, 'ENERGY_GROUP_NOT_FOUND');
      }
    }

    const report = await this.repository.create({
      ...data,
      siteId,
      requestedByUserId: userId,
    });
    
    // Start async generation
    setImmediate(() => {
      this.generateReportContent(report.id, siteId).catch(error => {
        logger.error(`Async report generation failed`, { reportId: report.id, error });
      });
    });
    
    return {
      reportId: report.id,
      status: ReportStatus.PENDING,
      message: 'Report generation started',
    };
  }
  
  private async generateReportContent(reportId: number, siteId: number) {
    try {
      // Update status to GENERATING
      await this.repository.updateStatus(reportId, ReportStatus.GENERATING);
      
      const report = await this.repository.findById(reportId, siteId);
      if (!report) {
        throw new Error(`Report ${reportId} not found`);
      }
      
      // Determine devices in scope
      let deviceIds: number[] = [];
      
      switch (report.scope) {
        case ReportScope.SITE:
          const devices = await prisma.device.findMany({
            where: { siteId, isActive: true },
            select: { id: true },
          });
          deviceIds = devices.map(d => d.id);
          break;
          
        case ReportScope.BUILDING:
          const buildingDevices = await prisma.device.findMany({
            where: { siteId, buildingId: Number(report.scopeEntityId), isActive: true },
            select: { id: true },
          });
          deviceIds = buildingDevices.map(d => d.id);
          break;
          
        case ReportScope.AREA:
          const areaDevices = await prisma.device.findMany({
            where: { siteId, areaId: Number(report.scopeEntityId), isActive: true },
            select: { id: true },
          });
          deviceIds = areaDevices.map(d => d.id);
          break;
          
        case ReportScope.DEVICE:
          deviceIds = [Number(report.scopeEntityId)];
          break;
          
        case ReportScope.ENERGY_GROUP:
          const energyGroupDevices = await prisma.device.findMany({
            where: { siteId, energyGroupId: Number(report.scopeEntityId), isActive: true },
            select: { id: true },
          });
          deviceIds = energyGroupDevices.map(d => d.id);
          break;
      }
      
      // Store device associations
      if (deviceIds.length > 0) {
        await this.repository.addReportDevices(reportId, deviceIds);
      }
      
      // Build generated data
      const generatedData = await this.buildReportData(report, deviceIds);
      
      // Generate PDF
      const site = await siteService.findById(siteId);
      await generatePDF(String(reportId), {
        ...generatedData,
        meta: {
          ...generatedData.meta,
          siteName: site.name,
        },
      });
      
      // Update report with success
      const pdfUrl = `/reports/${reportId}.pdf`;
      await this.repository.updateStatus(reportId, ReportStatus.READY, generatedData, pdfUrl);
      
      logger.info(`Report generation completed`, { reportId, deviceCount: deviceIds.length });
      
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error(`Report generation failed`, { reportId, error: errorMessage });
      await this.repository.updateStatus(reportId, ReportStatus.FAILED, undefined, undefined, errorMessage);
    }
  }
  
  private async buildReportData(report: any, deviceIds: number[]) {
    const devicesWithData = [];
    let energyTotal = 0;
    const energyByGroup = new Map();
    let dgRuntimeTotal = 0;
    let dgCostTotal = 0;
    const dgSessionsList = [];
    
    // 1. Batch fetch all devices with profiles and energy groups
    const devices = await prisma.device.findMany({
      where: { id: { in: deviceIds } },
      include: {
        profile: true,
        energyGroup: true,
      },
    });

    // 2. Batch fetch all daily snapshots for these devices in the report period
    const stringDeviceIds = deviceIds.map((id) => String(id));
    const allSnapshots = await prisma.telemetrySnapshot.findMany({
      where: {
        internalDeviceId: { in: stringDeviceIds },
        interval: SnapshotInterval.DAILY,
        windowStart: { gte: report.periodStart, lte: report.periodEnd },
      },
      orderBy: { windowStart: 'asc' },
    });

    // Map snapshots by internal device ID and field key.
    const snapshotMap = new Map<string, typeof allSnapshots>();
    for (const s of allSnapshots) {
      const key = `${s.internalDeviceId}_${s.fieldKey}`;
      let list = snapshotMap.get(key);
      if (!list) {
        list = [];
        snapshotMap.set(key, list);
      }
      list.push(s);
    }

    // 3. Batch fetch DG sessions for generator devices
    const generatorIds = devices.filter((d) => d.category === 'GENERATOR').map((d) => d.id);
    const dgSessionsByDevice = new Map<number, any[]>();
    if (generatorIds.length > 0) {
      const allDgSessions = await prisma.dgSession.findMany({
        where: {
          deviceId: { in: generatorIds },
          stoppedAt: { not: null },
          startedAt: { gte: report.periodStart, lte: report.periodEnd },
        },
      });
      for (const sess of allDgSessions) {
        let list = dgSessionsByDevice.get(sess.deviceId);
        if (!list) {
          list = [];
          dgSessionsByDevice.set(sess.deviceId, list);
        }
        list.push(sess);
      }
    }

    for (const device of devices) {
      const deviceId = device.id;
      const fieldMappings = (device.profile?.fieldMappings || {}) as Record<string, any>;
      const fields = [];
      
      for (const [fieldKey, fieldDef] of Object.entries(fieldMappings)) {
        if (!fieldDef.graphable) continue;
        
        // Fast in-memory lookup from pre-fetched snapshots
        const snapshots = snapshotMap.get(`${deviceId}_${fieldKey}`) || [];
        
        if (snapshots.length === 0) continue;
        
        // Calculate summary
        const avgValues = snapshots.filter(s => s.avgValue !== null).map(s => s.avgValue!);
        const minValues = snapshots.filter(s => s.minValue !== null).map(s => s.minValue!);
        const maxValues = snapshots.filter(s => s.maxValue !== null).map(s => s.maxValue!);
        
        const summary = {
          avg: avgValues.length > 0 ? avgValues.reduce((a, b) => a + b, 0) / avgValues.length : null,
          min: minValues.length > 0 ? Math.min(...minValues) : null,
          max: maxValues.length > 0 ? Math.max(...maxValues) : null,
          alarmCount: snapshots.reduce((sum, s) => sum + s.alarmCount, 0),
        };
        
        fields.push({
          fieldKey,
          displayName: fieldDef.displayName,
          unit: fieldDef.unit,
          summary,
          snapshots: snapshots.map(s => ({
            windowStart: s.windowStart.toISOString(),
            avgValue: s.avgValue,
            minValue: s.minValue,
            maxValue: s.maxValue,
            alarmState: s.alarmState,
          })),
        });
        
        // Energy accumulation
        if (fieldKey.toUpperCase() === 'KWH' && snapshots.length > 0) {
          const totalKwh = snapshots.reduce((sum, s) => sum + (s.sumValue || 0), 0);
          energyTotal += totalKwh;
          
          const groupName = device.energyGroup?.name || 'Ungrouped';
          if (!energyByGroup.has(groupName)) {
            energyByGroup.set(groupName, { total: 0, devices: [] });
          }
          const group = energyByGroup.get(groupName);
          group.total += totalKwh;
          group.devices.push({ name: device.name, totalKwh });
        }
      }
      
      if (fields.length > 0) {
        devicesWithData.push({
          id: device.id,
          name: device.name,
          category: device.category,
          fields,
        });
      }
      
      // DG session accumulation from batch map
      if (device.category === 'GENERATOR') {
        const dgSessions = dgSessionsByDevice.get(deviceId) || [];
        
        for (const session of dgSessions) {
          dgRuntimeTotal += session.runtimeMinutes || 0;
          dgCostTotal += session.totalCost || 0;
          dgSessionsList.push({
            startedAt: session.startedAt.toISOString(),
            stoppedAt: session.stoppedAt?.toISOString() || '',
            runtimeMinutes: session.runtimeMinutes || 0,
            generatedUnits: session.generatedUnits || 0,
            totalCost: session.totalCost || 0,
          });
        }
      }
    }
    
    // Build energy summary
    const energySummary = energyTotal > 0 ? {
      grandTotalKwh: energyTotal,
      byGroup: Array.from(energyByGroup.entries()).map(([name, data]: [string, any]) => ({
        groupName: name,
        totalKwh: data.total,
        devices: data.devices,
      })),
    } : undefined;
    
    // Build DG summary
    const dgSummary = dgRuntimeTotal > 0 ? {
      totalRuntimeHours: dgRuntimeTotal / 60,
      totalCost: dgCostTotal,
      sessions: dgSessionsList.slice(0, 100), // Limit to last 100 sessions
    } : undefined;
    
    return {
      meta: {
        title: report.title,
        period: {
          from: report.periodStart.toISOString(),
          to: report.periodEnd.toISOString(),
        },
        scope: report.scope,
        generatedAt: new Date().toISOString(),
        deviceCount: devicesWithData.length,
      },
      devices: devicesWithData,
      energySummary,
      dgSummary,
    };
  }
  
  async getReports(
    siteId: number,
    page: number,
    pageSize: number,
    filters?: {
      reportType?: any;
      status?: any;
      from?: Date;
      to?: Date;
    },
    permittedDeviceIds?: number[]
  ) {
    await siteService.findById(siteId);
    const skip = (page - 1) * pageSize;
    return this.repository.findAll(siteId, skip, pageSize, filters, permittedDeviceIds);
  }
  
  async getReportById(siteId: number, reportId: number) {
    await siteService.findById(siteId);
    const report = await this.repository.findById(reportId, siteId);
    if (!report) {
      throw new NotFoundError(`Report ${reportId} not found`, 'REPORT_NOT_FOUND');
    }
    return report;
  }
  
  async deleteReport(siteId: number, reportId: number) {
    await this.getReportById(siteId, reportId);
    
    // Delete PDF file if exists
    const pdfPath = path.join(env.REPORT_OUTPUT_DIR, `${reportId}.pdf`);
    if (fs.existsSync(pdfPath)) {
      fs.unlinkSync(pdfPath);
    }
    
    return this.repository.delete(reportId, siteId);
  }
  
  async downloadPDF(siteId: number, reportId: number): Promise<string> {
    await this.getReportById(siteId, reportId);
    const pdfPath = path.join(env.REPORT_OUTPUT_DIR, `${reportId}.pdf`);
    
    if (!fs.existsSync(pdfPath)) {
      throw new NotFoundError('PDF file not found', 'PDF_NOT_FOUND');
    }
    
    return pdfPath;
  }
}
