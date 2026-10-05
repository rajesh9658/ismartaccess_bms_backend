import { Router } from 'express';
import { EnergyGroupController } from './energy-group.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { requireSiteAccess } from '../../common/middleware/requireScopeAccess';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All energy group routes require authentication and site access verification
router.use(authenticate);
router.use(requireSiteAccess());

// EnergyGroup CRUD
router.post('/', requirePermission('energy:manage'), catchAsync(EnergyGroupController.create));
router.get('/', catchAsync(EnergyGroupController.getAll));
router.get('/:groupId', catchAsync(EnergyGroupController.getOne));
router.patch('/:groupId', requirePermission('energy:manage'), catchAsync(EnergyGroupController.update));
router.delete('/:groupId', requirePermission('energy:manage'), catchAsync(EnergyGroupController.delete));

export default router;

