import { z } from 'zod';

/**
 * Supported spatial and organizational hierarchy node types.
 * 
 * - Organizational levels: COMPANY, TENANT, ZONE, AREA (TenantArea), SITE
 * - Physical spatial & equipment levels: Derived exclusively from `Asset`
 *   (BUILDING, FLOOR, AREA, ROOM, CUBICLE, EQUIPMENT, MACHINE, LINE, PANEL, DG, LT_ROOM, PUMP_ROOM, OTHER, ASSET)
 * 
 * NOTE: Legacy `Building` model/table is DEPRECATED and intentionally excluded.
 */
export type LocationNodeType =
  // Organizational Hierarchy
  | 'COMPANY'
  | 'TENANT'
  | 'ZONE'
  | 'AREA'
  | 'SITE'
  // Physical Spatial & Asset Hierarchy (derived from Asset model)
  | 'BUILDING'
  | 'FLOOR'
  | 'ROOM'
  | 'CUBICLE'
  | 'EQUIPMENT'
  | 'MACHINE'
  | 'LINE'
  | 'PANEL'
  | 'DG'
  | 'LT_ROOM'
  | 'PUMP_ROOM'
  | 'OTHER'
  | 'ASSET';

/**
 * Explicit mapping between database AssetType and API LocationNodeType.
 * Preserves the granular asset classification without blind type casting.
 */
export function mapAssetTypeToLocationNodeType(assetType?: string | null): LocationNodeType {
  if (!assetType) return 'ASSET';
  
  switch (assetType.toUpperCase()) {
    case 'BUILDING':
      return 'BUILDING';
    case 'FLOOR':
      return 'FLOOR';
    case 'AREA':
      return 'AREA';
    case 'ROOM':
      return 'ROOM';
    case 'CUBICLE':
      return 'CUBICLE';
    case 'EQUIPMENT':
      return 'EQUIPMENT';
    case 'MACHINE':
      return 'MACHINE';
    case 'LINE':
      return 'LINE';
    case 'PANEL':
      return 'PANEL';
    case 'DG':
      return 'DG';
    case 'LT_ROOM':
      return 'LT_ROOM';
    case 'PUMP_ROOM':
      return 'PUMP_ROOM';
    case 'OTHER':
      return 'OTHER';
    default:
      return 'ASSET';
  }
}

/**
 * Unified hierarchical tree node
 */
export interface LocationTreeNode {
  id: string;
  name: string;
  type: LocationNodeType;
  parentId?: string | null;
  siteId?: number;
  sochiotLocationId?: number | null;
  address?: string | null;
  city?: string | null;
  assetType?: string | null;
  depth?: number;
  children?: LocationTreeNode[];
}

/**
 * Query schema for location tree.
 * Supports backward-compatible tenant-first querying or explicit Company-first tree.
 */
export const locationTreeQuerySchema = z.object({
  tenantId: z.string().optional(),
  companyId: z.string().optional(),
  includeCompany: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((val) => val === true || val === 'true'),
});

export type LocationTreeQueryParams = z.infer<typeof locationTreeQuerySchema>;

