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
  '/roles',
  catchAsync(UserController.getRoles)
);

/**
 * GET /api/v1/users/me
 * Get current user profile
 */
router.get(
  '/me',
  catchAsync(UserController.getMe)
);

/**
 * GET /api/v1/users/all
 * Get all users from Sochiot (for admin)
 */
router.get(
  '/all',
  requirePermission('PERM_MANAGE_ADMINISTRATORS'),
  catchAsync(UserController.getAllSochiotUsers)
);

/**
 * POST /api/v1/users
 * Create a new user (BMS + Sochiot)
 */
router.post(
  '/',
  requirePermission('PERM_MANAGE_ADMINISTRATORS'),
  catchAsync(UserController.create)
);

/**
 * GET /api/v1/users
 * Get all BMS users with filters
 */
router.get(
  '/',
  catchAsync(UserController.getAll)
);

/**
 * GET /api/v1/users/scope/:scopeType/:scopeId
 * Get users by scope
 */
router.get(
  '/scope/:scopeType/:scopeId',
  catchAsync(UserController.getByScope)
);

/**
 * GET /api/v1/users/:userId
 * Get user by ID
 */
router.get(
  '/:userId',
  catchAsync(UserController.getOne)
);

/**
 * PATCH /api/v1/users/:userId
 * Update user
 */
router.patch(
  '/:userId',
  requirePermission('PERM_MANAGE_ADMINISTRATORS'),
  catchAsync(UserController.update)
);

/**
 * DELETE /api/v1/users/:userId
 * Delete user (hard delete)
 */
router.delete(
  '/:userId',
  requirePermission('PERM_MANAGE_ADMINISTRATORS'),
  catchAsync(UserController.delete)
);

/**
 * POST /api/v1/users/:userId/sync
 * Sync user from Sochiot
 */
router.post(
  '/:userId/sync',
  requirePermission('PERM_MANAGE_ADMINISTRATORS'),
  catchAsync(UserController.sync)
);

/**
 * PATCH /api/v1/users/:userId/permissions
 * Update user's feature permissions
 */
router.patch(
  '/:userId/permissions',
  requirePermission('PERM_MANAGE_ADMINISTRATORS'),
  catchAsync(UserController.updatePermissions)
);

/**
 * POST /api/v1/users/:userId/change-password
 * Admin change user password
 */
router.post(
  '/:userId/change-password',
  requirePermission('PERM_MANAGE_ADMINISTRATORS'),
  catchAsync(UserController.changePassword)
);

/**
 * POST /api/v1/users/:userId/unlock
 * Admin unlock user account (resets Redis lockout & status)
 */
router.post(
  '/:userId/unlock',
  requirePermission('PERM_MANAGE_ADMINISTRATORS'),
  catchAsync(UserController.unlock)
);

export default router;