import { Router } from 'express';
import { ReportsController } from './reports.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { requireDeviceAccess } from '../../common/middleware/requireScopeAccess';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router();

// All report routes require authentication, report:read permission, and device access
router.use(authenticate);
router.use(requirePermission('report:read'));
router.use(requireDeviceAccess());

router.get('/energy', catchAsync(ReportsController.getEnergyReport));
router.get('/dg', catchAsync(ReportsController.getDgReport));
router.get('/temperature-humidity', catchAsync(ReportsController.getTemperatureHumidityReport));

export default router;
