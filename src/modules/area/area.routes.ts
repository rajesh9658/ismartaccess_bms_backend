import { Router } from 'express';
import { AreaController } from './area.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All area routes require authentication
router.use(authenticate);

// Area CRUD
router.post('/', requirePermission('ADMIN'), catchAsync(AreaController.create));
router.get('/', catchAsync(AreaController.getAll));
router.get('/:areaId', catchAsync(AreaController.getOne));
router.patch('/:areaId', requirePermission('ADMIN'), catchAsync(AreaController.update));
router.delete('/:areaId', requirePermission('ADMIN'), catchAsync(AreaController.delete));

export default router;

