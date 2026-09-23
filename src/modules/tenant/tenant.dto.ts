import { z } from 'zod';
import { SubscriptionType, SubscriptionPeriod, TenantStatus, BMSServiceTemplate } from '../../generated/prisma/client';
import { optionalSochiotInt, strictCuidString } from '../../common/utils/dto-validators';

/**
 * Create Tenant DTO
 */
export const createTenantSchema = z.object({
  companyId: strictCuidString,
  name: z.string().min(1, 'Name is required').max(255),
  email: z.string().email('Invalid email format'),
  phone: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  
  // Subscription
  subscription: z.nativeEnum(SubscriptionType).default(SubscriptionType.BASIC),
  subscriptionPeriod: z.nativeEnum(SubscriptionPeriod).default(SubscriptionPeriod.MONTHLY),
  licenseValidity: z.string().datetime().optional().nullable(),
  
  // Sochiot mapping
  sochiotOrgId: optionalSochiotInt,
  
  // Features
  features: z.object({
    alarm: z.boolean().default(true),
    reports: z.boolean().default(true),
    canMakeUser: z.boolean().default(true),
    dashboard: z.boolean().default(true),
    tickets: z.boolean().default(true),
    serviceHistory: z.boolean().default(true),
    dpr: z.boolean().default(false),
  }).default({
    alarm: true,
    reports: true,
    canMakeUser: true,
    dashboard: true,
    tickets: true,
    serviceHistory: true,
    dpr: false,
  }),
  
  // BMS Service Template
  dashboardTemplate: z.nativeEnum(BMSServiceTemplate).default(BMSServiceTemplate.V1),
  
  // Status
  status: z.nativeEnum(TenantStatus).default(TenantStatus.ACTIVE),
});

/**
 * Update Tenant DTO
 */
export const updateTenantSchema = createTenantSchema.partial();

/**
 * Tenant Response DTO
 */
export const tenantResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  subscription: z.nativeEnum(SubscriptionType),
  subscriptionPeriod: z.nativeEnum(SubscriptionPeriod),
  licenseValidity: z.date().nullable(),
  features: z.record(z.string(), z.boolean()),
  dashboardTemplate: z.nativeEnum(BMSServiceTemplate),
  status: z.nativeEnum(TenantStatus),
  sochiotOrgId: z.number().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
  deletedAt: z.date().nullable(),
  _count: z.object({
    zones: z.number(),
    sites: z.number(),
    users: z.number(),
  }).optional(),
});

export type CreateTenantInput = z.input<typeof createTenantSchema>;
export type CreateTenantOutput = z.infer<typeof createTenantSchema>;
export type UpdateTenantInput = z.input<typeof updateTenantSchema>;
export type UpdateTenantOutput = z.infer<typeof updateTenantSchema>;
export type TenantResponse = z.infer<typeof tenantResponseSchema>;