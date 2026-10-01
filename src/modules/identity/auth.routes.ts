import { Router } from 'express';
import { AuthController } from './auth.controller';
import { authenticate } from '../../common/middleware/authenticate';
import { requireSuperAdmin } from '../../common/middleware/requireSuperAdmin';
import { catchAsync } from '../../common/utils/catchAsync';

const router = Router();

/**
 * POST /api/v1/auth/login
 * Login user
 */
router.post('/login', catchAsync(AuthController.login));

/**
 * POST /api/v1/auth/register
 * Register new user
 */
router.post('/register', catchAsync(AuthController.register));

/**
 * POST /api/v1/auth/refresh
 * Refresh access token
 */
router.post('/refresh', catchAsync(AuthController.refresh));

/**
 * POST /api/v1/auth/logout
 * Logout user (requires auth)
 */
router.post('/logout', authenticate, catchAsync(AuthController.logout));

/**
 * POST /api/v1/auth/logout-all
 * Logout from all devices (requires auth)
 */
router.post('/logout-all', authenticate, catchAsync(AuthController.logoutAll));

/**
 * POST /api/v1/auth/change-password
 * Change password (requires auth)
 */
router.post('/change-password', authenticate, catchAsync(AuthController.changePassword));

/**
 * POST /api/v1/auth/forgot-password
 * Request password reset
 */
router.post('/forgot-password', catchAsync(AuthController.forgotPassword));

/**
 * POST /api/v1/auth/reset-password
 * Reset password with token
 */
router.post('/reset-password', catchAsync(AuthController.resetPassword));

/**
 * GET /api/v1/auth/me
 * Get current user profile (requires auth)
 */
router.get('/me', authenticate, catchAsync(AuthController.getMe));

/**
 * GET /api/v1/auth/Access-token
 * Get a valid Sochiot auth token — superadmin only.
 * Cached in Redis for 14 minutes.
 */
router.get('/Access-token', authenticate, requireSuperAdmin(), catchAsync(AuthController.getSochiotToken));

export default router;