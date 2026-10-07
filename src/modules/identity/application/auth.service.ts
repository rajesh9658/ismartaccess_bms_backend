import { UserRepository } from '../../user/user.repository';
import { PasswordService } from './password.service';
import { JwtService } from './jwt.service';
import { RefreshTokenService } from './refresh-token.service';
import { rateLimiter } from '../infrastructure/rate-limiter.service';
import { accountLockout } from '../infrastructure/account-lockout.service';
import { cookieService } from '../infrastructure/cookie.service';
import {
  LoginInput,
  RegisterInput,
  ChangePasswordInput,
  ForgotPasswordInput,
  ResetPasswordInput,
} from '../identity.dto';
import {
  NotFoundError,
  UnauthorizedError,
  BadRequestError,
  ConflictError,
  TooManyRequestsError,
} from '../../../common/errors/HttpErrors';
import { UserStatus, ScopeType } from '../../../generated/prisma/client';
import { prisma } from '../../../config/prisma';
import { env } from '../../../config/env';
import { notificationService } from '../../notifications/application/notification.service';
import { NotificationType, NotificationChannel } from '../../notifications/notification.dto';
import logger from '../../../common/utils/logger';

const userRepository = new UserRepository();
const passwordService = new PasswordService();
const jwtService = new JwtService();
const refreshTokenService = new RefreshTokenService();

const DUMMY_HASH = '00000000000000000000000000000000:000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000';

