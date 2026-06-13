import { z } from 'zod';
import { AreaScope, FunctionalSystem } from '../../generated/prisma/client';

/**
 * DTOs for Area module
 */

// Base object schema (without refinements) - used for partial()
const areaBaseSchema = z.object({
  scope: z.nativeEnum(AreaScope),
  functionalSystem: z.nativeEnum(FunctionalSystem).default(FunctionalSystem.GENERIC),
  name: z.string().min(1, 'Name is required').max(255),
  description: z.string().optional().nullable(),
  floorNumber: z.number().int().min(-10).optional().nullable(),
  buildingId: z.coerce.number().int().optional().nullable(),
  isActive: z.boolean().default(true),
  displayOrder: z.number().int().min(0).default(0),
});

// Create Area request schema (with validation refinement)
export const createAreaSchema = areaBaseSchema.refine(
  (data) => {
    // If scope is BUILDING, buildingId must be provided
    if (data.scope === 'BUILDING' && !data.buildingId) {
      return false;
    }
    // If scope is SITE, buildingId must be null
    if (data.scope === 'SITE' && data.buildingId) {
      return false;
    }
    return true;
  },
  {
    message: 'BUILDING scope requires buildingId, SITE scope requires buildingId to be null',
    path: ['scope'],
  }
);

// Update Area request schema (all fields optional - no refinement needed for partial updates)
export const updateAreaSchema = areaBaseSchema.partial();

export type CreateAreaInput = z.infer<typeof createAreaSchema>;
export type UpdateAreaInput = z.infer<typeof updateAreaSchema>;
