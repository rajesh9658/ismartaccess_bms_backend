import { Router } from 'express';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';
import { ApiKeyController } from './api-key.controller';

const router = Router();

router.use(authenticate);
router.use(requirePermission('role:manage'));

router.get('/', catchAsync(ApiKeyController.list));
router.post('/', catchAsync(ApiKeyController.issue));
router.post('/:id/rotate', catchAsync(ApiKeyController.rotate));
router.post('/:id/revoke', catchAsync(ApiKeyController.revoke));
router.delete('/:id', catchAsync(ApiKeyController.revoke));

export default router;
