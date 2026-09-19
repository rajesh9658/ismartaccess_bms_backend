import { Router } from 'express';
import { TelemetryController } from './telemetry.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission, requireSiteAccess } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All telemetry routes require authentication and site access verification
router.use(authenticate);
router.use(requireSiteAccess());

// Telemetry endpoints
router.get('/devices/:deviceId/telemetry/snapshots', catchAsync(TelemetryController.getDeviceSnapshots));
router.get('/telemetry/area/:areaId/summary', catchAsync(TelemetryController.getAreaSummary));
router.get('/telemetry/system/:functionalSystem/summary', catchAsync(TelemetryController.getSystemSummary));
router.get('/telemetry/energy-summary', catchAsync(TelemetryController.getEnergySummary));

// Telemetry resync endpoints
router.post(
  '/telemetry/resync',
  requirePermission('PERM_INST_MANAGE_DEVICE'),
  catchAsync(TelemetryController.resyncTelemetry)
);

router.post(
  '/devices/:deviceId/telemetry/resync',
  requirePermission('PERM_INST_MANAGE_DEVICE'),
  catchAsync(TelemetryController.resyncDeviceTelemetry)
);

export default router;

