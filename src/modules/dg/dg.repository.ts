import { prisma } from '../../config/prisma';
import { Prisma } from '../../generated/prisma/client';
import { ConflictError, NotFoundError } from '../../common/errors/HttpErrors';

/**
 * DG Session repository - data access layer
 */
export class DgRepository {
  async findActiveSession(deviceId: number) {
    return prisma.dgSession.findFirst({
      where: {
        deviceId,
        stoppedAt: null,
      },
      orderBy: { startedAt: 'desc' },
    });
  }

  async createSession(
    siteId: number,
    deviceId: number,
    startedAt: Date,
    startedByUserId?: string,
    notes?: string
  ) {
    return prisma.dgSession.create({
      data: {
        siteId,
        deviceId,
        startedAt,
        startedByUserId,
        notes,
      },
    }).catch(error => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictError(`Device ${deviceId} already has an active DG session`, 'ACTIVE_SESSION_EXISTS');
      }
      throw error;
    });
  }

  async stopSession(
    sessionId: number,
    data: {
      stoppedAt: Date;
      runtimeMinutes: number;
      fuelConsumedLitres: number;
      dieselRatePerLitre: number;
      generatedUnits: number;
      totalCost: number;
      costPerUnit: number;
      avgLoadKw?: number;
      peakLoadKw?: number;
      notes?: string;
      stoppedByUserId?: string;
    }
  ) {
    return prisma.dgSession.update({
      where: { id: sessionId, stoppedAt: null },
      data: {
        stoppedAt: data.stoppedAt,
        runtimeMinutes: data.runtimeMinutes,
        fuelConsumedLitres: data.fuelConsumedLitres,
        dieselRatePerLitre: data.dieselRatePerLitre,
        generatedUnits: data.generatedUnits,
        totalCost: data.totalCost,
        costPerUnit: data.costPerUnit,
        avgLoadKw: data.avgLoadKw,
        peakLoadKw: data.peakLoadKw,
        notes: data.notes,
        stoppedByUserId: data.stoppedByUserId,
      },
    }).catch(error => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new NotFoundError('No active DG session found', 'NO_ACTIVE_SESSION');
      }
      throw error;
    });
  }

  async findSessions(
    siteId: number,
    skip: number,
    take: number,
    from?: Date,
    to?: Date,
    deviceId?: number
  ) {
    const where: Prisma.DgSessionWhereInput = {
      siteId,
      stoppedAt: { not: null },
    };
    
    if (from) where.startedAt = { ...(where.startedAt as Prisma.DateTimeFilter), gte: from };
    if (to) where.startedAt = { ...(where.startedAt as Prisma.DateTimeFilter), lte: to };
    if (deviceId) where.deviceId = deviceId;
    
    const [data, total] = await Promise.all([
      prisma.dgSession.findMany({
        where,
        skip,
        take,
        orderBy: { startedAt: 'desc' },
        include: {
          device: {
            select: { id: true, name: true, sochiotDeviceIds: true },
          },
        },
      }),
      prisma.dgSession.count({ where }),
    ]);
    
    return { data, total };
  }

  async findSessionById(sessionId: number, siteId?: number) {
    const where: any = { id: sessionId };
    if (siteId) where.siteId = siteId;
    
    return prisma.dgSession.findFirst({
      where,
      include: {
        device: {
          select: { id: true, name: true, sochiotDeviceIds: true, category: true },
        },
      },
    });
  }

  async getAnalytics(
    siteId: number,
    from?: Date,
    to?: Date,
    deviceId?: number
  ) {
    const where: Prisma.DgSessionWhereInput = {
      siteId,
      stoppedAt: { not: null },
    };
    
    if (from) where.startedAt = { ...(where.startedAt as Prisma.DateTimeFilter), gte: from };
    if (to) where.startedAt = { ...(where.startedAt as Prisma.DateTimeFilter), lte: to };
    if (deviceId) where.deviceId = deviceId;
    
    const sessions = await prisma.dgSession.findMany({
      where,
      include: {
        device: {
          select: { id: true, name: true },
        },
      },
      orderBy: { startedAt: 'desc' },
    });
    
    return sessions;
  }

  async getCrossSiteAnalytics(
    from?: Date,
    to?: Date,
    deviceId?: number,
    siteIds?: number[]
  ) {
    if (siteIds && siteIds.length === 0) {
      return [];
    }

    const where: Prisma.DgSessionWhereInput = {
      stoppedAt: { not: null },
    };

    if (siteIds) where.siteId = { in: siteIds };
    if (from) where.startedAt = { ...(where.startedAt as Prisma.DateTimeFilter), gte: from };
    if (to) where.startedAt = { ...(where.startedAt as Prisma.DateTimeFilter), lte: to };
    if (deviceId) where.deviceId = deviceId;

    const grouped = await prisma.dgSession.groupBy({
      by: ['siteId'],
      where,
      _count: { _all: true },
      _sum: {
        runtimeMinutes: true,
        fuelConsumedLitres: true,
        generatedUnits: true,
        totalCost: true,
      },
    });

    if (grouped.length === 0) {
      return [];
    }

    const sites = await prisma.site.findMany({
      where: { id: { in: grouped.map((g) => g.siteId) } },
      select: { id: true, name: true },
    });
    const siteNameById = new Map(sites.map((s) => [s.id, s.name]));

    return grouped.map((g) => ({
      siteId: g.siteId,
      siteName: siteNameById.get(g.siteId) || 'Unknown',
      sessions: g._count._all,
      runtimeHours: (g._sum.runtimeMinutes || 0) / 60,
      fuelLitres: g._sum.fuelConsumedLitres || 0,
      generatedUnits: g._sum.generatedUnits || 0,
      totalCost: g._sum.totalCost || 0,
    }));
  }
}
