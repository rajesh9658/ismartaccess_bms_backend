import { Router } from 'express';
import { UserController } from './user.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router();

// All user routes require authentication
router.use(authenticate);

/**
 * GET /api/v1/users/roles
 * Get available roles from Sochiot
 */
router.get(
  '/users/roles',
  catchAsync(UserController.getRoles)
);

/**
 * GET /api/v1/users/me
 * Get current user profile
 */
router.get(
  '/users/me',
  catchAsync(UserController.getMe)
);

/**
 * GET /api/v1/users/all
 * Get all users from Sochiot (for admin)
 */
router.get(
  '/users/all',
  requirePermission('PERM_MANAGE_ADMINISTRATORS'),
  catchAsync(UserController.getAllSochiotUsers)
);

/**
 * POST /api/v1/users
 * Create a new user (BMS + Sochiot)
 */
router.post(
  '/users',
  requirePermission('PERM_MANAGE_ADMINISTRATORS'),
  catchAsync(UserController.create)
);

/**
 * GET /api/v1/users
 * Get all BMS users for the current site
 */
router.get(
  '/users',
  catchAsync(UserController.getAll)
);

/**
 * GET /api/v1/users/:userId
 * Get user by ID
 */
router.get(
  '/users/:userId',
  catchAsync(UserController.getOne)
);

/**
 * PATCH /api/v1/users/:userId
 * Update user
 */
router.patch(
  '/users/:userId',
  requirePermission('PERM_MANAGE_ADMINISTRATORS'),
  catchAsync(UserController.update)
);

/**
 * DELETE /api/v1/users/:userId
 * Delete user (soft delete)
 */
router.delete(
  '/users/:userId',
  requirePermission('PERM_MANAGE_ADMINISTRATORS'),
  catchAsync(UserController.delete)
);

/**
 * POST /api/v1/users/:userId/sync
 * Sync user from Sochiot
 */
router.post(
  '/users/:userId/sync',
  requirePermission('PERM_MANAGE_ADMINISTRATORS'),
  catchAsync(UserController.sync)
);

/**
 * PATCH /api/v1/users/:userId/permissions
 * Update user's feature permissions
 */
router.patch(
  '/users/:userId/permissions',
  requirePermission('PERM_MANAGE_ADMINISTRATORS'),
  catchAsync(UserController.updatePermissions)
);

export default router;