import { Response } from 'express';
import { SiteService } from './site.service';
import { createSiteSchema, updateSiteSchema, siteQuerySchema } from './site.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';
import { BadRequestError, ForbiddenError } from '../../common/errors/HttpErrors';
import { apiRequest, isSuperAdminUser } from '../../common/utils/api-client';

const siteService = new SiteService();

/**
 * Site Controller - HTTP request handlers
 */
export class SiteController {
  /**
   * POST /api/v1/sites
   * Create a new site
   */
  static create = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const validated = createSiteSchema.parse(req.body);
    const site = await siteService.create(validated, req.user?.id, req.user);
    sendSuccess(res, site);
  });

  /**
   * GET /api/v1/sites
   * Get all sites accessible to the logged-in user
   */
  static getAll = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const token = req.token;
    let meResponse: any = null;

    // Only query external legacy auth engine if req.user is not available from middleware
    if (!req.user && token) {
      try {
        meResponse = await apiRequest<any>('GET', '/api/auth-engine/user/me', null, { token });
      } catch (error) {
        // Fallback if /me call fails
      }
    }

    // Call getAccessibleSites using meResponse and req.user (authenticated & cached by middleware)
    let sites = await siteService.getAccessibleSites(meResponse, req.user);

    const isSuperAdmin =
      req.user?.isRootUser ||
      req.user?.permissions?.includes('PERM_SUPER_ADMIN') ||
      req.user?.roles?.includes('SUPER_ADMIN') ||
      (req.user as any)?.role === 'SUPER_ADMIN';

    // Only fallback to all sites if the user is a superadmin and no specific site list was retrieved
    if (sites.length === 0 && isSuperAdmin) {
      const { page, pageSize } = parsePagination(req.query);
      const { isActive } = req.query;
      const isActiveBool = isActive === 'true' ? true : isActive === 'false' ? false : undefined;
      const { data } = await siteService.findAll(page, pageSize, isActiveBool ? { isActive: isActiveBool } : undefined);
      sites = data;
    }

    // If non-superadmin user and all accessible sites are inactive
    let message: string | undefined;
    if (!isSuperAdmin && sites.length > 0 && sites.every((s: any) => s.isActive === false || s.status === 'INACTIVE')) {
      message = 'Site is inactive';
    }

    const { page, pageSize } = parsePagination(req.query);
    const meta = buildMeta(sites.length, page, pageSize);

    sendSuccess(res, sites, meta, message);
  });

  /**
   * GET /api/v1/sites/filter
   * Get sites with multi-tenant filtering
   */
  static getFiltered = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const { page, pageSize } = parsePagination(req.query);
    const filters = siteQuerySchema.parse(req.query);
    
    const { data, total } = await siteService.findAll(page, pageSize, filters, req.user);
    const meta = buildMeta(total, page, pageSize);
    
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/sites/templates-and-features
   * Get available site templates and features metadata enums
   */
  static getTemplatesAndFeatures = catchAsync(async (_req: AuthenticatedRequest, res: Response) => {
    const data = siteService.getTemplatesAndFeatures();
    sendSuccess(res, data);
  });

  /**
   * GET /api/v1/sites/:siteId
   * Get site by ID
   */
  static getOne = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    
    const isSuperAdmin =
      req.user?.isRootUser ||
      req.user?.permissions?.includes('PERM_SUPER_ADMIN') ||
      req.user?.roles?.includes('SUPER_ADMIN') ||
      (req.user as any)?.role === 'SUPER_ADMIN';

    const isAllowedInactiveService =
      req.apiKey?.serviceIdentity === 'CONFIG_ENGINE' ||
      req.apiKey?.serviceIdentity === 'EVENT_ENGINE';

    // Superadmin, CONFIG_ENGINE, and EVENT_ENGINE service callers can view inactive sites
    const site = await siteService.findById(siteId, isSuperAdmin || isAllowedInactiveService);

    if (isAllowedInactiveService) {
      const apiKey = req.apiKey!;
      const hasSiteGrant = apiKey.allTenantSites || apiKey.siteIds.includes(siteId);
      const tenantMatches = !apiKey.tenantId || site.tenantId === apiKey.tenantId;
      if (!hasSiteGrant || !tenantMatches) {
        throw new ForbiddenError('You do not have access to this site');
      }
    } else {
      // Check if user has access to this site
      const accessibleSites = await siteService.getAccessibleSites(null, req.user);
      if (!accessibleSites.some((s: any) => s.id === siteId)) {
        throw new ForbiddenError('You do not have access to this site');
      }

      if (!isSuperAdmin && site.isActive === false) {
        throw new BadRequestError('Site is inactive', 'SITE_INACTIVE');
      }
    }

    sendSuccess(res, {
      ...site,
      status: site.isActive ? 'ACTIVE' : 'INACTIVE',
    });
  });

  /**
   * PATCH /api/v1/sites/:siteId
   * Update site
   */
  static update = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const validated = updateSiteSchema.parse(req.body);
    const site = await siteService.update(siteId, validated, req.user);
    sendSuccess(res, site);
  });

  /**
   * DELETE /api/v1/sites/:siteId
   * Delete site (soft delete)
   */
  static delete = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const site = await siteService.delete(siteId, req.user?.id);
    sendSuccess(res, site);
  });

  /**
   * GET /api/v1/sites/:siteId/hierarchy
   * Get complete site hierarchy with buildings, areas, and devices
   */
  static getHierarchy = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    
    await siteService.findById(siteId);

    // Check if user has access to this site
    const accessibleSites = await siteService.getAccessibleSites(null, req.user);
    if (!accessibleSites.some((s: any) => s.id === siteId)) {
      throw new ForbiddenError('You do not have access to this site');
    }

    const hierarchy = await siteService.getHierarchy(siteId);
    sendSuccess(res, hierarchy);
  });

  /**
   * GET /api/v1/sites/:siteId/stats
   * Get site statistics
   */
  static getStats = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    
    await siteService.findById(siteId);

    // Check if user has access to this site
    const accessibleSites = await siteService.getAccessibleSites(null, req.user);
    if (!accessibleSites.some((s: any) => s.id === siteId)) {
      throw new ForbiddenError('You do not have access to this site');
    }

    const stats = await siteService.getStats(siteId);
    sendSuccess(res, stats);
  });

  /**
   * GET /api/v1/tenants/:tenantId/sites
   * Get sites by tenant
   */
  static getByTenant = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const tenantId = (req.params.tenantId || req.params.id) as string;
    if (req.user && !isSuperAdminUser(req.user) && req.user.tenantId !== tenantId) {
      throw new ForbiddenError('Access denied: You do not have permission to view sites for this tenant', 'FORBIDDEN');
    }
    const sites = await siteService.findByTenant(tenantId, req.user);
    sendSuccess(res, sites);
  });

  /**
   * GET /api/v1/zones/:zoneId/sites
   * Get sites by zone
   */
  static getByZone = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const zoneId = (req.params.zoneId || req.params.id) as string;
    const sites = await siteService.findByZone(zoneId, req.user);
    sendSuccess(res, sites);
  });

  /**
   * GET /api/v1/areas/:areaId/sites
   * Get sites by area
   */
  static getByArea = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const areaId = (req.params.areaId || req.params.id) as string;
    const sites = await siteService.findByArea(areaId, req.user);
    sendSuccess(res, sites);
  });
}
