import { z } from 'zod';

/**
 * DTOs for Site module
 * All request bodies validated with Zod
 */

// Create Site request schema
export const createSiteSchema = z.object({
  sochiotLocationId: z.number().int().positive('sochiotLocationId must be positive integer'),
  organizationId: z.number().int().positive('organizationId must be positive integer'),
  organizationType: z.string().min(1, 'organizationType is required').max(255).optional().nullable(),
  name: z.string().min(1, 'Name is required').max(255),
  address: z.string().optional().nullable(),
  city: z.string().optional().nullable(),
  state: z.string().optional().nullable(),
  pincode: z.string().optional().nullable(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  contacts: z.array(
    z.object({
      name: z.string().min(1, 'Name is required').max(255),
      phone: z.string().min(1, 'Phone is required').max(255),
      email: z.string().email('Invalid email').optional().nullable(),
    })
  ).optional().nullable(),
  featurePermissions: z.array(
    z.object({
      name: z.string().min(1, 'Name is required').max(255),
      value: z.boolean().default(true),
    })
  ).optional().nullable(),
  timezone: z.string().default('Asia/Kolkata'),
  isActive: z.boolean().default(true),
});

// Update Site request schema (all fields optional)
export const updateSiteSchema = createSiteSchema.partial();

// Type inference
export type CreateSiteInput = z.infer<typeof createSiteSchema>;
export type UpdateSiteInput = z.infer<typeof updateSiteSchema>;

