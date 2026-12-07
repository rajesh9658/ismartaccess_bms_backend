import { Router } from 'express';
import { LocationController } from './location.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { requireServiceAccess } from '../../common/middleware/requireServiceAccess';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router();
router.use(authenticate);

/**
 * GET /api/v1/locations/tree
 * Unified Location Hierarchy Tree
 */
router.get('/tree', requireServiceAccess('locations.tree.read'), requirePermission('site:read'), catchAsync(LocationController.getTree));

export default router;
