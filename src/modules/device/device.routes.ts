import { Router } from 'express';
import { DeviceController } from './device.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission, requireSiteAccess } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All device routes require authentication and site access verification
router.use(authenticate);
router.use(requireSiteAccess());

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
 * GET /api/v1/sites/:siteId/devices/recent_events
 * Get recent events for all devices in a site
 */
router.get(
    '/recent_events',
    catchAsync(DeviceController.getRecentEvents)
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
 * GET /api/v1/sites/:siteId/devices/:deviceId/events/latest
 * Get latest event telemetry formatted with device settings
 */
router.get(
    '/:deviceId/events/latest',
    catchAsync(DeviceController.getLatestEvents)
);

/**
 * GET /api/v1/sites/:siteId/devices/:deviceId/latest
 * Alias for latest event telemetry
 */
router.get(
    '/:deviceId/latest',
    catchAsync(DeviceController.getLatestEvents)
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

// ==================== Rule Routes (NEW) ====================
// These must come AFTER /:deviceId but BEFORE any wildcard routes

/**
 * GET /api/v1/sites/:siteId/devices/:deviceId/rules
 * Get all rules for a device
 */
router.get(
    '/:deviceId/rules',
    catchAsync(DeviceController.getRules)
);

/**
 * GET /api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId
 * Get a specific rule
 */
router.get(
    '/:deviceId/rules/:ruleId',
    catchAsync(DeviceController.getRule)
);

/**
 * PUT /api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId
 * Update a rule (condition type, consequence type, etc.)
 */
router.put(
    '/:deviceId/rules/:ruleId',
    requirePermission('PERM_INST_MANAGE_DEVICE'),
    catchAsync(DeviceController.updateRule)
);

/**
 * PATCH /api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId/fields/:fieldName
 * Update a single rule field (condition type, consequence type, etc.)
 */
router.patch(
    '/:deviceId/rules/:ruleId/fields/:fieldName',
    requirePermission('PERM_INST_MANAGE_DEVICE'),
    catchAsync(DeviceController.updateRuleField)
);

/**
 * DELETE /api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId
 * Delete a rule (soft delete)
 */
router.delete(
    '/:deviceId/rules/:ruleId',
    requirePermission('PERM_INST_MANAGE_DEVICE'),
    catchAsync(DeviceController.deleteRule)
);

/**
 * POST /api/v1/sites/:siteId/devices/:deviceId/rules/sync
 * Sync rules from Sochiot
 */
router.post(
    '/:deviceId/rules/sync',
    requirePermission('PERM_INST_MANAGE_DEVICE'),
    catchAsync(DeviceController.syncRules)
);

export default router;

// ============================================================
// Cross-site devices route
// ============================================================
export const crossSiteDeviceRouter = Router();
crossSiteDeviceRouter.use(authenticate);
crossSiteDeviceRouter.get('/', catchAsync(DeviceController.getAllCrossSite));

/**
 * POST /api/v1/devices/events/latest/batch
 * Batch fetch latest telemetry for up to 20 devices by bmsDeviceId
 */
crossSiteDeviceRouter.post('/events/latest/batch', catchAsync(DeviceController.getBatchLatestEventsDirect));

crossSiteDeviceRouter.get('/:deviceId/events/latest', catchAsync(DeviceController.getLatestEventsDirect));
crossSiteDeviceRouter.get('/:deviceId/latest', catchAsync(DeviceController.getLatestEventsDirect));

/**
 * GET /api/v1/devices/:id
 * Get device detail directly by numeric ID or bmsDeviceId
 */
crossSiteDeviceRouter.get('/:id', catchAsync(DeviceController.getOneCrossSite));

/**
 * PATCH /api/v1/devices/:id
 * Update device directly by ID (siteId is optional via query/body or auto-resolved)
 */
crossSiteDeviceRouter.patch(
    '/:id',
    requirePermission('PERM_INST_MANAGE_DEVICE'),
    catchAsync(DeviceController.update)
);

// ============================================================
// Global resync route
// ============================================================
export const globalResyncRouter = Router();
globalResyncRouter.post(
    '/resync-event-stats',
    authenticate,
    requirePermission('PERM_INST_MANAGE_DEVICE'),
    catchAsync(DeviceController.resyncEventStats)
);