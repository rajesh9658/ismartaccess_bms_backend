import { z } from 'zod';

/**
 * DTOs for Command module
 */

// Send command request schema
export const sendCommandSchema = z.object({
  fieldKey: z.string().min(1, 'fieldKey is required'),
  commandValue: z.string().min(1, 'commandValue is required'),
  metadata: z.record(z.string(), z.unknown()).optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

// Command query params
export const commandQuerySchema = z.object({
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  status: z.enum(['SENT', 'ACKNOWLEDGED', 'FAILED', 'UNKNOWN']).optional(),
  page: z.string().optional(),
  pageSize: z.string().optional(),
});

export type SendCommandInput = z.infer<typeof sendCommandSchema>;
export type CommandQueryParams = z.infer<typeof commandQuerySchema>;

