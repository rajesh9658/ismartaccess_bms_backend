import { z } from 'zod';
import { AreaStatus, BMSServiceTemplate } from '../../generated/prisma/client';
import { strictCuidString } from '../../common/utils/dto-validators';

/**
 * Create Area DTO
 */
export const createTenantAreaSchema = z.object({
  tenantId: strictCuidString.optional(),
  zoneId: strictCuidString.optional(),
  name: z.string().min(1, 'Name is required').max(255),
  description: z.string().optional().nullable(),
  
  // Features (inherit from zone + tenant)
  features: z.record(z.string(), z.boolean()).optional(),
  
  // BMS Service
  dashboardTemplate: z.nativeEnum(BMSServiceTemplate).default(BMSServiceTemplate.V1),
  
  // Status
  status: z.nativeEnum(AreaStatus).default(AreaStatus.ACTIVE),
});

/**
 * Update Area DTO
 */
export const updateTenantAreaSchema = createTenantAreaSchema.partial();

/**
 * Area Response DTO
 */
export const tenantAreaResponseSchema = z.object({
  id: z.string(),
  tenantId: z.string(),
  zoneId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  features: z.record(z.string(), z.boolean()).nullable(),
  dashboardTemplate: z.nativeEnum(BMSServiceTemplate),
  status: z.nativeEnum(AreaStatus),
  createdAt: z.date(),
  updatedAt: z.date(),
  deletedAt: z.date().nullable(),
  _count: z.object({
    sites: z.number(),
  }).optional(),
});

export type CreateTenantAreaInput = z.input<typeof createTenantAreaSchema>;
export type UpdateTenantAreaInput = z.input<typeof updateTenantAreaSchema>;
export type TenantAreaResponse = z.infer<typeof tenantAreaResponseSchema>;