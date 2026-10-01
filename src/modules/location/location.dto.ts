import { z } from 'zod';

/**
 * Supported spatial hierarchy node types
 */
export type LocationNodeType =
  | 'TENANT'
  | 'ZONE'
  | 'AREA'
  | 'SITE'
  | 'BUILDING'
  | 'ASSET'
  | 'FLOOR'
  | 'ROOM'
  | 'EQUIPMENT';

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
  children?: LocationTreeNode[];
}

/**
 * Query schema for location tree
 */
export const locationTreeQuerySchema = z.object({
  tenantId: z.string().optional(),
});

export type LocationTreeQueryParams = z.infer<typeof locationTreeQuerySchema>;
