import { z } from 'zod';
import { CompanyStatus } from '../../generated/prisma/client';
import { optionalSochiotInt } from '../../common/utils/dto-validators';

/**
 * Create Company DTO
 */
export const createCompanySchema = z.object({
  name: z.string().min(1, 'Company name is required'),
  code: z.string().optional(),
  email: z.string().email('Invalid email address').optional().or(z.literal('')),
  phone: z.string().optional(),
  address: z.string().optional(),
  sochiotOrgId: optionalSochiotInt,
  status: z.nativeEnum(CompanyStatus).default(CompanyStatus.ACTIVE),
});

/**
 * Update Company DTO
 */
export const updateCompanySchema = createCompanySchema.partial();

/**
 * Company Response DTO
 */
export const companyResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  code: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  sochiotOrgId: z.number().nullable(),
  status: z.nativeEnum(CompanyStatus),
  createdAt: z.date(),
  updatedAt: z.date(),
  deletedAt: z.date().nullable(),
});

export type CreateCompanyInput = z.input<typeof createCompanySchema>;
export type CreateCompanyOutput = z.infer<typeof createCompanySchema>;
export type UpdateCompanyInput = z.input<typeof updateCompanySchema>;
export type UpdateCompanyOutput = z.infer<typeof updateCompanySchema>;
export type CompanyResponse = z.infer<typeof companyResponseSchema>;
