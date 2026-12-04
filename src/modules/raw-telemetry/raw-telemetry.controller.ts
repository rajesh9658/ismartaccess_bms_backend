//src/modules/raw-telemetry/raw-telemetry.controller.ts

import { Response } from 'express';
import { RawTelemetryService } from './raw-telemetry.service';
import {
  resyncTelemetrySchema,
  resyncDeviceTelemetrySchema,
  rawTelemetryQuerySchema,
} from './raw-telemetry.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';
import { prisma } from '../../config/prisma';

const rawTelemetryService = new RawTelemetryService();

/**
 * Raw Telemetry Controller - HTTP request handlers
 */
export class RawTelemetryController {
  /**
   * POST /api/v1/sites/:siteId/raw-telemetry/resync
   * Resync raw telemetry data from MongoDB for all devices (up to 15 days)
   */
  static resyncRawTelemetry = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const validated = resyncTelemetrySchema.parse(req.body);
    
    const result = await rawTelemetryService.resyncRawTelemetry(
      siteId,
      {
        ...validated,
        userId: req.user?.id,
      }
    );
    
    sendSuccess(res, result);
  });

  /**
   * POST /api/v1/sites/:siteId/devices/:deviceId/raw-telemetry/resync
   * Resync raw telemetry data for a specific device (up to 15 days)
   * Copies source events that have not been imported yet
   */
  static resyncDeviceRawTelemetry = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const validated = resyncDeviceTelemetrySchema.parse(req.body);
    
    const result = await rawTelemetryService.resyncDeviceRawTelemetry(
      siteId,
      deviceId,
      {
        ...validated,
        userId: req.user?.id,
      }
    );
    
    sendSuccess(res, result);
  });

  /**
   * GET /api/v1/sites/:siteId/raw-telemetry
   * Get raw telemetry data with pagination
   */
  static getRawTelemetry = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const { page, pageSize } = parsePagination(req.query);
    const { deviceId, moduleId, from, to, cursor } = rawTelemetryQuerySchema.parse(req.query);

    const fromDate = from ? new Date(from) : undefined;
    const toDate = to ? new Date(to) : undefined;

    const { data, total, nextCursor, hasMore } = await rawTelemetryService.getRawTelemetry(
      siteId,
      page,
      pageSize,
      {
        deviceId,
        moduleId,
        from: fromDate,
        to: toDate,
        cursor,
      }
    );

    const meta = total !== null
      ? { ...buildMeta(total, page, pageSize), nextCursor, hasMore }
      : { pageSize, nextCursor, hasMore };
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/sites/:siteId/raw-telemetry/:id
   * Get raw telemetry by ID
   */
  static getRawTelemetryById = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const id = Number(req.params.id);
    const record = await rawTelemetryService.getRawTelemetryById(siteId, id);
    sendSuccess(res, record);
  });

  /**
   * GET /api/v1/sites/:siteId/raw-telemetry/modules
   * Get all modules with their IDs for a site or specific device
   */
  static getModules = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = req.query.deviceId ? Number(req.query.deviceId) : undefined;
    const modules = await rawTelemetryService.getDeviceModules(siteId, deviceId);
    sendSuccess(res, modules);
  });

  /**
   * GET /api/v1/sites/:siteId/raw-telemetry/status
   * Get raw telemetry processing status
   */
  static getStatus = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    
    // Get latest raw telemetry records count
    const now = new Date();
    const lastHour = new Date(now.getTime() - 60 * 60 * 1000);
    
    const count = await prisma.rawTelemetry.count({
      where: {
        siteId,
        createdAt: { gte: lastHour },
      },
    });
    
    sendSuccess(res, {
      siteId,
      lastHourRecords: count,
      schedulerRunning: true,
      timestamp: now.toISOString(),
    });
  });
}
