import { z } from 'zod';
import { DeviceCategory, FunctionalSystem } from '../../generated/prisma/client';

/**
 * DTOs for DeviceProfile module
 * Super admin only operations
 */

// Field mapping schema
const fieldMappingSchema = z.object({
  displayName: z.string().min(1),
  unit: z.string().nullable().optional(),
  dataType: z.enum(['FLOAT', 'INTEGER', 'BOOLEAN', 'STRING', 'ENUM']),
  isCommand: z.boolean().default(false),
  graphable: z.boolean().default(true),
  isTelemetry: z.boolean().default(true),
  isCumulative: z.boolean().default(false),
  displayOrder: z.number().int().default(0),
  enumValues: z.array(z.string()).default([]),
});

// Threshold schema for a single field
const fieldThresholdSchema = z.object({
  warningHigh: z.number().optional(),
  criticalHigh: z.number().optional(),
  warningLow: z.number().optional(),
  criticalLow: z.number().optional(),
});

// Dashboard config schema
const dashboardConfigSchema = z.object({
  primaryField: z.string().optional(),
  statusField: z.string().optional(),
  gaugeFields: z.array(z.string()).optional(),
  chartFields: z.array(z.string()).optional(),
}).optional();

// Create DeviceProfile request schema
export const createProfileSchema = z.object({
  name: z.string().min(1, 'Name is required').max(255),
  category: z.nativeEnum(DeviceCategory),
  functionalSystem: z.nativeEnum(FunctionalSystem).default(FunctionalSystem.GENERIC),
  description: z.string().optional().nullable(),
  fieldMappings: z.record(z.string(), fieldMappingSchema),
  defaultThresholds: z.record(z.string(), fieldThresholdSchema).default({}),
  dashboardConfig: dashboardConfigSchema,
  isActive: z.boolean().default(true),
});


export const enumValuesResponseSchema = z.object({
  deviceCategories: z.array(
    z.object({
      name: z.string(),
      displayName: z.string(),
    })
  ),
  functionalSystems: z.array(
    z.object({
      name: z.string(),
      displayName: z.string(),
    })
  ),
});

//the endpoint to get the enums 
export type EnumValuesResponse = z.infer<typeof enumValuesResponseSchema>;
// Update DeviceProfile request schema (all fields optional)
export const updateProfileSchema = createProfileSchema.partial();

export type CreateProfileInput = z.infer<typeof createProfileSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export function getEnumDisplayName(enumValue: string): string {
  return enumValue
    .split('_')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}
