import { Response } from 'express';
import { deviceTemplateService } from './device-template.service';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';
import type { DeviceCategory } from '../../generated/prisma/client';
import { BMSUser } from '../../common/utils/api-client';

function getUserContext(user: BMSUser) {
  return {
    userId: user?.id,
    role: user?.roles?.[0] || (user?.isRootUser ? 'SUPER_ADMIN' : ''),
    tenantId: user?.tenantId,
  };
}

export class DeviceTemplateController {
  /**
   * GET /api/v1/device-templates
   * List templates visible to caller (system + caller's tenant templates)
   */
  static getTemplates = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const { deviceCategory, search, isSystem } = req.query;

    const templates = await deviceTemplateService.listTemplates(
      getUserContext(req.user),
      {
        deviceCategory: deviceCategory as DeviceCategory | undefined,
        search: search as string | undefined,
        isSystem: isSystem === undefined ? undefined : isSystem === 'true',
      }
    );

    sendSuccess(res, templates);
  });

  /**
   * GET /api/v1/device-templates/:id
   * Get template by ID (404 for other tenants' templates)
   */
  static getTemplateById = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const templateId = req.params.id as string;

    const template = await deviceTemplateService.getTemplateById(
      getUserContext(req.user),
      templateId
    );

    sendSuccess(res, template);
  });

  /**
   * POST /api/v1/device-templates/:id/clone
   * Clone a system or tenant template to caller's tenant
   */
  static cloneTemplate = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const sourceTemplateId = req.params.id as string;
    const { name, code, description, targetTenantId } = req.body;

    if (!name || typeof name !== 'string' || name.trim() === '') {
      res.status(400).json({ success: false, error: 'Name is required' });
      return;
    }
    if (!code || typeof code !== 'string' || code.trim() === '') {
      res.status(400).json({ success: false, error: 'Code is required' });
      return;
    }

    const cloned = await deviceTemplateService.cloneTemplate(
      getUserContext(req.user),
      sourceTemplateId,
      {
        name: name.trim(),
        code: code.trim(),
        description: description?.trim() ?? null,
        targetTenantId,
      }
    );

    res.status(201);
    sendSuccess(res, cloned);
  });

  /**
   * POST /api/v1/device-templates/:id/tags
   * Attach or update tag on tenant template (bumps version; system templates immutable)
   */
  static addTag = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const templateId = req.params.id as string;
    const { tagId, labelOverride, required, sortOrder } = req.body;

    if (!tagId || typeof tagId !== 'string') {
      res.status(400).json({ success: false, error: 'tagId is required' });
      return;
    }

    const binding = await deviceTemplateService.addTag(
      getUserContext(req.user),
      templateId,
      {
        tagId,
        labelOverride,
        required,
        sortOrder,
      }
    );

    res.status(201);
    sendSuccess(res, binding);
  });

  /**
   * DELETE /api/v1/device-templates/:id/tags/:tagId
   * Remove tag from tenant template (bumps version; system templates immutable)
   */
  static removeTag = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const templateId = req.params.id as string;
    const tagId = (req.params.tagId || req.body?.tagId) as string;

    if (!tagId) {
      res.status(400).json({ success: false, error: 'tagId is required' });
      return;
    }

    const removed = await deviceTemplateService.removeTag(
      getUserContext(req.user),
      templateId,
      tagId
    );

    sendSuccess(res, removed);
  });
}
