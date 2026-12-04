//src/modules/raw-telemetry/raw-telemetry.dto.ts

import { z } from 'zod';

/**
 * DTOs for Raw Telemetry module
 */

// Resync query params
export const resyncTelemetrySchema = z.object({
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  excludeModuleIds: z.array(z.number().int()).optional().default([]),
});

// Per-device resync params
export const resyncDeviceTelemetrySchema = z.object({
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  excludeModuleIds: z.array(z.number().int()).optional().default([]),
});

// Raw telemetry query params
export const rawTelemetryQuerySchema = z.object({
  deviceId: z.coerce.number().int().positive().optional(),
  moduleId: z.coerce.number().int().positive().optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  cursor: z.string().min(1).max(200).optional(),
  page: z.string().optional(),
  pageSize: z.string().optional(),
});

// Module IDs to exclude (configurable)
export const EXCLUDED_MODULE_TYPES = [
  'Status',
  'Reset',
  'M9',
  'M10',
];

export type ResyncTelemetryInput = z.infer<typeof resyncTelemetrySchema>;
export type ResyncDeviceTelemetryInput = z.infer<typeof resyncDeviceTelemetrySchema>;
export type RawTelemetryQueryParams = z.infer<typeof rawTelemetryQuerySchema>;
