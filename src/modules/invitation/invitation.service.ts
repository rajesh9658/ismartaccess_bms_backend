import { InvitationRepository } from './invitation.repository';
import { CreateInvitationInput, AcceptInvitationInput, InvitationQueryParams, InvitationItem } from './invitation.dto';
import { PasswordService } from '../identity/application/password.service';
import { JwtService } from '../identity/application/jwt.service';
import { NotificationService } from '../notifications/application/notification.service';
import { permissionResolver } from '../rbac/permission-resolver';
import { expandPermissions } from '../rbac/permissions.registry';
import { env } from '../../config/env';
import { isSuperAdminUser, BMSUser } from '../../common/utils/api-client';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../common/errors/HttpErrors';
import { UserRole, UserStatus } from '../../generated/prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../common/utils/logger';

export class InvitationService {
  private repository: InvitationRepository;
  private passwordService: PasswordService;
  private jwtService: JwtService;
  private notificationService: NotificationService;

  constructor() {
    this.repository = new InvitationRepository();
    this.passwordService = new PasswordService();
    this.jwtService = new JwtService();
    this.notificationService = new NotificationService();
  }

  /**
   * Enforce privilege escalation barriers before sending invitation
   */
  private async checkRoleEscalation(
    caller: BMSUser,
    targetRole?: UserRole | string,
    targetRoleId?: string,
    targetTenantId?: string | null
  ): Promise<void> {
    if (isSuperAdminUser(caller)) {
      return;
    }

    // Non-SuperAdmin cannot invite SUPER_ADMIN or ADMIN accounts
    if (targetRole === UserRole.SUPER_ADMIN || targetRole === UserRole.ADMIN || targetRole === 'SUPER_ADMIN' || targetRole === 'ADMIN') {
      throw new ForbiddenError(
        'Access denied: Only Super Administrators can invite Administrator accounts',
        'ROLE_ESCALATION_FORBIDDEN'
      );
    }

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

      if (isPrivileged) {
        throw new ForbiddenError(
          'Access denied: Only Super Administrators can assign Administrator or Role-Management roles',
          'ROLE_ESCALATION_FORBIDDEN'
        );
      }

      // Tenant isolation: Custom role must match target user's tenant organization
      if (roleRecord.tenantId) {
        if (!targetTenantId || roleRecord.tenantId !== targetTenantId) {
          throw new ForbiddenError(
            'Access denied: Cannot assign a tenant-scoped role to a user without matching tenant organization',
            'CROSS_TENANT_ROLE_FORBIDDEN'
          );
        }
      }
      // Note: The executor-tenant check applies only to tenant-scoped callers (not company-level users with null tenantId)
      if (roleRecord.tenantId && caller.tenantId && roleRecord.tenantId !== caller.tenantId) {
        throw new ForbiddenError(
          'Access denied: Cannot assign a role belonging to another tenant organization',
          'CROSS_TENANT_ROLE_FORBIDDEN'
        );
      }

      // Company-level executor boundary check
      if (caller && !isSuperAdminUser(caller) && caller.companyId && !caller.tenantId && targetTenantId) {
        const targetTenant = await prisma.tenant.findUnique({
          where: { id: targetTenantId },
          select: { id: true, companyId: true },
        });
        if (!targetTenant || targetTenant.companyId !== caller.companyId) {
          throw new ForbiddenError(
            'Access denied: Target tenant does not belong to your company organization',
            'CROSS_COMPANY_TENANT_FORBIDDEN'
          );
        }
      }

      // Subset check: assigner must possess every permission in the target role (expanded)
      const callerPermissions =
        caller.permissions && (caller.permissions as string[]).length > 0
          ? (caller.permissions as string[])
          : await permissionResolver.resolve(caller.id);
      const expandedTargetCodes = expandPermissions(roleCodes);
      const hasAllPermissions = expandedTargetCodes.every(
        (code: string) => callerPermissions.includes(code) || callerPermissions.includes('*')
      );
      if (!hasAllPermissions) {
        throw new ForbiddenError(
          'Access denied: You cannot invite a user with permissions exceeding your own',
          'ROLE_ESCALATION_FORBIDDEN'
        );
      }
    } else if (targetRole) {
      const predefined = await prisma.role.findFirst({
        where: { name: targetRole, tenantId: null, isDeleted: false },
        include: {
          rolePermissions: {
            include: { permission: true },
          },
        },
      });

      if (predefined) {
        const callerPermissions =
          caller.permissions && (caller.permissions as string[]).length > 0
            ? (caller.permissions as string[])
            : await permissionResolver.resolve(caller.id);
        const enumRoleCodes = predefined.rolePermissions.map((rp: any) => rp.permission.code);
        const expandedEnumCodes = expandPermissions(enumRoleCodes);
        const hasAllPermissions = expandedEnumCodes.every(
          (code: string) => callerPermissions.includes(code) || callerPermissions.includes('*')
        );
        if (!hasAllPermissions) {
          throw new ForbiddenError(
            'Access denied: You cannot invite a user with permissions exceeding your own',
            'ROLE_ESCALATION_FORBIDDEN'
          );
        }
      }
    }
  }

  /**
   * Create an account invitation
   */
  async createInvitation(caller: BMSUser, input: CreateInvitationInput) {
    const isSuper = isSuperAdminUser(caller);

    if (!isSuper && !caller.tenantId && !caller.companyId) {
      throw new ForbiddenError('Caller must belong to a tenant or company organization', 'FORBIDDEN');
    }

    let effectiveTenantId = caller.tenantId;
    if (isSuper || (caller.companyId && !caller.tenantId)) {
      effectiveTenantId = input.tenantId || caller.tenantId;
    }

    // Company-level executor boundary check
    if (caller && !isSuper && caller.companyId && !caller.tenantId && effectiveTenantId) {
      const targetTenant = await prisma.tenant.findUnique({
        where: { id: effectiveTenantId },
        select: { id: true, companyId: true },
      });
      if (!targetTenant || targetTenant.companyId !== caller.companyId) {
        throw new ForbiddenError(
          'Access denied: Target tenant does not belong to your company organization',
          'CROSS_COMPANY_TENANT_FORBIDDEN'
        );
      }
    }

    // 1. Role escalation guard
    await this.checkRoleEscalation(caller, input.role, input.roleId, effectiveTenantId);

    // 2. Check existing user
    const existing = await this.repository.findUserByEmail(input.email);

    if (existing && existing.status !== UserStatus.PENDING) {
      throw new ConflictError(
        'A registered user with this email already exists',
        'USER_ALREADY_EXISTS'
      );
    }

    // Check cross-tenant hijack if pending user already exists
    if (existing && existing.status === UserStatus.PENDING) {
      if (!isSuper && existing.tenantId && existing.tenantId !== effectiveTenantId) {
        throw new ConflictError(
          'User with this email is pending invitation in another organization',
          'CROSS_TENANT_INVITATION_CONFLICT'
        );
      }
    }

    // 3. Generate secure token & hash
    const rawToken = this.passwordService.generateToken(32);
    const tokenHash = this.passwordService.hashToken(rawToken);
    const expirationDays = input.expirationDays || 7;
    const expiresAt = new Date(Date.now() + expirationDays * 24 * 60 * 60 * 1000);

    let user: any;
    let reset: any;

    if (existing) {
      // Re-issue token for existing pending user atomically
      const result = await this.repository.reissueTokenForPendingUser(
        existing.id,
        tokenHash,
        expiresAt
      );
      user = result.user;
      reset = result.reset;
    } else {
      // Create new pending user and reset record atomically
      const result = await this.repository.createPendingUserWithToken(
        {
          email: input.email,
          name: input.name || input.email.split('@')[0],
          role: input.role,
          roleId: input.roleId,
          tenantId: effectiveTenantId,
          scopeType: input.scopeType,
          scopeId: input.scopeId,
          zoneLocations: input.zoneLocations,
          createdBy: caller.id,
        },
        tokenHash,
        expiresAt
      );
      user = result.user;
      reset = result.reset;
    }

    // 4. Send email asynchronously
    const acceptUrl = `${env.FRONTEND_URL}/invitations/accept?token=${rawToken}`;
    this.notificationService
      .sendInvitation(
        user.email,
        user.name || 'User',
        acceptUrl,
        caller.name || caller.email,
        user.role,
        input.message || 'You have been invited to join the BMS platform.'
      )
      .catch((err) => {
        logger.error(`Failed to send invitation email to ${user.email}: ${err.message}`);
      });

    return {
      id: reset.id,
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      status: user.status,
      token: rawToken,
      expiresAt: reset.expiresAt,
      createdAt: reset.createdAt,
    };
  }

  /**
   * Get list of pending invitations
   */
  async getInvitations(caller: BMSUser, query?: InvitationQueryParams): Promise<InvitationItem[]> {
    const isSuper = isSuperAdminUser(caller);

    if (!isSuper && !caller.tenantId) {
      return [];
    }

    const where: any = {
      status: UserStatus.PENDING,
      deletedAt: null,
      ...(!isSuper ? { tenantId: caller.tenantId } : query?.tenantId ? { tenantId: query.tenantId } : {}),
    };

    const pendingUsers = await this.repository.findPendingUsers(where);

    return pendingUsers.map((u) => {
      const activeReset = u.passwordResets[0];
      return {
        id: activeReset?.id || u.id,
        userId: u.id,
        email: u.email,
        name: u.name,
        role: u.role,
        roleId: u.roleId,
        tenantId: u.tenantId,
        status: u.status,
        expiresAt: activeReset?.expiresAt || null,
        createdAt: u.createdAt,
      };
    });
  }

  /**
   * Revoke an invitation
   */
  async revokeInvitation(caller: BMSUser, id: string): Promise<void> {
    const isSuper = isSuperAdminUser(caller);

    const reset = await this.repository.findResetById(id);
    const targetUserId = reset ? reset.userId : id;

    const user = await this.repository.findUserById(targetUserId);
    if (!user) {
      throw new NotFoundError('Invitation or user not found', 'INVITATION_NOT_FOUND');
    }

    // Multi-tenant isolation: verify caller owns this invitation
    if (!isSuper && user.tenantId !== caller.tenantId) {
      throw new ForbiddenError(
        'Access denied: Cannot revoke invitation belonging to another organization',
        'CROSS_TENANT_FORBIDDEN'
      );
    }

    if (user.status !== UserStatus.PENDING) {
      throw new BadRequestError('Cannot revoke invitation for active user', 'USER_ALREADY_ACTIVE');
    }

    await this.repository.revokeInvitationAtomic(user.id);
  }

  /**
   * Public: Get invitation metadata by token
   */
  async getInvitationByToken(rawToken: string) {
    const tokenHash = this.passwordService.hashToken(rawToken);
    const reset = await this.repository.findResetByToken(tokenHash, rawToken);

    if (!reset || reset.used || reset.expiresAt < new Date()) {
      throw new BadRequestError('Invitation token is invalid or expired', 'TOKEN_EXPIRED');
    }

    const user = reset.user;
    if (!user) {
      throw new NotFoundError('User not found', 'USER_NOT_FOUND');
    }

    return {
      email: user.email,
      name: user.name,
      role: user.role,
      tenantId: user.tenantId,
      expiresAt: reset.expiresAt,
    };
  }

  /**
   * Public: Accept invitation atomically
   */
  async acceptInvitation(rawToken: string, input: AcceptInvitationInput) {
    // 1. Password strength enforcement
    const strength = this.passwordService.validatePasswordStrength(input.password);
    if (!strength.valid) {
      throw new BadRequestError(
        `Password requirements not met: ${strength.errors.join(', ')}`,
        'WEAK_PASSWORD'
      );
    }

    const tokenHash = this.passwordService.hashToken(rawToken);
    const reset = await this.repository.findResetByToken(tokenHash, rawToken);

    if (!reset || reset.used || reset.expiresAt < new Date()) {
      throw new BadRequestError('Invitation token is invalid or expired', 'TOKEN_EXPIRED');
    }

    const passwordHash = await this.passwordService.hash(input.password);

    // Atomic acceptance
    const result = await this.repository.acceptInvitationAtomic(reset.id, reset.userId, {
      name: input.name,
      passwordHash,
    });

    if (!result) {
      throw new BadRequestError('Invitation token is invalid or already used', 'TOKEN_EXPIRED');
    }

    const updatedUser = result.user;

    // Resolve permissions for JWT token payload
    const permissions = await permissionResolver.resolve(updatedUser.id).catch(() => []);

    const tokenPair = this.jwtService.generateTokenPair(
      updatedUser.id,
      updatedUser.email,
      [updatedUser.role],
      permissions,
      updatedUser.scopeType || undefined,
      updatedUser.scopeId || undefined
    );

    return {
      user: {
        id: updatedUser.id,
        name: updatedUser.name,
        email: updatedUser.email,
        role: updatedUser.role,
        tenantId: updatedUser.tenantId,
      },
      accessToken: tokenPair.accessToken,
      refreshToken: tokenPair.refreshToken,
      expiresIn: tokenPair.expiresIn,
    };
  }

  /**
   * Public: Decline invitation atomically
   */
  async declineInvitation(rawToken: string) {
    const tokenHash = this.passwordService.hashToken(rawToken);
    const reset = await this.repository.findResetByToken(tokenHash, rawToken);

    if (!reset || reset.used) {
      throw new BadRequestError('Invitation token is invalid or already used', 'TOKEN_INVALID');
    }

    await this.repository.declineInvitationAtomic(reset.id, reset.userId);
  }
}
