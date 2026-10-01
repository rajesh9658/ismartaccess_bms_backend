import { Router } from 'express';
import { UserController } from './user.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/requirePermission';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router();

// All user routes require authentication
router.use(authenticate);

/**
 * GET /api/v1/users/me
 * Get current user profile
 */
router.get(
  '/me',
  catchAsync(UserController.getMe)
);

/**
 * POST /api/v1/users
 * Create a new BMS user
 */
router.post(
  '/',
  requirePermission('user:write'),
  catchAsync(UserController.create)
);

/**
 * GET /api/v1/users
 * Get all BMS users with filters
 */
router.get(
  '/',
  requirePermission('user:read'),
  catchAsync(UserController.getAll)
);

/**
 * GET /api/v1/users/scope/:scopeType/:scopeId
 * Get users by scope
 */
router.get(
  '/scope/:scopeType/:scopeId',
  requirePermission('user:read'),
  catchAsync(UserController.getByScope)
);

/**
 * POST /api/v1/users/bulk-import
 * Bulk import users
 */
router.post(
  '/bulk-import',
  requirePermission('user:write'),
  catchAsync(UserController.bulkImport)
);

/**
 * GET /api/v1/users/export
 * Export users as CSV or JSON
 */
router.get(
  '/export',
  requirePermission('user:read'),
  catchAsync(UserController.exportUsers)
);

/**
 * GET /api/v1/users/:userId
 * Get user by ID
 */
router.get(
  '/:userId',
  requirePermission('user:read'),
  catchAsync(UserController.getOne)
);

/**
 * PATCH /api/v1/users/:userId
 * Update user
 */
router.patch(
  '/:userId',
  requirePermission('user:write'),
  catchAsync(UserController.update)
);

/**
 * DELETE /api/v1/users/:userId
 * Delete user (hard delete)
 */
router.delete(
  '/:userId',
  requirePermission('user:write'),
  catchAsync(UserController.delete)
);


/**
 * PATCH /api/v1/users/:userId/permissions
 * Update user's feature permissions
 */
router.patch(
  '/:userId/permissions',
  requirePermission('user:write'),
  catchAsync(UserController.updatePermissions)
);

/**
 * POST /api/v1/users/:userId/change-password
 * Admin change user password
 */
router.post(
  '/:userId/change-password',
  requirePermission('user:write'),
  catchAsync(UserController.changePassword)
);

/**
 * POST /api/v1/users/:userId/unlock
 * Admin unlock user account (resets Redis lockout & status)
 */
router.post(
  '/:userId/unlock',
  requirePermission('user:write'),
  catchAsync(UserController.unlock)
);

export default router;