import { UserRepository } from './user.repository';
import { SiteService } from '../site/site.service';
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
  getRoleById,
  createUserInSochiot,
  getUserFromSochiot,
  updateUserInSochiot,
  deleteUserFromSochiot,
  SochiotRole,
  BMSUser,
} from '../../common/utils/api-client';
import logger from '../../common/utils/logger';

const siteService = new SiteService();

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

      const bmsUsers = await this.repository.findAll(undefined, 0, 1000);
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
   * Create a user in BMS and Sochiot
   */
  async createUser(
    siteId: number,
    data: CreateUserInput,
    token: string,
    createdByUserId?: string | number
  ) {
    const site = await siteService.findById(siteId);

    // Check if user already exists
    const existing = await this.repository.findByEmail(data.email);
    if (existing) {
      throw new ConflictError(
        `User with email ${data.email} already exists`,
        'USER_ALREADY_EXISTS'
      );
    }

    // Validate role
    const role = await getRoleById(data.roleId, token);
    if (!role) {
      throw new BadRequestError(`Invalid role ID: ${data.roleId}`, 'INVALID_ROLE');
    }

    // Determine roleType for Sochiot
    const roleType = data.user_type || role.roleType || 'SYSTEM';

    let sochiotUserId: number;
    try {
      sochiotUserId = await createUserInSochiot(
        {
          name: data.name,
          email: data.email,
          organizationId: site.organizationId,
          user_type: roleType,
          roleId: data.roleId,
          enabled: data.enabled !== undefined ? data.enabled : true,
          zoneLocations: data.zoneLocations || [],
        },
        token,
        roleType
      );

      logger.info('User created in Sochiot', {
        sochiotUserId,
        email: data.email,
        siteId,
      });
    } catch (error: any) {
      logger.error('Failed to create user in Sochiot', {
        error: error.message,
        email: data.email,
        siteId,
      });
      throw new BadRequestError(
        `Failed to create user in Sochiot: ${error.message}`,
        'SOCHIOT_USER_CREATE_FAILED'
      );
    }

    // Create user in BMS
    const bmsUser = await this.repository.create({
      siteId,
      sochiotUserId,
      name: data.name,
      email: data.email,
      roleId: data.roleId,
      roleName: role.name,
      organizationId: site.organizationId,
      organizationType: site.organizationType || undefined,
      userType: roleType,
      featurePermissions: data.featurePermissions,
      enabled: data.enabled,
    });

    logger.info('User created in BMS', {
      userId: bmsUser.id,
      sochiotUserId,
      siteId,
      createdBy: createdByUserId,
    });

    return {
      ...bmsUser,
      sochiotUserId,
    };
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
      roleId?: number;
      enabled?: boolean;
    }
  ) {
    const skip = (page - 1) * pageSize;
    return this.repository.findAll(siteId, skip, pageSize, filters);
  }

  /**
   * Get user by ID
   */
  async getUserById(
    userId: number,
    executor?: BMSUser,
    executorSiteId?: number
  ) {
    const user = await this.repository.findById(userId);
    if (!user) {
      throw new NotFoundError(`User ${userId} not found`, 'USER_NOT_FOUND');
    }

    if (executor) {
      this.checkUserManagementAccess(executor, executorSiteId, user, 'view');
    }

    return user;
  }

  /**
   * Update user
   */
  async updateUser(
    userId: number,
    data: UpdateUserInput,
    token: string,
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

    const sochiotUserId = targetUser.sochiotUserId || targetUser.id;
    if (sochiotUserId && (data.roleId !== undefined || data.enabled !== undefined || data.name || data.email)) {
      try {
        const sochiotUser = await getUserFromSochiot(sochiotUserId, token);
        const roleType = data.user_type || targetUser.userType || 'SYSTEM';

        const updatePayload: any = {
          name: data.name || targetUser.name,
          email: data.email || targetUser.email,
          organizationId: sochiotUser?.organizationId,
          user_type: roleType,
          enabled: data.enabled !== undefined ? data.enabled : targetUser.enabled,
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

    let roleName = targetUser.roleName;
    if (data.roleId && data.roleId !== targetUser.roleId) {
      const role = await getRoleById(data.roleId, token);
      if (role) {
        roleName = role.name;
      }
    }

    const updatedUser = await this.repository.update(userId, {
      name: data.name,
      email: data.email,
      roleId: data.roleId,
      roleName,
      enabled: data.enabled,
      featurePermissions: data.featurePermissions,
    });

    logger.info('User updated in BMS', {
      userId,
      updatedBy: executor?.id,
      changes: Object.keys(data),
    });

    return updatedUser;
  }

  /**
   * Delete user
   */
  async deleteUser(
    userId: number,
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

    const sochiotUserId = targetUser.sochiotUserId || targetUser.id;
    if (sochiotUserId) {
      try {
        const roleType = targetUser.userType || 'SYSTEM';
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

    const deleted = await this.repository.hardDelete(userId);

    logger.info('User deleted from BMS', {
      userId,
      deletedBy: executor?.id,
    });

    return deleted;
  }

  /**
   * Sync user from Sochiot
   */
  async syncUserFromSochiot(userId: number, token: string) {
    const bmsUser = await this.repository.findById(userId);
    if (!bmsUser) {
      throw new NotFoundError(`User ${userId} not found`, 'USER_NOT_FOUND');
    }

    const sochiotUserId = bmsUser.sochiotUserId || bmsUser.id;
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
        roleId: sochiotUser.role?.id,
        roleName: sochiotUser.role?.name,
        enabled: sochiotUser.enabled,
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
    userId: number,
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
      featurePermissions: permissions,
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

    if (executorSiteId !== undefined && targetUser.siteId !== undefined && executorSiteId !== targetUser.siteId) {
      throw new ForbiddenError(
        `Access denied: You can only manage users within your own site`,
        'ACCESS_DENIED'
      );
    }

    // Cannot manage self
    if (Number(executor.id) === targetUser.id || Number(executor.id) === targetUser.sochiotUserId) {
      throw new BadRequestError(
        `Access denied: You cannot ${operation} your own user account`,
        'SELF_MANAGEMENT_DENIED'
      );
    }
  }
}