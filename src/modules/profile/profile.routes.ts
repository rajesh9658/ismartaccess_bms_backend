import { Router } from 'express';
import { ProfileController } from './profile.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { requireServiceAccess } from '../../common/middleware/requireServiceAccess';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router();

// All profile routes require authentication
router.use(authenticate);

router.get('/enums', catchAsync(ProfileController.getEnums));
router.get('/enums/categories', catchAsync(ProfileController.getCategories));
router.get('/enums/systems', catchAsync(ProfileController.getSystems));

// Profile CRUD
router.post('/', requirePermission('profile:manage'), catchAsync(ProfileController.create));
router.get('/', requireServiceAccess('profiles.list'), catchAsync(ProfileController.getAll));
router.get('/:profileId', requireServiceAccess('profiles.read'), catchAsync(ProfileController.getOne));
router.patch('/:profileId', requirePermission('profile:manage'), catchAsync(ProfileController.update));
router.delete('/:profileId', requirePermission('profile:manage'), catchAsync(ProfileController.delete));

export default router;

