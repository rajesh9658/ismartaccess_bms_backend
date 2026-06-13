import { Request, Response } from 'express';
import { BuildingService } from './building.service';
import { createBuildingSchema, updateBuildingSchema } from './building.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';

const buildingService = new BuildingService();

/**
 * Building Controller - HTTP request handlers
 */
export class BuildingController {
  /**
   * POST /api/v1/sites/:siteId/buildings
   */
  static create = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const validated = createBuildingSchema.parse(req.body);
    const building = await buildingService.create(siteId, validated);
    sendSuccess(res, building);
  });

  /**
   * GET /api/v1/sites/:siteId/buildings
   */
  static getAll = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const { page, pageSize } = parsePagination(req.query);
    const { isActive } = req.query;
    
    const isActiveBool = isActive === 'true' ? true : isActive === 'false' ? false : undefined;
    
    const { data, total } = await buildingService.findAll(siteId, page, pageSize, isActiveBool);
    const meta = buildMeta(total, page, pageSize);
    
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/sites/:siteId/buildings/:buildingId
   */
  static getOne = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const buildingId = Number(req.params.buildingId);
    const building = await buildingService.findById(siteId, buildingId);
    sendSuccess(res, building);
  });

  /**
   * PATCH /api/v1/sites/:siteId/buildings/:buildingId
   */
  static update = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const buildingId = Number(req.params.buildingId);
    const validated = updateBuildingSchema.parse(req.body);
    const building = await buildingService.update(siteId, buildingId, validated);
    sendSuccess(res, building);
  });

  /**
   * DELETE /api/v1/sites/:siteId/buildings/:buildingId
   */
  static delete = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const buildingId = Number(req.params.buildingId);
    const building = await buildingService.delete(siteId, buildingId);
    sendSuccess(res, building);
  });
}


