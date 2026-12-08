import { Response } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';
import { BadRequestError } from '../../common/errors/HttpErrors';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { EngineCallerContext } from './engine-http.client';
import { configEngineClient } from './config-engine.client';
import { eventEngineClient } from './event-engine.client';

const eventHistoryQuerySchema = z.object({
  from: z.string().min(1).optional(),
  to: z.string().min(1).optional(),
  limit: z.coerce.number().int().positive().max(1000).optional(),
  cursor: z.string().min(1).optional(),
});

function buildCallerContext(req: AuthenticatedRequest, siteId?: number): EngineCallerContext {
  const authHeader = req.headers.authorization;
  const bearerToken =
    typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : undefined;

  return {
    bearerToken,
    tenantId: req.user?.tenantId,
    siteId,
  };
}

function parsePositiveInt(raw: string | string[] | undefined, label: string): number {
  const val = Number(Array.isArray(raw) ? raw[0] : raw);
  if (!Number.isSafeInteger(val) || val <= 0) {
    throw new BadRequestError(`Invalid ${label}`, `INVALID_${label.toUpperCase()}`);
  }
  return val;
}

function getStringParam(raw: string | string[] | undefined, label: string): string {
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (!val || !val.trim()) {
    throw new BadRequestError(`${label} is required`, `MISSING_${label.toUpperCase()}`);
  }
  return val.trim();
}

