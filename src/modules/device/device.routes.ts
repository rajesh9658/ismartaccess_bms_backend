import { Router } from 'express';
import { DeviceController } from './device.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission, requireSiteAccess } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All device routes require authentication
router.use(authenticate);
router.use(requireSiteAccess()); // Ensure user has access to the site

// Device CRUD
router.post('/', requirePermission('PERM_INST_MANAGE_DEVICE'), catchAsync(DeviceController.create));
router.get('/', catchAsync(DeviceController.getAll));
router.get('/summary', catchAsync(DeviceController.getSummary));
router.get('/:deviceId', catchAsync(DeviceController.getOne));
router.patch('/:deviceId', requirePermission('PERM_INST_MANAGE_DEVICE'), catchAsync(DeviceController.update));
router.delete('/:deviceId', requirePermission('PERM_INST_MANAGE_DEVICE'), catchAsync(DeviceController.delete));

// Device operations
router.post('/:deviceId/sync', requirePermission('PERM_INST_MANAGE_DEVICE'), catchAsync(DeviceController.sync));
router.get('/:deviceId/live', catchAsync(DeviceController.getLive));
router.patch('/:deviceId/thresholds', requirePermission('PERM_INST_MANAGE_DEVICE'), catchAsync(DeviceController.updateThresholds));
router.get('/:deviceId/audit-log', catchAsync(DeviceController.getAuditLog));

export default router;
