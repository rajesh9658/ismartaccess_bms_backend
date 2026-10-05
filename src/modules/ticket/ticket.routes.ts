import { Router } from 'express';
import { TicketController } from './ticket.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission, requireSiteAccess } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All ticket routes require authentication and site access verification
router.use(authenticate);
router.use(requireSiteAccess());

// Ticket CRUD
router.post('/', requirePermission('ticket:write'), catchAsync(TicketController.create));
router.get('/', requirePermission('ticket:read'), catchAsync(TicketController.getAll));
router.get('/:ticketId', requirePermission('ticket:read'), catchAsync(TicketController.getOne));
router.patch('/:ticketId', requirePermission('ticket:manage'), catchAsync(TicketController.update));
router.delete('/:ticketId', requirePermission('ticket:manage'), catchAsync(TicketController.delete));

// Ticket operations
router.patch('/:ticketId/assign', requirePermission('ticket:manage'), catchAsync(TicketController.assign));
router.patch('/:ticketId/status', requirePermission('ticket:write'), catchAsync(TicketController.updateStatus));

// Ticket comments
router.post('/:ticketId/comments', requirePermission('ticket:write'), catchAsync(TicketController.addComment));
router.get('/:ticketId/comments', requirePermission('ticket:read'), catchAsync(TicketController.getComments));

export default router;