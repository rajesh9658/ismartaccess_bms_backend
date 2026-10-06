import { Router } from 'express';
import { TenantAreaController } from './tenant-area.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

import { requireAreaAccess, requireZoneAccess } from '../../common/middleware/requireScopeAccess';
import { SiteController } from '../site/site.controller';

const router = Router({ mergeParams: true });

// All area routes require authentication
router.use(authenticate);
router.use(requireZoneAccess());

/**
 * GET /api/v1/areas/:areaId/sites
 * Get sites by area
 */
router.get(
  '/:areaId/sites',
  requirePermission('site:read'),
  catchAsync(SiteController.getByArea)
);

// Area-scoped routes
router.use('/:areaId', requireAreaAccess());

/**
 * POST /api/v1/zones/:zoneId/areas
 * Create a new area
 */
router.post(
  '/',
  requirePermission('area:manage'),
  catchAsync(TenantAreaController.create)
);

/**
 * GET /api/v1/zones/:zoneId/areas
 * Get all areas for a zone
 */
router.get(
  '/',
  catchAsync(TenantAreaController.getAll)
);

/**
 * GET /api/v1/tenants/:tenantId/areas
 * Get all areas for a tenant
 */
router.get(
  '/',
  catchAsync(TenantAreaController.getAllByTenant)
);

/**
 * GET /api/v1/areas/:areaId
 * Get area by ID
 */
router.get(
  '/:areaId',
  catchAsync(TenantAreaController.getOne)
);

/**
 * PATCH /api/v1/areas/:areaId
 * Update area
 */
router.patch(
  '/:areaId',
  requirePermission('area:manage'),
  catchAsync(TenantAreaController.update)
);

/**
 * DELETE /api/v1/areas/:areaId
 * Delete area
 */
router.delete(
  '/:areaId',
  requirePermission('area:manage'),
  catchAsync(TenantAreaController.delete)
);

/**
 * GET /api/v1/areas/:areaId/hierarchy
 * Get area hierarchy
 */
router.get(
  '/:areaId/hierarchy',
  catchAsync(TenantAreaController.getHierarchy)
);

/**
 * GET /api/v1/areas/:areaId/stats
 * Get area statistics
 */
router.get(
  '/:areaId/stats',
  catchAsync(TenantAreaController.getStats)
);

/**
 * POST /api/v1/areas/:areaId/reactivate
 * Reactivate area
 */
router.post(
  '/:areaId/reactivate',
  requirePermission('area:manage'),
  catchAsync(TenantAreaController.reactivate)
);

export default router;