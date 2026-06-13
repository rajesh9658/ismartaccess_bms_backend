import { Request, Response } from 'express';
import { AreaService } from './area.service';
import { createAreaSchema, updateAreaSchema } from './area.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';

const areaService = new AreaService();

/**
 * Area Controller - HTTP request handlers
 */
export class AreaController {
  /**
   * POST /api/v1/sites/:siteId/areas
   */
  static create = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const validated = createAreaSchema.parse(req.body);
    const area = await areaService.create(siteId, validated);
    sendSuccess(res, area);
  });

  /**
   * GET /api/v1/sites/:siteId/areas
   * Supports filters: scope, functionalSystem, buildingId, isActive
   */
  static getAll = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const { page, pageSize } = parsePagination(req.query);
    const { scope, functionalSystem, buildingId, isActive } = req.query;
    
    const filters = {
      scope: scope as any,
      functionalSystem: functionalSystem as any,
      buildingId: buildingId ? Number(buildingId) : undefined,
      isActive: isActive === 'true' ? true : isActive === 'false' ? false : undefined,
    };
    
    const { data, total } = await areaService.findAll(siteId, page, pageSize, filters);
    const meta = buildMeta(total, page, pageSize);
    
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/sites/:siteId/areas/:areaId
   */
  static getOne = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const areaId = Number(req.params.areaId);
    const area = await areaService.findById(siteId, areaId);
    sendSuccess(res, area);
  });

  /**
   * PATCH /api/v1/sites/:siteId/areas/:areaId
   */
  static update = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const areaId = Number(req.params.areaId);
    const validated = updateAreaSchema.parse(req.body);
    const area = await areaService.update(siteId, areaId, validated);
    sendSuccess(res, area);
  });

  /**
   * DELETE /api/v1/sites/:siteId/areas/:areaId
   */
  static delete = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const areaId = Number(req.params.areaId);
    const area = await areaService.delete(siteId, areaId);
    sendSuccess(res, area);
  });
}
