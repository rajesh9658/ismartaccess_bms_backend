import { UserRepository } from './user.repository';
import { SiteService } from '../site/site.service';
import { TenantService } from '../tenant/tenant.service';
import { ZoneService } from '../zone/zone.service';
import { TenantAreaService } from '../tenant-area/tenant-area.service';
import { AssetService } from '../asset/asset.service';
import { CreateUserInput, UpdateUserInput } from './user.dto';
import {
  NotFoundError,
  ConflictError,
  BadRequestError,
  ForbiddenError,
} from '../../common/errors/HttpErrors';
import {
  apiRequest,
  getAllRoles,
  createUserInSochiot,
  getUserFromSochiot,
  updateUserInSochiot,
  deleteUserFromSochiot,
  SochiotRole,
  BMSUser,
} from '../../common/utils/api-client';
import { UserRole, ScopeType, UserStatus } from '../../generated/prisma/client';
import { PasswordService } from '../identity/application/password.service';
import { accountLockout } from '../identity/infrastructure/account-lockout.service';
import { NotificationService } from '../notifications/application/notification.service';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import logger from '../../common/utils/logger';

const passwordService = new PasswordService();
const notificationService = new NotificationService();

const siteService = new SiteService();
const tenantService = new TenantService();
const zoneService = new ZoneService();
const areaService = new TenantAreaService();
const assetService = new AssetService();

/**
 * Sanitize user object to remove sensitive auth fields before returning in API response
 */
export function sanitizeUser<T extends Record<string, any>>(user: T | null): any {
  if (!user) return user;
  const {
    passwordHash,
    salt,
    mfaSecret,
    mfaBackupCodes,
    ...cleanUser
  } = user;
  return cleanUser;
}

/**
 * User service - handles BMS user management with Sochiot integration
 */
export class UserService {
  private repository: UserRepository;

  constructor() {
    this.repository = new UserRepository();
  }

  /**
   * Get available roles from Sochiot
   */
  async getAvailableRoles(token: string): Promise<SochiotRole[]> {
    try {
      const { list: roles } = await getAllRoles(token);
      return roles;
    } catch (error) {
      logger.error('Failed to fetch roles from Sochiot', { error });
      throw new BadRequestError('Failed to fetch available roles', 'ROLE_FETCH_FAILED');
    }
  }

  /**
   * Get all users from Sochiot for the current site
   */
  async getSochiotUsers(
    siteId: number | undefined,
    token: string,
    filters?: {
      search?: string;
      roleId?: number;
      enabled?: boolean;
      page?: number;
      pageSize?: number;
    }
  ): Promise<any> {
    try {
      const response = await apiRequest('GET', '/api/auth-engine/user/all', null, { token });
      let users = response.list || [];

      if (siteId !== undefined) {
        const site = await siteService.findById(siteId);
        users = users.filter((user: any) =>
          user.organizationId === site.organizationId
        );
      }

      if (filters?.search) {
        const searchLower = filters.search.toLowerCase();
        users = users.filter((user: any) =>
          user.name?.toLowerCase().includes(searchLower) ||
          user.email?.toLowerCase().includes(searchLower)
        );
      }

      if (filters?.roleId) {
        users = users.filter((user: any) => user.role?.id === filters.roleId);
      }

      if (filters?.enabled !== undefined) {
        users = users.filter((user: any) => user.enabled === filters.enabled);
      }

      const bmsUsers = await this.repository.findAll(0, 1000, {});
      const bmsUserIds = new Set(bmsUsers.data.map(u => u.sochiotUserId));

      const usersWithStatus = users.map((user: any) => ({
        ...user,
        syncedToBMS: bmsUserIds.has(user.id),
      }));

      const page = filters?.page || 1;
      const pageSize = filters?.pageSize || 20;
      const startIndex = (page - 1) * pageSize;
      const paginatedUsers = usersWithStatus.slice(startIndex, startIndex + pageSize);

      return {
        total: usersWithStatus.length,
        page,
        pageSize,
        totalPages: Math.ceil(usersWithStatus.length / pageSize),
        list: paginatedUsers,
      };
    } catch (error) {
      logger.error('Failed to fetch users from Sochiot', { error, siteId });
      throw new BadRequestError('Failed to fetch users from Sochiot', 'USER_FETCH_FAILED');
    }
  }

