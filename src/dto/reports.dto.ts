import { z } from 'zod';
import { SnapshotInterval } from '../generated/prisma/client';

/**
 * Validator schema for reports queries
 */
export const reportQuerySchema = z.object({
  deviceId: z.preprocess(
    (val) => (val ? Number(val) : undefined),
    z.number().int().positive('deviceId must be a positive integer')
  ),
  startDate: z.string().datetime({ message: 'startDate must be a valid ISO datetime' }).transform((val) => new Date(val)),
  endDate: z.string().datetime({ message: 'endDate must be a valid ISO datetime' }).transform((val) => new Date(val)),
  interval: z.nativeEnum(SnapshotInterval).default(SnapshotInterval.HOURLY),
  format: z.enum(['csv', 'excel', 'xlsx']).optional(),
  dgReportType: z.enum(['summary', 'parameters']).default('summary'),
});

export type ReportQueryParams = z.infer<typeof reportQuerySchema>;
