import { Request, Response } from 'express';
import { SiteService } from './site.service';
import { createSiteSchema, updateSiteSchema } from './site.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';

const siteService = new SiteService();

/**
 * Site Controller - HTTP request handlers
 */
export class SiteController {
  /**
   * POST /api/v1/sites
   * Create a new site
   */
  static create = catchAsync(async (req: Request, res: Response) => {
    const validated = createSiteSchema.parse(req.body);
    const site = await siteService.create(validated);
    sendSuccess(res, site);
  });

  /**
   * GET /api/v1/sites
   * Get all sites with pagination
   */
  static getAll = catchAsync(async (req: Request, res: Response) => {
    const { page, pageSize } = parsePagination(req.query);
    const { isActive } = req.query;
    
    const isActiveBool = isActive === 'true' ? true : isActive === 'false' ? false : undefined;
    
    const { data, total } = await siteService.findAll(page, pageSize, isActiveBool);
    const meta = buildMeta(total, page, pageSize);
    
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/sites/:siteId
   * Get site by ID
   */
  static getOne = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const site = await siteService.findById(siteId);
    sendSuccess(res, site);
  });

  /**
   * PATCH /api/v1/sites/:siteId
   * Update site
   */
  static update = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const validated = updateSiteSchema.parse(req.body);
    const site = await siteService.update(siteId, validated);
    sendSuccess(res, site);
  });

  /**
   * DELETE /api/v1/sites/:siteId
   * Delete site (soft delete)
   */
  static delete = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const site = await siteService.delete(siteId);
    sendSuccess(res, site);
  });

  /**
   * GET /api/v1/sites/:siteId/hierarchy
   * Get complete site hierarchy with buildings, areas, and devices
   */
  static getHierarchy = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const hierarchy = await siteService.getHierarchy(siteId);
    sendSuccess(res, hierarchy);
  });
}


