import { Response } from 'express';
import { AuthService } from './application/auth.service';
import {
  loginSchema,
  registerSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from './identity.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';
import { getSochiotToken, isSuperAdminUser } from '../../common/utils/api-client';
import { ForbiddenError } from '../../common/errors/HttpErrors';
import { cookieService } from './infrastructure/cookie.service';
import { prisma } from '../../config/prisma';
import { permissionResolver } from '../rbac/permission-resolver';

const authService = new AuthService();

export class AuthController {
  /**
   * POST /api/v1/auth/login
   * Login user
   */
  static login = catchAsync(async (req: any, res: Response) => {
    const validated = loginSchema.parse(req.body);
    const result = await authService.login(
      validated,
      req.ip,
      req.headers['user-agent'],
      req,
      res
    );
    sendSuccess(res, result);
  });

  /**
   * POST /api/v1/auth/register
   * Register new user
   */
  static register = catchAsync(async (req: any, res: Response) => {
    const validated = registerSchema.parse(req.body);
    const user = await authService.register(validated);
    sendSuccess(res, user);
  });

  /**
   * POST /api/v1/auth/refresh
   * Refresh access token
   */
  static refresh = catchAsync(async (req: any, res: Response) => {
    const result = await authService.refreshToken(
      req,
      res,
      req.ip,
      req.headers['user-agent']
    );
    sendSuccess(res, result);
  });

  /**
   * POST /api/v1/auth/logout
   * Logout user
   */
  static logout = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const rawToken = req.body?.refreshToken || cookieService.getRefreshToken(req);
    await authService.logout(req.user.id, rawToken, res, req.token);
    sendSuccess(res, { message: 'Logged out successfully' });
  });

  /**
   * POST /api/v1/auth/logout-all
   * Logout from all devices
   */
  static logoutAll = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    await authService.logoutAllDevices(req.user.id, res, req.token);
    sendSuccess(res, { message: 'Logged out from all devices' });
  });

  /**
   * POST /api/v1/auth/change-password
   * Change password
   */
  static changePassword = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const validated = changePasswordSchema.parse(req.body);
    await authService.changePassword(req.user.id, validated);
    sendSuccess(res, { message: 'Password changed successfully' });
  });

  /**
   * POST /api/v1/auth/forgot-password
   * Request password reset
   */
  static forgotPassword = catchAsync(async (req: any, res: Response) => {
    const validated = forgotPasswordSchema.parse(req.body);
    await authService.forgotPassword(validated);
    sendSuccess(res, { message: 'Password reset email sent if account exists' });
  });

  /**
   * POST /api/v1/auth/reset-password
   * Reset password with token
   */
  static resetPassword = catchAsync(async (req: any, res: Response) => {
    const validated = resetPasswordSchema.parse(req.body);
    await authService.resetPassword(validated);
    sendSuccess(res, { message: 'Password reset successfully' });
  });

  /**
   * GET /api/v1/auth/me
   * Get current user profile
   */
  static getMe = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user.id;
    const [resolvedPermissions, dbUser] = await Promise.all([
      permissionResolver.resolve(userId),
      prisma.user.findUnique({
        where: { id: userId },
        select: { role: true, roleId: true },
      }),
    ]);

    sendSuccess(res, {
      ...req.user,
      role: dbUser?.role || req.user.roles?.[0],
      roleId: dbUser?.roleId,
      permissions: resolvedPermissions,
      resolvedPermissions,
    });
  });

  /**
   * GET /api/v1/auth/Access-token
   * Returns a valid Sochiot auth token (superadmin only).
   * Token is cached in Redis for 14 minutes; re-fetched when stale.
   */
  static getSochiotToken = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isSuperAdminUser(req.user)) {
      throw new ForbiddenError('Superadmin access required', 'FORBIDDEN');
    }
    const token = await getSochiotToken();
    sendSuccess(res, { token });
  });
}