import { Router } from 'express';
import { DeviceController } from './device.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All device routes require authentication
router.use(authenticate);

// ==================== Template-based Routes ====================
// These must come before parameterized routes like /:deviceId

/**
 * POST /api/v1/sites/:siteId/devices/from-template
 * Create device from frontend template payload
 */
router.post(
    '/from-template',
    requirePermission('PERM_INST_MANAGE_DEVICE'),
    catchAsync(DeviceController.createFromTemplate)
);

/**
 * GET /api/v1/sites/:siteId/devices/templates
 * Get all template names
 */
router.get(
    '/templates',
    catchAsync(DeviceController.getTemplates)
);

/**
 * GET /api/v1/sites/:siteId/devices/templates/:templateName
 * Get devices by template name
 */
router.get(
    '/templates/:templateName',
    catchAsync(DeviceController.getDevicesByTemplate)
);

// ==================== Standard Device Routes ====================

/**
 * GET /api/v1/sites/:siteId/devices/summary
 * Device summary statistics
 */
router.get(
    '/summary',
    catchAsync(DeviceController.getSummary)
);

/**
 * POST /api/v1/sites/:siteId/devices
 * Create new device
 */
router.post(
    '/',
    requirePermission('PERM_INST_MANAGE_DEVICE'),
    catchAsync(DeviceController.create)
);

/**
 * GET /api/v1/sites/:siteId/devices
 * Get all devices with filters
 */
router.get(
    '/',
    catchAsync(DeviceController.getAll)
);

// ==================== Device-specific Routes ====================

/**
 * GET /api/v1/sites/:siteId/devices/:deviceId
 * Get device by ID
 */
router.get(
    '/:deviceId',
    catchAsync(DeviceController.getOne)
);

/**
 * PATCH / PUT /api/v1/sites/:siteId/devices/:deviceId
 * Update device
 */
router.patch(
    '/:deviceId',
    requirePermission('PERM_INST_MANAGE_DEVICE'),
    catchAsync(DeviceController.update)
);
router.put(
    '/:deviceId',
    requirePermission('PERM_INST_MANAGE_DEVICE'),
    catchAsync(DeviceController.update)
);

/**
 * DELETE /api/v1/sites/:siteId/devices/:deviceId
 * Delete device (soft delete)
 */
router.delete(
    '/:deviceId',
    requirePermission('PERM_INST_MANAGE_DEVICE'),
    catchAsync(DeviceController.delete)
);

/**
 * POST /api/v1/sites/:siteId/devices/:deviceId/sync
 * Sync device with config engine
 */
router.post(
    '/:deviceId/sync',
    requirePermission('PERM_INST_MANAGE_DEVICE'),
    catchAsync(DeviceController.sync)
);

/**
 * GET /api/v1/sites/:siteId/devices/:deviceId/live
 * Get live field values
 */
router.get(
    '/:deviceId/live',
    catchAsync(DeviceController.getLive)
);

/**
 * PATCH /api/v1/sites/:siteId/devices/:deviceId/thresholds
 * Update device thresholds
 */
router.patch(
    '/:deviceId/thresholds',
    requirePermission('PERM_INST_MANAGE_DEVICE'),
    catchAsync(DeviceController.updateThresholds)
);

/**
 * GET /api/v1/sites/:siteId/devices/:deviceId/settings
 * Get device settings
 */
router.get(
    '/:deviceId/settings',
    catchAsync(DeviceController.getSettings)
);

/**
 * PUT /api/v1/sites/:siteId/devices/:deviceId/settings
 * Update device settings
 */
router.put(
    '/:deviceId/settings',
    requirePermission('PERM_INST_MANAGE_DEVICE'),
    catchAsync(DeviceController.updateSettings)
);

/**
 * GET /api/v1/sites/:siteId/devices/:deviceId/audit-log
 * Get device audit log
 */
router.get(
    '/:deviceId/audit-log',
    catchAsync(DeviceController.getAuditLog)
);

export default router;

// Cross-site devices route
export const crossSiteDeviceRouter = Router();
crossSiteDeviceRouter.use(authenticate);
crossSiteDeviceRouter.get('/', catchAsync(DeviceController.getAllCrossSite));

// Global resync route
export const globalResyncRouter = Router();
globalResyncRouter.use(authenticate);
globalResyncRouter.post('/resync-event-stats', catchAsync(DeviceController.resyncEventStats));