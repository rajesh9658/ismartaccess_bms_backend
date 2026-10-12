import { Response } from 'express';
import { UserService } from './user.service';
import {
  createUserSchema,
  updateUserSchema,
  userQuerySchema,
  bulkImportSchema,
} from './user.dto';
import { catchAsync } from '../../common/utils/catchAsync';
import { sendSuccess } from '../../common/utils/response';
import { parsePagination, buildMeta } from '../../common/utils/pagination';
import { AuthenticatedRequest } from '../../common/middleware/authenticate';
import { BadRequestError } from '../../common/errors/HttpErrors';
import { UserStatus } from '../../generated/prisma/client';
import { isSuperAdminUser } from '../../common/utils/api-client';

const userService = new UserService();

/**
 * User Controller - HTTP request handlers
 */
export class UserController {
  /**
   * POST /api/v1/users
   * Create a new BMS user
   */
  static create = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const validated = createUserSchema.parse(req.body);
    let siteId = validated.siteId || req.siteId;
    
    const user = await userService.createUser(
      siteId,
      validated,
      req.user
    );

    sendSuccess(res, user);
  });

  /**
   * GET /api/v1/users
   * Get all BMS users with filters
   */
  static getAll = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const { page, pageSize } = parsePagination(req.query);
    const { search, role, roleId, status, scopeType, scopeId, siteId: querySiteId, enabled, tenantId, companyId } = userQuerySchema.parse(req.query);
    
    const isSuperAdmin = isSuperAdminUser(req.user);
    const siteId = isSuperAdmin && querySiteId === undefined ? undefined : (querySiteId || req.siteId);

    const { data, total } = await userService.getUsers(
      siteId,
      page,
      pageSize,
      {
        search,
        role: role as string | undefined,
        roleId: roleId !== undefined ? String(roleId) : undefined,
        status: status || (enabled !== undefined ? (enabled ? UserStatus.ACTIVE : UserStatus.INACTIVE) : undefined),
        scopeType,
        scopeId,
        tenantId,
        companyId,
      },
      req.user
    );

    const meta = buildMeta(total, page, pageSize);
    sendSuccess(res, data, meta);
  });

  /**
   * GET /api/v1/users/me
   * Get current user profile
   */
  static getMe = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const profile = await userService.getProfile(req.user);
    sendSuccess(res, profile);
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
      scopeId,
      req.user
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

    await userService.deleteUser(userId, req.user, req.siteId);
    sendSuccess(res, { message: 'User deleted successfully' });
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
    const isSuperAdmin = isSuperAdminUser(req.user);
    if (!isSuperAdmin && req.siteId !== siteId) {
      res.status(403).json({ 
        success: false, 
        error: { message: 'Access denied: You can only view users for your own site', code: 'ACCESS_DENIED' } 
      });
      return;
    }

    const { page, pageSize } = parsePagination(req.query);
    const { search, role, roleId, status, enabled } = userQuerySchema.parse(req.query);
    
    const { data, total } = await userService.getUsers(
      siteId,
      page,
      pageSize,
      {
        search,
        role: role as string | undefined,
        roleId: roleId !== undefined ? String(roleId) : undefined,
        status: status || (enabled !== undefined ? (enabled ? UserStatus.ACTIVE : UserStatus.INACTIVE) : undefined),
      }
    );

    const meta = buildMeta(total, page, pageSize);
    sendSuccess(res, data, meta);
  });

  /**
   * POST /api/v1/users/bulk-import
   * Bulk import users from JSON array or CSV text
   */
  static bulkImport = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    let usersToImport: any[] = [];

    if (Array.isArray(req.body?.users)) {
      const validated = bulkImportSchema.parse(req.body);
      usersToImport = validated.users;
    } else if (typeof req.body === 'string' || Buffer.isBuffer(req.body)) {
      const csvStr = req.body.toString();
      usersToImport = parseUsersFromCsv(csvStr);
      const validated = bulkImportSchema.parse({ users: usersToImport });
      usersToImport = validated.users;
    } else if (Array.isArray(req.body)) {
      const validated = bulkImportSchema.parse({ users: req.body });
      usersToImport = validated.users;
    } else {
      throw new BadRequestError('Request body must contain { users: [...] } or CSV content', 'INVALID_PAYLOAD');
    }

    const result = await userService.bulkImportUsers(req.siteId, usersToImport, req.user);
    sendSuccess(res, result);
  });

  /**
   * GET /api/v1/users/export
   * Export users as chunked streaming CSV or capped JSON to protect heap memory
   */
  static exportUsers = catchAsync(async (req: AuthenticatedRequest, res: Response) => {
    const format = ((req.query.format as string) || 'csv').toLowerCase();
    const { search, role, status, scopeType, scopeId, siteId: querySiteId, enabled, tenantId } = userQuerySchema.parse(req.query);

    const isSuperAdmin = isSuperAdminUser(req.user);
    const siteId = isSuperAdmin && querySiteId === undefined ? undefined : (querySiteId || req.siteId);

    if (format === 'csv') {
      const filename = `users-export-${new Date().toISOString().slice(0, 10)}.csv`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Transfer-Encoding', 'chunked');

      const headers = ['ID', 'Name', 'Email', 'Role', 'Role ID', 'Status', 'Tenant ID', 'Created At'];
      res.write(headers.join(',') + '\n');

      const CHUNK_SIZE = 250;
      let page = 1;
      let hasMore = true;

      while (hasMore) {
        const { data } = await userService.getUsers(
          siteId,
          page,
          CHUNK_SIZE,
          {
            search,
            role: role as string | undefined,
            status: status || (enabled !== undefined ? (enabled ? UserStatus.ACTIVE : UserStatus.INACTIVE) : undefined),
            scopeType,
            scopeId,
            tenantId,
          },
          req.user
        );

        if (!data || data.length === 0) {
          break;
        }

        for (const u of data) {
          const row = [
            `"${u.id || ''}"`,
            `"${(u.name || '').replace(/"/g, '""')}"`,
            `"${(u.email || '').replace(/"/g, '""')}"`,
            `"${u.role || ''}"`,
            `"${u.roleId || ''}"`,
            `"${u.status || ''}"`,
            `"${u.tenantId || ''}"`,
            `"${u.createdAt ? new Date(u.createdAt).toISOString() : ''}"`,
          ];
          res.write(row.join(',') + '\n');
        }

        if (data.length < CHUNK_SIZE) {
          hasMore = false;
        } else {
          page++;
        }
      }

      res.end();
      return;
    }

    // JSON export capped to 1000 items per response to protect memory
    const { data, total } = await userService.getUsers(
      siteId,
      1,
      1000,
      {
        search,
        role: role as string | undefined,
        status: status || (enabled !== undefined ? (enabled ? UserStatus.ACTIVE : UserStatus.INACTIVE) : undefined),
        scopeType,
        scopeId,
        tenantId,
      },
      req.user
    );

    sendSuccess(res, data, buildMeta(total, 1, Math.min(total, 1000)));
  });
}

function parseUsersFromCsv(csvText: string): any[] {
  const lines = csvText.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) return [];
  if (lines.length > 251) {
    throw new BadRequestError('Cannot import more than 250 users in a single CSV file', 'BATCH_SIZE_EXCEEDED');
  }
  const header = lines[0].split(',').map((h) => h.trim().toLowerCase().replace(/['"]/g, ''));
  const users: any[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim().replace(/^["']|["']$/g, ''));
    const userObj: any = {};
    header.forEach((h, idx) => {
      if (h === 'name') userObj.name = cols[idx];
      else if (h === 'email') userObj.email = cols[idx];
      else if (h === 'role') userObj.role = cols[idx];
      else if (h === 'roleid' || h === 'role_id') userObj.roleId = cols[idx];
      else if (h === 'tenantid' || h === 'tenant_id') userObj.tenantId = cols[idx];
      else if (h === 'password') userObj.password = cols[idx];
      else if (h === 'phone') userObj.phone = cols[idx];
    });
    if (userObj.email && userObj.name) {
      users.push(userObj);
    }
  }
  return users;
}