export class AuthService {
  /**
   * Login user with full security: rate limiting, lockout, cookies
   */
  async login(
    input: LoginInput,
    ipAddress?: string,
    userAgent?: string,
    _req?: any,
    res?: any
  ): Promise<any> {
    const email = input.email.toLowerCase();

    // 1. Rate limiting (IP-based)
    const rateLimitResult = await rateLimiter.check(`login:ip:${ipAddress || 'unknown'}`, {
      windowSeconds: 15 * 60, // 15 minutes
      maxRequests: 5,
      blockDurationSeconds: 60 * 60, // Block for 1 hour after exceeding
    });

    if (!rateLimitResult.allowed) {
      throw new TooManyRequestsError(
        `Too many login attempts. Please try again in ${Math.ceil(rateLimitResult.retryAfter || 60)} seconds`,
        'RATE_LIMIT_EXCEEDED'
      );
    }

    // 2. Check account lockout
    const lockoutStatus = await accountLockout.isLocked(email);
    if (lockoutStatus.locked) {
      throw new TooManyRequestsError(
        `Account temporarily locked. Please try again in ${Math.ceil(lockoutStatus.remainingLockTime)} seconds`,
        'ACCOUNT_LOCKED'
      );
    }

    // 3. Find user
    const user = await userRepository.findByEmail(email);

    // Constant-time password verification to prevent timing attacks
    const targetHash = user?.passwordHash || DUMMY_HASH;
    const isValid = await passwordService.verify(input.password, targetHash);

    if (!user) {
      await this.handleFailedLogin(email, ipAddress, userAgent);
      throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    // 4. Check if user is active
    if (user.status !== UserStatus.ACTIVE) {
      await this.handleFailedLogin(email, ipAddress, userAgent);
      throw new UnauthorizedError('Account is inactive', 'ACCOUNT_INACTIVE');
    }

    // 5. Verify password set
    if (!user.passwordHash) {
      await this.handleFailedLogin(email, ipAddress, userAgent);
      throw new UnauthorizedError('Account not configured', 'ACCOUNT_NOT_CONFIGURED');
    }

    if (!isValid) {
      await this.handleFailedLogin(email, ipAddress, userAgent);
      throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    // 6. Login successful - reset lockout & rate limit
    await accountLockout.reset(email);
    await rateLimiter.reset(`login:ip:${ipAddress || 'unknown'}`);

    // 7. Generate tokens
    const permissions = this.getUserPermissions(user);
    const tokenPair = jwtService.generateTokenPair(
      user.id,
      user.email,
      [user.role],
      permissions,
      user.scopeType || undefined,
      user.scopeId || undefined
    );

    // 8. Store refresh token (hashed)
    const refreshExpiry = new Date(Date.now() + jwtService.getRefreshTokenExpiry() * 1000);
    await refreshTokenService.create(
      user.id,
      tokenPair.refreshToken,
      refreshExpiry,
      userAgent,
      ipAddress
    );

    // 9. Set refresh token cookie (HttpOnly, Secure)
    if (res) {
      cookieService.setRefreshToken(
        res,
        tokenPair.refreshToken,
        jwtService.getRefreshTokenExpiry() * 1000
      );
    }

    // 10. Update last login
    await userRepository.update(user.id, {
      lastLoginAt: new Date(),
      lastLoginIP: ipAddress,
      lastLoginUserAgent: userAgent,
    });

    // 11. Log success
    await this.logLoginAttempt(email, true, 'Login successful', ipAddress, userAgent);

    logger.info(`User logged in: ${user.email} (${user.id})`, {
      ip: ipAddress,
      userAgent,
    });

    // Return access token and refresh token
    return {
      user: {
        name: user.name,
        email: user.email,
        role: user.role,
        permissions,
        features: user.features || {},
        zoneLocations: user.zoneLocations || [],
        scopeType: user.scopeType,
        scopeId: user.scopeId,
      },
      accessToken: tokenPair.accessToken,
      refreshToken: tokenPair.refreshToken,
      expiresIn: tokenPair.expiresIn,
    };
  }

  /**
   * Refresh access token with rotation
   */
  async refreshToken(
    req: any,
    res: any,
    ipAddress?: string,
    userAgent?: string
  ): Promise<any> {
    // 1. Rate limiting
    const rateLimitResult = await rateLimiter.check(`refresh:ip:${ipAddress || 'unknown'}`, {
      windowSeconds: 5 * 60,
      maxRequests: 10,
    });

    if (!rateLimitResult.allowed) {
      throw new TooManyRequestsError(
        'Too many refresh requests',
        'RATE_LIMIT_EXCEEDED'
      );
    }

    // 2. Get refresh token from cookie or body fallback
    const rawToken = cookieService.getRefreshToken(req) || req.body?.refreshToken;
    if (!rawToken) {
      throw new UnauthorizedError('Refresh token not found', 'REFRESH_TOKEN_MISSING');
    }

    // 3. Rotate token (validate, revoke old, create new)
    const rotation = await refreshTokenService.rotate(rawToken, userAgent, ipAddress);

    if (!rotation.success) {
      // Token reuse detection or invalid token
      if (rotation.error === 'TOKEN_REUSE_DETECTED') {
        // Clear all cookies for security
        if (res) {
          cookieService.clearRefreshToken(res);
          cookieService.clearAccessToken(res);
        }
        throw new UnauthorizedError(
          'Security issue detected. Please login again.',
          'TOKEN_REUSE_DETECTED'
        );
      }
      throw new UnauthorizedError(
        rotation.error || 'Invalid refresh token',
        'INVALID_REFRESH_TOKEN'
      );
    }

    // 4. Get user
    const user = await userRepository.findById(rotation.userId!, true);
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedError('User not found or inactive', 'USER_INACTIVE');
    }

    // 5. Generate new access token
    const permissions = this.getUserPermissions(user);
    const accessToken = jwtService.generateAccessToken({
      sub: user.id,
      email: user.email,
      roles: [user.role],
      permissions,
      scopeType: user.scopeType || undefined,
      scopeId: user.scopeId || undefined,
    });

    // 6. Set new refresh token cookie
    if (res) {
      cookieService.setRefreshToken(
        res,
        rotation.newRawToken!,
        jwtService.getRefreshTokenExpiry() * 1000
      );
    }

    logger.debug(`Token refreshed for user: ${user.email}`, {
      userId: user.id,
      ip: ipAddress,
    });

    return {
      accessToken,
      refreshToken: rotation.newRawToken,
      expiresIn: jwtService.getAccessTokenExpiry(),
    };
  }

  /**
   * Logout user
   */
  async logout(userId: string, refreshToken?: string, res?: any, accessToken?: string): Promise<void> {
    if (res) {
      cookieService.clearRefreshToken(res);
      cookieService.clearAccessToken(res);
    }

    if (accessToken) {
      await jwtService.revokeToken(accessToken).catch(() => {});
    }

    if (refreshToken) {
      await refreshTokenService.revoke(refreshToken);
    } else {
      await refreshTokenService.revokeAllForUser(userId);
    }

    logger.info(`User logged out: ${userId}`);
  }

  /**
   * Logout from all devices
   */
  async logoutAllDevices(userId: string, res?: any, accessToken?: string): Promise<void> {
    if (res) {
      cookieService.clearRefreshToken(res);
      cookieService.clearAccessToken(res);
    }
    if (accessToken) {
      await jwtService.revokeToken(accessToken).catch(() => {});
    }
    await refreshTokenService.revokeAllForUser(userId);
    logger.info(`User logged out from all devices: ${userId}`);
  }

  /**
   * Register new user
   */
  async register(input: RegisterInput, tenantId?: string): Promise<any> {
    const existing = await userRepository.findByEmail(input.email);
    if (existing) {
      throw new ConflictError('User with this email already exists', 'USER_ALREADY_EXISTS');
    }

    const strength = passwordService.validatePasswordStrength(input.password);
    if (!strength.valid) {
      throw new BadRequestError(
        `Password requirements not met: ${strength.errors.join(', ')}`,
        'WEAK_PASSWORD'
      );
    }

    const passwordHash = await passwordService.hash(input.password);

    const user = await userRepository.create({
      tenantId: tenantId ?? undefined,
      name: input.name,
      email: input.email,
      phone: input.phone ?? undefined,
      passwordHash,
      role: 'VIEWER',
      scopeType: ScopeType.TENANT,
      scopeId: tenantId ?? undefined,
      status: UserStatus.ACTIVE,
    });

    logger.info(`New user registered: ${user.email} (${user.id})`);

    // Send welcome/verification email
    const verifyToken = passwordService.generateToken(32);
    const verifyUrl = `${env.FRONTEND_URL}/verify-email?token=${verifyToken}`;

    await notificationService.sendNotification({
      email: user.email,
      channel: NotificationChannel.EMAIL,
      type: NotificationType.ACCOUNT_VERIFICATION,
      subject: 'Verify Your Account',
      message: 'Please verify your email address.',
      data: {
        name: user.name,
        verifyUrl,
        companyName: env.COMPANY_NAME || 'BMS Platform',
      },
    }).catch((err) => {
      logger.error('Failed to send registration email', { error: err });
    });

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    };
  }

