import { Router } from 'express';
import { WidgetController } from './widget.controller';
import { authenticate } from '../../../common/middleware/authenticate';
import { requirePermission } from '../../../common/middleware/requirePermission';
import { requireDeviceAccess, requireWidgetAccess } from '../../../common/middleware/requireScopeAccess';
import { catchAsync } from '../../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All widget routes require authentication and device access verification
router.use(authenticate);
router.use(requireDeviceAccess());

/**
 * POST /api/v1/sites/:siteId/devices/:deviceId/widgets
 * Create a widget for a device
 */
router.post(
  '/',
  requirePermission('device:write'),
  catchAsync(WidgetController.create)
);

/**
 * POST /api/v1/sites/:siteId/devices/:deviceId/widgets/bulk
 * Bulk create widgets for a device
 */
router.post(
  '/bulk',
  requirePermission('device:write'),
  catchAsync(WidgetController.bulkCreate)
);

/**
 * GET /api/v1/sites/:siteId/devices/:deviceId/widgets
 * Get all widgets for a device
 */
router.get(
  '/',
  catchAsync(WidgetController.getAll)
);

/**
 * GET /api/v1/sites/:siteId/devices/:deviceId/widgets/active
 * Get active widgets for a device
 */
router.get(
  '/active',
  catchAsync(WidgetController.getActive)
);

/**
 * GET /api/v1/sites/:siteId/devices/:deviceId/widgets/paginated
 * Get widgets with pagination
 */
router.get(
  '/paginated',
  catchAsync(WidgetController.getPaginated)
);

/**
 * GET /api/v1/sites/:siteId/devices/:deviceId/widgets/:widgetId
 * Get widget by device and widget ID
 */
router.get(
  '/:widgetId',
  catchAsync(WidgetController.getByDeviceAndId)
);

/**
 * DELETE /api/v1/sites/:siteId/devices/:deviceId/widgets
 * Delete all widgets for a device
 */
router.delete(
  '/',
  requirePermission('device:write'),
  catchAsync(WidgetController.deleteAll)
);

/**
 * POST /api/v1/sites/:siteId/devices/:deviceId/widgets/sync
 * Sync widgets from Sochiot
 */
router.post(
  '/sync',
  requirePermission('device:write'),
  catchAsync(WidgetController.syncFromSochiot)
);

/**
 * PUT /api/v1/sites/:siteId/devices/:deviceId/widgets/reorder
 * Reorder widgets
 */
router.put(
  '/reorder',
  requirePermission('device:write'),
  catchAsync(WidgetController.reorder)
);

export default router;

// ============================================================
// Standalone widget routes (for widgets without device context)
// ============================================================

export const standaloneWidgetRouter = Router();
standaloneWidgetRouter.use(authenticate);
standaloneWidgetRouter.use('/:widgetId', requireWidgetAccess());

/**
 * GET /api/v1/widgets/:widgetId
 * Get widget by ID
 */
standaloneWidgetRouter.get(
  '/:widgetId',
  catchAsync(WidgetController.getOne)
);

/**
 * PATCH /api/v1/widgets/:widgetId
 * Update widget
 */
standaloneWidgetRouter.patch(
  '/:widgetId',
  requirePermission('device:write'),
  catchAsync(WidgetController.update)
);

/**
 * DELETE /api/v1/widgets/:widgetId
 * Delete widget
 */
standaloneWidgetRouter.delete(
  '/:widgetId',
  requirePermission('device:write'),
  catchAsync(WidgetController.delete)
);