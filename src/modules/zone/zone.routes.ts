import { Router } from 'express';
import { ZoneController } from './zone.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

import { requireZoneAccess } from '../../common/middleware/requireScopeAccess';
import { SiteController } from '../site/site.controller';

const router = Router({ mergeParams: true });

// All zone routes require authentication
router.use(authenticate);

/**
 * GET /api/v1/zones/:zoneId/sites
 * Get sites by zone
 */
router.get(
  '/:zoneId/sites',
  requirePermission('site:read'),
  catchAsync(SiteController.getByZone)
);

// Zone-scoped routes
router.use('/:zoneId', requireZoneAccess());

/**
 * POST /api/v1/tenants/:tenantId/zones
 * Create a new zone
 */
router.post(
  '/',
  requirePermission('zone:manage'),
  catchAsync(ZoneController.create)
);

/**
 * GET /api/v1/tenants/:tenantId/zones
 * Get all zones for a tenant
 */
router.get(
  '/',
  catchAsync(ZoneController.getAll)
);

/**
 * GET /api/v1/zones/:zoneId
 * Get zone by ID
 */
router.get(
  '/:zoneId',
  catchAsync(ZoneController.getOne)
);

/**
 * PATCH /api/v1/zones/:zoneId
 * Update zone
 */
router.patch(
  '/:zoneId',
  requirePermission('zone:manage'),
  catchAsync(ZoneController.update)
);

/**
 * DELETE /api/v1/zones/:zoneId
 * Delete zone
 */
router.delete(
  '/:zoneId',
  requirePermission('zone:manage'),
  catchAsync(ZoneController.delete)
);

/**
 * GET /api/v1/zones/:zoneId/hierarchy
 * Get zone hierarchy
 */
router.get(
  '/:zoneId/hierarchy',
  catchAsync(ZoneController.getHierarchy)
);

/**
 * GET /api/v1/zones/:zoneId/stats
 * Get zone statistics
 */
router.get(
  '/:zoneId/stats',
  catchAsync(ZoneController.getStats)
);

/**
 * POST /api/v1/zones/:zoneId/reactivate
 * Reactivate zone
 */
router.post(
  '/:zoneId/reactivate',
  requirePermission('zone:manage'),
  catchAsync(ZoneController.reactivate)
);

export default router;