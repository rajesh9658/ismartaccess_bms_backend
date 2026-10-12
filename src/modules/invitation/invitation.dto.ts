import { z } from 'zod';
import { UserRole, ScopeType, UserStatus } from '../../generated/prisma/client';

/**
 * Zod schema for creating an invitation
 */
export const createInvitationSchema = z.object({
  email: z.string().email('Valid email address is required').toLowerCase().trim(),
  name: z.string().trim().min(1, 'Name cannot be empty').optional(),
  role: z.union([z.nativeEnum(UserRole), z.string()]).default(UserRole.OPERATOR),
  roleId: z.string().optional(),
  roleType: z.string().optional(),
  tenantId: z.string().optional(),
  scopeType: z.nativeEnum(ScopeType).optional(),
  scopeId: z.string().optional(),
  locationMappings: z
    .array(
      z.object({
        companyId: z.string().nullable().optional(),
        tenantId: z.string().nullable().optional(),
        zoneId: z.string().nullable().optional(),
        tenantAreaId: z.string().nullable().optional(),
        siteId: z.number().int().positive().nullable().optional(),
        areaId: z.number().int().positive().nullable().optional(),
        assetId: z.string().nullable().optional(),
        deviceId: z.number().int().positive().nullable().optional(),
      })
    )
    .optional(),
  zoneLocations: z.never({ message: 'zoneLocations is deprecated and rejected. Use locationMappings instead.' }).optional(),
  expirationDays: z.number().int().min(1).max(30).default(7),
  message: z.string().max(500).optional(),
});

export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;

/**
 * Zod schema for accepting an invitation
 */
export const acceptInvitationSchema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;

/**
 * Zod schema for querying invitations
 */
export const invitationQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  search: z.string().optional(),
  tenantId: z.string().optional(),
  status: z.nativeEnum(UserStatus).optional(),
});

export type InvitationQueryParams = z.infer<typeof invitationQuerySchema>;

/**
 * Invitation item view model
 */
export interface InvitationItem {
  id: string;
  userId: string;
  email: string;
  name: string;
  role: UserRole;
  roleId: string | null;
  tenantId: string | null;
  status: UserStatus;
  expiresAt: Date | null;
  createdAt: Date;
}
