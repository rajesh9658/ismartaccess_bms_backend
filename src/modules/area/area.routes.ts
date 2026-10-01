import { Router } from 'express';
import { AreaController } from './area.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission, requireSiteAccess } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All area routes require authentication and site access verification
router.use(authenticate);
router.use(requireSiteAccess());

// Area CRUD
router.post('/', requirePermission('site:manage'), catchAsync(AreaController.create));
router.get('/', catchAsync(AreaController.getAll));
router.get('/:areaId', catchAsync(AreaController.getOne));
router.patch('/:areaId', requirePermission('site:manage'), catchAsync(AreaController.update));
router.delete('/:areaId', requirePermission('site:manage'), catchAsync(AreaController.delete));

export default router;

