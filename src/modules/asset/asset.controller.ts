import { Response } from 'express';
import { AssetService } from './asset.service';
import { accessScopeResolver } from '../rbac/access-scope-resolver';
import { createAssetSchema, updateAssetSchema, assetQuerySchema } from './asset.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';
import { BadRequestError, ForbiddenError } from '../../common/errors/HttpErrors';

const assetService = new AssetService();

export class AssetController {
  private static async verifySiteAccess(req: AuthenticatedRequest, siteId: number, allowNavSite = false): Promise<void> {
    const user = req.user;
    const isSuperAdmin = Boolean(
      user?.isRootUser ||
      user?.permissions?.includes('PERM_SUPER_ADMIN') ||
      user?.roles?.includes('SUPER_ADMIN') ||
      (user as any)?.role === 'SUPER_ADMIN'
    );
    if (!isSuperAdmin && user?.id) {
      const scope = await accessScopeResolver.resolve(user.id);
      if (allowNavSite && (scope.deviceIds !== null || scope.assetIds !== null)) {
        if (scope.navSiteIds.includes(siteId)) {
          return;
        }
      }
      const permittedSites = scope.operationalSiteIds;
      if (permittedSites !== null && !permittedSites.includes(siteId)) {
        throw new ForbiddenError('You do not have access to this site or its assets', 'FORBIDDEN_SITE_ACCESS');
      }
    }
  }

  /**
   * POST /api/v1/sites/:siteId/assets or POST /api/v1/assets
   * Create a new asset
   */
  static create = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    let siteId = Number(req.params.siteId || req.body?.siteId);

    // If siteId not provided directly, try to derive from parent asset
    if ((!siteId || isNaN(siteId)) && (req.body?.parentId || req.body?.parentAssetId)) {
      const parentId = req.body.parentId || req.body.parentAssetId;
      const parent = await assetService.findById(parentId).catch(() => null);
      if (parent) {
        siteId = parent.siteId;
      }
    }

    if (!siteId || isNaN(siteId)) {
      throw new BadRequestError('siteId is required to create an asset', 'SITE_ID_REQUIRED');
    }

    await AssetController.verifySiteAccess(req, siteId);

