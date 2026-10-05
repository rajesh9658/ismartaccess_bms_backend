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
  BMSUser,
  isSuperAdminUser,
} from '../../common/utils/api-client';
import { UserRole, ScopeType, UserStatus } from '../../generated/prisma/client';
import { PasswordService } from '../identity/application/password.service';
import { accountLockout } from '../identity/infrastructure/account-lockout.service';
import { NotificationService } from '../notifications/application/notification.service';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import logger from '../../common/utils/logger';
import { permissionResolver } from '../rbac/permission-resolver';
import { resolveOrCreateRoleForFeatures } from '../rbac/feature-role-converter';
import { expandPermissions } from '../rbac/permissions.registry';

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
   * Create a user in BMS
   */
  async createUser(
    siteId: number | undefined,
    data: CreateUserInput,
    tokenOrExecutor?: string | BMSUser,
    maybeExecutor?: BMSUser | string
  ) {
    const rawExecutor = (typeof tokenOrExecutor === 'object' && tokenOrExecutor !== null)
      ? tokenOrExecutor
      : maybeExecutor;
    const executorUser = typeof rawExecutor === 'object' ? rawExecutor : undefined;
    const createdByUserId = typeof rawExecutor === 'string' ? rawExecutor : executorUser?.id;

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

    let tenantId = data.tenantId || site?.tenantId || undefined;
    if (executorUser && !isSuperAdminUser(executorUser)) {
      if (executorUser.tenantId) {
        tenantId = executorUser.tenantId;
      } else if (executorUser.companyId && tenantId) {
        const targetTenant = await prisma.tenant.findUnique({
          where: { id: tenantId },
          select: { id: true, companyId: true },
        });
        if (!targetTenant || targetTenant.companyId !== executorUser.companyId) {
          throw new ForbiddenError(
            'Access denied: Target tenant does not belong to your company organization',
            'CROSS_COMPANY_TENANT_FORBIDDEN'
          );
        }
      }
    }

    // Privilege escalation prevention & role resolution
    let { resolvedRole, resolvedRoleId } = await this.checkRoleEscalation(
      executorUser,
      data.role,
      (data as any).bmsRoleId || (typeof (data as any).roleId === 'string' ? (data as any).roleId : undefined),
      tenantId
    );

    // Option (b): If features provided and no explicit roleId given, convert to custom role
    if (
      data.features &&
      Object.keys(data.features).length > 0 &&
      !((data as any).bmsRoleId || (typeof (data as any).roleId === 'string'))
    ) {
      const converted = await resolveOrCreateRoleForFeatures(
        data.name,
        resolvedRole,
        tenantId || null,
        data.features
      );
      if (converted.roleId) {
        resolvedRoleId = converted.roleId;
        resolvedRole = converted.role;
      }
    }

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

    // Create user in BMS
    const bmsUser = await this.repository.create({
      tenantId,
      name: data.name,
      email: data.email,
      phone: data.phone ?? undefined,
      employeeId: data.employeeId ?? undefined,
      passwordHash,
      role: resolvedRole,
      roleId: resolvedRoleId,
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
      tenantId?: string;
    },
    executor?: BMSUser
  ) {
    const skip = (page - 1) * pageSize;
    const isSuperAdmin = executor ? isSuperAdminUser(executor) : false;
    const effectiveTenantId = (!isSuperAdmin && executor?.tenantId) ? executor.tenantId : filters?.tenantId;

    // If siteId is provided, filter by scope
    let result;
    if (siteId !== undefined) {
      await siteService.findById(siteId);
      result = await this.repository.findAll(skip, pageSize, {
        ...filters,
        ...(effectiveTenantId && { tenantId: effectiveTenantId }),
        scopeType: ScopeType.SITE,
        scopeId: String(siteId),
      });
    } else {
      result = await this.repository.findAll(skip, pageSize, {
        ...filters,
        ...(effectiveTenantId && { tenantId: effectiveTenantId }),
      });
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
      this.checkUserManagementAccess(executor, executorSiteId, user, 'view');
    }

    return sanitizeUser(user);
  }

  /**
   * Get users by scope
   */
  async getUsersByScope(scopeType: ScopeType, scopeId: string, executor?: BMSUser) {
    await this.validateScope(scopeType, scopeId);
    const isSuperAdmin = executor ? isSuperAdminUser(executor) : false;
    if (!isSuperAdmin && executor?.tenantId) {
      if (scopeType === ScopeType.TENANT && scopeId !== executor.tenantId) {
        throw new ForbiddenError('You can only view users within your own tenant organization', 'FORBIDDEN');
      }
    }
    const users = await this.repository.findByScope(scopeType, scopeId);
    return users.map(sanitizeUser);
  }

  /**
   * Update user
   */
  async updateUser(
    userId: string,
    data: UpdateUserInput,
    tokenOrExecutor?: string | BMSUser,
    executorOrSiteId?: BMSUser | number,
    maybeSiteId?: number
  ) {
    const executor = typeof tokenOrExecutor === 'object' && tokenOrExecutor !== null
      ? tokenOrExecutor
      : (typeof executorOrSiteId === 'object' && executorOrSiteId !== null ? executorOrSiteId : undefined);
    const executorSiteId = typeof executorOrSiteId === 'number'
      ? executorOrSiteId
      : maybeSiteId;
    const targetUser = await this.repository.findById(userId);
    if (!targetUser) {
      throw new NotFoundError(`User ${userId} not found`, 'USER_NOT_FOUND');
    }

    // Self-edit escalation prevention: non-SuperAdmin cannot alter their own role, roleId, features, or status
    if (executor && String(executor.id) === String(userId) && !isSuperAdminUser(executor)) {
      if (data.role || data.roleId || (data as any).bmsRoleId || data.features) {
        throw new ForbiddenError(
          'Access denied: You cannot modify your own role or permissions',
          'SELF_ESCALATION_FORBIDDEN'
        );
      }
      if (data.status && data.status !== targetUser.status) {
        throw new ForbiddenError(
          'Access denied: You cannot modify your own account status',
          'SELF_ESCALATION_FORBIDDEN'
        );
      }
    }

    // Check access permissions
    if (executor) {
      this.checkUserManagementAccess(executor, executorSiteId, targetUser, 'update');
    }

    // Company-level executor boundary check
    if (executor && !isSuperAdminUser(executor) && executor.companyId && !executor.tenantId) {
      const checkTenantId = data.tenantId || targetUser.tenantId;
      if (checkTenantId) {
        const targetTenant = await prisma.tenant.findUnique({
          where: { id: checkTenantId },
          select: { id: true, companyId: true },
        });
        if (!targetTenant || targetTenant.companyId !== executor.companyId) {
          throw new ForbiddenError(
            'Access denied: Target tenant does not belong to your company organization',
            'CROSS_COMPANY_TENANT_FORBIDDEN'
          );
        }
      }
    }

    const effectiveTenantId = data.tenantId || targetUser.tenantId || null;
    if (data.tenantId && executor && !isSuperAdminUser(executor) && data.tenantId !== executor.tenantId) {
      throw new ForbiddenError(
        'Access denied: Only Super Administrators can reassign user tenant organization',
        'CROSS_TENANT_REASSIGNMENT_FORBIDDEN'
      );
    }

    // Privilege escalation prevention & role resolution
    let resolvedRole = data.role;
    let resolvedRoleId = (data as any).bmsRoleId || (typeof (data as any).roleId === 'string' ? (data as any).roleId : undefined);

    if (data.role || resolvedRoleId) {
      const checked = await this.checkRoleEscalation(
        executor,
        data.role,
        resolvedRoleId,
        effectiveTenantId
      );
      resolvedRole = checked.resolvedRole;
      resolvedRoleId = checked.resolvedRoleId;
    }

    // Option (b): If features provided and no explicit roleId given, convert to custom role
    if (
      data.features !== undefined &&
      Object.keys(data.features).length > 0 &&
      !((data as any).bmsRoleId || (typeof (data as any).roleId === 'string'))
    ) {
      const baseRole = resolvedRole || targetUser.role;
      const effectiveTenantId = data.tenantId || targetUser.tenantId || null;
      const converted = await resolveOrCreateRoleForFeatures(
        data.name || targetUser.name,
        baseRole,
        effectiveTenantId,
        data.features
      );
      if (converted.roleId) {
        resolvedRoleId = converted.roleId;
        resolvedRole = converted.role;
      }
    }

    // Last-admin guard on deactivation or role change away from admin
    if (data.status && data.status !== UserStatus.ACTIVE) {
      await this.ensureNotLastAdmin(userId, targetUser.tenantId);
    }
    if (resolvedRoleId && resolvedRoleId !== targetUser.roleId) {
      const newRole = await prisma.role.findUnique({
        where: { id: resolvedRoleId },
        include: { rolePermissions: { include: { permission: true } } },
      });
      const hasAdminPerm = newRole?.rolePermissions.some((rp) => rp.permission.code === 'role:manage');
      if (newRole && !hasAdminPerm && newRole.name !== 'ADMIN' && newRole.name !== 'SUPER_ADMIN') {
        await this.ensureNotLastAdmin(userId, targetUser.tenantId);
      }
    } else if (data.role && data.role !== targetUser.role && data.role !== UserRole.ADMIN && data.role !== UserRole.SUPER_ADMIN) {
      await this.ensureNotLastAdmin(userId, targetUser.tenantId);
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
      role: resolvedRole,
      ...(resolvedRoleId !== undefined && { roleId: resolvedRoleId }),
      scopeType: data.scopeType,
      scopeId: data.scopeId,
      scopedRoles: data.scopedRoles,
      access: data.access,
      features: data.features,
      preferredView: data.preferredView,
      status: data.status,
    });

    // Invalidate user RBAC cache upon profile/role changes
    await permissionResolver.invalidateUser(userId);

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
    tokenOrExecutor?: string | BMSUser,
    executorOrSiteId?: BMSUser | number,
    maybeSiteId?: number
  ) {
    const executor = typeof tokenOrExecutor === 'object' && tokenOrExecutor !== null
      ? tokenOrExecutor
      : (typeof executorOrSiteId === 'object' && executorOrSiteId !== null ? executorOrSiteId : undefined);
    const executorSiteId = typeof executorOrSiteId === 'number'
      ? executorOrSiteId
      : maybeSiteId;
    const targetUser = await this.repository.findById(userId);
    if (!targetUser) {
      throw new NotFoundError(`User ${userId} not found`, 'USER_NOT_FOUND');
    }

    if (executor) {
      this.checkUserManagementAccess(executor, executorSiteId, targetUser, 'delete');
    }

    // Last-admin guard
    await this.ensureNotLastAdmin(userId, targetUser.tenantId);

    const updatedEmail = `${targetUser.email}_deleted_${Date.now()}`;
    const deleted = await this.repository.softDelete(userId, updatedEmail);

    // Invalidate user RBAC cache upon deletion
    await permissionResolver.invalidateUser(userId);

    logger.info('User soft deleted from BMS', {
      userId,
      deletedBy: executor?.id,
    });

    return deleted;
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
    const isSuperAdmin = isSuperAdminUser(executor);
    if (isSuperAdmin) return;

    // 1. Cannot manage self
    if (String(executor.id) === String(targetUser.id) || (targetUser.sochiotUserId && Number(executor.id) === targetUser.sochiotUserId)) {
      throw new BadRequestError(
        `Access denied: You cannot ${operation} your own user account`,
        'SELF_MANAGEMENT_DENIED'
      );
    }

    // 2. Strict Tenant Parity: Non-superadmins can only access/manage users within their own tenant organization
    if (executor.tenantId && targetUser.tenantId && executor.tenantId !== targetUser.tenantId) {
      throw new ForbiddenError(
        `Access denied: You cannot ${operation} users belonging to another tenant organization`,
        'CROSS_TENANT_ACCESS_DENIED'
      );
    }

    // 3. Site-level check when caller is scoped to a specific site
    if (executorSiteId !== undefined && targetUser.scopeType === 'SITE' && targetUser.scopeId) {
      const targetSiteId = Number(targetUser.scopeId);
      if (!isNaN(targetSiteId) && executorSiteId !== targetSiteId) {
        throw new ForbiddenError(
          `Access denied: You can only manage users within your own site`,
          'SITE_ACCESS_DENIED'
        );
      }
    }

    // 4. Cannot manage admin/superadmin unless executor is SuperAdmin
    const roleStr = String(targetUser.role || '').toUpperCase();
    if (roleStr === 'ADMIN' || roleStr === 'SUPER_ADMIN') {
      throw new ForbiddenError(
        `Access denied: You cannot ${operation} an administrator`,
        'ADMIN_MANAGEMENT_DENIED'
      );
    }
  }

  /**
   * Helper to check role escalation and resolve role/roleId in lockstep
   */
  private async checkRoleEscalation(
    executor?: BMSUser,
    targetRole?: UserRole | string,
    targetRoleId?: string,
    targetTenantId?: string | null
  ): Promise<{ resolvedRole: UserRole; resolvedRoleId?: string }> {
    let resolvedRole = (targetRole as UserRole) || UserRole.VIEWER;
    let resolvedRoleId = targetRoleId;

    if (targetRoleId) {
      const roleRecord = await prisma.role.findFirst({
        where: { id: targetRoleId, isDeleted: false },
        include: {
          rolePermissions: {
            include: { permission: true },
          },
        },
      });

      if (!roleRecord) {
        throw new NotFoundError(`Role ${targetRoleId} not found`, 'ROLE_NOT_FOUND');
      }

      const roleCodes = roleRecord.rolePermissions.map((rp: any) => rp.permission.code);
      const isPrivileged =
        (roleRecord.isPredefined
          ? (roleRecord.name === 'SUPER_ADMIN' || roleRecord.name === 'ADMIN')
          : (roleRecord.name.toUpperCase() === 'ADMIN' || roleRecord.name.toUpperCase() === 'SUPER_ADMIN')) ||
        roleCodes.includes('role:manage') ||
        roleCodes.includes('*');

      if (isPrivileged && executor && !isSuperAdminUser(executor)) {
        throw new ForbiddenError(
          'Access denied: Only Super Administrators can assign Administrator or Role-Management roles',
          'ROLE_ESCALATION_FORBIDDEN'
        );
      }

      // Tenant Scope Check: Custom role must match target user's tenant organization
      // If the role is tenant-scoped, target tenant must exist and equal it (null/undefined target tenant rejects)
      if (roleRecord.tenantId) {
        if (!targetTenantId || roleRecord.tenantId !== targetTenantId) {
          throw new ForbiddenError(
            'Access denied: Cannot assign a tenant-scoped role to a user without matching tenant organization',
            'CROSS_TENANT_ROLE_FORBIDDEN'
          );
        }
      }
      // Note: The executor-tenant check applies only to tenant-scoped callers (not company-level users with null tenantId)
      if (roleRecord.tenantId && executor?.tenantId && roleRecord.tenantId !== executor.tenantId) {
        throw new ForbiddenError(
          'Access denied: Cannot assign a role belonging to another tenant organization',
          'CROSS_TENANT_ROLE_FORBIDDEN'
        );
      }

      // Company-level executor boundary check
      if (executor && !isSuperAdminUser(executor) && executor.companyId && !executor.tenantId && targetTenantId) {
        const targetTenant = await prisma.tenant.findUnique({
          where: { id: targetTenantId },
          select: { id: true, companyId: true },
        });
        if (!targetTenant || targetTenant.companyId !== executor.companyId) {
          throw new ForbiddenError(
            'Access denied: Target tenant does not belong to your company organization',
            'CROSS_COMPANY_TENANT_FORBIDDEN'
          );
        }
      }

      // Subset Check: Non-superadmin assigner must possess every permission in the target role (expanded)
      if (executor && !isSuperAdminUser(executor)) {
        const executorPermissions =
          executor.permissions && (executor.permissions as string[]).length > 0
            ? (executor.permissions as string[])
            : await permissionResolver.resolve(executor.id);
        const expandedTargetCodes = expandPermissions(roleCodes);
        const hasAllPermissions = expandedTargetCodes.every(
          (code: string) => executorPermissions.includes(code) || executorPermissions.includes('*')
        );
        if (!hasAllPermissions) {
          throw new ForbiddenError(
            'Access denied: You cannot assign a role with permissions exceeding your own',
            'ROLE_ESCALATION_FORBIDDEN'
          );
        }
      }

      if (roleRecord.isPredefined && Object.values(UserRole).includes(roleRecord.name as UserRole)) {
        resolvedRole = roleRecord.name as UserRole;
      } else {
        resolvedRole = UserRole.VIEWER;
      }
      resolvedRoleId = roleRecord.id;
    } else if (targetRole) {
      if ((targetRole === 'SUPER_ADMIN' || targetRole === 'ADMIN') && executor && !isSuperAdminUser(executor)) {
        throw new ForbiddenError(
          'Access denied: Only Super Administrators can assign Administrator accounts',
          'ROLE_ESCALATION_FORBIDDEN'
        );
      }
      resolvedRole = targetRole as UserRole;
      const predefined = await prisma.role.findFirst({
        where: { name: targetRole, tenantId: null, isDeleted: false },
        include: {
          rolePermissions: {
            include: { permission: true },
          },
        },
      });
      if (predefined) {
        resolvedRoleId = predefined.id;
        // Subset Check for enum roles: Non-superadmin assigner must possess every permission in the enum role
        if (executor && !isSuperAdminUser(executor)) {
          const executorPermissions =
            executor.permissions && (executor.permissions as string[]).length > 0
              ? (executor.permissions as string[])
              : await permissionResolver.resolve(executor.id);
          const enumRoleCodes = predefined.rolePermissions.map((rp: any) => rp.permission.code);
          const expandedEnumCodes = expandPermissions(enumRoleCodes);
          const hasAllPermissions = expandedEnumCodes.every(
            (code: string) => executorPermissions.includes(code) || executorPermissions.includes('*')
          );
          if (!hasAllPermissions) {
            throw new ForbiddenError(
              'Access denied: You cannot assign a role with permissions exceeding your own',
              'ROLE_ESCALATION_FORBIDDEN'
            );
          }
        }
      }
    }

    return { resolvedRole, resolvedRoleId };
  }

  /**
   * Guard: prevent removing, deactivating, or demoting the last administrator in a tenant
   */
  private async ensureNotLastAdmin(userId: string, tenantId: string | null | undefined): Promise<void> {
    if (!tenantId) return;

    const targetUser = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        assignedRole: {
          include: {
            rolePermissions: {
              include: { permission: true },
            },
          },
        },
      },
    });

    if (!targetUser || targetUser.status !== UserStatus.ACTIVE || targetUser.deletedAt !== null) {
      return;
    }

    const hasAdmin =
      targetUser.role === 'ADMIN' ||
      targetUser.role === 'SUPER_ADMIN' ||
      targetUser.assignedRole?.rolePermissions.some((rp) => rp.permission.code === 'role:manage');

    if (!hasAdmin) return;

    const otherAdminCount = await prisma.user.count({
      where: {
        tenantId,
        id: { not: userId },
        status: UserStatus.ACTIVE,
        deletedAt: null,
        OR: [
          { role: 'ADMIN' },
          { role: 'SUPER_ADMIN' },
          {
            assignedRole: {
              rolePermissions: {
                some: {
                  permission: { code: 'role:manage' },
                },
              },
            },
          },
        ],
      },
    });

    if (otherAdminCount === 0) {
      throw new BadRequestError(
        'Cannot deactivate, delete, or demote the last active administrator in tenant',
        'LAST_ADMIN_CANNOT_BE_REMOVED'
      );
    }
  }

  /**
   * Validate scope exists
   */
  private async validateScope(scopeType: ScopeType, scopeId: string): Promise<void> {
    // TODO(Part B): scopeType/scopeId on user create/update are not yet validated against caller's tenant hierarchy.
    // In Part A, we only verify entity existence. In Part B, verify node belongs to caller's tenant.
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

  /**
   * Bulk import users
   */
  async bulkImportUsers(
    siteId: number | undefined,
    userList: CreateUserInput[],
    caller?: BMSUser
  ): Promise<{
    total: number;
    created: number;
    failed: number;
    errors: Array<{ email: string; error: string }>;
    users: any[];
  }> {
    const successUsers: any[] = [];
    const errors: Array<{ email: string; error: string }> = [];

    for (const userData of userList) {
      try {
        const user = await this.createUser(siteId, userData, caller);
        successUsers.push(user);
      } catch (err: any) {
        errors.push({
          email: userData.email,
          error: err.message || 'Failed to create user',
        });
      }
    }

    return {
      total: userList.length,
      created: successUsers.length,
      failed: errors.length,
      errors,
      users: successUsers,
    };
  }

  /**
   * Format users as CSV string
   */
  generateUsersCsv(users: any[]): string {
    const headers = ['ID', 'Name', 'Email', 'Role', 'Role ID', 'Status', 'Tenant ID', 'Created At'];
    const rows = users.map((u: any) => [
      `"${u.id || ''}"`,
      `"${(u.name || '').replace(/"/g, '""')}"`,
      `"${(u.email || '').replace(/"/g, '""')}"`,
      `"${u.role || ''}"`,
      `"${u.roleId || ''}"`,
      `"${u.status || ''}"`,
      `"${u.tenantId || ''}"`,
      `"${u.createdAt ? new Date(u.createdAt).toISOString() : ''}"`,
    ]);

    return [headers.join(','), ...rows.map((r: any) => r.join(','))].join('\n');
  }
}

export const userService = new UserService();