  /**
   * Create a user in BMS
   */
  async createUser(
    siteId: number | undefined,
    data: CreateUserInput,
    token?: string,
    createdByUserId?: string
  ) {
    // Parallelize initial check (site lookup) and email uniqueness check
    const [site, existing] = await Promise.all([
      siteId ? siteService.findById(siteId) : Promise.resolve(null),
      this.repository.findByEmail(data.email),
    ]);

    if (existing) {
      throw new ConflictError(
        `User with email ${data.email} already exists`,
        'USER_ALREADY_EXISTS'
      );
    }

    const tenantId = data.tenantId || site?.tenantId || undefined;

    // Parallelize validations and password hashing concurrently
    const [, , , passwordHash] = await Promise.all([
      data.tenantId ? tenantService.findById(data.tenantId) : Promise.resolve(null),
      data.zoneLocations && data.zoneLocations.length > 0
        ? this.validateZoneLocations(data.zoneLocations)
        : Promise.resolve(null),
      data.scopeType && data.scopeId
        ? this.validateScope(data.scopeType, data.scopeId)
        : Promise.resolve(null),
      data.password ? passwordService.hash(data.password) : Promise.resolve(undefined),
    ]);

    // Determine scope
    let scopeType = data.scopeType;
    let scopeId = data.scopeId;

    if (!scopeType) {
      if (data.zoneLocations && data.zoneLocations.length > 0) {
        const zoneNode = data.zoneLocations.find((z: any) => (z.zoneNodeType || '').toUpperCase() === 'ZONE');
        const siteNode = data.zoneLocations.find((z: any) => ['SITE', 'LOCATION'].includes((z.zoneNodeType || '').toUpperCase()));
        const tenantNode = data.zoneLocations.find((z: any) => ['TENANT', 'COMPANY', 'CLIENT'].includes((z.zoneNodeType || '').toUpperCase()));

        if (zoneNode && zoneNode.zoneNodeId) {
          scopeType = ScopeType.ZONE;
          scopeId = zoneNode.zoneNodeId;
        } else if (siteNode && siteNode.zoneNodeId) {
          scopeType = ScopeType.SITE;
          scopeId = String(siteNode.zoneNodeId);
        } else if (tenantNode && tenantNode.zoneNodeId) {
          scopeType = ScopeType.TENANT;
          scopeId = tenantNode.zoneNodeId;
        }
      }

      if (!scopeType && tenantId) {
        scopeType = ScopeType.TENANT;
        scopeId = tenantId;
      }
    }

    // Optional Sochiot sync (runs asynchronously in background if roleId is provided)
    if (data.roleId && token && site?.organizationId) {
      const roleType = data.user_type || 'SYSTEM';
      const syncData = {
        name: data.name,
        email: data.email,
        organizationId: site.organizationId,
        user_type: roleType,
        roleId: data.roleId,
        enabled: data.status === UserStatus.ACTIVE,
        zoneLocations: data.zoneLocations || [],
      };
      
      createUserInSochiot(syncData, token, roleType)
        .then((sochiotUserId) => {
          logger.info('User synchronized to Sochiot', { sochiotUserId, email: data.email });
        })
        .catch((error: any) => {
          logger.warn('Skipped/Failed Sochiot user sync, user created in BMS local auth', {
            error: error.message,
            email: data.email,
          });
        });
    }

    // Create user in BMS
    const bmsUser = await this.repository.create({
      tenantId,
      name: data.name,
      email: data.email,
      phone: data.phone ?? undefined,
      employeeId: data.employeeId ?? undefined,
      passwordHash,
      role: data.role,
      scopeType,
      scopeId,
      scopedRoles: data.scopedRoles,
      access: data.access,
      features: data.features,
      zoneLocations: data.zoneLocations,
      preferredView: data.preferredView,
      status: data.status,
      createdBy: createdByUserId,
    });

    logger.info('User created in BMS', {
      userId: bmsUser.id,
      siteId,
      createdBy: createdByUserId,
    });

    // Generate password reset token in DB and send welcome email in background (non-blocking)
    const resetToken = passwordService.generateToken(32);
    const resetCode = passwordService.generateToken(6).toUpperCase();
    const expiresAt = new Date(Date.now() + 24 * 3600 * 1000); // 24 hours

    prisma.passwordReset.create({
      data: {
        userId: bmsUser.id,
        token: resetToken,
        resetCode,
        expiresAt,
      },
    }).then(() => {
      const setupPasswordUrl = `${env.FRONTEND_URL}/reset-password?token=${resetToken}`;
      return notificationService.sendInvitation(
        bmsUser.email,
        bmsUser.name || 'User',
        setupPasswordUrl,
        'System Administrator',
        bmsUser.role,
        'Welcome to iSmartAccess BMS! Please click the link below to set up your password.'
      );
    }).catch((emailErr: any) => {
      logger.error('Failed to send welcome/password setup email to new user', {
        error: emailErr.message,
        userId: bmsUser.id,
      });
    });

    return sanitizeUser(bmsUser);
  }