    const validated = createAssetSchema.parse(req.body);
    const asset = await assetService.create(siteId, validated, req.user?.id);
    sendSuccess(res, asset);
  });

  /**
   * GET /api/v1/sites/:siteId/assets or GET /api/v1/assets
   * Get all assets for a site or across user's accessible sites with pagination and filtering
   */
  static getAll = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const rawSiteId = req.params.siteId || req.query?.siteId;
    const siteId = rawSiteId !== undefined ? Number(rawSiteId) : undefined;
    if (rawSiteId !== undefined && (isNaN(siteId!) || siteId! <= 0)) {
      throw new BadRequestError('Invalid siteId', 'INVALID_SITE_ID');
    }

    const { page, pageSize } = parsePagination(req.query);
    const filters = assetQuerySchema.parse(req.query);

    const user = req.user;
    const isSuperAdmin = Boolean(
      user?.isRootUser ||
      user?.permissions?.includes('PERM_SUPER_ADMIN') ||
      user?.roles?.includes('SUPER_ADMIN') ||
      (user as any)?.role === 'SUPER_ADMIN'
    );

    let permittedSiteIds: number[] | undefined = undefined;
    let permittedAssetIds: string[] | undefined = undefined;

    if (!isSuperAdmin && user?.id) {
      const scope = await accessScopeResolver.resolve(user.id);
      if (scope.assetIds !== null) {
        permittedAssetIds = scope.assetIds;
      }

      if (scope.operationalSiteIds !== null) {
        const allowedSites = Array.from(new Set([...scope.operationalSiteIds, ...scope.navSiteIds]));
        permittedSiteIds = allowedSites;

        // If user has access to zero sites, return empty list immediately
        if (permittedSiteIds.length === 0) {
          sendSuccess(res, [], buildMeta(0, page, pageSize));
          return;
        }

        // If a specific siteId was requested, verify user has permission for that site
        if (siteId !== undefined && !permittedSiteIds.includes(siteId)) {
          sendSuccess(res, [], buildMeta(0, page, pageSize));
          return;
        }
      }
    }

    const { data, total } = await assetService.findAll(siteId, page, pageSize, filters, permittedSiteIds, permittedAssetIds);
    const meta = buildMeta(total, page, pageSize);

    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/sites/:siteId/assets/hierarchy or GET /api/v1/assets/hierarchy
   * Get asset hierarchy tree
   */
  static getHierarchy = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    let siteId = Number(req.params.siteId || req.query?.siteId);
    const rootAssetId = req.query.rootAssetId as string;

    if ((!siteId || isNaN(siteId)) && rootAssetId) {
      const rootAsset = await assetService.findById(rootAssetId).catch(() => null);
      if (rootAsset) {
        siteId = rootAsset.siteId;
      }
    }

    if (!siteId || isNaN(siteId)) {
      throw new BadRequestError('siteId is required', 'SITE_ID_REQUIRED');
    }

    await AssetController.verifySiteAccess(req, siteId);

    const hierarchy = await assetService.getHierarchy(siteId, rootAssetId);
    sendSuccess(res, hierarchy);
  });

  /**
   * GET /api/v1/assets/:assetId
   * Get asset by ID
   */
  static getOne = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const assetId = req.params.assetId as string;
    const asset = await assetService.findById(assetId);
    await AssetController.verifySiteAccess(req, asset.siteId, true);
    sendSuccess(res, asset);
  });

  /**
   * GET /api/v1/assets/:assetId/tree
   * Get subtree hierarchy for an asset
   */
  static getTree = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const assetId = req.params.assetId as string;
    const asset = await assetService.findById(assetId);
    await AssetController.verifySiteAccess(req, asset.siteId, true);
    const tree = await assetService.getHierarchy(asset.siteId, assetId);
    sendSuccess(res, tree);
  });

  /**
   * GET /api/v1/assets/:assetId/devices
   * Get all devices under an asset (including sub-assets)
   */
  static getDevices = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const assetId = req.params.assetId as string;
    const asset = await assetService.findById(assetId);
    await AssetController.verifySiteAccess(req, asset.siteId, true);
    const devices = await assetService.getDevicesUnderAsset(assetId);
    sendSuccess(res, devices);
  });

  /**
   * PATCH /api/v1/assets/:assetId
   * Update asset
   */
  static update = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const assetId = req.params.assetId as string;
    const existing = await assetService.findById(assetId);
    await AssetController.verifySiteAccess(req, existing.siteId);
    const validated = updateAssetSchema.parse(req.body);
    const asset = await assetService.update(assetId, validated, req.user?.id);
    sendSuccess(res, asset);
  });

  /**
   * DELETE /api/v1/assets/:assetId
   * Delete asset
   */
  static delete = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const assetId = req.params.assetId as string;
    const existing = await assetService.findById(assetId);
    await AssetController.verifySiteAccess(req, existing.siteId);
    const asset = await assetService.delete(assetId, req.user?.id);
    sendSuccess(res, asset);
  });

  /**
   * GET /api/v1/sites/:siteId/assets/stats or GET /api/v1/assets/stats
   * Get asset statistics
   */
  static getStats = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId || req.query?.siteId);
    if (!siteId || isNaN(siteId)) {
      throw new BadRequestError('siteId is required', 'SITE_ID_REQUIRED');
    }
    await AssetController.verifySiteAccess(req, siteId);
    const stats = await assetService.getStats(siteId);
    sendSuccess(res, stats);
  });

  /**
   * GET /api/v1/sites/:siteId/assets/types/:assetType or GET /api/v1/assets/types/:assetType
   * Get assets by type
   */
  static getByType = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId || req.query?.siteId);
    if (!siteId || isNaN(siteId)) {
      throw new BadRequestError('siteId is required', 'SITE_ID_REQUIRED');
    }
    await AssetController.verifySiteAccess(req, siteId);
    const assetType = req.params.assetType as string;
    const assets = await assetService.findByType(siteId, assetType);
    sendSuccess(res, assets);
  });
}