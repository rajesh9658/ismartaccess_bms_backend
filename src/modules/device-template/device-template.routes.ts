import { Router } from 'express';
import { DeviceTemplateController } from './device-template.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { requireServiceAccess } from '../../common/middleware/requireServiceAccess';

const router = Router();

router.use(authenticate);

/**
 * GET /api/v1/device-templates
 * Query templates (system + caller's tenant templates)
 */
router.get(
  '/',
  requireServiceAccess('templates.list'),
  requirePermission('template:read'),
  DeviceTemplateController.getTemplates
);

/**
 * GET /api/v1/device-templates/:id
 * Fetch detailed template by ID with tags and register mappings (404 for other tenants)
 */
router.get(
  '/:id',
  requireServiceAccess('templates.read'),
  requirePermission('template:read'),
  DeviceTemplateController.getTemplateById
);

/**
 * POST /api/v1/device-templates/:id/clone
 * Clone a system or tenant template to caller's tenant
 */
router.post(
  '/:id/clone',
  requirePermission('template:manage'),
  DeviceTemplateController.cloneTemplate
);

/**
 * POST /api/v1/device-templates/:id/tags
 * Add or update tag binding on a tenant template (bumps version; system templates immutable)
 */
router.post(
  '/:id/tags',
  requirePermission('template:manage'),
  DeviceTemplateController.addTag
);

/**
 * DELETE /api/v1/device-templates/:id/tags/:tagId
 * Remove tag binding from a tenant template (bumps version; system templates immutable)
 */
router.delete(
  '/:id/tags/:tagId',
  requirePermission('template:manage'),
  DeviceTemplateController.removeTag
);

/**
 * DELETE /api/v1/device-templates/:id/tags (fallback with body)
 */
router.delete(
  '/:id/tags',
  requirePermission('template:manage'),
  DeviceTemplateController.removeTag
);

export default router;
