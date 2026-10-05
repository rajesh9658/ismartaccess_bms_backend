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
router.post('/devices/:deviceId/dg/start', requirePermission('dg:write'), catchAsync(DgController.start));
router.post('/devices/:deviceId/dg/stop', requirePermission('dg:write'), catchAsync(DgController.stop));
router.get('/dg/sessions', requirePermission('dg:read'), catchAsync(DgController.getSessions));
router.get('/dg/sessions/:sessionId', requirePermission('dg:read'), catchAsync(DgController.getSession));
router.get('/dg/analytics', requirePermission('dg:read'), catchAsync(DgController.getAnalytics));

export default router;

// Cross-site analytics route
export const crossSiteRouter = Router();
crossSiteRouter.use(authenticate);
crossSiteRouter.use(requirePermission('dg:read'));
crossSiteRouter.get('/analytics', catchAsync(DgController.getCrossSiteAnalytics));