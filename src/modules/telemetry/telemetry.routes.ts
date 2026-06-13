import { Router } from 'express';
import { TelemetryController } from './telemetry.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All telemetry routes require authentication
router.use(authenticate);

// Telemetry endpoints
router.get('/devices/:deviceId/telemetry/snapshots', catchAsync(TelemetryController.getDeviceSnapshots));
router.get('/telemetry/area/:areaId/summary', catchAsync(TelemetryController.getAreaSummary));
router.get('/telemetry/system/:functionalSystem/summary', catchAsync(TelemetryController.getSystemSummary));
router.get('/telemetry/energy-summary', catchAsync(TelemetryController.getEnergySummary));

export default router;

