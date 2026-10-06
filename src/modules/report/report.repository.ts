import { prisma } from '../../config/prisma';
import { CreateReportInput } from './report.dto';
import { ReportStatus, Prisma } from '../../generated/prisma/client';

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

  async updateStatus(
    reportId: number,
    status: ReportStatus,
    generatedData?: any,
    pdfUrl?: string,
    errorMessage?: string
  ) {
    const data: any = { status };
    if (generatedData) data.generatedData = generatedData;
    if (pdfUrl) data.pdfUrl = pdfUrl;
    if (errorMessage) data.errorMessage = errorMessage;
    if (status === ReportStatus.READY || status === ReportStatus.FAILED) {
      data.generatedAt = new Date();
    }
    
    return prisma.report.update({
      where: { id: reportId },
      data,
    });
  }

  async delete(reportId: number, siteId?: number) {
    const where: any = { id: reportId };
    if (siteId) where.siteId = siteId;
    
    return prisma.report.deleteMany({ where });
  }

  async addReportDevices(reportId: number, deviceIds: number[]) {
    const reportDevices = deviceIds.map(deviceId => ({
      reportId,
      deviceId,
    }));
    
    return prisma.reportDevice.createMany({
      data: reportDevices,
      skipDuplicates: true,
    });
  }
}