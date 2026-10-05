import { Response } from 'express';
import { TenantAreaService } from './tenant-area.service';
import { createTenantAreaSchema, updateTenantAreaSchema } from './tenant-area.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';

import { BadRequestError, ForbiddenError } from '../../common/errors/HttpErrors';
import { ZoneService } from '../zone/zone.service';
import { isSuperAdminUser } from '../../common/utils/api-client';

const tenantAreaService = new TenantAreaService();
const zoneService = new ZoneService();

export class TenantAreaController {
  /**
   * POST /api/v1/zones/:zoneId/areas or POST /api/v1/areas
   * Create a new area
   */
  static create = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    let tenantId: string = (req.params.tenantId as string) || '';
    if (req.user && !isSuperAdminUser(req.user)) {
      if (req.params.tenantId && req.user.tenantId !== req.params.tenantId) {
        throw new ForbiddenError('Access denied: You cannot create areas for another tenant', 'CROSS_TENANT_ACCESS_DENIED');
      }
      if (req.body.tenantId && req.user.tenantId && req.body.tenantId !== req.user.tenantId) {
        throw new ForbiddenError('Access denied: You cannot create areas for another tenant', 'CROSS_TENANT_ACCESS_DENIED');
      }
      tenantId = (req.user.tenantId || req.params.tenantId) as string;
    } else {
      tenantId = (req.params.tenantId || req.body.tenantId || req.user?.tenantId) as string;
    }
    const zoneId = (req.params.zoneId || req.body.zoneId) as string;

    if (!zoneId) {
      throw new BadRequestError('zoneId is required to create an area', 'ZONE_ID_REQUIRED');
    }

    const zone = await zoneService.findById(zoneId);
    if (!tenantId) {
      tenantId = zone.tenantId;
    }

    if (zone.tenantId !== tenantId) {
      throw new ForbiddenError('Access denied: Zone does not belong to the specified tenant', 'CROSS_TENANT_ACCESS_DENIED');
    }

    const validated = createTenantAreaSchema.parse(req.body);
    const area = await tenantAreaService.create(tenantId, zoneId, validated, req.user?.id);
    sendSuccess(res, area);
  });

  /**
   * GET /api/v1/zones/:zoneId/areas or GET /api/v1/areas
   * Get areas
   */
  static getAll = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (req.user && !isSuperAdminUser(req.user) && req.params.tenantId && req.user.tenantId !== req.params.tenantId) {
      throw new ForbiddenError('Access denied: You cannot view areas for another tenant', 'CROSS_TENANT_ACCESS_DENIED');
    }
    const zoneId = (req.params.zoneId || req.query.zoneId) as string | undefined;
    const tenantId = (req.params.tenantId || req.query.tenantId) as string | undefined;
    const { page, pageSize } = parsePagination(req.query);
    const { status, search } = req.query;
    
    const { data, total } = await tenantAreaService.findAll(zoneId, page, pageSize, {
      status: status as any,
      search: search as string,
      tenantId,
    });
    const meta = buildMeta(total, page, pageSize);
    
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/tenants/:tenantId/areas
   * Get all areas for a tenant
   */
  static getAllByTenant = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const tenantId = req.params.tenantId as string;
    if (req.user && !isSuperAdminUser(req.user) && req.user.tenantId !== tenantId) {
      throw new ForbiddenError('Access denied: You cannot view areas for another tenant', 'CROSS_TENANT_ACCESS_DENIED');
    }
    const { page, pageSize } = parsePagination(req.query);
    const { status, search } = req.query;
    
    const { data, total } = await tenantAreaService.findAllByTenant(tenantId, page, pageSize, {
      status: status as any,
      search: search as string,
    });
    const meta = buildMeta(total, page, pageSize);
    
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/areas/:areaId
   * Get area by ID
   */
  static getOne = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const areaId = req.params.areaId as string;
    const area = await tenantAreaService.findById(areaId);
    sendSuccess(res, area);
  });

  /**
   * PATCH /api/v1/areas/:areaId
   * Update area
   */
  static update = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const areaId = req.params.areaId as string;
    const validated = updateTenantAreaSchema.parse(req.body);
    const area = await tenantAreaService.update(areaId, validated, req.user?.id);
    sendSuccess(res, area);
  });

  /**
   * DELETE /api/v1/areas/:areaId
   * Delete area
   */
  static delete = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const areaId = req.params.areaId as string;
    const area = await tenantAreaService.delete(areaId, req.user?.id);
    sendSuccess(res, area);
  });

  /**
   * GET /api/v1/areas/:areaId/hierarchy
   * Get area hierarchy (area → sites → devices)
   */
  static getHierarchy = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const areaId = req.params.areaId as string;
    const hierarchy = await tenantAreaService.getHierarchy(areaId);
    sendSuccess(res, hierarchy);
  });

  /**
   * GET /api/v1/areas/:areaId/stats
   * Get area statistics
   */
  static getStats = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const areaId = req.params.areaId as string;
    const stats = await tenantAreaService.getStats(areaId);
    sendSuccess(res, stats);
  });

  /**
   * POST /api/v1/areas/:areaId/reactivate
   * Reactivate area
   */
  static reactivate = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const areaId = req.params.areaId as string;
    const area = await tenantAreaService.reactivate(areaId, req.user?.id);
    sendSuccess(res, area);
  });
}