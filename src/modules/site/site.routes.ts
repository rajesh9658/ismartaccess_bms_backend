import { Router } from 'express';
import { SiteController } from './site.controller';
import { DeviceController } from '../device/device.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router();

// All site routes require authentication
router.use(authenticate);

// Site CRUD - Admin only for write operations
router.post('/', requirePermission('ADMIN'), catchAsync(SiteController.create));
router.get('/', catchAsync(SiteController.getAll));
router.get('/:siteId', catchAsync(SiteController.getOne));
router.patch('/:siteId', requirePermission('ADMIN'), catchAsync(SiteController.update));
router.delete('/:siteId', requirePermission('ADMIN'), catchAsync(SiteController.delete));
router.get('/:siteId/hierarchy', catchAsync(SiteController.getHierarchy));

/**
 * GET /api/v1/sites/:siteId/recent_events
 * Get recent events for all devices in a site.
 * Collects moduleIds from device settings and sochiotMeta,
 * then returns the latest events from MongoDB.
 */
router.get('/:siteId/recent_events', catchAsync(DeviceController.getRecentEvents));

export default router;
