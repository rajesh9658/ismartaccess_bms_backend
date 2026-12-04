import { ReportRepository, ReportClaim } from './report.repository';
import { CreateReportInput } from './report.dto';
import { SiteService } from '../site/site.service';

import { prisma } from '../../config/prisma';
import { NotFoundError } from '../../common/errors/HttpErrors';
import { ReportScope, SnapshotInterval, ReportStatus } from '../../generated/prisma/client';
import { generatePDF } from './pdf.generator';
import logger from '../../common/utils/logger';

const siteService = new SiteService();

let activeDrain: Promise<void> | null = null;
let rerunDrain = false;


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

    const processRole = (process.env.PROCESS_ROLE || 'all').toLowerCase();
    if (processRole !== 'web') {
      setImmediate(() => {
        void this.drainPendingReports().catch(error => {
          logger.error('Async report worker failed', { reportId: report.id, error });
        });
      });
    }

    return {
      reportId: report.id,
      status: ReportStatus.PENDING,
      message: 'Report generation started',
    };
  }

  async drainPendingReports(maxJobs = 20): Promise<void> {
    if (activeDrain) {
      rerunDrain = true;
      return activeDrain;
    }

    activeDrain = (async () => {
      do {
        rerunDrain = false;
        let processed = 0;
        while (processed < maxJobs && (await this.processNextReport())) {
          processed++;
        }
      } while (rerunDrain);
    })().finally(() => {
      activeDrain = null;
    });

    return activeDrain;
  }

  static isDraining(): boolean {
    return Boolean(activeDrain);
  }

  static async waitForActiveDrain(): Promise<void> {
    if (activeDrain) {
      await activeDrain;
    }
  }

  async processNextReport(): Promise<boolean> {
    const claim = await this.repository.claimNext();
    if (!claim) {
      return false;
    }

    await this.processClaim(claim);
    return true;
  }

  private async resolveDeviceIds(siteId: number, scope: ReportScope, scopeEntityId: string): Promise<number[]> {
    switch (scope) {
      case ReportScope.SITE: {
        const devices = await prisma.device.findMany({
          where: { siteId, isActive: true },
          select: { id: true },
        });
        return devices.map(d => d.id);
      }
      case ReportScope.BUILDING: {
        const devices = await prisma.device.findMany({
          where: { siteId, buildingId: Number(scopeEntityId), isActive: true },
          select: { id: true },
        });
        return devices.map(d => d.id);
      }
      case ReportScope.AREA: {
        const devices = await prisma.device.findMany({
          where: { siteId, areaId: Number(scopeEntityId), isActive: true },
          select: { id: true },
        });
        return devices.map(d => d.id);
      }
      case ReportScope.DEVICE:
        return [Number(scopeEntityId)];
      case ReportScope.ENERGY_GROUP: {
        const devices = await prisma.device.findMany({
          where: { siteId, energyGroupId: Number(scopeEntityId), isActive: true },
          select: { id: true },
        });
        return devices.map(d => d.id);
      }
      default:
        return [];
    }
  }

  private async processClaim(claim: ReportClaim): Promise<void> {
    const renewTimer = setInterval(() => {
      void this.repository.renewClaim(claim).catch(error => {
        logger.warn('Failed to renew report claim lease', { reportId: claim.id, error });
      });
    }, 60_000);
    renewTimer.unref();

    try {
      const report = await this.repository.findById(claim.id, claim.siteId);
      if (!report) {
        return;
      }

      const deviceIds = await this.resolveDeviceIds(claim.siteId, report.scope, report.scopeEntityId);
      const generatedData = await this.buildReportData(report, deviceIds);
      const site = await siteService.findById(claim.siteId);
      const pdf = await generatePDF({
        ...generatedData,
        meta: {
          ...generatedData.meta,
          siteName: site.name,
        },
      });

      const finished = await this.repository.finishClaim(claim, generatedData as any, pdf, deviceIds);
      if (!finished) {
        logger.warn('Report claim was superseded before completion', { reportId: claim.id });
      } else {
        logger.info('Report generation completed', { reportId: claim.id, deviceCount: deviceIds.length });
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error('Report generation failed', { reportId: claim.id, error: errorMessage });
      await this.repository.failClaim(claim, errorMessage).catch(failError => {
        logger.error('Failed to mark report claim as failed', { reportId: claim.id, error: failError });
      });
    } finally {
      clearInterval(renewTimer);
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
      select: {
        id: true,
        name: true,
        category: true,
        profile: { select: { fieldMappings: true } },
        energyGroup: { select: { name: true } },
      },
    });

    const graphableFieldKeys = Array.from(
      new Set(
        devices.flatMap(d =>
          Object.entries((d.profile?.fieldMappings || {}) as Record<string, any>)
            .filter(([, def]) => Boolean(def?.graphable))
            .map(([key]) => key)
        )
      )
    );

    // 2. Batch fetch all daily snapshots for graphable fields in the report period
    const stringDeviceIds = deviceIds.map((id) => String(id));
    const allSnapshots = graphableFieldKeys.length > 0 && stringDeviceIds.length > 0
      ? await prisma.telemetrySnapshot.findMany({
          where: {
            internalDeviceId: { in: stringDeviceIds },
            interval: SnapshotInterval.DAILY,
            fieldKey: { in: graphableFieldKeys },
            windowStart: { gte: report.periodStart, lte: report.periodEnd },
          },
          select: {
            internalDeviceId: true,
            fieldKey: true,
            windowStart: true,
            avgValue: true,
            minValue: true,
            maxValue: true,
            sumValue: true,
            alarmCount: true,
            alarmState: true,
          },
          orderBy: { windowStart: 'asc' },
        })
      : [];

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
    const dgSessionsByDevice = new Map<number, Array<{
      deviceId: number;
      startedAt: Date;
      stoppedAt: Date | null;
      runtimeMinutes: number | null;
      generatedUnits: number | null;
      totalCost: number | null;
    }>>();
    if (generatorIds.length > 0) {
      const allDgSessions = await prisma.dgSession.findMany({
        where: {
          deviceId: { in: generatorIds },
          stoppedAt: { not: null },
          startedAt: { gte: report.periodStart, lte: report.periodEnd },
        },
        select: {
          deviceId: true,
          startedAt: true,
          stoppedAt: true,
          runtimeMinutes: true,
          generatedUnits: true,
          totalCost: true,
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
    return this.repository.delete(reportId, siteId);
  }

  async downloadPDF(siteId: number, reportId: number): Promise<{ title: string; pdf: Buffer }> {
    const report = await this.getReportById(siteId, reportId);
    const artifact = await this.repository.findPdf(siteId, reportId);

    if (!artifact) {
      throw new NotFoundError('PDF file not found', 'PDF_NOT_FOUND');
    }

    return {
      title: report.title,
      pdf: Buffer.from(artifact.pdf),
    };
  }
}
