import { z } from 'zod';
import { UserRole, UserStatus, ScopeType, AccessLevel } from '../../generated/prisma/client';
import { optionalSochiotInt, strictCuidString } from '../../common/utils/dto-validators';

/**
 * User DTOs for BMS user management with multi-tenant scoping
 */

// Valid Sochiot roleType values for the /api/auth-engine/user/{roleType} endpoint
export const VALID_ROLE_TYPES = ['SYSTEM', 'ORGANIZATION', 'INSTALLATION'] as const;
export type RoleType = typeof VALID_ROLE_TYPES[number];

export const zoneLocationSchema = z.object({
  zoneNodeType: z.enum(['ROOT', 'CLIENT', 'COMPANY', 'CONSUMER', 'ZONE', 'LOCATION', 'SITE', 'ASSET', 'BUILDING', 'FLOOR', 'ROOM']),
  zoneNodeId: z.union([z.string(), z.number()]).transform(val => String(val)),
});

export const featureAccessSchema = z.union([
  z.boolean(),
  z.string(),
  z.object({
    read: z.boolean().optional().default(false),
    write: z.boolean().optional().default(false),
  }).passthrough(),
]);

export const locationMappingSchema = z.object({
  companyId: z.string().nullable().optional(),
  tenantId: z.string().nullable().optional(),
  zoneId: z.string().nullable().optional(),
  tenantAreaId: z.string().nullable().optional(),
  siteId: z.number().int().positive().nullable().optional(),
  areaId: z.number().int().positive().nullable().optional(),
  assetId: z.string().nullable().optional(),
  deviceId: z.number().int().positive().nullable().optional(),
});

// Create user schema
export const createUserSchema = z.object({
  name: z.string().min(1).max(255),
  email: z.string().email(),
  password: z.string().min(6).optional(),
  phone: z.string().optional().nullable(),
  employeeId: z.string().optional().nullable(),
  
  // Role & Scoping
  role: z.union([z.nativeEnum(UserRole), z.string()]).default(UserRole.VIEWER),
  roleType: z.string().optional(),
  permissions: z.any().optional(),
  scopeType: z.nativeEnum(ScopeType).optional(),
  scopeId: z.string().optional(),
  scopedRoles: z.record(z.string(), z.string()).optional(),
  
  // Access & Features
  access: z.nativeEnum(AccessLevel).default(AccessLevel.BOTH),
  features: z.record(z.string(), z.any()).optional().default({}),
  preferredView: z.string().optional(),
  
  // Status
  status: z.nativeEnum(UserStatus).default(UserStatus.ACTIVE),
  
  // Optional Sochiot integration / BMS Role ID
  roleId: z.union([optionalSochiotInt, z.string()]).optional(),
  bmsRoleId: z.string().optional(),
  user_type: z.enum(VALID_ROLE_TYPES).default('SYSTEM').optional(),
  locationMappings: z.array(locationMappingSchema).optional(),
  zoneLocations: z.never({ message: 'zoneLocations is deprecated and rejected. Use locationMappings instead.' }).optional(),
  
  // BMS specific – organization membership (mutually exclusive; tenant takes priority)
  companyId: z.string().min(1).optional(), // user belongs to this company (scopeType=COMPANY)
  tenantId: z.string().min(1).optional(),  // user belongs to this tenant  (scopeType=TENANT)
  siteId: optionalSochiotInt,
}).passthrough();

// Update user schema
export const updateUserSchema = createUserSchema.partial().passthrough();

// Bulk import schema (capped at 250 users per batch to prevent heap exhaustion)
export const bulkImportSchema = z.object({
  users: z
    .array(createUserSchema)
    .min(1, 'At least one user is required for bulk import')
    .max(250, 'Cannot import more than 250 users in a single batch'),
});

// User query params
export const userQuerySchema = z.object({
  search: z.string().optional(),
  role: z.union([z.nativeEnum(UserRole), z.string()]).optional(),
  roleId: z.union([optionalSochiotInt, z.string()]).optional(),
  siteId: optionalSochiotInt,
  tenantId: strictCuidString.optional(),
  companyId: strictCuidString.optional(),
  scopeType: z.nativeEnum(ScopeType).optional(),
  scopeId: z.string().optional(),
  status: z.nativeEnum(UserStatus).optional(),
  enabled: z.boolean().optional(),
  page: z.string().optional(),
  pageSize: z.string().optional(),
});

// Sochiot role response
export const sochiotRoleSchema = z.object({
  id: optionalSochiotInt,
  name: z.string(),
  description: z.string().optional(),
  roleType: z.string(),
  organizationId: optionalSochiotInt,
  organizationType: z.string(),
  predefined: z.boolean(),
});

// Sochiot user creation response
export const sochiotUserResponseSchema = z.object({
  id: optionalSochiotInt,
  name: z.string(),
  email: z.string(),
  enabled: z.boolean(),
  role: z.object({
    id: optionalSochiotInt,
    name: z.string(),
  }),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type UserQueryParams = z.infer<typeof userQuerySchema>;
export type SochiotRole = z.infer<typeof sochiotRoleSchema>;
export type SochiotUserResponse = z.infer<typeof sochiotUserResponseSchema>;