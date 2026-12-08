import { Router } from 'express';
import { SiteController } from './site.controller';
import { DeviceController } from '../device/device.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { requireSiteAccess, requireTenantAccess, requireZoneAccess, requireTenantAreaAccess } from '../../common/middleware/requireScopeAccess';
import { requireServiceAccess } from '../../common/middleware/requireServiceAccess';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router();

// All site routes require authentication
router.use(authenticate);

// ============================================================
// Multi-tenant hierarchy routes (NEW)
// ============================================================

/**
 * GET /api/v1/tenants/:tenantId/sites
 * Get sites by tenant
 */
router.get(
  '/tenants/:tenantId/sites',
  requireTenantAccess(),
  catchAsync(SiteController.getByTenant)
);

/**
 * GET /api/v1/zones/:zoneId/sites
 * Get sites by zone
 */
router.get(
  '/zones/:zoneId/sites',
  requireZoneAccess(),
  catchAsync(SiteController.getByZone)
);

/**
 * GET /api/v1/areas/:areaId/sites
 * Get sites by area
 */
router.get(
  '/areas/:areaId/sites',
  requireTenantAreaAccess(),
  catchAsync(SiteController.getByArea)
);

// ============================================================
// Site CRUD - Admin only for write operations
// ============================================================

router.post('/', requirePermission('site:manage'), catchAsync(SiteController.create));
router.get('/', requireServiceAccess('sites.list'), catchAsync(SiteController.getAll));

/**
 * GET /api/v1/sites/filter
 * Filter sites with multi-tenant parameters
 */
router.get('/filter', requireServiceAccess('sites.filter'), catchAsync(SiteController.getFiltered));

/**
 * GET /api/v1/sites/templates-and-features
 * Get available site templates and features metadata enums
 */
router.get('/templates-and-features', catchAsync(SiteController.getTemplatesAndFeatures));

router.get(
  '/:siteId',
  requireServiceAccess('sites.read'),
  requireSiteAccess({ allowInactiveForConfigEngine: true }),
  catchAsync(SiteController.getOne)
);
router.patch('/:siteId', requirePermission('site:manage'), requireSiteAccess(), catchAsync(SiteController.update));
router.delete('/:siteId', requirePermission('site:manage'), requireSiteAccess(), catchAsync(SiteController.delete));

/**
 * GET /api/v1/sites/:siteId/hierarchy
 * Get site hierarchy
 */
router.get('/:siteId/hierarchy', requireServiceAccess('sites.hierarchy.read'), requireSiteAccess(), catchAsync(SiteController.getHierarchy));

/**
 * GET /api/v1/sites/:siteId/stats
 * Get site statistics
 */
router.get('/:siteId/stats', requireSiteAccess(), catchAsync(SiteController.getStats));

/**
 * GET /api/v1/sites/:siteId/recent_events
 * Get recent events for all devices in a site.
 * Collects moduleIds from device settings and sochiotMeta,
 * then returns the latest events from MongoDB.
 */
router.get('/:siteId/recent_events', requireServiceAccess('events.recentSite'), requireSiteAccess(), catchAsync(DeviceController.getRecentEvents));

export default router;
