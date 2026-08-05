import { z } from 'zod';
import { UserRole } from '../../generated/prisma/client';

/**
 * Identity Module DTOs
 */

// Login Request
export const loginSchema = z.object({
  email: z.string().email('Invalid email format'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  rememberMe: z.boolean().optional().default(false),
});

// Register Request
export const registerSchema = z.object({
  name: z.string().min(1, 'Name is required').max(255),
  email: z.string().email('Invalid email format'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  phone: z.string().optional().nullable(),
  tenantId: z.string().optional(),
});

// Refresh Token Request
export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required'),
});

// Change Password Request
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters'),
});

// Forgot Password Request
export const forgotPasswordSchema = z.object({
  email: z.string().email('Invalid email format'),
});

// Reset Password Request
export const resetPasswordSchema = z.object({
  token: z.string().min(1, 'Reset token is required'),
  newPassword: z.string().min(8, 'Password must be at least 8 characters'),
});

// Verify Email Request
export const verifyEmailSchema = z.object({
  token: z.string().min(1, 'Verification token is required'),
});

// API Key Request
export const createApiKeySchema = z.object({
  name: z.string().min(1, 'Name is required'),
  expiresAt: z.string().datetime().optional(),
  permissions: z.array(z.string()).default([]),
});

// Auth Response
export const authResponseSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  tokenType: z.string().default('Bearer'),
  expiresIn: z.number(),
  user: z.object({
    // id: z.string(),
    name: z.string(),
    email: z.string(),
    role: z.nativeEnum(UserRole),
    permissions: z.array(z.string()),
    features: z.record(z.string(), z.boolean()),
  }),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type CreateApiKeyInput = z.infer<typeof createApiKeySchema>;
export type AuthResponse = z.infer<typeof authResponseSchema>;