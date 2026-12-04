import { DgRepository } from './dg.repository';
import { StartDgSessionInput, StopDgSessionInput } from './dg.dto';
import { DeviceService } from '../device/device.service';
import { SiteService } from '../site/site.service';
import { NotFoundError, ConflictError } from '../../common/errors/HttpErrors';
import { ActionSource } from '../../generated/prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../common/utils/logger';
import { BMSUser, isSuperAdminUser } from '../../common/utils/api-client';

const deviceService = new DeviceService();
const siteService = new SiteService();

/**
 * DG Session service - business logic layer
 */
export class DgService {
  private repository: DgRepository;

  constructor() {
    this.repository = new DgRepository();
  }

  private async logModuleAction(
    siteId: number,
    deviceId: number,
    action: string,
    source: ActionSource,
    performedByUserId: string | undefined,
    newValue: string,
    succeeded: boolean,
    failureReason: string | null = null
  ) {
    try {
      await prisma.moduleActionLog.create({
        data: {
          siteId,
          deviceId,
          action,
          source,
          performedByUserId,
          newValue,
          succeededAt: succeeded ? new Date() : undefined,
          failedAt: !succeeded ? new Date() : undefined,
          failureReason,
        },
      });
    } catch (logError) {
      logger.error(`Failed to log module action`, { deviceId, action, error: logError });
    }
  }

  async startSession(
    siteId: number,
    deviceId: number,
    data: StartDgSessionInput,
    userId?: string
  ) {
    // Validate device exists and is a GENERATOR
    const device = await deviceService.findById(siteId, deviceId);
    
    if (device.category !== 'GENERATOR') {
      throw new ConflictError(
        `Device ${deviceId} is not a GENERATOR. Current category: ${device.category}`,
        'NOT_GENERATOR'
      );
    }

    // Check for active session
    const activeSession = await this.repository.findActiveSession(deviceId);
    if (activeSession) {
      throw new ConflictError(
        `Device ${deviceId} already has an active DG session started at ${activeSession.startedAt}`,
        'ACTIVE_SESSION_EXISTS'
      );
    }

    // Create new session
    const session = await this.repository.createSession(
      siteId,
      deviceId,
      new Date(),
      userId,
      data.notes || undefined
    );

    // Log action
    await this.logModuleAction(
      siteId,
      deviceId,
      'DG_START',
      ActionSource.USER,
      userId,
      'Started DG session',
      true
    );

    logger.info(`DG session started`, { deviceId, sessionId: session.id, userId });
    
    return session;
  }

  async stopSession(
    siteId: number,
    deviceId: number,
    data: StopDgSessionInput,
    userId?: string
  ) {
    // Validate device exists
    await deviceService.findById(siteId, deviceId);

    // Find active session
    const activeSession = await this.repository.findActiveSession(deviceId);
    if (!activeSession) {
      throw new NotFoundError(
        `No active DG session found for device ${deviceId}`,
        'NO_ACTIVE_SESSION'
      );
    }

    // Calculate runtime minutes
    const stoppedAt = new Date();
    const runtimeMs = stoppedAt.getTime() - activeSession.startedAt.getTime();
    const runtimeMinutes = Math.round(runtimeMs / 60000);

    // Calculate costs
    const totalCost = data.fuelConsumedLitres * data.dieselRatePerLitre;
    const costPerUnit = data.generatedUnits > 0 ? totalCost / data.generatedUnits : 0;

    // Stop session
    const stoppedSession = await this.repository.stopSession(activeSession.id, {
      stoppedAt,
      runtimeMinutes,
      fuelConsumedLitres: data.fuelConsumedLitres,
      dieselRatePerLitre: data.dieselRatePerLitre,
      generatedUnits: data.generatedUnits,
      totalCost,
      costPerUnit,
      avgLoadKw: data.avgLoadKw,
      peakLoadKw: data.peakLoadKw,
      notes: data.notes || undefined,
      stoppedByUserId: userId,
    });

    // Log action
    const sessionSummary = `Stopped DG session: Runtime=${runtimeMinutes}min, Units=${data.generatedUnits}kWh, Cost=₹${totalCost.toFixed(2)}`;
    await this.logModuleAction(
      siteId,
      deviceId,
      'DG_STOP',
      ActionSource.USER,
      userId,
      sessionSummary,
      true
    );

    logger.info(`DG session stopped`, {
      deviceId,
      sessionId: activeSession.id,
      runtimeMinutes,
      generatedUnits: data.generatedUnits,
      totalCost,
      userId,
    });

    return stoppedSession;
  }

  async getSessions(
    siteId: number,
    page: number,
    pageSize: number,
    from?: Date,
    to?: Date,
    deviceId?: number
  ) {
    await siteService.findById(siteId);
    const skip = (page - 1) * pageSize;
    return this.repository.findSessions(siteId, skip, pageSize, from, to, deviceId);
  }

  async getSessionById(siteId: number, sessionId: number) {
    await siteService.findById(siteId);
    const session = await this.repository.findSessionById(sessionId, siteId);
    if (!session) {
      throw new NotFoundError(`DG session ${sessionId} not found`, 'SESSION_NOT_FOUND');
    }
    return session;
  }

