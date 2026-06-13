import { z } from 'zod';
import { ReportType, ReportScope, FunctionalSystem } from '../../generated/prisma/client';

/**
 * DTOs for Report module
 */

// Create Report request schema
export const createReportSchema = z.object({
  title: z.string().min(1, 'Title is required').max(255),
  reportType: z.nativeEnum(ReportType),
  scope: z.nativeEnum(ReportScope),
  scopeEntityId: z.string().min(1, 'Scope entity ID is required'),
  functionalSystem: z.nativeEnum(FunctionalSystem).optional(),
  periodStart: z.string().datetime(),
  periodEnd: z.string().datetime(),
});

// Report query params
export const reportQuerySchema = z.object({
  reportType: z.nativeEnum(ReportType).optional(),
  status: z.enum(['PENDING', 'GENERATING', 'READY', 'FAILED']).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  page: z.string().optional(),
  pageSize: z.string().optional(),
});

export type CreateReportInput = z.infer<typeof createReportSchema>;
export type ReportQueryParams = z.infer<typeof reportQuerySchema>;