import { z } from 'zod';

export const createRoleSchema = z.object({
  name: z.string().min(1, 'Role name is required').max(100).trim(),
  description: z.string().max(255).optional().nullable(),
  permissionCodes: z
    .array(z.string().min(1))
    .min(1, 'At least one permission code is required'),
  tenantId: z.string().optional().nullable(),
  companyId: z.string().optional().nullable(),
});

export type CreateRoleInput = z.infer<typeof createRoleSchema>;

export const updateRoleSchema = z.object({
  name: z.string().min(1).max(100).trim().optional(),
  description: z.string().max(255).optional().nullable(),
  permissionCodes: z
    .array(z.string().min(1))
    .min(1, 'If permissionCodes is provided, at least one code is required')
    .optional(),
});

export type UpdateRoleInput = z.infer<typeof updateRoleSchema>;

export const cloneRoleSchema = z.object({
  name: z
    .string()
    .min(1, 'Explicit role name is required for cloning')
    .max(100)
    .trim(),
  description: z.string().max(255).optional().nullable(),
});

export type CloneRoleInput = z.infer<typeof cloneRoleSchema>;
