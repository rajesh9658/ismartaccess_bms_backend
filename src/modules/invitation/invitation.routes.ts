import { Router } from 'express';
import { InvitationController } from './invitation.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router();

// Protected admin endpoints
router.get('/', authenticate, requirePermission('user:read'), catchAsync(InvitationController.getAll));
router.post('/', authenticate, requirePermission('user:write'), catchAsync(InvitationController.create));
router.delete('/:id', authenticate, requirePermission('user:write'), catchAsync(InvitationController.delete));

// Public token endpoints
router.get('/:token', catchAsync(InvitationController.getByToken));
router.post('/:token/accept', catchAsync(InvitationController.accept));
router.post('/:token/decline', catchAsync(InvitationController.decline));

export default router;
