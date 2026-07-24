import { Response } from 'express';
import { WidgetService } from './widget.service';
import {
  createWidgetSchema,
  updateWidgetSchema,
  bulkCreateWidgetsSchema,
  syncWidgetsSchema,
} from './widget.dto';
import { catchAsync } from '../../../common/utils/catchAsync';
import { sendSuccess } from '../../../common/utils/response';
import { parsePagination, buildMeta } from '../../../common/utils/pagination';
import { AuthenticatedRequest } from '../../../common/middleware/authenticate';

const widgetService = new WidgetService();

export class WidgetController {
  /**
   * POST /api/v1/sites/:siteId/devices/:deviceId/widgets
   * Create a widget for a device
   */
  static create = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const deviceId = Number(req.params.deviceId);
    const validated = createWidgetSchema.parse(req.body);
    const widget = await widgetService.create(deviceId, validated, req.user?.id);
    sendSuccess(res, widget);
  });

  /**
   * POST /api/v1/sites/:siteId/devices/:deviceId/widgets/bulk
   * Bulk create widgets for a device
   */
  static bulkCreate = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const deviceId = Number(req.params.deviceId);
    const validated = bulkCreateWidgetsSchema.parse(req.body);
    const widgets = await widgetService.bulkCreate(deviceId, validated, req.user?.id);
    sendSuccess(res, widgets);
  });

  /**
   * GET /api/v1/sites/:siteId/devices/:deviceId/widgets
   * Get all widgets for a device
   */
  static getAll = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const deviceId = Number(req.params.deviceId);
    const widgets = await widgetService.findByDeviceId(deviceId);
    sendSuccess(res, widgets);
  });

  /**
   * GET /api/v1/sites/:siteId/devices/:deviceId/widgets/active
   * Get active widgets for a device
   */
  static getActive = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const deviceId = Number(req.params.deviceId);
    const widgets = await widgetService.findActiveByDeviceId(deviceId);
    sendSuccess(res, widgets);
  });

  /**
   * GET /api/v1/sites/:siteId/devices/:deviceId/widgets/paginated
   * Get widgets with pagination
   */
  static getPaginated = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const deviceId = Number(req.params.deviceId);
    const { page, pageSize } = parsePagination(req.query);
    const { isActive, search } = req.query;
    
    const { data, total } = await widgetService.findWithPagination(
      deviceId,
      page,
      pageSize,
      {
        isActive: isActive === 'true' ? true : isActive === 'false' ? false : undefined,
        search: search as string,
      }
    );
    const meta = buildMeta(total, page, pageSize);
    
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/widgets/:widgetId
   * Get widget by ID
   */
  static getOne = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const widgetId = Number(req.params.widgetId);
    const widget = await widgetService.findById(widgetId);
    sendSuccess(res, widget);
  });

  /**
   * GET /api/v1/sites/:siteId/devices/:deviceId/widgets/:widgetId
   * Get widget by device and widget ID
   */
  static getByDeviceAndId = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const deviceId = Number(req.params.deviceId);
    const widgetId = req.params.widgetId as string;
    const widget = await widgetService.findByDeviceAndWidgetId(deviceId, widgetId);
    sendSuccess(res, widget);
  });

  /**
   * PATCH /api/v1/widgets/:widgetId
   * Update widget
   */
  static update = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const widgetId = Number(req.params.widgetId);
    const validated = updateWidgetSchema.parse(req.body);
    const widget = await widgetService.update(widgetId, validated, req.user?.id);
    sendSuccess(res, widget);
  });

  /**
   * DELETE /api/v1/widgets/:widgetId
   * Delete widget
   */
  static delete = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const widgetId = Number(req.params.widgetId);
    const widget = await widgetService.delete(widgetId, req.user?.id);
    sendSuccess(res, widget);
  });

  /**
   * DELETE /api/v1/sites/:siteId/devices/:deviceId/widgets
   * Delete all widgets for a device
   */
  static deleteAll = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const deviceId = Number(req.params.deviceId);
    const result = await widgetService.deleteByDeviceId(deviceId, req.user?.id);
    sendSuccess(res, result);
  });

  /**
   * POST /api/v1/sites/:siteId/devices/:deviceId/widgets/sync
   * Sync widgets from Sochiot
   */
  static syncFromSochiot = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const deviceId = Number(req.params.deviceId);
    const validated = syncWidgetsSchema.parse(req.body);
    const widgets = await widgetService.syncFromSochiot(deviceId, validated, req.user?.id);
    sendSuccess(res, widgets);
  });

  /**
   * PUT /api/v1/sites/:siteId/devices/:deviceId/widgets/reorder
   * Reorder widgets
   */
  static reorder = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const deviceId = Number(req.params.deviceId);
    const { widgetOrders } = req.body;
    const widgets = await widgetService.reorder(deviceId, widgetOrders, req.user?.id);
    sendSuccess(res, widgets);
  });
}