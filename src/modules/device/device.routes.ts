import { Router } from 'express';
import { DeviceController } from './device.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission, requireSuperAdmin } from '../../common/middleware/requirePermission';
import { requireSiteAccess, requireDeviceAccess } from '../../common/middleware/requireScopeAccess';
import { requireServiceAccess } from '../../common/middleware/requireServiceAccess';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All device routes require authentication
router.use(authenticate);
router.use(requirePermission('device:read'));

// ==================== Template-based Routes ====================
// These must come before parameterized routes like /:deviceId

/**
 * POST /api/v1/sites/:siteId/devices/from-template
 * Create device from frontend template payload
 */
router.post(
    '/from-template',
    requireSiteAccess(),
    requirePermission('device:write'),
    catchAsync(DeviceController.createFromTemplate)
);

/**
 * GET /api/v1/sites/:siteId/devices/templates
 * Get all template names
 */
router.get(
    '/templates',
    requireSiteAccess(),
    catchAsync(DeviceController.getTemplates)
);

/**
 * GET /api/v1/sites/:siteId/devices/templates/:templateName
 * Get devices by template name
 */
router.get(
    '/templates/:templateName',
    requireSiteAccess(),
    catchAsync(DeviceController.getDevicesByTemplate)
);

// ==================== Standard Device Routes ====================

/**
 * GET /api/v1/sites/:siteId/devices/summary
 * Device summary statistics
 */
router.get(
    '/summary',
    requireSiteAccess(),
    catchAsync(DeviceController.getSummary)
);

/**
 * GET /api/v1/sites/:siteId/devices/recent_events
 * Get recent events for all devices in a site
 */
router.get(
    '/recent_events',
    requireServiceAccess('events.recentDevices'),
    requireSiteAccess(),
    catchAsync(DeviceController.getRecentEvents)
);

/**
 * POST /api/v1/sites/:siteId/devices
 * Create new device
 */
router.post(
    '/',
    requireSiteAccess(),
    requirePermission('device:write'),
    catchAsync(DeviceController.create)
);

/**
 * GET /api/v1/sites/:siteId/devices
 * Get all devices with filters
 */
router.get(
    '/',
    requireServiceAccess('devices.list'),
    requireSiteAccess({ allowNavSite: true }),
    catchAsync(DeviceController.getAll)
);

// ==================== Device-specific Routes ====================
router.use('/:deviceId', requireDeviceAccess());

/**
 * GET /api/v1/sites/:siteId/devices/:deviceId
 * Get device by ID
 */
router.get(
    '/:deviceId',
    requireServiceAccess('devices.read'),
    catchAsync(DeviceController.getOne)
);

/**
 * PATCH / PUT /api/v1/sites/:siteId/devices/:deviceId
 * Update device
 */
router.patch(
    '/:deviceId',
    requireServiceAccess('devices.update.patch'),
    requirePermission('device:write'),
    catchAsync(DeviceController.update)
);
router.put(
    '/:deviceId',
    requireServiceAccess('devices.update.put'),
    requirePermission('device:write'),
    catchAsync(DeviceController.update)
);

/**
 * DELETE /api/v1/sites/:siteId/devices/:deviceId
 * Delete device (soft delete)
 */
router.delete(
    '/:deviceId',
    requirePermission('device:delete'),
    catchAsync(DeviceController.delete)
);

/**
 * POST /api/v1/sites/:siteId/devices/:deviceId/sync
 * Sync device with config engine
 */
router.post(
    '/:deviceId/sync',
    requireServiceAccess('devices.sync'),
    requirePermission('device:write'),
    catchAsync(DeviceController.sync)
);

/**
 * GET /api/v1/sites/:siteId/devices/:deviceId/live
 * Get live field values
 */
router.get(
    '/:deviceId/live',
    requireServiceAccess('events.live'),
    catchAsync(DeviceController.getLive)
);

/**
 * GET /api/v1/sites/:siteId/devices/:deviceId/events/latest
 * Get latest event telemetry formatted with device settings
 */
router.get(
    '/:deviceId/events/latest',
    requireServiceAccess('events.latest'),
    catchAsync(DeviceController.getLatestEvents)
);

/**
 * GET /api/v1/sites/:siteId/devices/:deviceId/latest
 * Alias for latest event telemetry
 */
