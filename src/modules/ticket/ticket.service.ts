import { TicketRepository } from './ticket.repository';
import {
  CreateTicketInput,
  UpdateTicketInput,
  AssignTicketInput,
  UpdateStatusInput,
  CreateCommentInput,
} from './ticket.dto';
import { SiteService } from '../site/site.service';
import { BuildingService } from '../building/building.service';
import { AreaService } from '../area/area.service';
import { DeviceService } from '../device/device.service';
import { NotFoundError, BadRequestError, ForbiddenError } from '../../common/errors/HttpErrors';
import { TicketStatus } from '../../generated/prisma/client';
import { isSuperAdminUser } from '../../common/utils/api-client';
import { accessScopeResolver } from '../rbac/access-scope-resolver';

const siteService = new SiteService();
const buildingService = new BuildingService();
const areaService = new AreaService();
const deviceService = new DeviceService();

/**
 * Ticket service - business logic layer
 */
export class TicketService {
  private repository: TicketRepository;

  constructor() {
    this.repository = new TicketRepository();
  }

  private async validateRelations(siteId: number, data: CreateTicketInput) {
    if (data.buildingId) {
      await buildingService.findById(siteId, data.buildingId);
    }
    if (data.areaId) {
      await areaService.findById(siteId, data.areaId);
    }
    if (data.deviceId) {
      await deviceService.findById(siteId, data.deviceId);
    }
  }

  async createTicket(siteId: number, data: CreateTicketInput, userId: string, user?: any) {
    await siteService.findById(siteId);
    await this.validateRelations(siteId, data);
    
    if (user && !isSuperAdminUser(user)) {
      const scope = await accessScopeResolver.resolve(user.id);
      if (scope.deviceIds !== null) {
        if (!data.deviceId || !scope.deviceIds.includes(data.deviceId)) {
          throw new ForbiddenError('Device is outside your assigned device scope', 'FORBIDDEN_DEVICE_ACCESS');
        }
      }
      if (scope.operationalSiteIds !== null && !scope.operationalSiteIds.includes(siteId)) {
        throw new ForbiddenError(`Access denied to site ${siteId}`, 'FORBIDDEN_SITE_ACCESS');
      }
    }

    return this.repository.create({
      ...data,
      siteId,
      reportedByUserId: userId,
    });
  }

  async getTickets(
    siteId: number,
    page: number,
    pageSize: number,
    filters: any,
    userRoles?: string[],
    permittedDeviceIds?: number[]
  ) {
    await siteService.findById(siteId);
    const skip = (page - 1) * pageSize;
    return this.repository.findAll(siteId, skip, pageSize, filters, userRoles, permittedDeviceIds);
  }

  async getTicketById(siteId: number, ticketId: number, userRoles?: string[]) {
    await siteService.findById(siteId);
    const ticket = await this.repository.findById(ticketId, siteId, userRoles);
    if (!ticket) {
      throw new NotFoundError(`Ticket ${ticketId} not found`, 'TICKET_NOT_FOUND');
    }
    return ticket;
  }

  async updateTicket(siteId: number, ticketId: number, data: UpdateTicketInput) {
    await this.getTicketById(siteId, ticketId);
    
    const result = await this.repository.update(ticketId, data, siteId);
    if (result.count === 0) {
      throw new NotFoundError(`Ticket ${ticketId} not found`, 'TICKET_NOT_FOUND');
    }
    
    return this.getTicketById(siteId, ticketId);
  }

  async assignTicket(siteId: number, ticketId: number, data: AssignTicketInput) {
    await this.getTicketById(siteId, ticketId);
    
    const result = await this.repository.assign(ticketId, data.assignedToUserId, siteId);
    if (result.count === 0) {
      throw new NotFoundError(`Ticket ${ticketId} not found`, 'TICKET_NOT_FOUND');
    }
    
    return this.getTicketById(siteId, ticketId);
  }

  async updateStatus(siteId: number, ticketId: number, data: UpdateStatusInput, userId: string) {
    const ticket = await this.getTicketById(siteId, ticketId);
    
    // Validate status transition
    const validTransitions: Record<TicketStatus, TicketStatus[]> = {
      OPEN: [TicketStatus.IN_PROGRESS, TicketStatus.RESOLVED, TicketStatus.CLOSED],
      IN_PROGRESS: [TicketStatus.OPEN, TicketStatus.RESOLVED, TicketStatus.CLOSED],
      RESOLVED: [TicketStatus.CLOSED, TicketStatus.OPEN],
      CLOSED: [],
    };
    
    if (!validTransitions[ticket.status].includes(data.status)) {
      throw new BadRequestError(
        `Cannot transition from ${ticket.status} to ${data.status}`,
        'INVALID_STATUS_TRANSITION'
      );
    }
    
    const result = await this.repository.updateStatus(
      ticketId,
      data.status,
      data.status === TicketStatus.RESOLVED ? userId : undefined,
      siteId
    );
    
    if (result.count === 0) {
      throw new NotFoundError(`Ticket ${ticketId} not found`, 'TICKET_NOT_FOUND');
    }
    
    return this.getTicketById(siteId, ticketId);
  }

  async deleteTicket(siteId: number, ticketId: number) {
    await this.getTicketById(siteId, ticketId);
    
    const result = await this.repository.delete(ticketId, siteId);
    if (result.count === 0) {
      throw new NotFoundError(`Ticket ${ticketId} not found`, 'TICKET_NOT_FOUND');
    }
    
    return { success: true };
  }

  async addComment(siteId: number, ticketId: number, data: CreateCommentInput, userId: string) {
    await this.getTicketById(siteId, ticketId);
    
    const comment = await this.repository.addComment(ticketId, {
      ...data,
      authorUserId: userId,
    }, siteId);
    
    if (!comment) {
      throw new NotFoundError(`Ticket ${ticketId} not found`, 'TICKET_NOT_FOUND');
    }
    
    return comment;
  }

  async getComments(siteId: number, ticketId: number, userRoles?: string[]) {
    await this.getTicketById(siteId, ticketId);
    return this.repository.getComments(ticketId, siteId, userRoles);
  }
}