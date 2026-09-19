import { Response } from 'express';
import { UserService } from './user.service';
import {
  createUserSchema,
  updateUserSchema,
  userQuerySchema,
} from './user.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';
import { BadRequestError } from '../../common/errors/HttpErrors';
import { UserStatus } from '../../generated/prisma/client';

const userService = new UserService();

/**
 * User Controller - HTTP request handlers
 */
export class UserController {
  /**
   * GET /api/v1/users/roles
   * Get available roles from Sochiot
   */
  static getRoles = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const roles = await userService.getAvailableRoles(req.token);
    sendSuccess(res, roles);
  });

  /**
   * GET /api/v1/users/all
   * Get all users from Sochiot (for admin)
   */
  static getAllSochiotUsers = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const isSuperAdmin = req.user.permissions.includes('PERM_SUPER_ADMIN') || req.user.isRootUser;
    const siteId = isSuperAdmin && !req.query.siteId ? undefined : (Number(req.query.siteId) || req.siteId);
    
    const { search, roleId, enabled, page, pageSize } = req.query;
    
    const users = await userService.getSochiotUsers(
      siteId,
      req.token,
      {
        search: search as string,
        roleId: roleId ? Number(roleId) : undefined,
        enabled: enabled === 'true' ? true : enabled === 'false' ? false : undefined,
        page: page ? Number(page) : 1,
        pageSize: pageSize ? Number(pageSize) : 20,
      }
    );
    
    sendSuccess(res, users);
  });

  /**
   * POST /api/v1/users
   * Create a new user (BMS + Sochiot)
   */
  static create = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const validated = createUserSchema.parse(req.body);
    let siteId = validated.siteId || req.siteId;
    
    // Auto-extract siteId from zoneLocations if not explicitly provided
    if (!siteId && validated.zoneLocations) {
      const siteNode = validated.zoneLocations.find(
        (z: any) => z.zoneNodeType === 'SITE'
      );
      if (siteNode && siteNode.zoneNodeId && !isNaN(Number(siteNode.zoneNodeId))) {
        siteId = Number(siteNode.zoneNodeId);
      }
    }

    if (!siteId) {
      res.status(400).json({ error: 'Provide siteId in request body' });
      return;
    }

    const user = await userService.createUser(
      siteId,
      validated,
      req.token,
      req.user.id
    );

    sendSuccess(res, user);
  });

  /**
   * GET /api/v1/users
   * Get all BMS users with filters
   */
  static getAll = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const { page, pageSize } = parsePagination(req.query);
    const { search, role, status, scopeType, scopeId, siteId: querySiteId, enabled } = userQuerySchema.parse(req.query);
    
    const isSuperAdmin = req.user.permissions.includes('PERM_SUPER_ADMIN') || req.user.isRootUser;
    const siteId = isSuperAdmin && querySiteId === undefined ? undefined : (querySiteId || req.siteId);

    const { data, total } = await userService.getUsers(
      siteId,
      page,
      pageSize,
      {
        search,
        role,
        status: status || (enabled !== undefined ? (enabled ? UserStatus.ACTIVE : UserStatus.INACTIVE) : undefined),
        scopeType,
        scopeId,
      }
    );

    const meta = buildMeta(total, page, pageSize);
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/users/me
   * Get current user profile
   */
  static getMe = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user.id;
    
    const isSuperAdmin = req.user.permissions.includes('PERM_SUPER_ADMIN') || req.user.isRootUser;
    let featurePermissions: Record<string, boolean> = {};

    if (isSuperAdmin) {
      featurePermissions = {
        canManageDevices: true,
        canViewReports: true,
        canManageUsers: true,
        canManageTickets: true,
        canManageEnergy: true,
      };
    } else if (req.siteId) {
      try {
        const localUser = await userService.getUserById(userId, req.user, req.siteId);
        featurePermissions = ((localUser as any)?.features || (localUser as any)?.featurePermissions || {}) as Record<string, boolean>;
      } catch (error) {
        // Not locally found
      }
    }

    const { permissions, ...restUser } = req.user;
    const authorities = [...permissions];
    
    if (isSuperAdmin && !authorities.includes('PERM_MANAGE_ALL')) {
      authorities.push('PERM_MANAGE_ALL');
    }

    const responseUser = {
      ...restUser,
      authorities,
      featurePermissions,
    };

    sendSuccess(res, responseUser);
  });

  /**
   * GET /api/v1/users/:userId
   * Get user by ID
   */
  static getOne = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.params.userId as string;
    const user = await userService.getUserById(userId, req.user, req.siteId);
    sendSuccess(res, user);
  });

  /**
   * GET /api/v1/users/scope/:scopeType/:scopeId
   * Get users by scope
   */
  static getByScope = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const scopeType = req.params.scopeType as string;
    const scopeId = req.params.scopeId as string;
    const users = await userService.getUsersByScope(
      scopeType as any,
      scopeId
    );
    sendSuccess(res, users);
  });

  /**
   * PATCH /api/v1/users/:userId
   * Update user
   */
  static update = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.params.userId as string;
    const validated = updateUserSchema.parse(req.body);

    const user = await userService.updateUser(
      userId,
      validated,
      req.token,
      req.user,
      req.siteId
    );

    sendSuccess(res, user);
  });

  /**
   * DELETE /api/v1/users/:userId
   * Delete user (hard delete)
   */
  static delete = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.params.userId as string;

    await userService.deleteUser(userId, req.token, req.user, req.siteId);
    sendSuccess(res, { message: 'User deleted successfully' });
  });

  /**
   * POST /api/v1/users/:userId/sync
   * Sync user from Sochiot
   */
  static sync = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.params.userId as string;

    const user = await userService.syncUserFromSochiot(userId, req.token);
    sendSuccess(res, user);
  });

  /**
   * PATCH /api/v1/users/:userId/permissions
   * Update user's feature permissions
   */
  static updatePermissions = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.params.userId as string;
    const { permissions } = req.body;

    const user = await userService.updateFeaturePermissions(
      userId,
      permissions,
      req.user,
      req.siteId
    );

    sendSuccess(res, user);
  });

  /**
   * POST /api/v1/users/:userId/change-password
   * Admin change user password
   */
  static changePassword = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.params.userId as string;
    const { password, newPassword } = req.body;
    const targetPassword = password || newPassword;

    if (!targetPassword || typeof targetPassword !== 'string' || targetPassword.length < 6) {
      throw new BadRequestError('Password must be at least 6 characters long', 'INVALID_PASSWORD');
    }

    const user = await userService.adminChangePassword(
      userId,
      targetPassword,
      req.user,
      req.siteId
    );

    sendSuccess(res, { message: 'Password updated successfully', user });
  });

  /**
   * POST /api/v1/users/:userId/unlock
   * Admin unlock user account
   */
  static unlock = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.params.userId as string;

    const user = await userService.unlockUser(
      userId,
      req.user,
      req.siteId
    );

    sendSuccess(res, { message: 'User account unlocked successfully', user });
  });

  /**
   * GET /api/v1/users/site/:siteId
   * Get all BMS users for a site
   */
  static getAllUsersOfSite = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = Number(req.params.siteId);
    
    // Authorization check
    const isSuperAdmin = req.user.permissions.includes('PERM_SUPER_ADMIN') || req.user.isRootUser;
    if (!isSuperAdmin && req.siteId !== siteId) {
      res.status(403).json({ 
        success: false, 
        error: { message: 'Access denied: You can only view users for your own site', code: 'ACCESS_DENIED' } 
      });
      return;
    }

    const { page, pageSize } = parsePagination(req.query);
    const { search, role, status, enabled } = userQuerySchema.parse(req.query);
    
    const { data, total } = await userService.getUsers(
      siteId,
      page,
      pageSize,
      {
        search,
        role,
        status: status || (enabled !== undefined ? (enabled ? UserStatus.ACTIVE : UserStatus.INACTIVE) : undefined),
      }
    );

    const meta = buildMeta(total, page, pageSize);
    sendSuccess(res, data, meta);
  });
}