  /**
   * Get all BMS users with filters
   */
  async getUsers(
    siteId: number | undefined,
    page: number,
    pageSize: number,
    filters?: {
      search?: string;
      role?: UserRole;
      status?: UserStatus;
      scopeType?: ScopeType;
      scopeId?: string;
    }
  ) {
    const skip = (page - 1) * pageSize;

    // If siteId is provided, filter by scope
    let result;
    if (siteId !== undefined) {
      await siteService.findById(siteId);
      result = await this.repository.findAll(skip, pageSize, {
        ...filters,
        scopeType: ScopeType.SITE,
        scopeId: String(siteId),
      });
    } else {
      result = await this.repository.findAll(skip, pageSize, filters);
    }

    return {
      data: result.data.map(sanitizeUser),
      total: result.total,
    };
  }

  /**
   * Get user by ID
   */
  async getUserById(
    userId: string,
    executor?: BMSUser,
    executorSiteId?: number
  ) {
    const user = await this.repository.findById(userId);
    if (!user) {
      throw new NotFoundError(`User ${userId} not found`, 'USER_NOT_FOUND');
    }

    // Check access permissions
    if (executor) {
      const isSuperAdmin = executor.permissions.includes('PERM_SUPER_ADMIN') || executor.isRootUser;
      if (!isSuperAdmin && executorSiteId !== undefined) {
        const userSiteId = user.scopeId ? Number(user.scopeId) : undefined;
        if (userSiteId !== undefined && userSiteId !== executorSiteId) {
          throw new ForbiddenError(
            'Access denied: You can only view users within your own site',
            'ACCESS_DENIED'
          );
        }
      }
    }

    return sanitizeUser(user);
  }

  /**
   * Get users by scope
   */
  async getUsersByScope(scopeType: ScopeType, scopeId: string) {
    await this.validateScope(scopeType, scopeId);
    const users = await this.repository.findByScope(scopeType, scopeId);
    return users.map(sanitizeUser);
  }

  /**
   * Update user
   */
  async updateUser(
    userId: string,
    data: UpdateUserInput,
    token: string,
    executor?: BMSUser,
    executorSiteId?: number
  ) {
    const targetUser = await this.repository.findById(userId);
    if (!targetUser) {
      throw new NotFoundError(`User ${userId} not found`, 'USER_NOT_FOUND');
    }

    // Check access permissions
    if (executor) {
      this.checkUserManagementAccess(executor, executorSiteId, targetUser, 'update');
    }

    // Validate email uniqueness if email is changed
    if (data.email && data.email !== targetUser.email) {
      const existing = await this.repository.findByEmail(data.email);
      if (existing && existing.id !== userId) {
        throw new ConflictError(
          `User with email ${data.email} already exists`,
          'USER_ALREADY_EXISTS'
        );
      }
    }

    // Validate new scope if provided
    if (data.scopeType && data.scopeId) {
      await this.validateScope(data.scopeType, data.scopeId);
    }

    // Validate new zoneLocations if provided
    if (data.zoneLocations && data.zoneLocations.length > 0) {
      await this.validateZoneLocations(data.zoneLocations);
    }

    // Validate new tenantId if provided
    if (data.tenantId) {
      await tenantService.findById(data.tenantId);
    }

    // Update in Sochiot if roleId or status changed
    const sochiotUserId = targetUser.sochiotUserId || Number(targetUser.id);
    if (sochiotUserId && (data.roleId !== undefined || data.status !== undefined)) {
      try {
        const sochiotUser = await getUserFromSochiot(sochiotUserId, token);
        const roleType = (targetUser as any).userType || 'SYSTEM';

        const updatePayload: any = {
          name: data.name || targetUser.name,
          email: data.email || targetUser.email,
          organizationId: sochiotUser?.organizationId,
          user_type: roleType,
          enabled: data.status !== undefined ? data.status === UserStatus.ACTIVE : targetUser.status === UserStatus.ACTIVE,
          version: sochiotUser?.version,
        };

        if (data.roleId !== undefined) {
          updatePayload.roleId = data.roleId;
        }

        await updateUserInSochiot(sochiotUserId, updatePayload, token, roleType);
        logger.info('User updated in Sochiot', { sochiotUserId, userId });
      } catch (error: any) {
        logger.error('Failed to update user in Sochiot', {
          error: error.message,
          userId,
          sochiotUserId,
        });
        throw new BadRequestError(
          `Failed to update user in Sochiot: ${error.message}`,
          'SOCHIOT_USER_UPDATE_FAILED'
        );
      }
    }

    let passwordHash: string | undefined;
    if (data.password) {
      passwordHash = await passwordService.hash(data.password);
    }

    const updatedUser = await this.repository.update(userId, {
      name: data.name,
      email: data.email,
      phone: data.phone ?? undefined,
      employeeId: data.employeeId ?? undefined,
      ...(passwordHash && { passwordHash }),
      role: data.role,
      scopeType: data.scopeType,
      scopeId: data.scopeId,
      scopedRoles: data.scopedRoles,
      access: data.access,
      features: data.features,
      preferredView: data.preferredView,
      status: data.status,
    });

    logger.info('User updated in BMS', {
      userId,
      updatedBy: executor?.id,
      changes: Object.keys(data),
    });

    return sanitizeUser(updatedUser);
  }

