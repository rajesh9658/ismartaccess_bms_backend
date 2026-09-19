import { z } from 'zod';
import { SnapshotInterval } from '../../generated/prisma/client';

/**
 * DTOs for Telemetry module
 */

// Snapshot query params
export const snapshotQuerySchema = z.object({
  fieldKey: z.string().min(1).optional(),
  settingId: z.coerce.number().int().positive().optional(),
  interval: z.nativeEnum(SnapshotInterval).default(SnapshotInterval.HOURLY),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
}).refine(data => !!(data.fieldKey || data.settingId), {
  message: 'Either fieldKey or settingId must be provided',
});

// Energy summary query params
export const energySummaryQuerySchema = z.object({
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
});

// Area summary params
export const areaSummaryParamsSchema = z.object({
  areaId: z.coerce.number().int().min(1),
});

// System summary params
export const systemSummaryParamsSchema = z.object({
  functionalSystem: z.string().min(1),
});



/**
 * DTOs for Raw Telemetry module
 */

// Resync query params
export const resyncTelemetrySchema = z.object({
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  excludeModuleIds: z.array(z.number().int()).optional().default([]),
  limit: z.number().int().min(1).max(10000).optional().default(1000),
});

// Raw telemetry query params
export const rawTelemetryQuerySchema = z.object({
  deviceId: z.number().int().optional(),
  moduleId: z.number().int().optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  page: z.string().optional(),
  pageSize: z.string().optional(),
});

// Module IDs to exclude (configurable)
export const EXCLUDED_MODULE_TYPES = [
  'Status',
  'Reset',
  'M9',
  'M10',
  'WRITE',
  // Add more module names to exclude as needed
];

export type ResyncTelemetryInput = z.infer<typeof resyncTelemetrySchema>;
export type RawTelemetryQueryParams = z.infer<typeof rawTelemetryQuerySchema>;

export type SnapshotQueryParams = z.infer<typeof snapshotQuerySchema>;
export type EnergySummaryQueryParams = z.infer<typeof energySummaryQuerySchema>;