export class EngineProxyController {
  // --- Config Engine Catalog ---
  static listHardwareModels = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const data = await configEngineClient.listHardwareModels(
      buildCallerContext(req),
      req.query as Record<string, unknown>
    );
    sendSuccess(res, data);
  });

  static listDeviceTemplates = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const data = await configEngineClient.listDeviceTemplates(
      buildCallerContext(req),
      req.query as Record<string, unknown>
    );
    sendSuccess(res, data);
  });

  static getDeviceTemplate = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const templateId = getStringParam(req.params.templateId, 'templateId');
    const data = await configEngineClient.getDeviceTemplate(buildCallerContext(req), templateId);
    sendSuccess(res, data);
  });

  static listTagDefinitions = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const data = await configEngineClient.listTagDefinitions(
      buildCallerContext(req),
      req.query as Record<string, unknown>
    );
    sendSuccess(res, data);
  });

  static getTagRevisions = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const tagId = getStringParam(req.params.tagId, 'tagId');
    const data = await configEngineClient.getTagRevisions(buildCallerContext(req), tagId);
    sendSuccess(res, data);
  });

  // --- Config Engine Gateways, Commissioning & Releases ---
  static listGateways = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = parsePositiveInt(req.params.siteId, 'siteId');
    const data = await configEngineClient.listGateways(
      buildCallerContext(req, siteId),
      siteId,
      req.query as Record<string, unknown>
    );
    sendSuccess(res, data);
  });

  static claimGateway = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = parsePositiveInt(req.params.siteId, 'siteId');
    const data = await configEngineClient.claimGateway(
      buildCallerContext(req, siteId),
      siteId,
      (req.body ?? {}) as Record<string, unknown>
    );
    res.status(201).json({ success: true, data });
  });

  static approveGateway = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = parsePositiveInt(req.params.siteId, 'siteId');
    const gatewayId = getStringParam(req.params.gatewayId, 'gatewayId');
    const data = await configEngineClient.approveGateway(
      buildCallerContext(req, siteId),
      siteId,
      gatewayId,
      (req.body ?? {}) as Record<string, unknown>
    );
    sendSuccess(res, data);
  });

  static getGatewayDetail = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = parsePositiveInt(req.params.siteId, 'siteId');
    const gatewayId = getStringParam(req.params.gatewayId, 'gatewayId');
    const data = await configEngineClient.getGatewayDetail(
      buildCallerContext(req, siteId),
      siteId,
      gatewayId
    );
    sendSuccess(res, data);
  });

  static listRs485Buses = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = parsePositiveInt(req.params.siteId, 'siteId');
    const gatewayId = getStringParam(req.params.gatewayId, 'gatewayId');
    const data = await configEngineClient.listRs485Buses(
      buildCallerContext(req, siteId),
      siteId,
      gatewayId
    );
    sendSuccess(res, data);
  });

  static upsertRs485Bus = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = parsePositiveInt(req.params.siteId, 'siteId');
    const gatewayId = getStringParam(req.params.gatewayId, 'gatewayId');
    const data = await configEngineClient.upsertRs485Bus(
      buildCallerContext(req, siteId),
      siteId,
      gatewayId,
      (req.body ?? {}) as Record<string, unknown>
    );
    sendSuccess(res, data);
  });

  static listModbusDevices = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = parsePositiveInt(req.params.siteId, 'siteId');
    const gatewayId = getStringParam(req.params.gatewayId, 'gatewayId');
    const data = await configEngineClient.listModbusDevices(
      buildCallerContext(req, siteId),
      siteId,
      gatewayId
    );
    sendSuccess(res, data);
  });

  static upsertModbusDevice = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = parsePositiveInt(req.params.siteId, 'siteId');
    const gatewayId = getStringParam(req.params.gatewayId, 'gatewayId');
    const data = await configEngineClient.upsertModbusDevice(
      buildCallerContext(req, siteId),
      siteId,
      gatewayId,
      (req.body ?? {}) as Record<string, unknown>
    );
    sendSuccess(res, data);
  });

  static getDevicePlacement = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = parsePositiveInt(req.params.siteId, 'siteId');
    const deviceId = parsePositiveInt(req.params.deviceId, 'deviceId');
    const data = await configEngineClient.getDevicePlacement(
      buildCallerContext(req, siteId),
      siteId,
      deviceId
    );
    sendSuccess(res, data);
  });

  static putDevicePlacement = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = parsePositiveInt(req.params.siteId, 'siteId');
    const deviceId = parsePositiveInt(req.params.deviceId, 'deviceId');
    const data = await configEngineClient.putDevicePlacement(
      buildCallerContext(req, siteId),
      siteId,
      deviceId,
      (req.body ?? {}) as Record<string, unknown>
    );
    sendSuccess(res, data);
  });

  static previewRelease = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = parsePositiveInt(req.params.siteId, 'siteId');
    const gatewayId = getStringParam(req.params.gatewayId, 'gatewayId');
    const data = await configEngineClient.previewRelease(
      buildCallerContext(req, siteId),
      siteId,
      gatewayId,
      (req.body ?? {}) as Record<string, unknown>
    );
    sendSuccess(res, data);
  });

  static publishRelease = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = parsePositiveInt(req.params.siteId, 'siteId');
    const gatewayId = getStringParam(req.params.gatewayId, 'gatewayId');
    const data = await configEngineClient.publishRelease(
      buildCallerContext(req, siteId),
      siteId,
      gatewayId,
      (req.body ?? {}) as Record<string, unknown>
    );
    sendSuccess(res, data);
  });

  static listReleases = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = parsePositiveInt(req.params.siteId, 'siteId');
    const gatewayId = getStringParam(req.params.gatewayId, 'gatewayId');
    const data = await configEngineClient.listReleases(
      buildCallerContext(req, siteId),
      siteId,
      gatewayId,
      req.query as Record<string, unknown>
    );
    sendSuccess(res, data);
  });

  static getReleaseDetail = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = parsePositiveInt(req.params.siteId, 'siteId');
    const releaseId = getStringParam(req.params.releaseId, 'releaseId');
    const data = await configEngineClient.getReleaseDetail(
      buildCallerContext(req, siteId),
      siteId,
      releaseId
    );
    sendSuccess(res, data);
  });

  static resendRelease = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = parsePositiveInt(req.params.siteId, 'siteId');
    const releaseId = getStringParam(req.params.releaseId, 'releaseId');
    const data = await configEngineClient.resendRelease(
      buildCallerContext(req, siteId),
      siteId,
      releaseId
    );
    sendSuccess(res, data);
  });

  static rollbackRelease = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = parsePositiveInt(req.params.siteId, 'siteId');
    const releaseId = getStringParam(req.params.releaseId, 'releaseId');
    const data = await configEngineClient.rollbackRelease(
      buildCallerContext(req, siteId),
      siteId,
      releaseId,
      (req.body ?? {}) as Record<string, unknown>
    );
    sendSuccess(res, data);
  });

  static getDeploymentStatus = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = parsePositiveInt(req.params.siteId, 'siteId');
    const releaseId = getStringParam(req.params.releaseId, 'releaseId');
    const data = await configEngineClient.getDeploymentStatus(
      buildCallerContext(req, siteId),
      siteId,
      releaseId
    );
    sendSuccess(res, data);
  });

  // --- Device Event Engine ---
  static getEventLatest = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = parsePositiveInt(req.params.siteId, 'siteId');
    const deviceId = parsePositiveInt(req.params.deviceId, 'deviceId');
    const data = await eventEngineClient.getLatest(
      buildCallerContext(req, siteId),
      siteId,
      deviceId
    );
    sendSuccess(res, data);
  });

  static getEventHistory = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = parsePositiveInt(req.params.siteId, 'siteId');
    const deviceId = parsePositiveInt(req.params.deviceId, 'deviceId');
    const query = eventHistoryQuerySchema.parse(req.query);
    const data = await eventEngineClient.getHistory(
      buildCallerContext(req, siteId),
      siteId,
      deviceId,
      query
    );
    sendSuccess(res, data);
  });
}