  /**
   * Change password
   */
  async changePassword(userId: string, input: ChangePasswordInput): Promise<void> {
    const user = await userRepository.findById(userId, true);
    if (!user) {
      throw new NotFoundError('User not found', 'USER_NOT_FOUND');
    }

    if (user.passwordHash) {
      const isValid = await passwordService.verify(input.currentPassword, user.passwordHash);
      if (!isValid) {
        throw new UnauthorizedError('Current password is incorrect', 'INVALID_CURRENT_PASSWORD');
      }
    }

    const strength = passwordService.validatePasswordStrength(input.newPassword);
    if (!strength.valid) {
      throw new BadRequestError(
        `Password requirements not met: ${strength.errors.join(', ')}`,
        'WEAK_PASSWORD'
      );
    }

    const newHash = await passwordService.hash(input.newPassword);
    await userRepository.update(userId, { passwordHash: newHash });
    await refreshTokenService.revokeAllForUser(userId);

    logger.info(`Password changed for user: ${userId}`);
  }

  /**
   * Forgot password - generate reset token
   */
  async forgotPassword(input: ForgotPasswordInput): Promise<void> {
    const user = await userRepository.findByEmail(input.email);
    if (!user) {
      logger.info(`Password reset requested for non-existent email: ${input.email}`);
      return;
    }

    // Generate reset token
    const token = passwordService.generateToken(32);
    const tokenHash = passwordService.hashToken(token);
    const resetCode = passwordService.generateToken(6).toUpperCase();
    const expiresAt = new Date(Date.now() + 3600 * 1000); // 1 hour

    // Invalidate any existing unused reset tokens for this user
    await prisma.passwordReset.updateMany({
      where: { userId: user.id, used: false },
      data: { used: true, usedAt: new Date() },
    });

    // Save reset token (stored as hash for at-rest security)
    await prisma.passwordReset.create({
      data: {
        userId: user.id,
        token: tokenHash,
        resetCode,
        expiresAt,
      },
    });

    // Build reset URL with unhashed token
    const resetUrl = `${env.FRONTEND_URL}/reset-password?token=${token}`;

    // Send email using notification service
    await notificationService.sendPasswordReset(
      user.email,
      user.name || 'User',
      resetUrl,
      resetCode
    );

    logger.info(`Password reset email sent to: ${user.email}`);
  }

  /**
   * Reset password using token
   */
  async resetPassword(input: ResetPasswordInput): Promise<void> {
    const tokenHash = passwordService.hashToken(input.token);
    const reset = await prisma.passwordReset.findFirst({
      where: {
        OR: [
          { token: tokenHash },
          { token: input.token }, // backward-compatibility fallback
        ],
      },
      include: { user: true },
    });

    if (!reset || reset.used) {
      throw new BadRequestError('Invalid or used reset token', 'INVALID_RESET_TOKEN');
    }

    if (reset.expiresAt < new Date()) {
      throw new BadRequestError('Reset token has expired', 'RESET_TOKEN_EXPIRED');
    }

    const strength = passwordService.validatePasswordStrength(input.newPassword);
    if (!strength.valid) {
      throw new BadRequestError(
        `Password requirements not met: ${strength.errors.join(', ')}`,
        'WEAK_PASSWORD'
      );
    }

    const newHash = await passwordService.hash(input.newPassword);

    await userRepository.update(reset.userId, { passwordHash: newHash });

    await prisma.passwordReset.updateMany({
      where: { userId: reset.userId, used: false },
      data: { used: true, usedAt: new Date() },
    });

    await refreshTokenService.revokeAllForUser(reset.userId);

    logger.info(`Password reset completed for user: ${reset.user.email}`);
  }

