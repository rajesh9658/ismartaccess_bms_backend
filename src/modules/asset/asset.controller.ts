import { Response } from 'express';
import { AssetService } from './asset.service';
import { createAssetSchema, updateAssetSchema, assetQuerySchema } from './asset.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';

const assetService = new AssetService();

export class AssetController {
  /**
   * POST /api/v1/sites/:siteId/assets
   * Create a new asset
   */
  static create = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const validated = createAssetSchema.parse(req.body);
    const asset = await assetService.create(siteId, validated, req.user?.id);
    sendSuccess(res, asset);
  });

  /**
   * GET /api/v1/sites/:siteId/assets
   * Get all assets for a site with pagination and filtering
   */
  static getAll = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const { page, pageSize } = parsePagination(req.query);
    const filters = assetQuerySchema.parse(req.query);
    
    const { data, total } = await assetService.findAll(siteId, page, pageSize, filters);
    const meta = buildMeta(total, page, pageSize);
    
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/sites/:siteId/assets/hierarchy
   * Get asset hierarchy tree
   */
  static getHierarchy = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const rootAssetId = req.query.rootAssetId as string;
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
    sendSuccess(res, asset);
  });

  /**
   * GET /api/v1/assets/:assetId/tree
   * Get subtree hierarchy for an asset
   */
  static getTree = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const assetId = req.params.assetId as string;
    const asset = await assetService.findById(assetId);
    const tree = await assetService.getHierarchy(asset.siteId, assetId);
    sendSuccess(res, tree);
  });

  /**
   * GET /api/v1/assets/:assetId/devices
   * Get all devices under an asset (including sub-assets)
   */
  static getDevices = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const assetId = req.params.assetId as string;
    const devices = await assetService.getDevicesUnderAsset(assetId);
    sendSuccess(res, devices);
  });

  /**
   * PATCH /api/v1/assets/:assetId
   * Update asset
   */
  static update = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const assetId = req.params.assetId as string;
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
    const asset = await assetService.delete(assetId, req.user?.id);
    sendSuccess(res, asset);
  });

  /**
   * GET /api/v1/sites/:siteId/assets/stats
   * Get asset statistics
   */
  static getStats = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const stats = await assetService.getStats(siteId);
    sendSuccess(res, stats);
  });

  /**
   * GET /api/v1/sites/:siteId/assets/types/:assetType
   * Get assets by type
   */
  static getByType = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const assetType = req.params.assetType as string;
    const assets = await assetService.findByType(siteId, assetType);
    sendSuccess(res, assets);
  });
}