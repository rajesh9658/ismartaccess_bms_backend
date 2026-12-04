import { Response } from 'express';
import { DeviceService } from './device.service';
import { deviceRepository } from './device.repository';
import { 
  createDeviceSchema, 
  updateDeviceSchema, 
  updateThresholdsSchema, 
  deviceQuerySchema, 
  auditLogQuerySchema,
  deviceTemplateSchema,
  updateDeviceSettingsSchema,
  superAdminDeviceQuerySchema,
  resyncEventStatsSchema,
  updateRuleSchema,
  updateRuleFieldSchema,
  serializeDeviceListItem,
} from './device.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';
import { mapWithConcurrency } from '../../common/utils/concurrency';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';
import { BadRequestError } from '../../common/errors/HttpErrors';
import { TelemetryService } from '../telemetry/telemetry.service';
import { RawTelemetryService } from '../raw-telemetry/raw-telemetry.service';
import { getDeviceDetails, isSuperAdminUser } from '../../common/utils/api-client';
import { accessScopeResolver } from '../rbac/access-scope-resolver';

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

    let permittedDeviceIds: number[] | undefined;

    if (req.user && !isSuperAdminUser(req.user)) {
      const scope = await accessScopeResolver.resolve(req.user.id);
      if (scope.operationalSiteIds !== null && !scope.operationalSiteIds.includes(siteId)) {
        if (scope.deviceIds !== null && scope.navSiteIds.includes(siteId)) {
          permittedDeviceIds = scope.deviceIds;
        } else {
          sendSuccess(res, [], buildMeta(0, page, pageSize));
          return;
        }
      } else if (scope.deviceIds !== null) {
        permittedDeviceIds = scope.deviceIds;
      }
    }

    if (permittedDeviceIds !== undefined && permittedDeviceIds.length === 0) {
      sendSuccess(res, [], buildMeta(0, page, pageSize));
      return;
    }

    const { data, total } = await deviceService.findAll(siteId, page, pageSize, filters, permittedDeviceIds);
    const meta = buildMeta(total, page, pageSize);
    const serializedData = data.map(serializeDeviceListItem);
    
    sendSuccess(res, serializedData, meta);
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
   * PATCH /api/v1/devices/:id or PATCH /api/v1/sites/:siteId/devices/:deviceId
   * Update device
   */
  static update = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const rawDeviceId = String(req.params.id || req.params.deviceId || '').replace(/^:/, '');
    const deviceId = Number(rawDeviceId);
    if (!deviceId || isNaN(deviceId) || deviceId <= 0) {
      throw new BadRequestError('A valid numeric device ID is required', 'INVALID_DEVICE_ID');
    }

    const rawSiteId = req.params.siteId || req.query.siteId || req.query.siteid || req.body.siteId || req.body.siteid;
    const siteId = rawSiteId !== undefined ? Number(String(rawSiteId).replace(/^:/, '')) : undefined;
    if (rawSiteId !== undefined && (isNaN(siteId!) || siteId! <= 0)) {
      throw new BadRequestError('Invalid siteId parameter', 'INVALID_SITE_ID');
    }
    const validated = updateDeviceSchema.parse(req.body);
    const device = await deviceService.update(
      siteId, 
      deviceId, 
      validated, 
      req.user, 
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

    const device = await deviceRepository.findById(deviceId);

    if (!device) {
      res.status(404).json({
        success: false,
        error: 'NOT_FOUND',
        message: `Device with id ${deviceId} not found`
      });
      return;
    }

    if (!device.siteId) {
      throw new BadRequestError('Device does not have an associated siteId');
    }
    const siteId = device.siteId;
    const from = startDate.toISOString();
    const to = endDate.toISOString();

    // Resync raw telemetry and aggregates in background or wait for it
    const raw = await rawTelemetryService.resyncDeviceRawTelemetry(siteId, deviceId, { from, to, excludeModuleIds: [] });
    const snapshots = await telemetryService.resyncDeviceTelemetry(siteId, deviceId, { from, to, excludeModuleIds: [], limit: 1000 });

    const message = raw.errors || snapshots.failed
      ? 'Device events resync completed with errors or superseded fields'
      : 'Device events resync completed successfully';
    sendSuccess(res, { message });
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
    const serializedData = data.map(serializeDeviceListItem);
    
    sendSuccess(res, serializedData, meta);
  });

  /**
   * GET /api/v1/devices/:id
   * Get device detail directly by numeric ID or bmsDeviceId
   */
  static getOneCrossSite = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const rawId = String(req.params.id);
    const device = await deviceService.findByIdCrossSite(rawId, req.user);
    sendSuccess(res, device);
  });

  /**
   * GET /api/v1/sites/:siteId/devices/recent_events
   * Get recent events for all devices in a site
   */
  static getRecentEvents = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const { page, pageSize } = parsePagination(req.query, 100, 100);

    const { data, total } = await deviceService.getRecentEvents(siteId, page, pageSize);
    const meta = buildMeta(total, page, pageSize);

    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/sites/:siteId/devices/:deviceId/events/latest
   * GET /api/v1/sites/:siteId/devices/:deviceId/latest
   * Get latest device events formatted with settings
   */
  static getLatestEvents = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = req.params.deviceId as string;
    
    const data = await deviceService.getLatestDeviceEvents(deviceId, siteId, req.user);
    sendSuccess(res, data);
  });

  /**
   * GET /api/v1/devices/:deviceId/events/latest
   * GET /api/v1/devices/:deviceId/latest
   * Get latest device events directly by device ID or sochiotDeviceId
   */
  static getLatestEventsDirect = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const deviceId = req.params.deviceId as string;
    
    const data = await deviceService.getLatestDeviceEvents(deviceId, undefined, req.user);
    sendSuccess(res, data);
  });

  /**
   * POST /api/v1/devices/events/latest/batch
   * Batch fetch latest telemetry for multiple devices in one call.
   * Body: { deviceIds: string[], siteId?: number }
   */
  static getBatchLatestEventsDirect = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const BATCH_LIMIT = 20;
    const { deviceIds } = req.body as { deviceIds: unknown };

    if (!Array.isArray(deviceIds) || deviceIds.length === 0) {
      throw new BadRequestError('deviceIds must be a non-empty array', 'INVALID_BODY');
    }
    if (deviceIds.length > BATCH_LIMIT) {
      throw new BadRequestError(`deviceIds exceeds the limit of ${BATCH_LIMIT}`, 'BATCH_LIMIT_EXCEEDED');
    }
    // Only bmsDeviceId strings accepted
    if (deviceIds.some((id) => typeof id !== 'string' || id.trim() === '')) {
      throw new BadRequestError('All deviceIds must be non-empty strings (bmsDeviceId)', 'INVALID_DEVICE_ID_TYPE');
    }

    const BATCH_CONCURRENCY = 4;
    const uniqueIds = Array.from(new Set(deviceIds as string[]));
    const byId = new Map<string, { status: 'fulfilled'; value: any } | { status: 'rejected'; error: string }>();

    await mapWithConcurrency(uniqueIds, BATCH_CONCURRENCY, async (id) => {
      try {
        const value = await deviceService.getLatestDeviceEvents(id, undefined, req.user);
        byId.set(id, { status: 'fulfilled', value });
      } catch (err: any) {
        byId.set(id, { status: 'rejected', error: err?.message ?? 'Unknown error' });
      }
    });

    const results: any[] = [];
    const errors: { deviceId: string; error: string }[] = [];

    for (const id of deviceIds as string[]) {
      const outcome = byId.get(id)!;
      if (outcome.status === 'fulfilled') {
        results.push(outcome.value);
      } else {
        errors.push({ deviceId: id, error: outcome.error });
      }
    }

    sendSuccess(res, { results, errors });
  });

  // ============================================================
  // RULE ENDPOINTS (NEW)
  // ============================================================

  /**
   * GET /api/v1/sites/:siteId/devices/:deviceId/rules
   * Get all rules for a device
   */
  static getRules = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);

    // Verify device exists and belongs to site
    await deviceService.findById(siteId, deviceId);

    const rules = await deviceService.getDeviceRules(deviceId);
    sendSuccess(res, rules);
  });

  /**
   * GET /api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId
   * Get a specific rule
   */
  static getRule = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const ruleId = Number(req.params.ruleId);

    await deviceService.findById(siteId, deviceId);
    const rule = await deviceService.getDeviceRule(deviceId, ruleId);
    sendSuccess(res, rule);
  });

  /**
   * PUT /api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId
   * Update a rule (including condition type and consequence type)
   */
  static updateRule = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const ruleId = Number(req.params.ruleId);
    const validated = updateRuleSchema.parse(req.body);

    await deviceService.findById(siteId, deviceId);

    const updatedRule = await deviceService.updateRule(
      deviceId,
      ruleId,
      validated,
      req.user?.id
    );

    sendSuccess(res, updatedRule);
  });

  /**
   * PATCH /api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId/fields/:fieldName
   * Update a single rule field (condition type, consequence type, etc.)
   */
  static updateRuleField = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const ruleId = Number(req.params.ruleId);
    const fieldName = req.params.fieldName as string;
    const { value } = updateRuleFieldSchema.parse(req.body);

    await deviceService.findById(siteId, deviceId);

    const updatedField = await deviceService.updateRuleField(
      deviceId,
      ruleId,
      fieldName,
      value,
      req.user?.id
    );

    sendSuccess(res, updatedField);
  });

  /**
   * DELETE /api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId
   * Delete a rule (soft delete)
   */
  static deleteRule = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const ruleId = Number(req.params.ruleId);

    await deviceService.findById(siteId, deviceId);

    const result = await deviceService.deleteRule(deviceId, ruleId, req.user?.id);
    sendSuccess(res, result);
  });

  /**
   * POST /api/v1/sites/:siteId/devices/:deviceId/rules/sync
   * Sync rules from Sochiot
   */
  static syncRules = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);

    // Verify device exists
    const device = await deviceService.findById(siteId, deviceId);

    // Get first Sochiot device ID from the device
    const sochiotDeviceIds = device.sochiotDeviceIds as number[];
    if (!sochiotDeviceIds || sochiotDeviceIds.length === 0) {
      res.status(400).json({
        success: false,
        error: 'NO_SOCHIOT_DEVICE',
        message: 'Device has no associated Sochiot device IDs'
      });
      return;
    }

    // Fetch from Sochiot
    const sochiotDevice = await getDeviceDetails(sochiotDeviceIds[0]);

    // Sync rules
    const syncedRules = await deviceService.syncRulesFromSochiot(
      deviceId,
      sochiotDevice,
      req.user?.id
    );

    sendSuccess(res, {
      message: 'Rules synced successfully',
      count: syncedRules.length,
      rules: syncedRules,
    });
  });
}
