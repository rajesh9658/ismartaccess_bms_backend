import { z } from 'zod';
import { optionalSochiotInt, strictCuidString } from '../../common/utils/dto-validators';
import { SiteTemplate, SiteFeature } from './site.enums';

export { SiteTemplate, SiteFeature } from './site.enums';

/**
 * DTOs for Site module
 * All request bodies validated with Zod
 */

const baseSiteSchema = z.object({
  // Sochiot integer references (optional for modern multi-tenant sites)
  sochiotLocationId: optionalSochiotInt,
  organizationId: optionalSochiotInt,
  organizationType: z.string().min(1, 'organizationType is required').max(255).optional().nullable(),
  
  name: z.string().min(1, 'Name is required').max(255),
  address: z.string().optional().nullable(),
  city: z.string().optional().nullable(),
  state: z.string().optional().nullable(),
  pincode: z.string().optional().nullable(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  contacts: z.array(
    z.object({
      name: z.string().min(1, 'Name is required').max(255),
      phone: z.string().min(1, 'Phone is required').max(255),
      email: z.string().email('Invalid email').optional().nullable(),
    })
  ).optional().nullable(),
  selectedTemplates: z.array(z.nativeEnum(SiteTemplate)).optional().default([]),
  selectedFeatures: z.array(z.nativeEnum(SiteFeature)).optional().default([]),
  featurePermissions: z.union([
    z.array(
      z.object({
        name: z.string().min(1, 'Name is required').max(255),
        value: z.boolean().default(true),
      })
    ),
    z.record(z.string(), z.any()),
  ]).optional().nullable(),
  timezone: z.string().default('Asia/Kolkata'),
  isActive: z.boolean().default(true),
  status: z.string().optional(),
  
  // Multi-tenant hierarchy fields (CUID strings)
  tenantId: strictCuidString.optional().nullable(),
  zoneId: strictCuidString.optional().nullable(),
  areaId: strictCuidString.optional().nullable(),
  
  // Auto-create tenant/zone/area if not provided
  autoCreateHierarchy: z.boolean().default(false),
});

// Update Site request schema (all fields optional)
export const updateSiteSchema = baseSiteSchema.partial();

// Create Site request schema (requires tenantId, zoneId, and areaId unless autoCreateHierarchy is true)
export const createSiteSchema = baseSiteSchema.refine(
  (data) => data.autoCreateHierarchy || (Boolean(data.tenantId) && Boolean(data.zoneId) && Boolean(data.areaId)),
  {
    message: 'tenantId, zoneId, and areaId are required unless autoCreateHierarchy is true',
    path: ['tenantId'],
  }
);

// Site query params with multi-tenant filtering
export const siteQuerySchema = z.object({
  tenantId: strictCuidString.optional(),
  zoneId: strictCuidString.optional(),
  areaId: strictCuidString.optional(),
  isActive: z.boolean().optional(),
  search: z.string().optional(),
});

export type CreateSiteInput = z.infer<typeof createSiteSchema>;
export type UpdateSiteInput = z.infer<typeof updateSiteSchema>;
export type SiteQueryParams = z.infer<typeof siteQuerySchema>;