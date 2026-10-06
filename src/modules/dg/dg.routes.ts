import { Router } from 'express';
import { DgController } from './dg.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { requireSiteAccess, requireDeviceAccess } from '../../common/middleware/requireScopeAccess';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All DG routes require authentication
router.use(authenticate);

// DG session endpoints for specific device
router.post('/devices/:deviceId/dg/start', requireDeviceAccess(), requirePermission('dg:write'), catchAsync(DgController.start));
router.post('/devices/:deviceId/dg/stop', requireDeviceAccess(), requirePermission('dg:write'), catchAsync(DgController.stop));

// Site-scoped DG routes
router.use('/dg', requireSiteAccess());
router.get('/dg/sessions', requirePermission('dg:read'), catchAsync(DgController.getSessions));
router.get('/dg/sessions/:sessionId', requirePermission('dg:read'), catchAsync(DgController.getSession));
router.get('/dg/analytics', requirePermission('dg:read'), catchAsync(DgController.getAnalytics));

export default router;

// Cross-site analytics route
export const crossSiteRouter = Router();
crossSiteRouter.use(authenticate);
crossSiteRouter.use(requirePermission('dg:read'));
crossSiteRouter.get('/analytics', catchAsync(DgController.getCrossSiteAnalytics));