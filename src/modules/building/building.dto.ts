import { z } from 'zod';

/**
 * DTOs for Building module
 */

// Create Building request schema
export const createBuildingSchema = z.object({
  name: z.string().min(1, 'Name is required').max(255),
  code: z.string().optional().nullable(),
  totalFloors: z.number().int().min(1).optional().nullable(),
  description: z.string().optional().nullable(),
  isActive: z.boolean().default(true),
  displayOrder: z.number().int().min(0).default(0),
});

// Update Building request schema (all fields optional)
export const updateBuildingSchema = createBuildingSchema.partial();

export type CreateBuildingInput = z.infer<typeof createBuildingSchema>;
export type UpdateBuildingInput = z.infer<typeof updateBuildingSchema>;

