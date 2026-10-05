import { Router } from 'express';
import { CommandController } from './command.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { requireDeviceAccess } from '../../common/middleware/requireScopeAccess';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All command routes require authentication and device access verification
router.use(authenticate);
router.use(requireDeviceAccess());

// Command endpoints
router.post('/commands', requirePermission('device:control'), catchAsync(CommandController.send));
router.get('/commands', requirePermission('device:read'), catchAsync(CommandController.getHistory));
router.get('/commands/:commandId', requirePermission('device:read'), catchAsync(CommandController.getOne));

export default router;

