import { Response } from 'express';
import { DeviceService } from './device.service';
import { 
  createDeviceSchema, 
  updateDeviceSchema, 
  updateThresholdsSchema, 
  deviceQuerySchema, 
  auditLogQuerySchema,
  deviceTemplateSchema,
  updateDeviceSettingsSchema,
  superAdminDeviceQuerySchema,
  resyncEventStatsSchema
} from './device.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';
import { TelemetryService } from '../telemetry/telemetry.service';
import { RawTelemetryService } from '../raw-telemetry/raw-telemetry.service';
import { prisma } from '../../config/prisma';

const deviceService = new DeviceService();
const telemetryService = new TelemetryService();
const rawTelemetryService = new RawTelemetryService();

/**
 * Device Controller - HTTP request handlers
 */
export class DeviceController {
  /**
   * POST /api/v1/sites/:siteId/devices
   * Create a new device
   */
  static create = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const validated = createDeviceSchema.parse(req.body);
    const device = await deviceService.create(
      siteId, 
      validated, 
      req.user?.id, 
      req.ip, 
      req.headers['user-agent'] as string
    );
    sendSuccess(res, device);
  });

  /**
   * POST /api/v1/sites/:siteId/devices/from-template
   * Create a device from frontend template payload
   */
  static createFromTemplate = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const validated = deviceTemplateSchema.parse(req.body);
    const device = await deviceService.createFromTemplate(
      siteId, 
      validated, 
      req.user?.id, 
      req.ip, 
      req.headers['user-agent'] as string
    );
    sendSuccess(res, device);
  });

  /**
   * GET /api/v1/sites/:siteId/devices/templates
   * Get all template names used in this site
   */
  static getTemplates = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const templates = await deviceService.getTemplates(siteId);
    sendSuccess(res, templates);
  });

  /**
   * GET /api/v1/sites/:siteId/devices/templates/:templateName
   * Get all devices by template name
   */
  static getDevicesByTemplate = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const { templateName } = req.params;
    const devices = await deviceService.getDevicesByTemplate(siteId, templateName as string);
    sendSuccess(res, devices);
  });

  /**
   * GET /api/v1/sites/:siteId/devices
   * Supports filters: category, areaId, buildingId, functionalSystem, isActive, search, templateName
   */
  static getAll = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const { page, pageSize } = parsePagination(req.query);
    const filters = deviceQuerySchema.parse(req.query);
    
    const { data, total } = await deviceService.findAll(siteId, page, pageSize, filters);
    const meta = buildMeta(total, page, pageSize);
    
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/sites/:siteId/devices/summary
   * Get device summary statistics
   */
  static getSummary = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const summary = await deviceService.getSummary(siteId);
    sendSuccess(res, summary);
  });

  /**
   * GET /api/v1/sites/:siteId/devices/:deviceId
   * Get device by ID
   */
  static getOne = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const device = await deviceService.findById(siteId, deviceId);
    sendSuccess(res, device);
  });

  /**
   * PATCH /api/v1/sites/:siteId/devices/:deviceId
   * Update device
   */
  static update = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(String(req.params.deviceId).replace(/^:/, ''));
    const validated = updateDeviceSchema.parse(req.body);
    const device = await deviceService.update(
      siteId, 
      deviceId, 
      validated, 
      req.user?.id, 
      req.ip, 
      req.headers['user-agent'] as string
    );
    sendSuccess(res, device);
  });

  /**
   * DELETE /api/v1/sites/:siteId/devices/:deviceId
   * Delete a device
   */
  static delete = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const device = await deviceService.delete(
      siteId, 
      deviceId, 
      req.user?.id, 
      req.ip, 
      req.headers['user-agent'] as string
    );
    sendSuccess(res, device);
  });

  /**
   * POST /api/v1/resync-event-stats
   * Global resync endpoint to resync device events and telemetry using mapped settings.
   */
  static resyncEventStats = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const validated = resyncEventStatsSchema.parse(req.body);
    const deviceId = validated.id;
    const startDate = new Date(validated.dateTime);
    const endDate = new Date(); // till now

    const device = await prisma.device.findUnique({
      where: { id: deviceId }
    });

    if (!device) {
      res.status(404).json({
        success: false,
        error: 'NOT_FOUND',
        message: `Device with id ${deviceId} not found`
      });
      return;
    }

    const siteId = device.siteId;
    const from = startDate.toISOString();
    const to = endDate.toISOString();

    // Resync raw telemetry and aggregates in background or wait for it
    await rawTelemetryService.resyncDeviceRawTelemetry(siteId, deviceId, { from, to, excludeModuleIds: [] });
    await telemetryService.resyncDeviceTelemetry(siteId, deviceId, { from, to, excludeModuleIds: [], limit: 1000 });

    sendSuccess(res, { message: 'Device events resync completed successfully' });
  });

  /**
   * POST /api/v1/sites/:siteId/devices/:deviceId/sync
   * Fetch device config from config engine
   */
  static sync = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const device = await deviceService.syncWithConfigEngine(
      siteId, 
      deviceId, 
      req.user?.id
    );
    sendSuccess(res, device);
  });

  /**
   * GET /api/v1/sites/:siteId/devices/:deviceId/live
   * Return liveFields with profile info and settings
   */
  static getLive = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const liveData = await deviceService.getLiveFields(siteId, deviceId);
    sendSuccess(res, liveData);
  });

  /**
   * PATCH /api/v1/sites/:siteId/devices/:deviceId/thresholds
   * Update device threshold overrides
   */
  static updateThresholds = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const validated = updateThresholdsSchema.parse(req.body);
    const device = await deviceService.updateThresholds(
      siteId, 
      deviceId, 
      validated, 
      req.user?.id, 
      req.ip, 
      req.headers['user-agent'] as string
    );
    sendSuccess(res, device);
  });

  /**
   * GET /api/v1/sites/:siteId/devices/:deviceId/settings
   * Get device settings (field configurations)
   */
  static getSettings = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const settings = await deviceService.getSettings(siteId, deviceId);
    sendSuccess(res, settings);
  });

  /**
   * PUT /api/v1/sites/:siteId/devices/:deviceId/settings
   * Update device settings (field configurations)
   */
  static updateSettings = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const validated = updateDeviceSettingsSchema.parse(req.body);
    const settings = await deviceService.updateSettings(
      siteId, 
      deviceId, 
      validated, 
      req.user?.id, 
      req.ip, 
      req.headers['user-agent'] as string
    );
    sendSuccess(res, settings);
  });

  /**
   * GET /api/v1/sites/:siteId/devices/:deviceId/audit-log
   * Get paginated ModuleActionLog for device
   */
  static getAuditLog = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const { page, pageSize } = parsePagination(req.query);
    const { from, to, source } = auditLogQuerySchema.parse(req.query);
    
    const fromDate = from ? new Date(from) : undefined;
    const toDate = to ? new Date(to) : undefined;
    
    const { data, total } = await deviceService.getAuditLogs(
      siteId, 
      deviceId, 
      fromDate, 
      toDate, 
      source, 
      page, 
      pageSize
    );
    const meta = buildMeta(total, page, pageSize);
    
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/devices
   * Get all devices across all sites. Restricted to superadmin.
   */
  static getAllCrossSite = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const { page, pageSize } = parsePagination(req.query);
    const filters = superAdminDeviceQuerySchema.parse(req.query);
    
    const { data, total } = await deviceService.findAllCrossSite(page, pageSize, filters, req.user);
    const meta = buildMeta(total, page, pageSize);
    
    sendSuccess(res, data, meta);
  });

  /**
 * GET /api/v1/sites/:siteId/recent_events
 * Get recent events for all devices in a site
 */

  static getRecentEvents = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const { page, pageSize } = parsePagination(req.query);
    
    const { data, total } = await deviceService.getRecentEvents(
      siteId,
    );
    const meta = buildMeta(total, page, pageSize);
    
    sendSuccess(res, data, meta);
  });


}