import { z } from 'zod';
import { DeviceCategory } from '../../generated/prisma/client';

/**
 * DTOs for Device module
 */

// Create Device request schema
export const createDeviceSchema = z.object({
  sochiotDeviceId: z.number().int().positive('sochiotDeviceId must be positive integer'),
  sochiotPanelId: z.number().int().optional().nullable(),
  sochiotModuleId: z.number().int().optional().nullable(),
  name: z.string().min(1, 'Name is required').max(255),
  description: z.string().optional().nullable(),
  serialNumber: z.string().optional().nullable(),
  category: z.nativeEnum(DeviceCategory),
  profileId: z.string().min(1, 'Profile ID is required'),
  areaId: z.coerce.number().int().optional().nullable(),
  buildingId: z.coerce.number().int().optional().nullable(),
  energyGroupId: z.coerce.number().int().optional().nullable(),
  displayOrder: z.number().int().min(0).default(0),
  isActive: z.boolean().default(true),
  installedAt: z.string().datetime().optional().nullable(),
});

// Update Device request schema (all fields optional)
export const updateDeviceSchema = createDeviceSchema.partial();

// Update thresholds request schema
export const updateThresholdsSchema = z.object({
  thresholds: z.record(z.string(), z.object({
    warningHigh: z.number().optional().nullable(),
    criticalHigh: z.number().optional().nullable(),
    warningLow: z.number().optional().nullable(),
    criticalLow: z.number().optional().nullable(),
  })),
});

// Query params for device list
export const deviceQuerySchema = z.object({
  category: z.nativeEnum(DeviceCategory).optional(),
  areaId: z.coerce.number().int().optional(),
  buildingId: z.coerce.number().int().optional(),
  functionalSystem: z.string().optional(),
  isActive: z.boolean().optional(),
  search: z.string().optional(),
});

// Audit log query params
export const auditLogQuerySchema = z.object({
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  source: z.enum(['USER', 'RULE_ENGINE', 'SCHEDULE', 'SYSTEM']).optional(),
  page: z.string().optional(),
  pageSize: z.string().optional(),
});

export type CreateDeviceInput = z.infer<typeof createDeviceSchema>;
export type UpdateDeviceInput = z.infer<typeof updateDeviceSchema>;
export type UpdateThresholdsInput = z.infer<typeof updateThresholdsSchema>;
export type DeviceQueryParams = z.infer<typeof deviceQuerySchema>;
export type AuditLogQueryParams = z.infer<typeof auditLogQuerySchema>;

