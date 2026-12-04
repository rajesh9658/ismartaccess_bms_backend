import { prisma } from '../../config/prisma';
import { CreateReportInput } from './report.dto';
import { ReportStatus, Prisma } from '../../generated/prisma/client';
import { randomUUID } from 'node:crypto';

const maxAttempts = 3;
const jobFields = { jobToken: true, jobLeaseUntil: true, jobAttempts: true } as const;

export type ReportClaim = { id: number; siteId: number; jobToken: string };

/**
 * Report repository - data access layer
 */
export class ReportRepository {
  async create(data: CreateReportInput & { siteId: number; requestedByUserId?: string }) {
    return prisma.report.create({
      data: {
        siteId: data.siteId,
        title: data.title,
        reportType: data.reportType,
        scope: data.scope,
        scopeEntityId: data.scopeEntityId,
        functionalSystem: data.functionalSystem,
        periodStart: new Date(data.periodStart),
        periodEnd: new Date(data.periodEnd),
        requestedByUserId: data.requestedByUserId,
        status: ReportStatus.PENDING,
      },
    });
  }

  async findAll(
    siteId: number,
    skip: number,
    take: number,
    filters?: {
      reportType?: any;
      status?: any;
      from?: Date;
      to?: Date;
    },
    permittedDeviceIds?: number[]
  ) {
    if (permittedDeviceIds !== undefined && permittedDeviceIds.length === 0) {
      return { data: [], total: 0 };
    }

    const where: Prisma.ReportWhereInput = {
      siteId,
      ...(filters?.reportType && { reportType: filters.reportType }),
      ...(filters?.status && { status: filters.status }),
      ...(filters?.from && { createdAt: { gte: filters.from } }),
      ...(filters?.to && { createdAt: { lte: filters.to } }),
    };

    const deviceInclude: any = {
      include: {
        device: {
          select: { id: true, name: true, category: true },
        },
      },
    };

    if (permittedDeviceIds !== undefined) {
      where.AND = [
        { devices: { some: { deviceId: { in: permittedDeviceIds } } } },
        { devices: { none: { deviceId: { notIn: permittedDeviceIds } } } },
      ];
      deviceInclude.where = { deviceId: { in: permittedDeviceIds } };
    }
    
    const [data, total] = await Promise.all([
      prisma.report.findMany({
        where,
        omit: jobFields,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          devices: deviceInclude,
        },
      }),
      prisma.report.count({ where }),
    ]);
    
    return { data, total };
  }

  async findById(reportId: number, siteId?: number) {
    const where: any = { id: reportId };
    if (siteId) where.siteId = siteId;
    
    return prisma.report.findFirst({
      where,
      omit: jobFields,
      include: {
        devices: {
          include: {
            device: {
              select: { id: true, name: true, category: true, sochiotDeviceIds: true },
            },
          },
        },
        site: {
          select: { id: true, name: true, sochiotLocationId: true },
        },
      },
    });
  }

  async claimNext(): Promise<ReportClaim | undefined> {
    const now = new Date();
    const leaseUntil = new Date(now.getTime() + 5 * 60_000);
    await prisma.report.updateMany({
      where: {
        status: ReportStatus.GENERATING,
        jobAttempts: { gte: maxAttempts },
        OR: [{ jobLeaseUntil: null }, { jobLeaseUntil: { lte: now } }],
      },
      data: { status: ReportStatus.FAILED, errorMessage: 'Report generation was interrupted repeatedly',
        generatedAt: now, jobToken: null, jobLeaseUntil: null },
    });
    const [claim] = await prisma.$queryRaw<ReportClaim[]>`
      WITH candidate AS (
        SELECT id FROM reports
        WHERE "jobAttempts" < ${maxAttempts}
          AND (status = 'PENDING' OR (status = 'GENERATING' AND ("jobLeaseUntil" IS NULL OR "jobLeaseUntil" <= ${now})))
        ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED
      )
      UPDATE reports SET status = 'GENERATING', "jobToken" = ${randomUUID()}, "jobLeaseUntil" = ${leaseUntil},
        "jobAttempts" = "jobAttempts" + 1, "updatedAt" = ${now}
      FROM candidate WHERE reports.id = candidate.id
      RETURNING reports.id, reports."siteId", reports."jobToken"
    `;
    return claim;
  }

  async renewClaim(claim: ReportClaim) {
    await prisma.report.updateMany({
      where: { ...claim, status: ReportStatus.GENERATING },
      data: { jobLeaseUntil: new Date(Date.now() + 5 * 60_000) },
    });
  }

  async finishClaim(claim: ReportClaim, generatedData: Prisma.InputJsonValue, pdf: Buffer, deviceIds: number[]) {
    return prisma.$transaction(async tx => {
      const result = await tx.report.updateMany({
        where: { ...claim, status: ReportStatus.GENERATING },
        data: { status: ReportStatus.READY, generatedData, generatedAt: new Date(), errorMessage: null,
          pdfUrl: `/api/v1/sites/${claim.siteId}/reports/${claim.id}/download`, jobToken: null, jobLeaseUntil: null },
      });
      if (!result.count) return false;
      await tx.reportArtifact.upsert({
        where: { reportId: claim.id },
        create: { reportId: claim.id, pdf: new Uint8Array(pdf) },
        update: { pdf: new Uint8Array(pdf) },
      });
      await tx.reportDevice.deleteMany({ where: { reportId: claim.id } });
      if (deviceIds.length) await tx.reportDevice.createMany({
        data: deviceIds.map(deviceId => ({ reportId: claim.id, deviceId })), skipDuplicates: true,
      });
      return true;
    });
  }

  async failClaim(claim: ReportClaim, errorMessage = 'Report generation failed') {
    await prisma.report.updateMany({
      where: { ...claim, status: ReportStatus.GENERATING },
      data: { status: ReportStatus.FAILED, errorMessage,
        generatedAt: new Date(), jobToken: null, jobLeaseUntil: null },
    });
  }

  async findPdf(siteId: number, reportId: number) {
    return prisma.reportArtifact.findFirst({
      where: { reportId, report: { siteId, status: ReportStatus.READY } },
      select: { pdf: true },
    });
  }

  async delete(reportId: number, siteId?: number) {
    const where: any = { id: reportId };
    if (siteId) where.siteId = siteId;
    
    return prisma.report.deleteMany({ where });
  }

}
