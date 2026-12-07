import { Router } from 'express';
import { TelemetryController } from './telemetry.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { requireSiteAccess, requireDeviceAccess, requirePhysicalAreaAccess } from '../../common/middleware/requireScopeAccess';
import { requireServiceAccess } from '../../common/middleware/requireServiceAccess';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All telemetry routes require authentication
router.use(authenticate);

// Telemetry endpoints
router.get(
  '/devices/:deviceId/telemetry/snapshots',
  requireServiceAccess('telemetry.snapshots.read'),
  requireDeviceAccess(),
  catchAsync(TelemetryController.getDeviceSnapshots)
);

router.get(
  '/telemetry/area/:areaId/summary',
  requirePhysicalAreaAccess(),
  catchAsync(TelemetryController.getAreaSummary)
);

router.get(
  '/telemetry/system/:functionalSystem/summary',
  requireSiteAccess(),
  catchAsync(TelemetryController.getSystemSummary)
);

router.get(
  '/telemetry/energy-summary',
  requireServiceAccess('telemetry.energySummary.read'),
  requireSiteAccess(),
  catchAsync(TelemetryController.getEnergySummary)
);

// Telemetry resync endpoints
router.post(
  '/telemetry/resync',
  requireServiceAccess('telemetry.site.resync'),
  requireSiteAccess(),
  requirePermission('device:write'),
  catchAsync(TelemetryController.resyncTelemetry)
);

router.post(
  '/devices/:deviceId/telemetry/resync',
  requireServiceAccess('telemetry.device.resync'),
  requireDeviceAccess(),
  requirePermission('device:write'),
  catchAsync(TelemetryController.resyncDeviceTelemetry)
);

export default router;

