import { z } from 'zod';
import { ZoneStatus, BMSServiceTemplate } from '../../generated/prisma/client';
import { strictCuidString } from '../../common/utils/dto-validators';

/**
 * Create Zone DTO
 */
export const createZoneSchema = z.object({
  tenantId: strictCuidString,
  name: z.string().min(1, 'Name is required').max(255),
  region: z.string().optional().nullable(),
  timezone: z.string().default('Asia/Kolkata'),
  country: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  
  // Features (inherit from tenant + override)
  features: z.record(z.string(), z.boolean()).optional(),
  
  // BMS Service
  dashboardTemplate: z.nativeEnum(BMSServiceTemplate).default(BMSServiceTemplate.V1),
  
  // Status
  status: z.nativeEnum(ZoneStatus).default(ZoneStatus.ACTIVE),
});

/**
 * Update Zone DTO
 */
export const updateZoneSchema = createZoneSchema.omit({ tenantId: true }).partial();

/**
 * Zone Response DTO
 */
export const zoneResponseSchema = z.object({
  id: z.string(),
  tenantId: z.string(),
  name: z.string(),
  region: z.string().nullable(),
  timezone: z.string(),
  country: z.string().nullable(),
  description: z.string().nullable(),
  features: z.record(z.string(), z.boolean()).nullable(),
  dashboardTemplate: z.nativeEnum(BMSServiceTemplate),
  status: z.nativeEnum(ZoneStatus),
  createdAt: z.date(),
  updatedAt: z.date(),
  deletedAt: z.date().nullable(),
  _count: z.object({
    tenantAreas: z.number(),
    sites: z.number(),
  }).optional(),
});

export type CreateZoneInput = z.input<typeof createZoneSchema>;
export type UpdateZoneInput = z.input<typeof updateZoneSchema>;
export type ZoneResponse = z.infer<typeof zoneResponseSchema>;