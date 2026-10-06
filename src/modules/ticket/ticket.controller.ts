import { Request, Response } from 'express';
import { TicketService } from './ticket.service';
import {
  createTicketSchema,
  updateTicketSchema,
  assignTicketSchema,
  updateStatusSchema,
  createCommentSchema,
  ticketQuerySchema,
} from './ticket.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';

import { accessScopeResolver } from '../rbac/access-scope-resolver';

const ticketService = new TicketService();

/**
 * Ticket Controller - HTTP request handlers
 */
export class TicketController {
  /**
   * POST /api/v1/sites/:siteId/tickets
   * Create a new ticket
   */
  static create = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const validated = createTicketSchema.parse(req.body);
    const ticket = await ticketService.createTicket(siteId, validated, req.user!.id, req.user);
    sendSuccess(res, ticket);
  });

  /**
   * GET /api/v1/sites/:siteId/tickets
   * Get all tickets with pagination and filters
   */
  static getAll = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const { page, pageSize } = parsePagination(req.query);
    const { status, priority, areaId, deviceId, buildingId, assignedToUserId, from, to } = 
      ticketQuerySchema.parse(req.query);
    
    const fromDate = from ? new Date(from) : undefined;
    const toDate = to ? new Date(to) : undefined;

    const user = (req as any).user;
    let permittedDeviceIds: number[] | undefined = undefined;
    if (user?.id && user.role !== 'SUPER_ADMIN' && !user.isRootUser) {
      const scope = await accessScopeResolver.resolve(user.id);
      if (scope.deviceIds !== null) {
        permittedDeviceIds = scope.deviceIds;
      }
    }
    
    const { data, total } = await ticketService.getTickets(
      siteId,
      page,
      pageSize,
      {
        status,
        priority,
        areaId,
        deviceId,
        buildingId,
        assignedToUserId,
        from: fromDate,
        to: toDate,
      },
      req.user?.roles,
      permittedDeviceIds
    );
    const meta = buildMeta(total, page, pageSize);
    
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/sites/:siteId/tickets/:ticketId
   * Get ticket by ID
   */
  static getOne = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const ticketId = Number(req.params.ticketId);
    const ticket = await ticketService.getTicketById(siteId, ticketId, req.user?.roles);
    sendSuccess(res, ticket);
  });

  /**
   * PATCH /api/v1/sites/:siteId/tickets/:ticketId
   * Update ticket
   */
  static update = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const ticketId = Number(req.params.ticketId);
    const validated = updateTicketSchema.parse(req.body);
    const ticket = await ticketService.updateTicket(siteId, ticketId, validated);
    sendSuccess(res, ticket);
  });

  /**
   * DELETE /api/v1/sites/:siteId/tickets/:ticketId
   * Delete ticket
   */
  static delete = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const ticketId = Number(req.params.ticketId);
    const result = await ticketService.deleteTicket(siteId, ticketId);
    sendSuccess(res, result);
  });

  /**
   * PATCH /api/v1/sites/:siteId/tickets/:ticketId/assign
   * Assign ticket to user
   */
  static assign = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const ticketId = Number(req.params.ticketId);
    const validated = assignTicketSchema.parse(req.body);
    const ticket = await ticketService.assignTicket(siteId, ticketId, validated);
    sendSuccess(res, ticket);
  });

  /**
   * PATCH /api/v1/sites/:siteId/tickets/:ticketId/status
   * Update ticket status
   */
  static updateStatus = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const ticketId = Number(req.params.ticketId);
    const validated = updateStatusSchema.parse(req.body);
    const ticket = await ticketService.updateStatus(siteId, ticketId, validated, req.user!.id);
    sendSuccess(res, ticket);
  });

  /**
   * POST /api/v1/sites/:siteId/tickets/:ticketId/comments
   * Add comment to ticket
   */
  static addComment = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const ticketId = Number(req.params.ticketId);
    const validated = createCommentSchema.parse(req.body);
    const comment = await ticketService.addComment(siteId, ticketId, validated, req.user!.id);
    sendSuccess(res, comment);
  });

  /**
   * GET /api/v1/sites/:siteId/tickets/:ticketId/comments
   * Get comments for ticket
   */
  static getComments = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const ticketId = Number(req.params.ticketId);
    const comments = await ticketService.getComments(siteId, ticketId, req.user?.roles);
    sendSuccess(res, comments);
  });
}