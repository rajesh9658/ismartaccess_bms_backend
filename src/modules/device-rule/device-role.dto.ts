import { z } from 'zod';

/**
 * DTOs for Rule module
 */

// Field update schema (what frontend sends)
export const ruleFieldUpdateSchema = z.object({
  id: z.number().int(), // moduleFieldMappingId (e.g., 28135)
  currentValue: z.string().nullable(),
});

// Full rule update payload from frontend
export const ruleSyncPayloadSchema = z.object({
  name: z.string().min(1),
  id: z.number().int(), // moduleId (e.g., 4583)
  fieldCOS: z.array(ruleFieldUpdateSchema),
});

// Frontend request schema
export const syncRuleRequestSchema = z.object({
  ruleId: z.number().int().positive(),
  fields: z.array(
    z.object({
      fieldName: z.string().min(1),
      value: z.string().nullable(),
    })
  ),
});

export type RuleFieldUpdate = z.infer<typeof ruleFieldUpdateSchema>;
export type RuleSyncPayload = z.infer<typeof ruleSyncPayloadSchema>;
export type SyncRuleRequest = z.infer<typeof syncRuleRequestSchema>;