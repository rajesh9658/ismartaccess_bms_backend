import { Router } from 'express';
import { ProfileController } from './profile.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router();

// All profile routes require authentication
router.use(authenticate);

// Profile CRUD - Super admin only for write operations
router.post('/', requirePermission('ADMIN'), catchAsync(ProfileController.create));
router.get('/', catchAsync(ProfileController.getAll));
router.get('/:profileId', catchAsync(ProfileController.getOne));
router.patch('/:profileId', requirePermission('ADMIN'), catchAsync(ProfileController.update));
router.delete('/:profileId', requirePermission('ADMIN'), catchAsync(ProfileController.delete));

export default router;

