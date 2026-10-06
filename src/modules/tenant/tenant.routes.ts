import { Router } from 'express';
import { TenantController } from './tenant.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission, requireSuperAdmin } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router();

// All tenant routes require authentication
router.use(authenticate);

/**
 * POST /api/v1/tenants
 * Create a new tenant (Super Admin only)
 * this needs to change to admin also admin create only the tenant of its own
 */
router.post(
  '/',
  requireSuperAdmin(),
  catchAsync(TenantController.create)
);

/**
 * GET /api/v1/tenants
 * Get tenants with pagination (Super Admin gets all, non-superadmin gets their tenant/org)
 */
router.get(
  '/',
  requirePermission('site:read'),
  catchAsync(TenantController.getAll)
);

import { SiteController } from '../site/site.controller';

/**
 * GET /api/v1/tenants/:tenantId/sites
 * Get sites by tenant
 */
router.get(
  '/:tenantId/sites',
  requirePermission('site:read'),
  catchAsync(SiteController.getByTenant)
);

/**
 * GET /api/v1/tenants/:tenantId
 * Get tenant by ID
 */
router.get(
  '/:tenantId',
  requirePermission('site:read'),
  catchAsync(TenantController.getOne)
);

/**
 * PATCH /api/v1/tenants/:tenantId
 * Update tenant
 */
router.patch(
  '/:tenantId',
  requireSuperAdmin(),
  catchAsync(TenantController.update)
);

/**
 * DELETE /api/v1/tenants/:tenantId
 * Delete tenant (soft delete)
 */
router.delete(
  '/:tenantId',
  requireSuperAdmin(),
  catchAsync(TenantController.delete)
);

/**
 * PATCH /api/v1/tenants/:tenantId/features
 * Update tenant features
 */
router.patch(
  '/:tenantId/features',
  requireSuperAdmin(),
  catchAsync(TenantController.updateFeatures)
);

/**
 * PATCH /api/v1/tenants/:tenantId/subscription
 * Update tenant subscription
 */
router.patch(
  '/:tenantId/subscription',
  requireSuperAdmin(),
  catchAsync(TenantController.updateSubscription)
);

/**
 * GET /api/v1/tenants/:tenantId/dashboard
 * Get tenant dashboard data
 */
router.get(
  '/:tenantId/dashboard',
  requirePermission('dashboard:read'),
  catchAsync(TenantController.getDashboard)
);

/**
 * POST /api/v1/tenants/:tenantId/reactivate
 * Reactivate tenant (Super Admin only)
 */
router.post(
  '/:tenantId/reactivate',
  requireSuperAdmin(),
  catchAsync(TenantController.reactivate)
);

export default router;