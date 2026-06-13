import { z } from 'zod';

/**
 * DTOs for DG (Diesel Generator) module
 */

// Start DG session request schema
export const startDgSessionSchema = z.object({
  notes: z.string().optional().nullable(),
});

// Stop DG session request schema
export const stopDgSessionSchema = z.object({
  fuelConsumedLitres: z.number().positive('Fuel consumed must be positive'),
  dieselRatePerLitre: z.number().positive('Diesel rate must be positive'),
  generatedUnits: z.number().nonnegative('Generated units must be non-negative'),
  avgLoadKw: z.number().nonnegative().optional(),
  peakLoadKw: z.number().nonnegative().optional(),
  notes: z.string().optional().nullable(),
});

// Analytics query params
export const dgAnalyticsQuerySchema = z.object({
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  page: z.string().optional(),
  pageSize: z.string().optional(),
  deviceId: z.coerce.number().int().optional(),
});

export type StartDgSessionInput = z.infer<typeof startDgSessionSchema>;
export type StopDgSessionInput = z.infer<typeof stopDgSessionSchema>;
export type DgAnalyticsQueryParams = z.infer<typeof dgAnalyticsQuerySchema>;