  /**
   * Admin change user password
   */
  async adminChangePassword(
    userId: string,
    newPassword: string,
    executor?: BMSUser,
    executorSiteId?: number
  ) {
    const targetUser = await this.repository.findById(userId);
    if (!targetUser) {
      throw new NotFoundError(`User ${userId} not found`, 'USER_NOT_FOUND');
    }

    if (executor) {
      this.checkUserManagementAccess(executor, executorSiteId, targetUser, 'update');
    }

    const passwordHash = await passwordService.hash(newPassword);
    const updatedUser = await this.repository.update(userId, { passwordHash });

    logger.info('Admin changed user password', {
      userId,
      changedBy: executor?.id,
    });

    return sanitizeUser(updatedUser);
  }

  /**
   * Unlock user account (clears Redis lockout & sets status to ACTIVE)
   */
  async unlockUser(
    userId: string,
    executor?: BMSUser,
    executorSiteId?: number
  ) {
    const targetUser = await this.repository.findById(userId);
    if (!targetUser) {
      throw new NotFoundError(`User ${userId} not found`, 'USER_NOT_FOUND');
    }

    if (executor) {
      this.checkUserManagementAccess(executor, executorSiteId, targetUser, 'update');
    }

    // Reset Redis account lockout
    await accountLockout.reset(targetUser.email);

    // Update status to ACTIVE if inactive
    let updatedUser = targetUser;
    if (targetUser.status !== UserStatus.ACTIVE) {
      updatedUser = await this.repository.update(userId, { status: UserStatus.ACTIVE });
    }

    logger.info('User account unlocked', {
      userId,
      unlockedBy: executor?.id,
    });

    return sanitizeUser(updatedUser);
  }

  /**
   * Delete user
   */
  async deleteUser(
    userId: string,
    token: string,
    executor?: BMSUser,
    executorSiteId?: number
  ) {
    const targetUser = await this.repository.findById(userId);
    if (!targetUser) {
      throw new NotFoundError(`User ${userId} not found`, 'USER_NOT_FOUND');
    }

    if (executor) {
      this.checkUserManagementAccess(executor, executorSiteId, targetUser, 'delete');
    }

    // Delete from Sochiot
    const sochiotUserId = targetUser.sochiotUserId || Number(targetUser.id);
    if (sochiotUserId) {
      try {
        const roleType = (targetUser as any).userType || 'SYSTEM';
        await deleteUserFromSochiot(sochiotUserId, token, roleType);
        logger.info('User deleted from Sochiot', { sochiotUserId, userId });
      } catch (error: any) {
        logger.error('Failed to delete user from Sochiot', {
          error: error.message,
          userId,
          sochiotUserId,
        });
        throw new BadRequestError(
          `Failed to delete user from Sochiot: ${error.message}`,
          'SOCHIOT_USER_DELETE_FAILED'
        );
      }
    }

    const updatedEmail = `${targetUser.email}_deleted_${Date.now()}`;
    const deleted = await this.repository.softDelete(userId, updatedEmail);

    logger.info('User soft deleted from BMS', {
      userId,
      deletedBy: executor?.id,
    });

    return deleted;
  }

