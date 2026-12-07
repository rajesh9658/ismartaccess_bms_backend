import { Response } from 'express';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import {
  createApiKeySchema,
  listApiKeysQuerySchema,
  revokeApiKeySchema,
  rotateApiKeySchema,
} from './identity.dto';
import { apiKeyService } from './application/api-key.service';

export class ApiKeyController {
  static issue = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const validated = createApiKeySchema.parse(req.body);
    const created = await apiKeyService.issueKey(req.user, validated);
    res.status(201).json({ success: true, data: created });
  });

  static list = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const filters = listApiKeysQuerySchema.parse(req.query);
    const keys = await apiKeyService.listKeys(req.user, filters);
    sendSuccess(res, keys);
  });

  static rotate = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const validated = rotateApiKeySchema.parse(req.body || {});
    const rotated = await apiKeyService.rotateKey(req.user, String(req.params.id), validated);
    sendSuccess(res, rotated);
  });

  static revoke = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const validated = revokeApiKeySchema.parse(req.body || {});
    const revoked = await apiKeyService.revokeKey(req.user, String(req.params.id), validated);
    sendSuccess(res, revoked);
  });
}
