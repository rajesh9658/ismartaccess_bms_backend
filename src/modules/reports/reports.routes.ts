import { Router } from 'express';
import { ReportsController } from './reports.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router();

// All report routes require authentication and report:read permission
router.use(authenticate);
router.use(requirePermission('report:read'));

router.get('/energy', catchAsync(ReportsController.getEnergyReport));
router.get('/dg', catchAsync(ReportsController.getDgReport));
router.get('/temperature-humidity', catchAsync(ReportsController.getTemperatureHumidityReport));

export default router;
