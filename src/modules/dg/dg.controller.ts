import { Request, Response } from 'express';
import { DgService } from './dg.service';
import { startDgSessionSchema, stopDgSessionSchema, dgAnalyticsQuerySchema } from './dg.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';

const dgService = new DgService();

/**
 * DG Session Controller - HTTP request handlers
 */
export class DgController {
  /**
   * POST /api/v1/sites/:siteId/devices/:deviceId/dg/start
   * Start a DG session
   */
  static start = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const validated = startDgSessionSchema.parse(req.body);
    const session = await dgService.startSession(siteId, deviceId, validated, req.user?.id);
    sendSuccess(res, session);
  });

  /**
   * POST /api/v1/sites/:siteId/devices/:deviceId/dg/stop
   * Stop a DG session
   */
  static stop = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const validated = stopDgSessionSchema.parse(req.body);
    const session = await dgService.stopSession(siteId, deviceId, validated, req.user?.id);
    sendSuccess(res, session);
  });

  /**
   * GET /api/v1/sites/:siteId/dg/sessions
   * Get all DG sessions for a site
   */
  static getSessions = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const { page, pageSize } = parsePagination(req.query);
    const { from, to, deviceId } = dgAnalyticsQuerySchema.parse(req.query);
    
    const fromDate = from ? new Date(from) : undefined;
    const toDate = to ? new Date(to) : undefined;
    
    const { data, total } = await dgService.getSessions(siteId, page, pageSize, fromDate, toDate, deviceId);
    const meta = buildMeta(total, page, pageSize);
    
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/sites/:siteId/dg/sessions/:sessionId
   * Get a specific DG session
   */
  static getSession = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const sessionId = Number(req.params.sessionId);
    const session = await dgService.getSessionById(siteId, sessionId);
    sendSuccess(res, session);
  });

  /**
   * GET /api/v1/sites/:siteId/dg/analytics
   * Get DG analytics for a site
   */
  static getAnalytics = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const { page, pageSize, from, to, deviceId } = dgAnalyticsQuerySchema.parse(req.query);
    
    const pageNum = page ? parseInt(page, 10) : 1;
    const pageSizeNum = pageSize ? parseInt(pageSize, 10) : 20;
    const fromDate = from ? new Date(from) : undefined;
    const toDate = to ? new Date(to) : undefined;
    
    const analytics = await dgService.getAnalytics(siteId, fromDate, toDate, pageNum, pageSizeNum, deviceId);
    sendSuccess(res, analytics);
  });

  /**
   * GET /api/v1/dg/analytics
   * Cross-site DG analytics (super admin only)
   */
  static getCrossSiteAnalytics = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const { from, to, deviceId } = dgAnalyticsQuerySchema.parse(req.query);
    
    const fromDate = from ? new Date(from) : undefined;
    const toDate = to ? new Date(to) : undefined;
    
    const analytics = await dgService.getCrossSiteAnalytics(fromDate, toDate, deviceId, req.user);
    sendSuccess(res, analytics);
  });
}