router.get(
    '/:deviceId/latest',
    requireServiceAccess('events.latestAlias'),
    catchAsync(DeviceController.getLatestEvents)
);

/**
 * PATCH /api/v1/sites/:siteId/devices/:deviceId/thresholds
 * Update device thresholds
 */
router.patch(
    '/:deviceId/thresholds',
    requireServiceAccess('devices.thresholds.write'),
    requirePermission('device:write'),
    catchAsync(DeviceController.updateThresholds)
);

/**
 * GET /api/v1/sites/:siteId/devices/:deviceId/settings
 * Get device settings
 */
router.get(
    '/:deviceId/settings',
    requireServiceAccess('devices.settings.read'),
    catchAsync(DeviceController.getSettings)
);

/**
 * PUT /api/v1/sites/:siteId/devices/:deviceId/settings
 * Update device settings
 */
router.put(
    '/:deviceId/settings',
    requireServiceAccess('devices.settings.write'),
    requirePermission('device:write'),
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
    requireServiceAccess('devices.rules.list'),
    catchAsync(DeviceController.getRules)
);

/**
 * GET /api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId
 * Get a specific rule
 */
router.get(
    '/:deviceId/rules/:ruleId',
    requireServiceAccess('devices.rules.read'),
    catchAsync(DeviceController.getRule)
);

/**
 * PUT /api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId
 * Update a rule (condition type, consequence type, etc.)
 */
router.put(
    '/:deviceId/rules/:ruleId',
    requirePermission('device:write'),
    catchAsync(DeviceController.updateRule)
);

/**
 * PATCH /api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId/fields/:fieldName
 * Update a single rule field (condition type, consequence type, etc.)
 */
router.patch(
    '/:deviceId/rules/:ruleId/fields/:fieldName',
    requirePermission('device:write'),
    catchAsync(DeviceController.updateRuleField)
);

/**
 * DELETE /api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId
 * Delete a rule (soft delete)
 */
router.delete(
    '/:deviceId/rules/:ruleId',
    requirePermission('device:write'),
    catchAsync(DeviceController.deleteRule)
);

/**
 * POST /api/v1/sites/:siteId/devices/:deviceId/rules/sync
 * Sync rules from Sochiot
 */
router.post(
    '/:deviceId/rules/sync',
    requireServiceAccess('devices.rules.bulkSync'),
    requirePermission('device:write'),
    catchAsync(DeviceController.syncRules)
);

export default router;

// ============================================================
// Cross-site devices route
// ============================================================
export const crossSiteDeviceRouter = Router();
crossSiteDeviceRouter.use(authenticate);
crossSiteDeviceRouter.use(requirePermission('device:read'));
crossSiteDeviceRouter.get('/', catchAsync(DeviceController.getAllCrossSite));

/**
 * POST /api/v1/devices/events/latest/batch
 * Batch fetch latest telemetry for up to 20 devices by bmsDeviceId
 */
crossSiteDeviceRouter.post('/events/latest/batch', catchAsync(DeviceController.getBatchLatestEventsDirect));

crossSiteDeviceRouter.use('/:deviceId', requireDeviceAccess());
crossSiteDeviceRouter.use('/:id', requireDeviceAccess());

crossSiteDeviceRouter.get('/:deviceId/events/latest', catchAsync(DeviceController.getLatestEventsDirect));
crossSiteDeviceRouter.get('/:deviceId/latest', catchAsync(DeviceController.getLatestEventsDirect));

/**
 * GET /api/v1/devices/:id
 * Get device detail directly by numeric ID or bmsDeviceId
 */
crossSiteDeviceRouter.get('/:id', requireServiceAccess('devices.direct.read'), catchAsync(DeviceController.getOneCrossSite));

/**
 * PATCH /api/v1/devices/:id
 * Update device directly by ID (siteId is optional via query/body or auto-resolved)
 */
crossSiteDeviceRouter.patch(
    '/:id',
    requirePermission('device:write'),
    catchAsync(DeviceController.update)
);

// ============================================================
// Global resync route
// ============================================================
export const globalResyncRouter = Router();
globalResyncRouter.post(
    '/resync-event-stats',
    authenticate,
    requireSuperAdmin(),
    catchAsync(DeviceController.resyncEventStats)
);