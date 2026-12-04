import { Request, Response } from 'express';
import { CommandService } from './command.service';
import { sendCommandSchema, commandQuerySchema } from './command.dto';
import { BadRequestError } from '../../common/errors/HttpErrors';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';

const commandService = new CommandService();

/**
 * Command Controller - HTTP request handlers
 * Always returns HTTP 200 - never throws to caller
 */
export class CommandController {
  /**
   * POST /api/v1/sites/:siteId/devices/:deviceId/commands
   * Send command to device - ALWAYS returns 200
   */
  static send = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const headerKeyRaw = req.header('idempotency-key');
    const headerKey = headerKeyRaw !== undefined ? headerKeyRaw.trim() : undefined;
    if (headerKey !== undefined && !headerKey) {
      throw new BadRequestError('Idempotency-Key header cannot be empty', 'INVALID_IDEMPOTENCY_KEY');
    }
    const bodyKey = typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey.trim() : undefined;
    if (headerKey && bodyKey && headerKey !== bodyKey) {
      throw new BadRequestError('Conflicting idempotency keys in header and body', 'CONFLICTING_IDEMPOTENCY_KEY');
    }

    const validated = sendCommandSchema.parse({
      ...req.body,
      ...(headerKey && !req.body?.idempotencyKey ? { idempotencyKey: headerKey } : {}),
    });

    const result = await commandService.sendCommand(
      siteId,
      deviceId,
      validated,
      req.user?.id,
      req.ip,
      req.headers['user-agent']
    );

    // Always return 200 even for failed commands
    sendSuccess(res, result);
  });

  /**
   * GET /api/v1/sites/:siteId/devices/:deviceId/commands
   * Get command history for device
   */
  static getHistory = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const { page, pageSize } = parsePagination(req.query);
    const { from, to, status } = commandQuerySchema.parse(req.query);
    
    const fromDate = from ? new Date(from) : undefined;
    const toDate = to ? new Date(to) : undefined;
    
    const { data, total } = await commandService.getCommandHistory(
      siteId, deviceId, page, pageSize, fromDate, toDate, status
    );
    const meta = buildMeta(total, page, pageSize);
    
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/sites/:siteId/devices/:deviceId/commands/:commandId
   * Get specific command by ID
   */
  static getOne = catchAsync(async (req: Request, res: Response) => {
    const siteId = Number(req.params.siteId);
    const deviceId = Number(req.params.deviceId);
    const commandId = Number(req.params.commandId);
    const command = await commandService.getCommandById(siteId, deviceId, commandId);
    sendSuccess(res, command);
  });
}
