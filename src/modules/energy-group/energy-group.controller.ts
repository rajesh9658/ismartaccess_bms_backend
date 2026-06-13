import { Request, Response } from 'express';
import { EnergyGroupService } from './energy-group.service';
import { createEnergyGroupSchema, updateEnergyGroupSchema } from './energy-group.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';

const energyGroupService = new EnergyGroupService();

/**
 * EnergyGroup Controller - HTTP request handlers
 */
export class EnergyGroupController {
  /**
   * POST /api/v1/sites/:siteId/energy-groups
   */
  static create = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const validated = createEnergyGroupSchema.parse(req.body);
    const group = await energyGroupService.create(siteId, validated);
    sendSuccess(res, group);
  });

  /**
   * GET /api/v1/sites/:siteId/energy-groups
   */
  static getAll = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const { page, pageSize } = parsePagination(req.query);
    
    const { data, total } = await energyGroupService.findAll(siteId, page, pageSize);
    const meta = buildMeta(total, page, pageSize);
    
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/sites/:siteId/energy-groups/:groupId
   */
  static getOne = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const groupId = Number(req.params.groupId);
    const group = await energyGroupService.findById(siteId, groupId);
    sendSuccess(res, group);
  });

  /**
   * PATCH /api/v1/sites/:siteId/energy-groups/:groupId
   */
  static update = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const groupId = Number(req.params.groupId);
    const validated = updateEnergyGroupSchema.parse(req.body);
    const group = await energyGroupService.update(siteId, groupId, validated);
    sendSuccess(res, group);
  });

  /**
   * DELETE /api/v1/sites/:siteId/energy-groups/:groupId
   */
  static delete = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const groupId = Number(req.params.groupId);
    const group = await energyGroupService.delete(siteId, groupId);
    sendSuccess(res, group);
  });
}


