import { prisma } from '../../config/prisma';
import { CreateTicketInput, UpdateTicketInput, CreateCommentInput } from './ticket.dto';
import { TicketStatus, Prisma } from '../../generated/prisma/client';

/**
 * Ticket repository - data access layer
 */
export class TicketRepository {
  async create(data: CreateTicketInput & { siteId: number; reportedByUserId: string }) {
    return prisma.ticket.create({
      data: {
        siteId: data.siteId,
        buildingId: data.buildingId,
        areaId: data.areaId,
        deviceId: data.deviceId,
        title: data.title,
        description: data.description,
        priority: data.priority,
        reportedByUserId: data.reportedByUserId,
        slaHours: data.slaHours,
        dueAt: data.dueAt ? new Date(data.dueAt) : undefined,
        status: TicketStatus.OPEN,
      },
      include: {
        building: true,
        area: true,
        device: true,
      },
    });
  }

  async findAll(
    siteId: number,
    skip: number,
    take: number,
    filters?: {
      status?: TicketStatus;
      priority?: any;
      areaId?: number;
      deviceId?: number;
      buildingId?: number;
      assignedToUserId?: string;
      from?: Date;
      to?: Date;
    },
    userRoles?: string[],
    permittedDeviceIds?: number[]
  ) {
    if (permittedDeviceIds !== undefined && permittedDeviceIds.length === 0) {
      return { data: [], total: 0 };
    }

    const where: Prisma.TicketWhereInput = {
      siteId,
      ...(filters?.status && { status: filters.status }),
      ...(filters?.priority && { priority: filters.priority }),
      ...(filters?.areaId && { areaId: filters.areaId }),
      ...(filters?.buildingId && { buildingId: filters.buildingId }),
      ...(filters?.assignedToUserId && { assignedToUserId: filters.assignedToUserId }),
      ...(filters?.from && { createdAt: { gte: filters.from } }),
      ...(filters?.to && { createdAt: { lte: filters.to } }),
    };

    if (permittedDeviceIds !== undefined) {
      if (filters?.deviceId !== undefined) {
        if (!permittedDeviceIds.includes(filters.deviceId)) {
          return { data: [], total: 0 };
        }
        where.deviceId = filters.deviceId;
      } else {
        where.deviceId = { in: permittedDeviceIds };
      }
    } else if (filters?.deviceId) {
      where.deviceId = filters.deviceId;
    }
    
    const [data, total] = await Promise.all([
      prisma.ticket.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          building: true,
          area: true,
          device: true,
          comments: {
            where: userRoles?.includes('ADMIN') || userRoles?.includes('SUPPORT') 
              ? undefined 
              : { isInternal: false },
            orderBy: { createdAt: 'asc' },
          },
        },
      }),
      prisma.ticket.count({ where }),
    ]);
    
    return { data, total };
  }

  async findById(ticketId: number, siteId?: number, userRoles?: string[]) {
    const where: any = { id: ticketId };
    if (siteId) where.siteId = siteId;
    
    return prisma.ticket.findFirst({
      where,
      include: {
        building: true,
        area: true,
        device: true,
        comments: {
          where: userRoles?.includes('ADMIN') || userRoles?.includes('SUPPORT')
            ? undefined
            : { isInternal: false },
          orderBy: { createdAt: 'asc' },
        },
        attachments: true,
      },
    });
  }

  async update(ticketId: number, data: UpdateTicketInput, siteId?: number) {
    return prisma.ticket.updateMany({
      where: {
        id: ticketId,
        ...(siteId && { siteId }),
      },
      data,
    });
  }

  async assign(ticketId: number, assignedToUserId: string, siteId?: number) {
    return prisma.ticket.updateMany({
      where: {
        id: ticketId,
        ...(siteId && { siteId }),
      },
      data: { assignedToUserId },
    });
  }

  async updateStatus(
    ticketId: number,
    status: TicketStatus,
    resolvedByUserId?: string,
    siteId?: number
  ) {
    const data: any = { status };
    if (status === TicketStatus.RESOLVED && resolvedByUserId) {
      data.resolvedAt = new Date();
      data.resolvedByUserId = resolvedByUserId;
    }
    if (status === TicketStatus.CLOSED) {
      data.closedAt = new Date();
    }
    
    return prisma.ticket.updateMany({
      where: {
        id: ticketId,
        ...(siteId && { siteId }),
      },
      data,
    });
  }

  async delete(ticketId: number, siteId?: number) {
    return prisma.ticket.deleteMany({
      where: {
        id: ticketId,
        ...(siteId && { siteId }),
      },
    });
  }

  async addComment(
    ticketId: number,
    data: CreateCommentInput & { authorUserId: string },
    siteId?: number
  ) {
    // Verify ticket exists
    const ticket = await this.findById(ticketId, siteId);
    if (!ticket) return null;
    
    return prisma.ticketComment.create({
      data: {
        ticketId,
        authorUserId: data.authorUserId,
        body: data.body,
        isInternal: data.isInternal,
      },
    });
  }

  async getComments(ticketId: number, _siteId?: number, userRoles?: string[]) {
    const where: any = { ticketId };
    if (userRoles?.includes('ADMIN') || userRoles?.includes('SUPPORT')) {
      // Show all comments
    } else {
      where.isInternal = false;
    }
    
    return prisma.ticketComment.findMany({
      where,
      orderBy: { createdAt: 'asc' },
    });
  }
}