  /**
   * Handle failed login attempts
   */
  private async handleFailedLogin(
    email: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<void> {
    await accountLockout.recordFailedAttempt(email);
    await this.logLoginAttempt(email, false, 'Login failed', ipAddress, userAgent);
  }

  /**
   * Log login attempt
   */
  private async logLoginAttempt(
    email: string,
    success: boolean,
    message: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<void> {
    try {
      const user = await userRepository.findByEmail(email);
      if (user) {
        await prisma.loginHistory.create({
          data: {
            userId: user.id,
            email,
            success,
            message,
            ipAddress,
            userAgent,
          },
        });
      }
    } catch (error) {
      logger.error('Failed to log login attempt', { error });
    }
  }

  /**
   * Get user permissions
   */
  public getUserPermissions(user: any): string[] {
    const permissions: string[] = [];

    switch (user.role) {
      case 'SUPER_ADMIN':
        permissions.push('*');
        break;
      case 'ADMIN':
        permissions.push('user:read', 'user:write', 'device:read', 'device:write', 'report:read', 'ticket:read', 'ticket:write');
        break;
      case 'MANAGER':
        permissions.push('device:read', 'device:write', 'report:read', 'ticket:read', 'ticket:write');
        break;
      case 'OPERATOR':
        permissions.push('device:read', 'report:read', 'ticket:read');
        break;
      case 'VIEWER':
        permissions.push('device:read', 'report:read');
        break;
      default:
        permissions.push('device:read');
    }

    const features: Record<string, any> = user.features || {};

    // 1. Process frontend flags (showModule, showModule_read, showModule_write, submodule_showModule_Submodule)
    Object.entries(features).forEach(([key, value]) => {
      if (!value) return;

      // Action flags: show<Module>_read or show<Module>_write
      const actionMatch = key.match(/^show([A-Za-z0-9_]+)_(read|write)$/);
      if (actionMatch) {
        const moduleName = actionMatch[1].toLowerCase();
        const action = actionMatch[2];
        permissions.push(`${moduleName}:${action}`);
        return;
      }

      // Master module flags: show<Module>
      const moduleMatch = key.match(/^show([A-Za-z0-9_]+)$/);
      if (moduleMatch) {
        const moduleName = moduleMatch[1].toLowerCase();
        if (features[`${key}_read`] !== false) {
          permissions.push(`${moduleName}:read`);
        }
        return;
      }

      // Submodule flags: submodule_show<Module>_<Submodule>
      const subMatch = key.match(/^submodule_show([A-Za-z0-9_]+)_(.+)$/);
      if (subMatch) {
        const moduleName = subMatch[1].toLowerCase();
        const subName = subMatch[2].toLowerCase().replace(/[^a-z0-9]+/g, '_');
        permissions.push(`${moduleName}:${subName}:read`);
        return;
      }
    });

    // 2. Legacy / standard feature parser ({ read, write } or boolean)
    const checkFeature = (key: string): { read: boolean; write: boolean } => {
      const val = features[key];
      if (typeof val === 'boolean') {
        return { read: val, write: val };
      }
      if (typeof val === 'object' && val !== null) {
        return { read: Boolean(val.read), write: Boolean(val.write) };
      }
      return { read: false, write: false };
    };

    // Alarm permissions
    const alarm = checkFeature('alarm');
    if (alarm.read) permissions.push('alarm:read');
    if (alarm.write || features.ackAlarm) permissions.push('alarm:write', 'alarm:ack');

    // Ticket permissions
    const ticket = checkFeature('ticket');
    if (ticket.read) permissions.push('ticket:read');
    if (ticket.write) permissions.push('ticket:write');

    // Report permissions
    const report = checkFeature('reports');
    if (report.read) permissions.push('report:read');
    if (report.write) permissions.push('report:generate');

    // DPR permissions
    const dpr = checkFeature('dpr');
    if (dpr.read) permissions.push('dpr:read');
    if (dpr.write) permissions.push('dpr:write');

    // Device permissions
    const device = checkFeature('device');
    if (device.read) permissions.push('device:read');
    if (device.write) permissions.push('device:write');

    // User permissions
    const userPerm = checkFeature('user');
    if (userPerm.read) permissions.push('user:read');
    if (userPerm.write) permissions.push('user:write');

    // Asset permissions
    const asset = checkFeature('asset');
    if (asset.read) permissions.push('asset:read');
    if (asset.write) permissions.push('asset:write');

    return [...new Set(permissions)];
  }
}

export const authService = new AuthService();