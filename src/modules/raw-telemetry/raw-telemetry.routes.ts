//src/modules/raw-telemetry/raw-telemetry.routes.ts
import { Router } from 'express';
import { RawTelemetryController } from './raw-telemetry.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { requireSiteAccess, requireDeviceAccess } from '../../common/middleware/requireScopeAccess';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All raw telemetry routes require authentication
router.use(authenticate);

/**
 * POST /api/v1/sites/:siteId/raw-telemetry/resync
 * Resync raw telemetry data from MongoDB for all devices (up to 15 days)
 */
router.post(
  '/raw-telemetry/resync',
  requireSiteAccess(),
  requirePermission('device:write'),
  catchAsync(RawTelemetryController.resyncRawTelemetry)
);

/**
 * POST /api/v1/sites/:siteId/devices/:deviceId/raw-telemetry/resync
 * Resync raw telemetry data for a specific device (up to 15 days)
 * This deletes existing data for the device and re-fetches
 */
router.post(
  '/devices/:deviceId/raw-telemetry/resync',
  requireDeviceAccess(),
  requirePermission('device:write'),
  catchAsync(RawTelemetryController.resyncDeviceRawTelemetry)
);

// Site-scoped raw telemetry routes require site access verification
router.use('/raw-telemetry', requireSiteAccess());

/**
 * GET /api/v1/sites/:siteId/raw-telemetry
 * Get raw telemetry data with pagination
 * Query params: deviceId, moduleId, from, to, page, pageSize
 */
router.get(
  '/raw-telemetry',
  catchAsync(RawTelemetryController.getRawTelemetry)
);

/**
 * GET /api/v1/sites/:siteId/raw-telemetry/modules
 * Get all modules with their IDs
 * Query params: deviceId (optional)
 */
router.get(
  '/raw-telemetry/modules',
  catchAsync(RawTelemetryController.getModules)
);

/**
 * GET /api/v1/sites/:siteId/raw-telemetry/status
 * Get raw telemetry processing status
 */
router.get(
  '/raw-telemetry/status',
  catchAsync(RawTelemetryController.getStatus)
);

/**
 * GET /api/v1/sites/:siteId/raw-telemetry/:id
 * Get raw telemetry by ID
 */
router.get(
  '/raw-telemetry/:id',
  catchAsync(RawTelemetryController.getRawTelemetryById)
);

export default router;