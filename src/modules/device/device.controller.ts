import { Request, Response } from 'express';
import { DeviceService } from './device.service';
import { createDeviceSchema, updateDeviceSchema, updateThresholdsSchema, deviceQuerySchema, auditLogQuerySchema } from './device.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';

const deviceService = new DeviceService();

/**
 * Device Controller - HTTP request handlers
 */
export class DeviceController {
  /**
   * POST /api/v1/sites/:siteId/devices
   */
  static create = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const validated = createDeviceSchema.parse(req.body);
    const device = await deviceService.create(siteId, validated);
    sendSuccess(res, device);
  });

  /**
   * GET /api/v1/sites/:siteId/devices
   * Supports filters: category, areaId, buildingId, functionalSystem, isActive, search
   */
  static getAll = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const { page, pageSize } = parsePagination(req.query);
    const filters = deviceQuerySchema.parse(req.query);
    
    const { data, total } = await deviceService.findAll(siteId, page, pageSize, filters);
    const meta = buildMeta(total, page, pageSize);
    
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/sites/:siteId/devices/summary
   */
  static getSummary = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const summary = await deviceService.getSummary(siteId);
    sendSuccess(res, summary);
  });

  /**
   * GET /api/v1/sites/:siteId/devices/:deviceId
   */
  static getOne = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const device = await deviceService.findById(siteId, deviceId);
    sendSuccess(res, device);
  });

  /**
   * PATCH /api/v1/sites/:siteId/devices/:deviceId
   */
  static update = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const validated = updateDeviceSchema.parse(req.body);
    const device = await deviceService.update(siteId, deviceId, validated);
    sendSuccess(res, device);
  });

  /**
   * DELETE /api/v1/sites/:siteId/devices/:deviceId
   */
  static delete = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const device = await deviceService.delete(siteId, deviceId);
    sendSuccess(res, device);
  });

  /**
   * POST /api/v1/sites/:siteId/devices/:deviceId/sync
   * Fetch device config from config engine
   */
  static sync = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const device = await deviceService.syncWithConfigEngine(siteId, deviceId);
    sendSuccess(res, device);
  });

  /**
   * GET /api/v1/sites/:siteId/devices/:deviceId/live
   * Return liveFields with profile info
   */
  static getLive = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const liveData = await deviceService.getLiveFields(siteId, deviceId);
    sendSuccess(res, liveData);
  });

  /**
   * PATCH /api/v1/sites/:siteId/devices/:deviceId/thresholds
   * Update device threshold overrides
   */
  static updateThresholds = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const validated = updateThresholdsSchema.parse(req.body);
    const device = await deviceService.updateThresholds(siteId, deviceId, validated);
    sendSuccess(res, device);
  });

  /**
   * GET /api/v1/sites/:siteId/devices/:deviceId/audit-log
   * Get paginated ModuleActionLog for device
   */
  static getAuditLog = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const { page, pageSize } = parsePagination(req.query);
    const { from, to, source } = auditLogQuerySchema.parse(req.query);
    
    const fromDate = from ? new Date(from) : undefined;
    const toDate = to ? new Date(to) : undefined;
    
    const { data, total } = await deviceService.getAuditLogs(siteId, deviceId, fromDate, toDate, source, page, pageSize);
    const meta = buildMeta(total, page, pageSize);
    
    sendSuccess(res, data, meta);
  });
}
