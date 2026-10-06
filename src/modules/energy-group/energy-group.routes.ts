import { Router } from 'express';
import { EnergyGroupController } from './energy-group.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { requireSiteAccess } from '../../common/middleware/requireScopeAccess';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All energy group routes require authentication
router.use(authenticate);

// EnergyGroup CRUD
router.post('/', requireSiteAccess(), requirePermission('energy:manage'), catchAsync(EnergyGroupController.create));
router.get('/', requireSiteAccess({ allowNavSite: true }), catchAsync(EnergyGroupController.getAll));
router.get('/:groupId', requireSiteAccess({ allowNavSite: true }), catchAsync(EnergyGroupController.getOne));
router.patch('/:groupId', requireSiteAccess(), requirePermission('energy:manage'), catchAsync(EnergyGroupController.update));
router.delete('/:groupId', requireSiteAccess(), requirePermission('energy:manage'), catchAsync(EnergyGroupController.delete));

export default router;