  /**
   * Sync user from Sochiot
   */
  async syncUserFromSochiot(userId: string, token: string) {
    const bmsUser = await this.repository.findById(userId);
    if (!bmsUser) {
      throw new NotFoundError(`User ${userId} not found`, 'USER_NOT_FOUND');
    }

    const sochiotUserId = bmsUser.sochiotUserId || Number(bmsUser.id);
    if (!sochiotUserId) {
      throw new BadRequestError('User does not have a Sochiot user ID', 'SOCHIOT_USER_ID_MISSING');
    }

    try {
      const sochiotUser = await getUserFromSochiot(sochiotUserId, token);
      if (!sochiotUser) {
        throw new Error('User not found in Sochiot');
      }

      const updatedUser = await this.repository.update(userId, {
        name: sochiotUser.name,
        email: sochiotUser.email,
        role: sochiotUser.role?.name as UserRole || bmsUser.role,
        status: sochiotUser.enabled ? UserStatus.ACTIVE : UserStatus.INACTIVE,
      });

      logger.info('User synced from Sochiot', { userId, sochiotUserId });

      return updatedUser;
    } catch (error) {
      logger.error('Failed to sync user from Sochiot', { error, userId });
      throw new BadRequestError('Failed to sync user from Sochiot', 'USER_SYNC_FAILED');
    }
  }

  /**
   * Update user's feature permissions
   */
  async updateFeaturePermissions(
    userId: string,
    permissions: Record<string, boolean>,
    executor?: BMSUser,
    executorSiteId?: number
  ) {
    const targetUser = await this.repository.findById(userId);
    if (!targetUser) {
      throw new NotFoundError(`User ${userId} not found`, 'USER_NOT_FOUND');
    }

    if (executor) {
      this.checkUserManagementAccess(executor, executorSiteId, targetUser, 'change permissions on');
    }

    const updatedUser = await this.repository.update(userId, {
      features: permissions,
    });

    logger.info('User feature permissions updated', {
      userId,
      updatedBy: executor?.id,
      permissions,
    });

    return updatedUser;
  }

  /**
   * Check user management access
   */
  private checkUserManagementAccess(
    executor: BMSUser,
    executorSiteId: number | undefined,
    targetUser: any,
    operation: string
  ): void {
    const isSuperAdmin = executor.permissions.includes('PERM_SUPER_ADMIN') || executor.isRootUser;

    if (isSuperAdmin) return;

    // Non-superadmins must be in the same site
    const targetSiteId = targetUser.scopeId ? Number(targetUser.scopeId) : undefined;
    if (executorSiteId !== undefined && targetSiteId !== undefined && executorSiteId !== targetSiteId) {
      throw new ForbiddenError(
        `Access denied: You can only manage users within your own site`,
        'ACCESS_DENIED'
      );
    }

    // Cannot manage admin/superadmin
    const roleStr = String(targetUser.role || '');
    if (/admin/i.test(roleStr)) {
      throw new ForbiddenError(
        `Access denied: You cannot ${operation} an admin`,
        'ACCESS_DENIED'
      );
    }

    // Cannot manage self
    if (String(executor.id) === String(targetUser.id) || Number(executor.id) === targetUser.sochiotUserId) {
      throw new BadRequestError(
        `Access denied: You cannot ${operation} your own user account`,
        'SELF_MANAGEMENT_DENIED'
      );
    }
  }

  /**
   * Validate scope exists
   */
  private async validateScope(scopeType: ScopeType, scopeId: string): Promise<void> {
    switch (scopeType) {
      case ScopeType.TENANT:
        await tenantService.findById(scopeId);
        break;
      case ScopeType.ZONE:
        await zoneService.findById(scopeId);
        break;
      case ScopeType.AREA:
        await areaService.findById(scopeId);
        break;
      case ScopeType.SITE:
        await siteService.findById(Number(scopeId));
        break;
      case ScopeType.ASSET:
        await assetService.findById(scopeId);
        break;
    }
  }

  /**
   * Validate that all entities referenced in zoneLocations exist (parallelized)
   */
  private async validateZoneLocations(
    zoneLocations: Array<{ zoneNodeType: string; zoneNodeId: string }>
  ): Promise<void> {
    if (!zoneLocations || !Array.isArray(zoneLocations) || zoneLocations.length === 0) return;

    await Promise.all(
      zoneLocations.map(async (location) => {
        if (!location || !location.zoneNodeId) return;
        const type = (location.zoneNodeType || '').toUpperCase();
        switch (type) {
          case 'ZONE':
            await zoneService.findById(location.zoneNodeId);
            break;
          case 'SITE':
          case 'LOCATION':
            const siteId = Number(location.zoneNodeId);
            if (!isNaN(siteId) && siteId > 0) {
              await siteService.findById(siteId);
            }
            break;
          case 'TENANT':
          case 'COMPANY':
          case 'CLIENT':
            await tenantService.findById(location.zoneNodeId);
            break;
          case 'AREA':
            await areaService.findById(location.zoneNodeId);
            break;
          case 'ASSET':
            await assetService.findById(location.zoneNodeId);
            break;
        }
      })
    );
  }
}