  async getAnalytics(
    siteId: number,
    from?: Date,
    to?: Date,
    page?: number,
    pageSize?: number,
    deviceId?: number
  ) {
    await siteService.findById(siteId);
    
    const sessions = await this.repository.getAnalytics(siteId, from, to, deviceId);
    
    // Calculate aggregates
    const totalSessions = sessions.length;
    const totalRuntimeHours = sessions.reduce((sum, s) => sum + (s.runtimeMinutes || 0), 0) / 60;
    const totalFuelLitres = sessions.reduce((sum, s) => sum + (s.fuelConsumedLitres || 0), 0);
    const totalGeneratedUnits = sessions.reduce((sum, s) => sum + (s.generatedUnits || 0), 0);
    const totalCost = sessions.reduce((sum, s) => sum + (s.totalCost || 0), 0);
    const avgCostPerUnit = totalGeneratedUnits > 0 ? totalCost / totalGeneratedUnits : 0;
    
    // Apply pagination to sessions array
    const pageNum = page || 1;
    const pageSizeNum = pageSize || 20;
    const startIndex = (pageNum - 1) * pageSizeNum;
    const paginatedSessions = sessions.slice(startIndex, startIndex + pageSizeNum);
    
    return {
      period: {
        from: from?.toISOString() || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
        to: to?.toISOString() || new Date().toISOString(),
      },
      totalSessions,
      totalRuntimeHours: Math.round(totalRuntimeHours * 10) / 10,
      totalFuelLitres: Math.round(totalFuelLitres * 10) / 10,
      totalGeneratedUnits: Math.round(totalGeneratedUnits * 10) / 10,
      totalCost: Math.round(totalCost * 100) / 100,
      avgCostPerUnit: Math.round(avgCostPerUnit * 100) / 100,
      sessions: {
        data: paginatedSessions,
        meta: {
          total: totalSessions,
          page: pageNum,
          pageSize: pageSizeNum,
          totalPages: Math.ceil(totalSessions / pageSizeNum),
        },
      },
    };
  }

  async getCrossSiteAnalytics(from?: Date, to?: Date, deviceId?: number, user?: BMSUser) {
    let sessions = await this.repository.getCrossSiteAnalytics(from, to, deviceId);
    
    if (user && !isSuperAdminUser(user)) {
      const accessibleSites = await siteService.getAccessibleSites(null, user);
      const allowedSiteIds = new Set(accessibleSites.map((s: any) => s.id));
      sessions = sessions.filter((s: any) => allowedSiteIds.has(s.siteId));
    }
    
    // Group by site
    const bySite = new Map<number, {
      siteId: number;
      siteName: string;
      sessions: number;
      runtimeHours: number;
      fuelLitres: number;
      generatedUnits: number;
      totalCost: number;
    }>();
    
    for (const session of sessions) {
      const siteId = session.siteId;
      const siteName = session.site?.name || 'Unknown';
      
      if (!bySite.has(siteId)) {
        bySite.set(siteId, {
          siteId,
          siteName,
          sessions: 0,
          runtimeHours: 0,
          fuelLitres: 0,
          generatedUnits: 0,
          totalCost: 0,
        });
      }
      
      const siteData = bySite.get(siteId)!;
      siteData.sessions++;
      siteData.runtimeHours += (session.runtimeMinutes || 0) / 60;
      siteData.fuelLitres += session.fuelConsumedLitres || 0;
      siteData.generatedUnits += session.generatedUnits || 0;
      siteData.totalCost += session.totalCost || 0;
    }
    
    const totalSessions = sessions.length;
    const totalRuntimeHours = Array.from(bySite.values()).reduce((sum, s) => sum + s.runtimeHours, 0);
    const totalFuelLitres = Array.from(bySite.values()).reduce((sum, s) => sum + s.fuelLitres, 0);
    const totalGeneratedUnits = Array.from(bySite.values()).reduce((sum, s) => sum + s.generatedUnits, 0);
    const totalCost = Array.from(bySite.values()).reduce((sum, s) => sum + s.totalCost, 0);
    
    return {
      period: {
        from: from?.toISOString() || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
        to: to?.toISOString() || new Date().toISOString(),
      },
      totalSessions,
      totalRuntimeHours: Math.round(totalRuntimeHours * 10) / 10,
      totalFuelLitres: Math.round(totalFuelLitres * 10) / 10,
      totalGeneratedUnits: Math.round(totalGeneratedUnits * 10) / 10,
      totalCost: Math.round(totalCost * 100) / 100,
      bySite: Array.from(bySite.values()).map(site => ({
        ...site,
        runtimeHours: Math.round(site.runtimeHours * 10) / 10,
        fuelLitres: Math.round(site.fuelLitres * 10) / 10,
        generatedUnits: Math.round(site.generatedUnits * 10) / 10,
        totalCost: Math.round(site.totalCost * 100) / 100,
      })),
    };
  }
}
