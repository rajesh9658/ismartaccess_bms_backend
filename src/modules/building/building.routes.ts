import { Router } from 'express';
import { BuildingController } from './building.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { requireSiteAccess } from '../../common/middleware/requireScopeAccess';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All building routes require authentication and site access verification
router.use(authenticate);
router.use(requireSiteAccess());

// Building CRUD
router.post('/', requirePermission('site:manage'), catchAsync(BuildingController.create));
router.get('/', catchAsync(BuildingController.getAll));
router.get('/:buildingId', catchAsync(BuildingController.getOne));
router.patch('/:buildingId', requirePermission('site:manage'), catchAsync(BuildingController.update));
router.delete('/:buildingId', requirePermission('site:manage'), catchAsync(BuildingController.delete));

export default router;

