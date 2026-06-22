import { z } from 'zod';

/**
 * User DTOs for BMS user management with Sochiot integration
 */

// Zone location schema for Sochiot user creation
// Valid Sochiot roleType values for the /api/auth-engine/user/{roleType} endpoint
export const VALID_ROLE_TYPES = ['SYSTEM', 'ORGANIZATION', 'INSTALLATION'] as const;
export type RoleType = typeof VALID_ROLE_TYPES[number];

export const zoneLocationSchema = z.object({
  zoneNodeType: z.enum(['ROOT', 'CLIENT', 'COMPANY', 'CONSUMER', 'ZONE', 'LOCATION']),
  zoneNodeId: z.union([z.string(), z.number()]).transform(val => String(val)),
});

// Create user schema (BMS + Sochiot)
export const createUserSchema = z.object({
  name: z.string().min(1).max(255),
  email: z.string().email(),
  roleId: z.number().int().positive('Role ID is required'),
  enabled: z.boolean().default(true),
  siteId: z.number().int().positive().optional(),
  // Dynamic roleType - determines which Sochiot endpoint to call: /api/auth-engine/user/{roleType}
  user_type: z.enum(VALID_ROLE_TYPES).default('SYSTEM'),
  zoneLocations: z.array(zoneLocationSchema).optional().default([]),
  featurePermissions: z.record(z.string(), z.boolean()).optional().default({}),
});

// Update user schema
export const updateUserSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  email: z.string().email().optional(),
  roleId: z.number().int().positive().optional(),
  siteId: z.number().int().positive().optional(),
  enabled: z.boolean().optional(),
  // Dynamic roleType - determines which Sochiot endpoint to call
  user_type: z.enum(VALID_ROLE_TYPES).optional(),
  zoneLocations: z.array(zoneLocationSchema).optional(),
  featurePermissions: z.record(z.string(), z.boolean()).optional(),
});

// User query params
export const userQuerySchema = z.object({
  search: z.string().optional(),
  roleId: z.number().int().optional(),
  siteId: z.number().int().optional(),
  enabled: z.boolean().optional(),
  page: z.string().optional(),
  pageSize: z.string().optional(),
});

// Sochiot role response
export const sochiotRoleSchema = z.object({
  id: z.number(),
  name: z.string(),
  description: z.string().optional(),
  roleType: z.string(),
  organizationId: z.number(),
  organizationType: z.string(),
  predefined: z.boolean(),
});

// Sochiot user creation response
export const sochiotUserResponseSchema = z.object({
  id: z.number(),
  name: z.string(),
  email: z.string(),
  enabled: z.boolean(),
  role: z.object({
    id: z.number(),
    name: z.string(),
  }),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type UserQueryParams = z.infer<typeof userQuerySchema>;
export type SochiotRole = z.infer<typeof sochiotRoleSchema>;
export type SochiotUserResponse = z.infer<typeof sochiotUserResponseSchema>;