import { Router } from 'express';
import { TenantController } from './tenant.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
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
  requirePermission('SUPER_ADMIN'),
  catchAsync(TenantController.create)
);

/**
 * GET /api/v1/tenants
 * Get tenants with pagination (Super Admin gets all, non-superadmin gets their tenant/org)
 */
router.get(
  '/',
  catchAsync(TenantController.getAll)
);

/**
 * GET /api/v1/tenants/:tenantId
 * Get tenant by ID
 */
router.get(
  '/:tenantId',
  catchAsync(TenantController.getOne)
);

/**
 * PATCH /api/v1/tenants/:tenantId
 * Update tenant
 */
router.patch(
  '/:tenantId',
  requirePermission('SUPER_ADMIN'),
  catchAsync(TenantController.update)
);

/**
 * DELETE /api/v1/tenants/:tenantId
 * Delete tenant (soft delete)
 */
router.delete(
  '/:tenantId',
  requirePermission('SUPER_ADMIN'),
  catchAsync(TenantController.delete)
);

/**
 * PATCH /api/v1/tenants/:tenantId/features
 * Update tenant features
 */
router.patch(
  '/:tenantId/features',
  requirePermission('SUPER_ADMIN'),
  catchAsync(TenantController.updateFeatures)
);

/**
 * PATCH /api/v1/tenants/:tenantId/subscription
 * Update tenant subscription
 */
router.patch(
  '/:tenantId/subscription',
  requirePermission('SUPER_ADMIN'),
  catchAsync(TenantController.updateSubscription)
);

/**
 * GET /api/v1/tenants/:tenantId/dashboard
 * Get tenant dashboard data
 */
router.get(
  '/:tenantId/dashboard',
  catchAsync(TenantController.getDashboard)
);

/**
 * POST /api/v1/tenants/:tenantId/reactivate
 * Reactivate tenant (Super Admin only)
 */
router.post(
  '/:tenantId/reactivate',
  requirePermission('SUPER_ADMIN'),
  catchAsync(TenantController.reactivate)
);

export default router;