import { Router } from 'express';
import { CommandController } from './command.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requireSiteAccess } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All command routes require authentication and site access verification
router.use(authenticate);
router.use(requireSiteAccess());

// Command endpoints
router.post('/commands', catchAsync(CommandController.send));
router.get('/commands', catchAsync(CommandController.getHistory));
router.get('/commands/:commandId', catchAsync(CommandController.getOne));

export default router;

