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
router.post('/', catchAsync(TicketController.create));
router.get('/', catchAsync(TicketController.getAll));
router.get('/:ticketId', catchAsync(TicketController.getOne));
router.patch('/:ticketId', requirePermission('ADMIN'), catchAsync(TicketController.update));
router.delete('/:ticketId', requirePermission('ADMIN'), catchAsync(TicketController.delete));

// Ticket operations
router.patch('/:ticketId/assign', requirePermission('ADMIN'), catchAsync(TicketController.assign));
router.patch('/:ticketId/status', catchAsync(TicketController.updateStatus));

// Ticket comments
router.post('/:ticketId/comments', catchAsync(TicketController.addComment));
router.get('/:ticketId/comments', catchAsync(TicketController.getComments));

export default router;