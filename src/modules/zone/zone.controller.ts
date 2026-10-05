import { Response } from 'express';
import { ZoneService } from './zone.service';
import { createZoneSchema, updateZoneSchema } from './zone.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';

import { BadRequestError, ForbiddenError } from '../../common/errors/HttpErrors';
import { isSuperAdminUser } from '../../common/utils/api-client';

const zoneService = new ZoneService();

export class ZoneController {
  /**
   * POST /api/v1/tenants/:tenantId/zones or POST /api/v1/zones
   * Create a new zone
   */
  static create = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    let tenantId = req.params.tenantId;
    if (req.user && !isSuperAdminUser(req.user)) {
      if (req.params.tenantId && req.user.tenantId !== req.params.tenantId) {
        throw new ForbiddenError('Access denied: You cannot create zones for another tenant', 'CROSS_TENANT_ACCESS_DENIED');
      }
      if (req.body.tenantId && req.user.tenantId && req.body.tenantId !== req.user.tenantId) {
        throw new ForbiddenError('Access denied: You cannot create zones for another tenant', 'CROSS_TENANT_ACCESS_DENIED');
      }
      tenantId = req.user.tenantId || req.params.tenantId;
    } else {
      tenantId = (req.params.tenantId || req.body.tenantId || req.user?.tenantId) as string;
    }
    if (!tenantId) {
      throw new BadRequestError('tenantId is required to create a zone', 'TENANT_ID_REQUIRED');
    }
    const validated = createZoneSchema.parse(req.body);
    const zone = await zoneService.create(tenantId, validated, req.user?.id);
    sendSuccess(res, zone);
  });

  /**
   * GET /api/v1/tenants/:tenantId/zones or GET /api/v1/zones
   * Get zones
   */
  static getAll = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (req.user && !isSuperAdminUser(req.user) && req.params.tenantId && req.user.tenantId !== req.params.tenantId) {
      throw new ForbiddenError('Access denied: You cannot view zones for another tenant', 'CROSS_TENANT_ACCESS_DENIED');
    }
    const tenantId = (req.params.tenantId || req.query.tenantId) as string | undefined;
    const { page, pageSize } = parsePagination(req.query);
    const { status, search } = req.query;
    
    const { data, total } = await zoneService.findAll(
      tenantId,
      page,
      pageSize,
      {
        status: status as any,
        search: search as string,
      },
      req.user
    );
    const meta = buildMeta(total, page, pageSize);
    
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/zones/:zoneId
   * Get zone by ID
   */
  static getOne = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const zoneId = req.params.zoneId as string;
    const zone = await zoneService.findById(zoneId);
    sendSuccess(res, zone);
  });

  /**
   * PATCH /api/v1/zones/:zoneId
   * Update zone
   */
  static update = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const zoneId = req.params.zoneId as string;
    const validated = updateZoneSchema.parse(req.body);
    const zone = await zoneService.update(zoneId, validated, req.user?.id);
    sendSuccess(res, zone);
  });

  /**
   * DELETE /api/v1/zones/:zoneId
   * Delete zone
   */
  static delete = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const zoneId = req.params.zoneId as string;
    const zone = await zoneService.delete(zoneId, req.user?.id);
    sendSuccess(res, zone);
  });

  /**
   * GET /api/v1/zones/:zoneId/hierarchy
   * Get zone hierarchy (zone → areas → sites → devices)
   */
  static getHierarchy = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const zoneId = req.params.zoneId as string;
    const hierarchy = await zoneService.getHierarchy(zoneId);
    sendSuccess(res, hierarchy);
  });

  /**
   * GET /api/v1/zones/:zoneId/stats
   * Get zone statistics
   */
  static getStats = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const zoneId = req.params.zoneId as string;
    const stats = await zoneService.getStats(zoneId);
    sendSuccess(res, stats);
  });

  /**
   * POST /api/v1/zones/:zoneId/reactivate
   * Reactivate zone
   */
  static reactivate = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const zoneId = req.params.zoneId as string;
    const zone = await zoneService.reactivate(zoneId, req.user?.id);
    sendSuccess(res, zone);
  });
}