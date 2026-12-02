import { Request, Response } from 'express';
import { TelemetryService } from './telemetry.service';
import { snapshotQuerySchema, energySummaryQuerySchema, resyncTelemetrySchema } from './telemetry.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';
import { accessScopeResolver } from '../rbac/access-scope-resolver';
import { isSuperAdminUser } from '../../common/utils/api-client';

const telemetryService = new TelemetryService();

/**
 * Telemetry Controller - HTTP request handlers
 */
export class TelemetryController {
  /**
   * GET /api/v1/sites/:siteId/devices/:deviceId/telemetry/snapshots
   * Get telemetry snapshots for a device field
   */
  static getDeviceSnapshots = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const { fieldKey, settingId, settingIds, interval, from, to, limit } = snapshotQuerySchema.parse(req.query);
    
    const fromDate = from ? new Date(from) : new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const toDate = to ? new Date(to) : new Date();

    const parsedSettingIds = settingIds
      ? settingIds.split(',').map(s => Number(s.trim())).filter(n => !isNaN(n) && n > 0)
      : undefined;
    
    const snapshots = await telemetryService.getDeviceSnapshots(
      siteId, deviceId, fieldKey, interval, fromDate, toDate, settingId, parsedSettingIds, limit
    );
    
    sendSuccess(res, snapshots);
  });

  /**
   * GET /api/v1/sites/:siteId/telemetry/area/:areaId/summary
   * Get live values for authorized devices in the area
   */
  static getAreaSummary = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const areaId = Number(req.params.areaId);
    const deviceIds = isSuperAdminUser(req.user) ? null : (await accessScopeResolver.resolve(req.user.id)).deviceIds;
    const summary = await telemetryService.getAreaSummary(siteId, areaId, deviceIds);
    sendSuccess(res, summary);
  });

  /**
   * GET /api/v1/sites/:siteId/telemetry/system/:functionalSystem/summary
   * Get summary for functional system
   */
  static getSystemSummary = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const functionalSystem = req.params.functionalSystem as string;
    const summary = await telemetryService.getSystemSummary(siteId, functionalSystem);
    sendSuccess(res, summary);
  });

  /**
   * GET /api/v1/sites/:siteId/telemetry/energy-summary
   * Get energy summary with KWH totals per energy group
   */
  static getEnergySummary = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const { from, to } = energySummaryQuerySchema.parse(req.query);
    
    const fromDate = from ? new Date(from) : new Date(new Date().setHours(0, 0, 0, 0));
    const toDate = to ? new Date(to) : new Date();
    
    const summary = await telemetryService.getEnergySummary(siteId, fromDate, toDate);
    sendSuccess(res, summary);
  });

  /**
   * POST /api/v1/sites/:siteId/telemetry/resync
   * Resync aggregated telemetry/rollups (up to 15 days)
   */
  static resyncTelemetry = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const validated = resyncTelemetrySchema.parse(req.body);
    
    const result = await telemetryService.resyncTelemetry(siteId, {
      ...validated,
      userId: req.user?.id,
    });
    
    sendSuccess(res, result);
  });

  /**
   * POST /api/v1/sites/:siteId/devices/:deviceId/telemetry/resync
   * Resync telemetry aggregates for a specific device (up to 15 days)
   */
  static resyncDeviceTelemetry = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const validated = resyncTelemetrySchema.parse(req.body);
    
    const result = await telemetryService.resyncDeviceTelemetry(siteId, deviceId, {
      ...validated,
      userId: req.user?.id,
    });
    
    sendSuccess(res, result);
  });
}
