import { Router } from 'express';
import { DgController } from './dg.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission, requireSiteAccess } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All DG routes require authentication and site access verification
router.use(authenticate);
router.use(requireSiteAccess());

// DG session endpoints
router.post('/devices/:deviceId/dg/start', requirePermission('dg:manage'), catchAsync(DgController.start));
router.post('/devices/:deviceId/dg/stop', requirePermission('dg:manage'), catchAsync(DgController.stop));
router.get('/dg/sessions', catchAsync(DgController.getSessions));
router.get('/dg/sessions/:sessionId', catchAsync(DgController.getSession));
router.get('/dg/analytics', catchAsync(DgController.getAnalytics));

export default router;

// Cross-site analytics route (super admin / admin only)
export const crossSiteRouter = Router();
crossSiteRouter.use(authenticate);
crossSiteRouter.use(requirePermission('dg:manage'));
crossSiteRouter.get('/analytics', catchAsync(DgController.getCrossSiteAnalytics));