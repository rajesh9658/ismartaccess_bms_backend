import { z } from 'zod';
import { ServiceIdentity, UserRole } from '../../generated/prisma/client';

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

// API Key Requests
export const createApiKeySchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120, 'Name must be at most 120 characters'),
  serviceIdentity: z.nativeEnum(ServiceIdentity).optional().nullable(),
  tenantId: z.string().trim().min(1).optional(),
  siteIds: z.array(z.coerce.number().int().positive()).max(500).optional().default([]),
  allTenantSites: z.boolean().optional().default(false),
  expiresAt: z.string().datetime({ offset: true }).optional(),
  expiresInSeconds: z.coerce.number().int().positive().max(365 * 24 * 3600).optional(),
  permissions: z.array(z.string().trim().min(1)).default([]),
});

export const listApiKeysQuerySchema = z.object({
  tenantId: z.string().trim().min(1).optional(),
  serviceIdentity: z.nativeEnum(ServiceIdentity).optional(),
  includeRevoked: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export const rotateApiKeySchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  overlapSeconds: z.coerce.number().int().min(0).max(86400).optional().default(300),
  expiresAt: z.string().datetime({ offset: true }).optional(),
  expiresInSeconds: z.coerce.number().int().positive().max(365 * 24 * 3600).optional(),
});

export const revokeApiKeySchema = z.object({
  reason: z.string().trim().max(255).optional(),
});

// Internal Token Introspection Request
export const introspectTokenSchema = z.object({
  token: z.string().min(1, 'Token is required'),
  issuer: z.string().min(1).optional(),
  audience: z.string().min(1).optional(),
});

// Auth Response
export const authResponseSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  tokenType: z.string().default('Bearer'),
  expiresIn: z.number(),
  user: z.object({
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
export type ListApiKeysQuery = z.infer<typeof listApiKeysQuerySchema>;
export type RotateApiKeyInput = z.infer<typeof rotateApiKeySchema>;
export type RevokeApiKeyInput = z.infer<typeof revokeApiKeySchema>;
export type IntrospectTokenInput = z.infer<typeof introspectTokenSchema>;
export type AuthResponse = z.infer<typeof authResponseSchema>;