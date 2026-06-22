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
  extractZoneLocations,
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
   * Get available roles from Sochiot for a site's organization
   */
  async getAvailableRoles(token: string): Promise<SochiotRole[]> {
    // const site = await siteService.findById(siteId);

    try {
      const { list: roles } = await getAllRoles(token);
      return roles
    } catch (error) {
      logger.error('Failed to fetch roles from Sochiot', { error });
      throw new BadRequestError('Failed to fetch available roles', 'ROLE_FETCH_FAILED');
    }
  }

  /**
   * Get all users from Sochiot for the current site
   * Uses the admin's token to fetch users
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
      // Fetch users from Sochiot
      const response = await apiRequest('GET', '/api/auth-engine/user/all', null, { token });

      let users = response.list || [];

      // Filter users by organization if siteId is provided
      if (siteId !== undefined) {
        const site = await siteService.findById(siteId);
        users = users.filter((user: any) =>
          user.organizationId === site.organizationId
        );
      }

      // Apply filters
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

      // Check which users exist in BMS
      const bmsUsers = await this.repository.findAll(siteId, 0, 1000, {});
      const bmsUserIds = new Set(bmsUsers.data.map(u => u.sochiotUserId));

      // Add BMS sync status to each user
      const usersWithStatus = users.map((user: any) => ({
        ...user,
        syncedToBMS: bmsUserIds.has(user.id),
      }));

      // Pagination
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
    createdByUserId?: string
  ) {
    console.log(siteId)
    const site = await siteService.findById(siteId);

    // Check if user already exists in BMS
    const existing = await this.repository.findByEmail(data.email, siteId);
    if (existing) {
      throw new ConflictError(
        `User with email ${data.email} already exists in this site`,
        'USER_ALREADY_EXISTS'
      );
    }

    // Validate role belongs to this organization
    const role = await getRoleById(data.roleId, token);
    if (!role) {
      throw new BadRequestError(`Invalid role ID: ${data.roleId}`, 'INVALID_ROLE');
    }

    // Create user in Sochiot auth engine
    // Determine roleType for Sochiot API endpoint: /api/auth-engine/user/{roleType}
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
          enabled: data.enabled,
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

    // Create user in BMS database
    const bmsUser = await this.repository.create({
      siteId,
      sochiotUserId,
      name: data.name,
      email: data.email,
      roleId: data.roleId,
      roleName: role.name,
      organizationId: site.organizationId,
      organizationType: site.organizationType ?? undefined,
      featurePermissions: data.featurePermissions || {},
      enabled: data.enabled,
      userType: roleType,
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
   * Get all BMS users for a site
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
    if (siteId !== undefined) {
      await siteService.findById(siteId);
    }
    const skip = (page - 1) * pageSize;
    return this.repository.findAll(siteId, skip, pageSize, filters);
  }

  /**
   * Get user by ID (globally with site boundary checks)
   */
  async getUserById(userId: number, executor: BMSUser, executorSiteId?: number) {
    const user = await this.repository.findById(userId);
    if (!user) {
      throw new NotFoundError(`User ${userId} not found`, 'USER_NOT_FOUND');
    }

    const isExecutorSuperAdmin = executor.permissions.includes('PERM_SUPER_ADMIN') || executor.isRootUser;
    
    // Non-superadmins can only view users within their own site
    if (!isExecutorSuperAdmin && executorSiteId !== user.siteId) {
      throw new ForbiddenError(
        `Access denied: You can only view users within your own site`,
        'ACCESS_DENIED'
      );
    }

    return user;
  }

  /**
   * Helper to validate user management operations (deletes, updates, permission changes)
   */
  private checkUserManagementAccess(
    executor: BMSUser,
    executorSiteId: number | undefined,
    targetUser: { siteId: number; roleName: string; id: number },
    operation: string
  ): void {
    const isExecutorSuperAdmin = executor.permissions.includes('PERM_SUPER_ADMIN') || executor.isRootUser;

    // 1. Superadmin can manage anyone in any site
    if (isExecutorSuperAdmin) {
      return;
    }

    // 2. Non-superadmins (site admins) must belong to the same site
    if (executorSiteId !== targetUser.siteId) {
      throw new ForbiddenError(
        `Access denied: You can only manage users within your own site`,
        'ACCESS_DENIED'
      );
    }

    // 3. Site admins cannot delete or modify other admins or superadmins
    const isTargetAdminOrSuper = /admin/i.test(targetUser.roleName || '');
    if (isTargetAdminOrSuper) {
      throw new ForbiddenError(
        `Access denied: You cannot ${operation} an admin or superadmin`,
        'ACCESS_DENIED'
      );
    }

    // 4. Cannot modify or delete self
    if (Number(executor.id) === targetUser.id) {
      throw new BadRequestError(
        `Access denied: You cannot ${operation} your own user account`,
        'SELF_MANAGEMENT_DENIED'
      );
    }
  }

  /**
   * Update user
   */
  async updateUser(
    userId: number,
    data: UpdateUserInput,
    token: string,
    executor: BMSUser,
    executorSiteId?: number
  ) {
    const targetUser = await this.repository.findById(userId);
    if (!targetUser) {
      throw new NotFoundError(`User ${userId} not found`, 'USER_NOT_FOUND');
    }

    this.checkUserManagementAccess(executor, executorSiteId, targetUser, 'update');

    const updatePayload: {
      name?: string;
      email?: string;
      roleId?: number;
      roleName?: string;
      enabled?: boolean;
      featurePermissions?: any;
    } = {
      name: data.name,
      email: data.email,
      roleId: data.roleId,
      enabled: data.enabled,
      featurePermissions: data.featurePermissions,
    };

    // If updating role, validate it
    if (data.roleId) {
      const role = await getRoleById(data.roleId, token);
      if (!role) {
        throw new BadRequestError(`Invalid role ID: ${data.roleId}`, 'INVALID_ROLE');
      }
      updatePayload.roleName = role.name;
    }

    // Determine roleType: use from request body, fall back to stored userType, then default to SYSTEM
    const roleType = data.user_type || targetUser.userType || 'SYSTEM';

    // Fetch user from Sochiot to get version, organizationId, user_type, and current zoneLocations
    const sochiotUser = await getUserFromSochiot(targetUser.sochiotUserId, token, roleType);
    if (!sochiotUser) {
      throw new NotFoundError(
        `User with Sochiot ID ${targetUser.sochiotUserId} not found in Sochiot`,
        'SOCHIOT_USER_NOT_FOUND'
      );
    }

    const updatedName = data.name !== undefined ? data.name : sochiotUser.name;
    const updatedEmail = data.email !== undefined ? data.email : sochiotUser.email;
    const updatedRoleId = data.roleId !== undefined ? data.roleId : sochiotUser.role?.id;
    const updatedEnabled = data.enabled !== undefined ? data.enabled : sochiotUser.enabled;
    const updatedZoneLocations = data.zoneLocations !== undefined ? data.zoneLocations : extractZoneLocations(sochiotUser);

    // Update user in Sochiot auth engine
    try {
      await updateUserInSochiot(
        targetUser.sochiotUserId,
        {
          name: updatedName,
          email: updatedEmail,
          organizationId: sochiotUser.organizationId,
          user_type: roleType,
          roleId: updatedRoleId,
          enabled: updatedEnabled,
          version: sochiotUser.version,
          zoneLocations: updatedZoneLocations,
        },
        token,
        roleType
      );
      logger.info('User updated in Sochiot', {
        sochiotUserId: targetUser.sochiotUserId,
        userId,
      });
    } catch (error: any) {
      logger.error('Failed to update user in Sochiot', {
        error: error.message,
        userId,
        sochiotUserId: targetUser.sochiotUserId,
      });
      throw new BadRequestError(
        `Failed to update user in Sochiot: ${error.message}`,
        'SOCHIOT_USER_UPDATE_FAILED'
      );
    }

    const updatedUser = await this.repository.update(userId, updatePayload);

    logger.info('User updated in BMS', {
      userId,
      siteId: targetUser.siteId,
      updatedBy: executor.id,
      changes: Object.keys(data),
    });

    return updatedUser;
  }

  /**
   * Delete user (hard delete from database)
   */
  async deleteUser(userId: number, token: string, executor: BMSUser, executorSiteId?: number) {
    const targetUser = await this.repository.findById(userId);
    if (!targetUser) {
      throw new NotFoundError(`User ${userId} not found`, 'USER_NOT_FOUND');
    }

    this.checkUserManagementAccess(executor, executorSiteId, targetUser, 'delete');

    // First delete user from Sochiot
    try {
      // Use stored userType to determine which Sochiot endpoint to call
      const roleType = targetUser.userType || 'SYSTEM';
      await deleteUserFromSochiot(targetUser.sochiotUserId, token, roleType);
      logger.info('User deleted from Sochiot', {
        sochiotUserId: targetUser.sochiotUserId,
        userId,
      });
    } catch (error: any) {
      logger.error('Failed to delete user from Sochiot', {
        error: error.message,
        userId,
        sochiotUserId: targetUser.sochiotUserId,
      });
      throw new BadRequestError(
        `Failed to delete user from Sochiot: ${error.message}`,
        'SOCHIOT_USER_DELETE_FAILED'
      );
    }

    const deleted = await this.repository.hardDelete(userId, targetUser.siteId);

    logger.info('User hard deleted from database', {
      userId,
      siteId: targetUser.siteId,
      deletedBy: executor.id,
    });

    return deleted;
  }

  /**
   * Sync user from Sochiot (update BMS user with latest Sochiot data)
   */
  async syncUserFromSochiot(userId: number, token: string) {
    const bmsUser = await this.repository.findById(userId);
    if (!bmsUser) {
      throw new NotFoundError(`User ${userId} not found`, 'USER_NOT_FOUND');
    }

    try {
      const sochiotUser = await getUserFromSochiot(bmsUser.sochiotUserId, token);
      if (!sochiotUser) {
        throw new Error('User not found in Sochiot');
      }

      const updatedUser = await this.repository.update(userId, {
        name: sochiotUser.name,
        email: sochiotUser.email,
        enabled: sochiotUser.enabled,
        roleId: sochiotUser.role?.id,
        roleName: sochiotUser.role?.name,
      });

      logger.info('User synced from Sochiot', { userId, sochiotUserId: bmsUser.sochiotUserId });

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
    executor: BMSUser,
    executorSiteId?: number
  ) {
    const targetUser = await this.repository.findById(userId);
    if (!targetUser) {
      throw new NotFoundError(`User ${userId} not found`, 'USER_NOT_FOUND');
    }

    this.checkUserManagementAccess(executor, executorSiteId, targetUser, 'change permissions on');

    const updatedUser = await this.repository.update(userId, {
      featurePermissions: permissions,
    });

    logger.info('User feature permissions updated', {
      userId,
      siteId: targetUser.siteId,
      updatedBy: executor.id,
      permissions,
    });

    return updatedUser;
  }
}