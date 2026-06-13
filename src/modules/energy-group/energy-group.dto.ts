import { z } from 'zod';

/**
 * DTOs for EnergyGroup module
 */

// Create EnergyGroup request schema
export const createEnergyGroupSchema = z.object({
  name: z.string().min(1, 'Name is required').max(255),
  description: z.string().optional().nullable(),
  displayOrder: z.number().int().min(0).default(0),
});

// Update EnergyGroup request schema (all fields optional)
export const updateEnergyGroupSchema = createEnergyGroupSchema.partial();

export type CreateEnergyGroupInput = z.infer<typeof createEnergyGroupSchema>;
export type UpdateEnergyGroupInput = z.infer<typeof updateEnergyGroupSchema>;

