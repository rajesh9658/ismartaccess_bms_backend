import { Router } from 'express';
import { TagController } from './tag.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { requireServiceAccess } from '../../common/middleware/requireServiceAccess';

const router = Router();

router.use(authenticate);

/**
 * GET /api/v1/tags
 * Query canonical tags, categories, data types, and alias mappings
 */
router.get(
  '/',
  requireServiceAccess('tags.list'),
  requirePermission('tag:read'),
  TagController.getTags
);

export default router;
