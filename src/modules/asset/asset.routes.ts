import { Router } from 'express';
import { AssetController } from './asset.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { requireSiteAccess, requireAssetAccess } from '../../common/middleware/requireScopeAccess';
import { requireServiceAccess } from '../../common/middleware/requireServiceAccess';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router({ mergeParams: true });

// All asset routes require authentication
router.use(authenticate);

/**
 * POST /api/v1/assets
 * Create a new asset
 */
router.post(
  '/',
  requireSiteAccess(),
  requirePermission('device:write'),
  catchAsync(AssetController.create)
);

/**
 * GET /api/v1/sites/:siteId/assets
 * Get all assets for a site
 */
router.get(
  '/',
  requireServiceAccess('assets.list'),
  requireSiteAccess({ allowNavSite: true }),
  catchAsync(AssetController.getAll)
);

/**
 * GET /api/v1/sites/:siteId/assets/hierarchy
 * Get asset hierarchy tree
 */
router.get(
  '/hierarchy',
  requireServiceAccess('assets.hierarchy.read'),
  requireSiteAccess({ allowNavSite: true }),
  catchAsync(AssetController.getHierarchy)
);

/**
 * GET /api/v1/sites/:siteId/assets/stats
 * Get asset statistics
 */
router.get(
  '/stats',
  requireSiteAccess({ allowNavSite: true }),
  catchAsync(AssetController.getStats)
);

/**
 * GET /api/v1/sites/:siteId/assets/types/:assetType
 * Get assets by type
 */
router.get(
  '/types/:assetType',
  requireSiteAccess({ allowNavSite: true }),
  catchAsync(AssetController.getByType)
);

// ==================== Asset-scoped Routes ====================
router.use('/:assetId', requireAssetAccess());

/**
 * GET /api/v1/assets/:assetId
 * Get asset by ID
 */
router.get(
  '/:assetId',
  requireServiceAccess('assets.read'),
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
  requirePermission('device:write'),
  catchAsync(AssetController.update)
);

/**
 * DELETE /api/v1/assets/:assetId
 * Delete asset
 */
router.delete(
  '/:assetId',
  requirePermission('device:write'),
  catchAsync(AssetController.delete)
);

export default router;