import { z } from 'zod';
import { AssetType, AssetStatus } from '../../generated/prisma/client';

/**
 * Create Asset DTO
 */
export const createAssetSchema = z.object({
  siteId: z.coerce.number().int().positive().optional(),
  name: z.string().min(1, 'Name is required').max(255),
  assetType: z.nativeEnum(AssetType),
  description: z.string().optional().nullable(),
  
  // Hierarchical structure
  parentId: z.string().optional().nullable(),
  parentAssetId: z.string().optional().nullable(), // Backwards compatibility
  order: z.number().int().default(0).optional(),
  
  // Flexible metadata
  metadata: z.record(z.string(), z.unknown()).optional().nullable(),
  
  // Asset metadata
  status: z.nativeEnum(AssetStatus).default(AssetStatus.ACTIVE),
  installDate: z.string().datetime().optional().nullable(),
  installBy: z.string().optional().nullable(),
  lastVisitDate: z.string().datetime().optional().nullable(),
  firmware: z.string().optional().nullable(),
  serialNumber: z.string().optional().nullable(),
  
  // Sochiot mapping
  sochiotDeviceIds: z.array(z.number().int()).default([]),
  
  // Widget configuration
  widgetConfig: z.record(z.string(), z.unknown()).optional(),
});

/**
 * Update Asset DTO
 */
export const updateAssetSchema = createAssetSchema.partial();

/**
 * Asset Response DTO
 */
export const assetResponseSchema = z.object({
  id: z.string(),
  siteId: z.number(),
  name: z.string(),
  assetType: z.nativeEnum(AssetType),
  description: z.string().nullable(),
  parentId: z.string().nullable(),
  depth: z.number().int(),
  path: z.string().nullable(),
  order: z.number().int(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  status: z.nativeEnum(AssetStatus),
  installDate: z.date().nullable(),
  installBy: z.string().nullable(),
  lastVisitDate: z.date().nullable(),
  firmware: z.string().nullable(),
  serialNumber: z.string().nullable(),
  sochiotDeviceIds: z.array(z.number()),
  widgetConfig: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
  deletedAt: z.date().nullable(),
  parent: z.object({
    id: z.string(),
    name: z.string(),
    assetType: z.nativeEnum(AssetType),
  }).optional().nullable(),
  children: z.array(z.any()).optional(),
  devices: z.array(z.any()).optional(),
  _count: z.object({
    children: z.number(),
    devices: z.number(),
  }).optional(),
});

export type CreateAssetInput = z.infer<typeof createAssetSchema>;
export type UpdateAssetInput = z.infer<typeof updateAssetSchema>;
export type AssetResponse = z.infer<typeof assetResponseSchema>;

/**
 * Asset query params
 */
export const assetQuerySchema = z.object({
  siteId: z.coerce.number().int().positive().optional(),
  assetType: z.nativeEnum(AssetType).optional(),
  status: z.nativeEnum(AssetStatus).optional(),
  search: z.string().optional(),
  parentId: z.string().optional(),
  parentAssetId: z.string().optional(), // Backwards compatibility
  depth: z.coerce.number().int().optional(),
  minDepth: z.coerce.number().int().optional(),
  maxDepth: z.coerce.number().int().optional(),
  pathPrefix: z.string().optional(),
  includeChildren: z.coerce.boolean().default(false),
});

export type AssetQueryParams = z.infer<typeof assetQuerySchema>;