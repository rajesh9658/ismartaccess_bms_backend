import { Request, Response } from 'express';
import { TelemetryService } from './telemetry.service';
import { snapshotQuerySchema, energySummaryQuerySchema } from './telemetry.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';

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
    const { fieldKey, interval, from, to } = snapshotQuerySchema.parse(req.query);
    
    const fromDate = from ? new Date(from) : new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const toDate = to ? new Date(to) : new Date();
    
    const snapshots = await telemetryService.getDeviceSnapshots(
      siteId, deviceId, fieldKey, interval, fromDate, toDate
    );
    
    sendSuccess(res, snapshots);
  });

  /**
   * GET /api/v1/sites/:siteId/telemetry/area/:areaId/summary
   * Get live values for all devices in area
   */
  static getAreaSummary = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const areaId = Number(req.params.areaId);
    const summary = await telemetryService.getAreaSummary(siteId, areaId);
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
}
