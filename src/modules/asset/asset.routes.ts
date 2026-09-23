import { Router } from 'express';
import { AssetController } from './asset.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission, requireSiteAccess } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All asset routes require authentication and site access verification (when site-scoped)
router.use(authenticate);
router.use(requireSiteAccess());

/**
 * POST /api/v1/assets
 * Create a new asset
 */
router.post(
  '/',
  requirePermission('PERM_INST_MANAGE_DEVICE'),
  catchAsync(AssetController.create)
);

/**
 * GET /api/v1/sites/:siteId/assets
 * Get all assets for a site
 */
router.get(
  '/',
  catchAsync(AssetController.getAll)
);

/**
 * GET /api/v1/sites/:siteId/assets/hierarchy
 * Get asset hierarchy tree
 */
router.get(
  '/hierarchy',
  catchAsync(AssetController.getHierarchy)
);

/**
 * GET /api/v1/sites/:siteId/assets/stats
 * Get asset statistics
 */
router.get(
  '/stats',
  catchAsync(AssetController.getStats)
);

/**
 * GET /api/v1/sites/:siteId/assets/types/:assetType
 * Get assets by type
 */
router.get(
  '/types/:assetType',
  catchAsync(AssetController.getByType)
);

/**
 * GET /api/v1/assets/:assetId
 * Get asset by ID
 */
router.get(
  '/:assetId',
  catchAsync(AssetController.getOne)
);

/**
 * GET /api/v1/assets/:assetId/tree
 * Get asset subtree hierarchy
 */
router.get(
  '/:assetId/tree',
  catchAsync(AssetController.getTree)
);

/**
 * GET /api/v1/assets/:assetId/devices
 * Get all devices under asset
 */
router.get(
  '/:assetId/devices',
  catchAsync(AssetController.getDevices)
);

/**
 * PATCH /api/v1/assets/:assetId
 * Update asset
 */
router.patch(
  '/:assetId',
  requirePermission('PERM_INST_MANAGE_DEVICE'),
  catchAsync(AssetController.update)
);

/**
 * DELETE /api/v1/assets/:assetId
 * Delete asset
 */
router.delete(
  '/:assetId',
  requirePermission('PERM_INST_MANAGE_DEVICE'),
  catchAsync(AssetController.delete)
);

export default router;