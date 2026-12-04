import { InvitationRepository } from './invitation.repository';
import { CreateInvitationInput, AcceptInvitationInput, InvitationQueryParams, InvitationItem } from './invitation.dto';
import { PasswordService } from '../identity/application/password.service';
import { JwtService } from '../identity/application/jwt.service';
import { NotificationService } from '../notifications/application/notification.service';
import { permissionResolver } from '../rbac/permission-resolver';
import { env } from '../../config/env';
import { isSuperAdminUser, BMSUser } from '../../common/utils/api-client';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../common/errors/HttpErrors';
import { UserStatus } from '../../generated/prisma/client';
import { roleAssignmentGuard } from '../rbac/role-assignment.guard';
import { tenantRepository } from '../tenant/tenant.repository';
import { userLocationMappingService } from '../location/user-location-mapping.service';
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
   * Create an account invitation
   */
  async createInvitation(caller: BMSUser, input: CreateInvitationInput) {
    if ((input as any).zoneLocations !== undefined) {
      throw new BadRequestError(
        'zoneLocations is deprecated and rejected. Use locationMappings instead.',
        'ZONE_LOCATIONS_REJECTED'
      );
    }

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
      const targetTenant = await tenantRepository.findById(effectiveTenantId);
      if (!targetTenant || targetTenant.companyId !== caller.companyId) {
        throw new ForbiddenError(
          'Access denied: Target tenant does not belong to your company organization',
          'CROSS_COMPANY_TENANT_FORBIDDEN'
        );
      }
    }

    const effectiveCompanyId = (input as any).companyId || caller.companyId || null;

    // 1. Role escalation guard
    const { resolvedRole, resolvedRoleId } = await roleAssignmentGuard.validateAndResolveRoleAssignment(
      caller,
      input.role,
      input.roleId,
      effectiveTenantId,
      effectiveCompanyId
    );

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
      if (!result) throw new BadRequestError('The user no longer has a pending invitation', 'USER_ALREADY_ACTIVE');
      user = result.user;
      reset = result.reset;
    }

    if ((input as any).locationMappings && (input as any).locationMappings.length > 0) {
      await userLocationMappingService.saveUserLocationMappings(
        user.id,
        (input as any).locationMappings,
        caller
      );
    } else {
      // Create new pending user and reset record atomically
      const result = await this.repository.createPendingUserWithToken(
        {
          email: input.email,
          name: input.name || input.email.split('@')[0],
          role: resolvedRole,
          roleId: resolvedRoleId,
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

    if (!await this.repository.revokeInvitationAtomic(user.id)) {
      throw new BadRequestError('Cannot revoke invitation for active user', 'USER_ALREADY_ACTIVE');
    }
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

    if (!await this.repository.declineInvitationAtomic(reset.id, reset.userId)) {
      throw new BadRequestError('Invitation token is invalid or already used', 'TOKEN_INVALID');
    }
  }
}
