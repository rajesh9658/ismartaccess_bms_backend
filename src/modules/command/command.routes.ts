import { Router } from 'express';
import { CommandController } from './command.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All command routes require authentication
router.use(authenticate);

// Command endpoints
router.post('/commands', catchAsync(CommandController.send));
router.get('/commands', catchAsync(CommandController.getHistory));
router.get('/commands/:commandId', catchAsync(CommandController.getOne));

export default router;

