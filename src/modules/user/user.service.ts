import { UserRepository } from './user.repository';
import { SiteService } from '../site/site.service';
import { TenantService } from '../tenant/tenant.service';
import { ZoneService } from '../zone/zone.service';
import { TenantAreaService } from '../tenant-area/tenant-area.service';
import { AssetService } from '../asset/asset.service';
import { CompanyService } from '../company/company.service';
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
import { env } from '../../config/env';
import logger from '../../common/utils/logger';
import { permissionResolver } from '../rbac/permission-resolver';
import { resolveOrCreateRoleForFeatures } from '../rbac/feature-role-converter';
import { roleAssignmentGuard } from '../rbac/role-assignment.guard';
import { roleRepository } from '../rbac/role.repository';
import { tenantRepository } from '../tenant/tenant.repository';
import { userLocationMappingService } from '../location/user-location-mapping.service';
import { locationService } from '../location/location.service';
import { accessScopeResolver } from '../rbac/access-scope-resolver';

const passwordService = new PasswordService();
const notificationService = new NotificationService();

const siteService = new SiteService();
const tenantService = new TenantService();
const zoneService = new ZoneService();
const areaService = new TenantAreaService();
const assetService = new AssetService();
const companyService = new CompanyService();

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

    if ((data as any).zoneLocations !== undefined) {
      throw new BadRequestError(
        'zoneLocations is deprecated and rejected. Use locationMappings instead.',
        'ZONE_LOCATIONS_REJECTED'
      );
    }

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
    let companyId = (data as any).companyId as string | undefined;
    if (executorUser && !isSuperAdminUser(executorUser)) {
      if (executorUser.tenantId) {
        tenantId = executorUser.tenantId;
        companyId = undefined; // tenant-scoped executor cannot set companyId directly
      } else if (executorUser.companyId && tenantId) {
        const targetTenant = await tenantRepository.findById(tenantId);
        if (!targetTenant || targetTenant.companyId !== executorUser.companyId) {
          throw new ForbiddenError(
            'Access denied: Target tenant does not belong to your company organization',
            'CROSS_COMPANY_TENANT_FORBIDDEN'
          );
        }
      } else if (executorUser.companyId && companyId && companyId !== executorUser.companyId) {
        throw new ForbiddenError(
          'Access denied: Cannot create user for a different company',
          'CROSS_COMPANY_FORBIDDEN'
        );
      }
    }

    // Privilege escalation prevention & role resolution
    let { resolvedRole, resolvedRoleId } = await roleAssignmentGuard.validateAndResolveRoleAssignment(
      executorUser,
      data.role,
      (data as any).bmsRoleId || (typeof (data as any).roleId === 'string' ? (data as any).roleId : undefined),
      tenantId,
      companyId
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
        data.features,
        data.email
      );
      if (converted.roleId) {
        resolvedRoleId = converted.roleId;
        resolvedRole = converted.role;
      }
    }

    // Parallelize validations and password hashing concurrently
    const [, passwordHash] = await Promise.all([
      data.tenantId ? tenantService.findById(data.tenantId) : Promise.resolve(null),
      data.password ? passwordService.hash(data.password) : Promise.resolve(undefined),
    ]);

    // Determine scope — tenant takes priority over company
    let scopeType = data.scopeType;
    let scopeId = data.scopeId;

    if (!scopeType && tenantId) {
      scopeType = ScopeType.TENANT;
      scopeId = tenantId;
    } else if (!scopeType && companyId) {
      scopeType = ScopeType.COMPANY;
      scopeId = companyId;
    }

    if (scopeType && scopeId) {
      await this.validateScope(scopeType, scopeId, executorUser);
    }

    const executorObj: BMSUser = executorUser || ({
      id: createdByUserId || 'system',
      role: UserRole.SUPER_ADMIN,
      roles: [UserRole.SUPER_ADMIN],
    } as any);

    const locationMappings: any[] | undefined = (data as any).locationMappings;

    // Validate location mappings BEFORE any database write
    if (locationMappings && locationMappings.length > 0) {
      if (!tenantId && !companyId) {
        throw new BadRequestError(
          'User does not belong to any organization (no tenantId or companyId)',
          'TENANT_REQUIRED'
        );
      }
      await userLocationMappingService.validateLocationMappings(
        locationMappings,
        tenantId || null,
        companyId || null,
        executorObj
      );
    }

    // Create user and initial location mappings in BMS within an atomic transaction
    const bmsUser = await this.repository.createWithLocationMappings(
      {
        companyId,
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
        zoneLocations: [],
        preferredView: data.preferredView,
        status: data.status,
        createdBy: createdByUserId,
      },
      locationMappings,
      createdByUserId
    );

    if (locationMappings && locationMappings.length > 0) {
      await accessScopeResolver.invalidateUser(bmsUser.id);
      logger.info('RBAC_LOCATION_MUTATION', {
        action: 'LOCATION_MAPPINGS_UPDATED',
        actorId: executorObj.id,
        tenantId,
        companyId,
        targetId: bmsUser.id,
        addedMappings: locationMappings,
        removedMappings: [],
        locationRestricted: true,
      });
    }

    logger.info('User created in BMS', {
      userId: bmsUser.id,
      siteId,
      createdBy: createdByUserId,
    });

    // Generate password reset token in DB and send welcome email in background (non-blocking)
    const resetToken = passwordService.generateToken(32);
    const resetCode = passwordService.generateToken(6).toUpperCase();
    const expiresAt = new Date(Date.now() + 24 * 3600 * 1000); // 24 hours

    this.repository.createPasswordReset(
      bmsUser.id,
      resetToken,
      resetCode,
      expiresAt
    ).then(() => {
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

    const createdWithMappings = await this.repository.findById(bmsUser.id);
    return sanitizeUser(createdWithMappings || bmsUser);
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
      role?: string;
      roleId?: string;
      status?: UserStatus;
      scopeType?: ScopeType;
      scopeId?: string;
      tenantId?: string;
      companyId?: string;
    },
    executor?: BMSUser
  ) {
    const skip = (page - 1) * pageSize;
    const isSuperAdmin = executor ? isSuperAdminUser(executor) : false;
    const effectiveTenantId = (!isSuperAdmin && executor?.tenantId) ? executor.tenantId : filters?.tenantId;
    const effectiveCompanyId = (!isSuperAdmin && !executor?.tenantId && executor?.companyId) ? executor.companyId : filters?.companyId;

    // If siteId is provided, filter by scope
    let result;
    if (siteId !== undefined) {
      await siteService.findById(siteId);
      result = await this.repository.findAll(skip, pageSize, {
        ...filters,
        ...(effectiveTenantId && { tenantId: effectiveTenantId }),
        ...(effectiveCompanyId && { companyId: effectiveCompanyId }),
        scopeType: ScopeType.SITE,
        scopeId: String(siteId),
      });
    } else {
      result = await this.repository.findAll(skip, pageSize, {
        ...filters,
        ...(effectiveTenantId && { tenantId: effectiveTenantId }),
        ...(effectiveCompanyId && { companyId: effectiveCompanyId }),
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
    await this.validateScope(scopeType, scopeId, executor);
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
    if ((data as any).zoneLocations !== undefined) {
      throw new BadRequestError(
        'zoneLocations is deprecated and rejected. Use locationMappings instead.',
        'ZONE_LOCATIONS_REJECTED'
      );
    }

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
        const targetTenant = await tenantRepository.findById(checkTenantId);
        if (!targetTenant || targetTenant.companyId !== executor.companyId) {
          throw new ForbiddenError(
            'Access denied: Target tenant does not belong to your company organization',
            'CROSS_COMPANY_TENANT_FORBIDDEN'
          );
        }
      }
    }

    const effectiveTenantId = data.tenantId || targetUser.tenantId || null;
    const effectiveCompanyId = (data as any).companyId || targetUser.companyId || null;
    if (data.tenantId && executor && !isSuperAdminUser(executor) && data.tenantId !== executor.tenantId) {
      throw new ForbiddenError(
        'Access denied: Only Super Administrators can reassign user tenant organization',
        'CROSS_TENANT_REASSIGNMENT_FORBIDDEN'
      );
    }

    // Privilege escalation prevention & role resolution
    let resolvedRole: UserRole | undefined = (data.role && Object.values(UserRole).includes(data.role as UserRole))
      ? (data.role as UserRole)
      : undefined;
    let resolvedRoleId = (data as any).bmsRoleId || (typeof (data as any).roleId === 'string' ? (data as any).roleId : undefined);

    if (data.role || resolvedRoleId) {
      const checked = await roleAssignmentGuard.validateAndResolveRoleAssignment(
        executor,
        data.role,
        resolvedRoleId,
        effectiveTenantId,
        effectiveCompanyId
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
        data.features,
        targetUser.email || userId
      );
      if (converted.roleId) {
        resolvedRoleId = converted.roleId;
        resolvedRole = converted.role;
      }
    }

    // Last-admin guard on deactivation or role change away from admin (bypassed for SUPER_ADMIN)
    let checkLastAdminTenantId: string | null = null;
    const isSuperAdmin = executor ? isSuperAdminUser(executor) : false;
    if (!isSuperAdmin) {
      if (data.status && data.status !== UserStatus.ACTIVE) {
        await this.ensureNotLastAdmin(userId, targetUser.tenantId);
        checkLastAdminTenantId = targetUser.tenantId || null;
      }
      if (resolvedRoleId && resolvedRoleId !== targetUser.roleId) {
        const newRole = await roleRepository.findById(resolvedRoleId);
        const hasAdminPerm = newRole?.rolePermissions.some((rp: any) => rp.permission.code === 'role:manage');
        if (newRole && !hasAdminPerm && newRole.name !== 'ADMIN' && newRole.name !== 'SUPER_ADMIN') {
          await this.ensureNotLastAdmin(userId, targetUser.tenantId);
          checkLastAdminTenantId = targetUser.tenantId || null;
        }
      } else if (data.role && data.role !== targetUser.role && data.role !== UserRole.ADMIN && data.role !== UserRole.SUPER_ADMIN) {
        await this.ensureNotLastAdmin(userId, targetUser.tenantId);
        checkLastAdminTenantId = targetUser.tenantId || null;
      }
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
      await this.validateScope(data.scopeType, data.scopeId, executor);
    }

    // Validate new tenantId if provided
    if (data.tenantId) {
      await tenantService.findById(data.tenantId);
    }

    let passwordHash: string | undefined;
    if (data.password) {
      passwordHash = await passwordService.hash(data.password);
    }

    // Atomically commit user profile updates and location mapping mutations in one transaction
    const updatedUser = await this.repository.updateWithMappings(
      userId,
      {
        name: data.name,
        email: data.email,
        phone: data.phone ?? undefined,
        employeeId: data.employeeId ?? undefined,
        ...(passwordHash && { passwordHash }),
        ...(resolvedRole !== undefined && { role: resolvedRole }),
        ...(resolvedRoleId !== undefined && { roleId: resolvedRoleId }),
        scopeType: data.scopeType,
        scopeId: data.scopeId,
        scopedRoles: data.scopedRoles,
        access: data.access,
        features: data.features,
        preferredView: data.preferredView,
        status: data.status,
      },
      checkLastAdminTenantId,
      (data as any).locationMappings,
      executor?.id
    );

    // Invalidate user RBAC and spatial scope caches concurrently
    await Promise.all([
      permissionResolver.invalidateUser(userId),
      accessScopeResolver.invalidateUser(userId),
    ]);

    logger.info('User updated in BMS', {
      userId,
      updatedBy: executor?.id,
      changes: Object.keys(data),
    });

    const userWithMappings = await this.repository.findById(userId);
    return sanitizeUser(userWithMappings || updatedUser);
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
      const updated = await this.repository.update(userId, { status: UserStatus.ACTIVE });
      updatedUser = { ...targetUser, ...updated };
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

    const isSuperAdmin = executor ? isSuperAdminUser(executor) : false;

    // Last-admin guard and soft delete in ONE atomic transaction
    if (!isSuperAdmin) {
      await this.ensureNotLastAdmin(userId, targetUser.tenantId);
    }

    const updatedEmail = `${targetUser.email}_deleted_${Date.now()}`;
    const deleted = await this.repository.softDeleteWithLastAdminCheck(
      userId,
      updatedEmail,
      isSuperAdmin ? null : targetUser.tenantId
    );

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

    // 2. Strict Organization Parity: Non-superadmins can only access/manage users within their own organization
    if (executor.tenantId && targetUser.tenantId && executor.tenantId !== targetUser.tenantId) {
      throw new ForbiddenError(
        `Access denied: You cannot ${operation} users belonging to another tenant organization`,
        'CROSS_TENANT_ACCESS_DENIED'
      );
    }
    if (executor.companyId && targetUser.companyId && executor.companyId !== targetUser.companyId) {
      throw new ForbiddenError(
        `Access denied: You cannot ${operation} users belonging to another company organization`,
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
   * Guard: prevent removing, deactivating, or demoting the last administrator in a tenant
   */
  private async ensureNotLastAdmin(userId: string, tenantId: string | null | undefined): Promise<void> {
    if (!tenantId) return;

    const targetUser = await this.repository.findUserWithRoleAndPermissions(userId);

    if (!targetUser || targetUser.status !== UserStatus.ACTIVE || targetUser.deletedAt !== null) {
      return;
    }

    const hasAdmin =
      targetUser.role === 'ADMIN' ||
      targetUser.role === 'SUPER_ADMIN' ||
      targetUser.assignedRole?.rolePermissions?.some((rp: any) => rp.permission?.code === 'role:manage');

    if (!hasAdmin) return;

    const otherAdminCount = await this.repository.countAdminsInTenant(tenantId, userId);

    if (otherAdminCount === 0) {
      throw new BadRequestError(
        'Cannot deactivate, delete, or demote the last active administrator in tenant',
        'LAST_ADMIN_CANNOT_BE_REMOVED'
      );
    }
  }

  /**
   * Validate scope exists and belongs to caller's organization
   */
  private async validateScope(scopeType: ScopeType, scopeId: string, caller?: BMSUser): Promise<void> {
    const isSuperAdmin = caller && (
      caller.isRootUser ||
      caller.permissions?.includes('PERM_SUPER_ADMIN') ||
      caller.roles?.includes('SUPER_ADMIN') ||
      (caller as any).role === 'SUPER_ADMIN'
    );

    const callerTenantId = caller?.tenantId;
    const callerCompanyId = caller?.companyId;

    switch (scopeType) {
      case ScopeType.COMPANY: {
        const company = await companyService.findById(scopeId);
        if (!isSuperAdmin && callerCompanyId && company.id !== callerCompanyId) {
          throw new ForbiddenError('Cannot assign scope outside your company', 'FORBIDDEN_SCOPE_ASSIGNMENT');
        }
        break;
      }
      case ScopeType.TENANT: {
        const tenant = await tenantService.findById(scopeId);
        if (!isSuperAdmin && callerTenantId && tenant.id !== callerTenantId) {
          throw new ForbiddenError('Cannot assign scope outside your tenant', 'FORBIDDEN_SCOPE_ASSIGNMENT');
        }
        break;
      }
      case ScopeType.ZONE: {
        const zone = await zoneService.findById(scopeId);
        if (!isSuperAdmin && callerTenantId && zone.tenantId !== callerTenantId) {
          throw new ForbiddenError('Cannot assign zone outside your tenant', 'FORBIDDEN_SCOPE_ASSIGNMENT');
        }
        break;
      }
      case ScopeType.AREA: {
        const area = await areaService.findById(scopeId);
        if (!isSuperAdmin && callerTenantId && area.tenantId !== callerTenantId) {
          throw new ForbiddenError('Cannot assign area outside your tenant', 'FORBIDDEN_SCOPE_ASSIGNMENT');
        }
        break;
      }
      case ScopeType.SITE: {
        const site = await siteService.findById(Number(scopeId));
        if (!isSuperAdmin && callerTenantId && site.tenantId !== callerTenantId) {
          throw new ForbiddenError('Cannot assign site outside your tenant', 'FORBIDDEN_SCOPE_ASSIGNMENT');
        }
        break;
      }
      case ScopeType.ASSET: {
        const asset = await assetService.findById(scopeId);
        if (!isSuperAdmin && callerTenantId) {
          const site = await siteService.findById(asset.siteId);
          if (site.tenantId !== callerTenantId) {
            throw new ForbiddenError('Cannot assign asset outside your tenant', 'FORBIDDEN_SCOPE_ASSIGNMENT');
          }
        }
        break;
      }
    }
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

  /**
   * Get complete user profile with fresh database relations, role info,
   * spatial scope, and resolved permissions.
   */
  async getProfile(user: BMSUser) {
    const userId = user.id;
    const [resolvedPermissions, dbUser, effectiveScope] = await Promise.all([
      permissionResolver.resolve(userId),
      this.repository.findProfile(userId),
      accessScopeResolver.resolve(userId),
    ]);

    const userRole = dbUser?.role || (user.roles?.[0] as UserRole) || UserRole.VIEWER;

    let roleMetadata: any = null;
    if (dbUser?.assignedRole) {
      roleMetadata = {
        id: dbUser.assignedRole.id,
        name: dbUser.assignedRole.name,
        description: dbUser.assignedRole.description,
        isPredefined: dbUser.assignedRole.isPredefined,
        tenantId: dbUser.assignedRole.tenantId,
        companyId: dbUser.assignedRole.companyId,
      };
    } else if (dbUser?.roleId) {
      const roleRecord = await roleRepository.findById(dbUser.roleId);
      if (roleRecord) {
        roleMetadata = {
          id: roleRecord.id,
          name: roleRecord.name,
          description: roleRecord.description,
          isPredefined: roleRecord.isPredefined,
          tenantId: roleRecord.tenantId,
          companyId: roleRecord.companyId,
        };
      }
    }

    if (!roleMetadata && userRole) {
      const predefinedRole = await roleRepository.findPredefinedByName(userRole);
      if (predefinedRole) {
        roleMetadata = {
          id: predefinedRole.id,
          name: predefinedRole.name,
          description: predefinedRole.description,
          isPredefined: true,
          tenantId: null,
        };
      } else {
        roleMetadata = {
          id: null,
          name: userRole,
          description: null,
          isPredefined: true,
          tenantId: null,
        };
      }
    }

    const isSuperAdmin = userRole === UserRole.SUPER_ADMIN || user.isRootUser;

    // Fetch accessible sites with hierarchy (company, tenant, zone)
    let accessibleSitesRaw: any[] = [];
    if (isSuperAdmin) {
      accessibleSitesRaw = await this.repository.findAccessibleSites({});
    } else if (effectiveScope.all) {
      const targetTenantId = dbUser?.tenantId ?? user.tenantId;
      const targetCompanyId = dbUser?.companyId ?? user.companyId;
      accessibleSitesRaw = await this.repository.findAccessibleSites({
        ...(targetTenantId ? { tenantId: targetTenantId } : targetCompanyId ? { companyId: targetCompanyId } : {}),
      });
    } else if (effectiveScope.operationalSiteIds && effectiveScope.operationalSiteIds.length > 0) {
      accessibleSitesRaw = await this.repository.findAccessibleSites({
        siteIds: effectiveScope.operationalSiteIds,
      });
    }

    const accessibleSites = accessibleSitesRaw.map((s) => ({
      id: s.id,
      name: s.name,
      type: 'SITE' as const,
      city: s.city ?? null,
      state: s.state ?? null,
      timezone: s.timezone || 'Asia/Kolkata',
      companyId: s.tenant?.company?.id || dbUser?.companyId || null,
      companyName: s.tenant?.company?.name || dbUser?.company?.name || null,
      tenantId: s.tenant?.id || dbUser?.tenantId || null,
      tenantName: s.tenant?.name || dbUser?.tenant?.name || null,
      zoneId: s.zone?.id || null,
      zoneName: s.zone?.name || null,
    }));

    const userZoneLocationVO = locationService.buildUserZoneLocationVO(accessibleSites, {
      companyId: dbUser?.companyId ?? user.companyId ?? null,
      companyName: dbUser?.company?.name ?? null,
      tenantId: dbUser?.tenantId ?? user.tenantId ?? null,
      tenantName: dbUser?.tenant?.name ?? null,
      isRootUser: isSuperAdmin,
    });

    return {
      id: dbUser?.id || user.id,
      name: dbUser?.name || user.name,
      email: dbUser?.email || user.email,
      phone: dbUser?.phone ?? null,
      employeeId: dbUser?.employeeId ?? null,
      status: dbUser?.status || 'ACTIVE',

      // Role & Permissions
      role: userRole,
      roleId: dbUser?.roleId ?? roleMetadata?.id ?? null,
      roles: [userRole],
      roleMetadata,
      isRootUser: isSuperAdmin,
      permissions: resolvedPermissions,

      // Multi-tenant & Organization Scoping
      companyId: dbUser?.companyId ?? user.companyId ?? null,
      company: dbUser?.company ?? null,
      tenantId: dbUser?.tenantId ?? user.tenantId ?? null,
      tenant: dbUser?.tenant ?? null,
      scopeType: dbUser?.scopeType ?? (dbUser?.tenantId ? 'TENANT' : dbUser?.companyId ? 'COMPANY' : null),
      scopeId: dbUser?.scopeId ?? dbUser?.tenantId ?? dbUser?.companyId ?? null,
      scopedRoles: dbUser?.scopedRoles ?? null,

      // Features & Access Preferences
      access: dbUser?.access || 'BOTH',
      features: dbUser?.features || (user as any).features || {},
      preferredView: dbUser?.preferredView ?? null,
      timezone: user.timezone || 'Asia/Kolkata',

      // Location Scoping & Accessible Sites
      locationRestricted: dbUser?.locationRestricted ?? user.locationRestricted ?? false,
      accessibleSites,
      userZoneLocationVO,
      scope: effectiveScope,

      // Timestamps
      lastLoginAt: dbUser?.lastLoginAt ?? null,
      createdAt: dbUser?.createdAt,
      updatedAt: dbUser?.updatedAt,
    };
  }
}

export const userService = new UserService();