import { z } from 'zod';
import { SnapshotInterval } from '../../generated/prisma/client';

/**
 * DTOs for Telemetry module
 */

// Snapshot query params
export const snapshotQuerySchema = z.object({
  fieldKey: z.string().min(1).optional(),
  settingId: z.coerce.number().int().positive().optional(),
  settingIds: z.string().optional(),
  interval: z.nativeEnum(SnapshotInterval).default(SnapshotInterval.HOURLY),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(5000).default(2000),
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



// Snapshot resync body params
export const resyncTelemetrySchema = z.object({
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  excludeModuleIds: z.array(z.number().int()).optional().default([]),
  limit: z.number().int().min(1).max(10000).optional().default(1000),
});

export type ResyncTelemetryInput = z.infer<typeof resyncTelemetrySchema>;
export type SnapshotQueryParams = z.infer<typeof snapshotQuerySchema>;
export type EnergySummaryQueryParams = z.infer<typeof energySummaryQuerySchema>;

