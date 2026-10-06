import { z } from 'zod';
import { SnapshotInterval } from '../generated/prisma/client';

/**
 * Validator schema for reports queries
 */
export const reportQuerySchema = z.object({
  deviceId: z.preprocess(
    (val) => {
      if (typeof val === 'string') {
        const cleaned = val.replace(/^["']|["']$/g, '');
        return cleaned ? Number(cleaned) : undefined;
      }
      return val ? Number(val) : undefined;
    },
    z.number().int().positive('deviceId must be a positive integer').optional()
  ),
  siteId: z.preprocess(
    (val) => {
      if (typeof val === 'string') {
        const cleaned = val.replace(/^["']|["']$/g, '');
        return cleaned ? Number(cleaned) : undefined;
      }
      return val ? Number(val) : undefined;
    },
    z.number().int().positive('siteId must be a positive integer').optional()
  ),
  startDate: z.preprocess(
    (val) => typeof val === 'string' ? val.replace(/^["']|["']$/g, '') : val,
    z.string().datetime({ message: 'startDate must be a valid ISO datetime' }).transform((val) => new Date(val))
  ),
  endDate: z.preprocess(
    (val) => typeof val === 'string' ? val.replace(/^["']|["']$/g, '') : val,
    z.string().datetime({ message: 'endDate must be a valid ISO datetime' }).transform((val) => new Date(val))
  ),
  interval: z.preprocess(
    (val) => typeof val === 'string' ? val.replace(/^["']|["']$/g, '') : val,
    z.nativeEnum(SnapshotInterval).default(SnapshotInterval.HOURLY)
  ),
  format: z.preprocess(
    (val) => typeof val === 'string' ? val.replace(/^["']|["']$/g, '') : val,
    z.enum(['csv', 'excel', 'xlsx']).optional()
  ),
  dgReportType: z.preprocess(
    (val) => typeof val === 'string' ? val.replace(/^["']|["']$/g, '') : val,
    z.enum(['summary', 'parameters']).default('summary')
  ),
});

export type ReportQueryParams = z.infer<typeof reportQuerySchema>;

