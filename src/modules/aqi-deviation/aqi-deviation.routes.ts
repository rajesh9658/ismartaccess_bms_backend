import { Router } from 'express';
import { AqiDeviationController } from './aqi-deviation.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requireSiteAccess } from '../../common/middleware/requireScopeAccess';
import { requireSuperAdmin } from '../../common/middleware/requireSuperAdmin';
import { requireServiceAccess } from '../../common/middleware/requireServiceAccess';

const router = Router({ mergeParams: true });

// Require authentication and site access verification for all routes
router.use(authenticate);
router.use(requireSiteAccess());

// GET /api/v1/sites/:siteId/aqi-deviation-range
router.get('/', requireServiceAccess('aqi.deviation.read'), AqiDeviationController.getRange);

// POST /api/v1/sites/:siteId/aqi-deviation-range (Restrict to superadmin)
router.post(
  '/', 
  requireSuperAdmin(),
  AqiDeviationController.setRange
);

export default router;
