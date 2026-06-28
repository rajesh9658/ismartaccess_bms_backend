import { Router } from 'express';
import { AqiDeviationController } from './aqi-deviation.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';

const router = Router({ mergeParams: true });

// Require authentication for all routes
router.use(authenticate);

// GET /api/v1/sites/:siteId/aqi-deviation-range
router.get('/', AqiDeviationController.getRange);

// POST /api/v1/sites/:siteId/aqi-deviation-range (Restrict to admin)
router.post(
  '/', 
  requirePermission('PERM_SUPER_ADMIN'),
  AqiDeviationController.setRange
);

export default router;
