import { UserRepository } from './user.repository';
import { SiteService } from '../site/site.service';
import { CreateUserInput, UpdateUserInput } from './user.dto';
import {
  NotFoundError,
  ConflictError,
  BadRequestError,
} from '../../common/errors/HttpErrors';
import {
  apiRequest,
  getAllRoles,
  getRoleById,
  createUserInSochiot,
  getUserFromSochiot,
  SochiotRole,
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
  async getAvailableRoles(siteId: number, token: string): Promise<SochiotRole[]> {
    const site = await siteService.findById(siteId);

    try {
      const { list: roles } = await getAllRoles(token);
      // Filter roles by the site's organization
      return roles.filter((role) => role.organizationId === site.organizationId);
    } catch (error) {
      logger.error('Failed to fetch roles from Sochiot', { error, siteId });
      throw new BadRequestError('Failed to fetch available roles', 'ROLE_FETCH_FAILED');
    }
  }

  /**
   * Get all users from Sochiot for the current site
   * Uses the admin's token to fetch users
   */
  async getSochiotUsers(
    siteId: number,
    token: string,
    filters?: {
      search?: string;
      roleId?: number;
      enabled?: boolean;
      page?: number;
      pageSize?: number;
    }
  ): Promise<any> {
    const site = await siteService.findById(siteId);

    try {
      // Fetch users from Sochiot
      const response = await apiRequest('GET', '/api/auth-engine/user/all', null, { token });

      let users = response.list || [];

      // Filter users by organization
      users = users.filter((user: any) =>
        user.organizationId === site.organizationId
      );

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
    let sochiotUser;
    try {
      sochiotUser = await createUserInSochiot(
        {
          name: data.name,
          email: data.email,
          organizationId: site.organizationId,
          user_type: role.roleType || 'SYSTEM',
          roleId: data.roleId,
          enabled: data.enabled,
          zoneLocations: data.zoneLocations || [],
        },
        token
      );

      logger.info('User created in Sochiot', {
        sochiotUserId: sochiotUser.id,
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
      sochiotUserId: sochiotUser.id,
      name: data.name,
      email: data.email,
      roleId: data.roleId,
      roleName: role.name,
      organizationId: site.organizationId,
      organizationType: site.organizationType ?? undefined,
      featurePermissions: data.featurePermissions || {},
      enabled: data.enabled,
    });

    logger.info('User created in BMS', {
      userId: bmsUser.id,
      sochiotUserId: sochiotUser.id,
      siteId,
      createdBy: createdByUserId,
    });

    return {
      ...bmsUser,
      sochiotUser,
    };
  }

  /**
   * Get all BMS users for a site
   */
  async getUsers(
    siteId: number,
    page: number,
    pageSize: number,
    filters?: {
      search?: string;
      roleId?: number;
      enabled?: boolean;
    }
  ) {
    await siteService.findById(siteId);
    const skip = (page - 1) * pageSize;
    return this.repository.findAll(siteId, skip, pageSize, filters);
  }

  /**
   * Get user by ID
   */
  async getUserById(siteId: number, userId: number) {
    await siteService.findById(siteId);
    const user = await this.repository.findById(userId, siteId);
    if (!user) {
      throw new NotFoundError(`User ${userId} not found`, 'USER_NOT_FOUND');
    }
    return user;
  }

  /**
   * Update user
   */
  async updateUser(
    siteId: number,
    userId: number,
    data: UpdateUserInput,
    token: string,
    updatedByUserId?: string
  ) {
    await this.getUserById(siteId, userId);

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

    const updatedUser = await this.repository.update(userId, updatePayload);

    logger.info('User updated in BMS', {
      userId,
      siteId,
      updatedBy: updatedByUserId,
      changes: Object.keys(data),
    });

    return updatedUser;
  }

  /**
   * Delete user (soft delete)
   */
  async deleteUser(siteId: number, userId: number, deletedByUserId?: string) {
    await this.getUserById(siteId, userId);

    const deleted = await this.repository.softDelete(userId, siteId);

    logger.info('User soft deleted', {
      userId,
      siteId,
      deletedBy: deletedByUserId,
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
    siteId: number,
    userId: number,
    permissions: Record<string, boolean>,
    updatedByUserId?: string
  ) {
    await this.getUserById(siteId, userId);

    const updatedUser = await this.repository.update(userId, {
      featurePermissions: permissions,
    });

    logger.info('User feature permissions updated', {
      userId,
      siteId,
      updatedBy: updatedByUserId,
      permissions,
    });

    return updatedUser;
  }
}