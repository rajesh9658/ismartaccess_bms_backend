import { z } from 'zod';
import { SnapshotInterval } from '../../generated/prisma/client';

/**
 * DTOs for Telemetry module
 */

// Snapshot query params
export const snapshotQuerySchema = z.object({
  fieldKey: z.string().min(1, 'fieldKey is required'),
  interval: z.nativeEnum(SnapshotInterval).default(SnapshotInterval.HOURLY),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});

// Energy summary query params
export const energySummaryQuerySchema = z.object({
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});

// Area summary params
export const areaSummaryParamsSchema = z.object({
  areaId: z.coerce.number().int().min(1),
});

// System summary params
export const systemSummaryParamsSchema = z.object({
  functionalSystem: z.string().min(1),
});

export type SnapshotQueryParams = z.infer<typeof snapshotQuerySchema>;
export type EnergySummaryQueryParams = z.infer<typeof energySummaryQuerySchema>;

