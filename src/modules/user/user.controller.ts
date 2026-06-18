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
    // const siteId = req.siteId!;
    const roles = await userService.getAvailableRoles( req.token);
    sendSuccess(res, roles);
  });

  /**
   * GET /api/v1/users/all
   * Get all users from Sochiot (for admin)
   * Uses the admin's token to fetch users from Sochiot
   */
  static getAllSochiotUsers = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const isSuperAdmin = req.user.permissions.includes('PERM_SUPER_ADMIN') || req.user.isRootUser;
    const siteId = isSuperAdmin && !req.query.siteId ? undefined : (Number(req.query.siteId) || req.siteId!);
    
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
    const siteId = validated.siteId || req.siteId;
    
    if(!siteId){
        res.status(400).json({error:"Provide siteId in request body"});
        return;
    }
    console.log(siteId,"from user controller")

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
   * Get all BMS users for the current site
   */
  static getAll = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const { page, pageSize } = parsePagination(req.query);
    const { search, roleId, enabled, siteId: querySiteId } = userQuerySchema.parse(req.query);
    
    const isSuperAdmin = req.user.permissions.includes('PERM_SUPER_ADMIN') || req.user.isRootUser;
    const siteId = isSuperAdmin && querySiteId === undefined ? undefined : (querySiteId || req.siteId!);

    const { data, total } = await userService.getUsers(
      siteId,
      page,
      pageSize,
      {
        search,
        roleId: roleId ? Number(roleId) : undefined,
        enabled,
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
    const userId = Number(req.user.id);
    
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
        const localUser = await userService.getUserById(req.siteId, userId);
        featurePermissions = localUser.featurePermissions as Record<string, boolean>;
      } catch (error) {
        // Not locally found
      }
    }

    // Rename permissions back to 'authorities' to match Sochiot
    const { permissions, ...restUser } = req.user;
    const authorities = [...permissions];
    
    // Add BMS superadmin permission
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
    const siteId = (req.query.siteId ? Number(req.query.siteId) : undefined) || req.siteId!;
    const userId = Number(req.params.userId);
    const user = await userService.getUserById(siteId, userId);
    sendSuccess(res, user);
  });

  /**
   * PATCH /api/v1/users/:userId
   * Update user
   */
  static update = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const userId = Number(req.params.userId);
    const validated = updateUserSchema.parse(req.body);
    const siteId = validated.siteId || req.siteId!;

    const user = await userService.updateUser(
      siteId,
      userId,
      validated,
      req.token,
      req.user.id
    );

    sendSuccess(res, user);
  });

  /**
   * DELETE /api/v1/users/:userId
   * Delete user (soft delete)
   */
  static delete = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = (req.query.siteId ? Number(req.query.siteId) : undefined) || req.siteId!;
    const userId = Number(req.params.userId);

    const user = await userService.deleteUser(siteId, userId, req.user.id);
    sendSuccess(res, user);
  });

  /**
   * POST /api/v1/users/:userId/sync
   * Sync user from Sochiot
   */
  static sync = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const userId = Number(req.params.userId);

    const user = await userService.syncUserFromSochiot(userId, req.token);
    sendSuccess(res, user);
  });

  /**
   * PATCH /api/v1/users/:userId/permissions
   * Update user's feature permissions
   */
  static updatePermissions = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const siteId = (req.body.siteId ? Number(req.body.siteId) : undefined) || req.siteId!;
    const userId = Number(req.params.userId);
    const { permissions } = req.body;

    const user = await userService.updateFeaturePermissions(
      siteId,
      userId,
      permissions,
      req.user.id
    );

    sendSuccess(res, user);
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
    const { search, roleId, enabled } = userQuerySchema.parse(req.query);
    
    const { data, total } = await userService.getUsers(
      siteId,
      page,
      pageSize,
      {
        search,
        roleId: roleId ? Number(roleId) : undefined,
        enabled,
      }
    );

    const meta = buildMeta(total, page, pageSize);
    sendSuccess(res, data, meta);
  });
}