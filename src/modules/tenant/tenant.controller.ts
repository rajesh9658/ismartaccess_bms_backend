import { Response } from 'express';
import { TenantService } from './tenant.service';
import { createTenantSchema, updateTenantSchema } from './tenant.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';
import { ForbiddenError } from '../../common/errors/HttpErrors';
import { isSuperAdminUser } from '../../common/utils/api-client';

const tenantService = new TenantService();

export class TenantController {
  /**
   * POST /api/v1/tenants
   * Create a new tenant (Super Admin only)
   */
  static create = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const validated = createTenantSchema.parse(req.body);
    const tenant = await tenantService.create(validated, req.user?.id);
    sendSuccess(res, tenant);
  });

  /**
   * GET /api/v1/tenants
   * Get all tenants with pagination
   */
  static getAll = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const { page, pageSize } = parsePagination(req.query);
    const { status, search } = req.query;
    
    const { data, total } = await tenantService.findAll(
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
   * GET /api/v1/tenants/:tenantId
   * Get tenant by ID
   */
  static getOne = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const tenantId = req.params.tenantId as string;
    if (req.user && !isSuperAdminUser(req.user) && req.user.tenantId !== tenantId) {
      throw new ForbiddenError('Access denied: You do not have permission to view this tenant', 'FORBIDDEN');
    }
    const tenant = await tenantService.findById(tenantId);
    sendSuccess(res, tenant);
  });

  /**
   * PATCH /api/v1/tenants/:tenantId
   * Update tenant
   */
  static update = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const tenantId = req.params.tenantId as string;
    const validated = updateTenantSchema.parse(req.body);
    const tenant = await tenantService.update(tenantId, validated, req.user?.id);
    sendSuccess(res, tenant);
  });

  /**
   * DELETE /api/v1/tenants/:tenantId
   * Delete tenant (soft delete)
   */
  static delete = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const tenantId = req.params.tenantId as string;
    const tenant = await tenantService.delete(tenantId, req.user?.id);
    sendSuccess(res, tenant);
  });

  /**
   * PATCH /api/v1/tenants/:tenantId/features
   * Update tenant features
   */
  static updateFeatures = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const tenantId = req.params.tenantId as string;
    const { features } = req.body;
    const tenant = await tenantService.updateFeatures(tenantId, features, req.user?.id);
    sendSuccess(res, tenant);
  });

  /**
   * PATCH /api/v1/tenants/:tenantId/subscription
   * Update tenant subscription
   */
  static updateSubscription = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const tenantId = req.params.tenantId as string;
    const { subscription, subscriptionPeriod, licenseValidity } = req.body;
    const tenant = await tenantService.updateSubscription(
      tenantId,
      {
        subscription,
        subscriptionPeriod,
        licenseValidity: licenseValidity ? new Date(licenseValidity) : undefined,
      },
      req.user?.id
    );
    sendSuccess(res, tenant);
  });

  /**
   * GET /api/v1/tenants/:tenantId/dashboard
   * Get tenant dashboard data
   */
  static getDashboard = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const tenantId = req.params.tenantId as string;
    if (req.user && !isSuperAdminUser(req.user) && req.user.tenantId !== tenantId) {
      throw new ForbiddenError('Access denied: You do not have permission to view this tenant dashboard', 'FORBIDDEN');
    }
    const dashboard = await tenantService.getDashboard(tenantId);
    sendSuccess(res, dashboard);
  });

  /**
   * POST /api/v1/tenants/:tenantId/reactivate
   * Reactivate tenant
   */
  static reactivate = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const tenantId = req.params.tenantId as string;
    const tenant = await tenantService.reactivate(tenantId, req.user?.id);
    sendSuccess(res, tenant);
  });
}