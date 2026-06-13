import { Router } from 'express';
import { EnergyGroupController } from './energy-group.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All energy group routes require authentication
router.use(authenticate);

// EnergyGroup CRUD - Admin only for write operations
router.post('/', requirePermission('ADMIN'), catchAsync(EnergyGroupController.create));
router.get('/', catchAsync(EnergyGroupController.getAll));
router.get('/:groupId', catchAsync(EnergyGroupController.getOne));
router.patch('/:groupId', requirePermission('ADMIN'), catchAsync(EnergyGroupController.update));
router.delete('/:groupId', requirePermission('ADMIN'), catchAsync(EnergyGroupController.delete));

export default router;

