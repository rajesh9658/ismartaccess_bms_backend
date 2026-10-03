# Location Tree — Implementation Plan

## Overview
This implementation plan outlines the architecture, database access, service transformation, API contract, and test suite required to transition the location tree from the current structure to the target enterprise multi-tenant spatial hierarchy:

```text
COMPANY
 └── TENANT
      └── ZONE
           └── AREA
                └── SITE
                     ├── BUILDING
                     ├── FLOOR
                     ├── ROOM
                     └── ASSET
```

---

## Phase 1 — Schema

### 1. Model Changes & Existing Assets Reuse
- **`Company` Model**: Already exists in [prisma/schema/core.prisma:1-18](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/prisma/schema/core.prisma#L1-L18). No new database table is required.
- **`Tenant` Model**: Already contains `companyId String?` foreign key referencing `Company.id` ([core.prisma:22-23](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/prisma/schema/core.prisma#L22-L23)).
- **Sub-Site Spatial Nodes (`Floor`, `Room`, `Asset`)**:
  - The database schema does NOT require new `Floor` or `Room` tables.
  - The unified **`model Asset`** ([core.prisma:188-236](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/prisma/schema/core.prisma#L188-L236)) already features:
    - `assetType AssetType` enum with: `BUILDING`, `FLOOR`, `AREA`, `ROOM`, `CUBICLE`, `EQUIPMENT`, `MACHINE`, `LINE`, `PANEL`, `DG`, `LT_ROOM`, `PUMP_ROOM`, `OTHER`.
    - `parentId String?` self-relation (`AssetHierarchy`).
    - `depth Int`, `path String?`, `order Int`.
    - `siteId Int` referencing `Site.id`.
  - As demonstrated in [prisma/seed.ts:184-245](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/prisma/seed.ts#L184-L245), `Asset` is the canonical model for sub-site hierarchies.

### 2. Constraints & Data Integrity
- **Orphan Tenants**: Ensure tenants with `companyId: null` are either:
  1. Linked to the default SaaS company (`code: 'DEFAULT_SAAS'`) via a data migration script.
  2. Dynamically grouped under a synthetic `COMPANY` node at runtime if unlinked.
- **Index Verification**:
  - `tenants(companyId)` — already indexed: `@@index([companyId])`.
  - `sites(tenantId, zoneId, areaId)` — already indexed.
  - `assets(siteId, parentId, depth, path, order)` — already indexed.

### 3. Migrations
- **Schema Migration**: **NONE REQUIRED** (`YES/NO: NO`). The database tables (`companies`, `tenants`, `zones`, `tenant_areas`, `sites`, `assets`) are already deployed and active.
- **Optional Data Backfill**: A lightweight data backfill script [scripts/location/backfill-tenant-companies.ts](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/scripts/location/backfill-tenant-companies.ts) can associate any legacy tenants having `companyId = null` with the default company record.

---

## Phase 2 — Repository Layer

### 1. Query Strategy & Projection
Currently, [src/modules/location/location.repository.ts](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/modules/location/location.repository.ts) starts from `prisma.tenant.findMany`. The repository layer will be enhanced with a unified multi-root query:

```typescript
export interface HierarchyQueryParams {
  companyId?: string;
  tenantId?: string;
  includeAssets?: boolean;
}
```

### 2. Unified Query Implementation
```typescript
export class LocationRepository {
  /**
   * Fetch company-rooted multi-tenant hierarchy
   */
  async getCompanyHierarchyData(params: HierarchyQueryParams) {
    return prisma.company.findMany({
      where: {
        deletedAt: null,
        ...(params.companyId ? { id: params.companyId } : {}),
        tenants: {
          some: {
            deletedAt: null,
            ...(params.tenantId ? { id: params.tenantId } : {}),
          },
        },
      },
      select: {
        id: true,
        name: true,
        code: true,
        tenants: {
          where: {
            deletedAt: null,
            ...(params.tenantId ? { id: params.tenantId } : {}),
          },
          select: {
            id: true,
            name: true,
            zones: {
              where: { deletedAt: null },
              select: {
                id: true,
                name: true,
                tenantAreas: {
                  where: { deletedAt: null },
                  select: {
                    id: true,
                    name: true,
                    sites: {
                      where: { isActive: true },
                      select: this.siteSelect(params.includeAssets),
                      orderBy: { name: 'asc' },
                    },
                  },
                  orderBy: { name: 'asc' },
                },
                sites: {
                  where: { isActive: true, areaId: null },
                  select: this.siteSelect(params.includeAssets),
                  orderBy: { name: 'asc' },
                },
              },
              orderBy: { name: 'asc' },
            },
            sites: {
              where: { isActive: true, zoneId: null, areaId: null },
              select: this.siteSelect(params.includeAssets),
              orderBy: { name: 'asc' },
            },
          },
          orderBy: { name: 'asc' },
        },
      },
      orderBy: { name: 'asc' },
    });
  }

  /**
   * Field projection for sites including unified Asset hierarchy
   */
  private siteSelect(includeAssets: boolean = true): Prisma.SiteSelect {
    return {
      id: true,
      name: true,
      sochiotLocationId: true,
      address: true,
      city: true,
      ...(includeAssets ? {
        assets: {
          where: { deletedAt: null },
          select: {
            id: true,
            name: true,
            assetType: true,
            parentId: true,
            depth: true,
            order: true,
          },
          orderBy: [{ depth: 'asc' }, { order: 'asc' }, { name: 'asc' }],
        },
      } : {
        buildings: {
          where: { isActive: true },
          select: { id: true, name: true },
          orderBy: { displayOrder: 'asc' },
        },
      }),
    };
  }
}
```

### 3. Performance Optimizations
- **Lean Selects**: Omit bulky Json columns (`features`, `contacts`, `widgetConfig`, `liveFields`).
- **Single DB Round-Trip**: Prisma executes this hierarchy in 1-2 batch queries using indexed foreign keys.
- **Zero N+1 Queries**: All sites, zones, areas, and assets are fetched in bulk sets.

---

## Phase 3 — Service Layer

### 1. In-Memory Tree Construction Algorithm
In [src/modules/location/location.service.ts](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/modules/location/location.service.ts), tree construction will be split into modular transformers:

```text
Company Entity
  ↓
mapTenants()
  ↓
mapZones()
  ↓
mapTenantAreas()
  ↓
mapSites()
  ↓
buildSubSiteAssetTree() (O(N) Map-based recursive assembly)
```

### 2. Sub-Site Asset Assembly (Building -> Floor -> Room -> Asset)
To avoid recursive DB calls, `buildSubSiteAssetTree` processes the flat `site.assets` array in a single O(N) pass using an adjacency map:

```typescript
private buildSubSiteAssetTree(siteId: number, flatAssets: FlatAsset[]): LocationTreeNode[] {
  const nodeMap = new Map<string, LocationTreeNode>();

  // 1. Initialize nodes
  flatAssets.forEach((asset) => {
    nodeMap.set(asset.id, {
      id: asset.id,
      name: asset.name,
      type: asset.assetType as LocationNodeType,
      parentId: asset.parentId || String(siteId),
      children: [],
    });
  });

  // 2. Link children to parents
  const rootAssets: LocationTreeNode[] = [];
  flatAssets.forEach((asset) => {
    const node = nodeMap.get(asset.id)!;
    if (asset.parentId && nodeMap.has(asset.parentId)) {
      nodeMap.get(asset.parentId)!.children!.push(node);
    } else {
      rootAssets.push(node);
    }
  });

  return rootAssets;
}
```

### 3. Circular Relationship & Orphan Protection
- **Visited Set Guard**: During in-memory traversal, maintain a `Set<string>` of visited IDs. If a circular reference exists in asset parent IDs, break the cycle and log a warning.
- **Orphan Asset Recovery**: If an asset references a `parentId` not found in `nodeMap`, automatically attach it as a direct child of the `Site` node rather than silently dropping it.

### 4. Multi-Tenant Authorization Rules
1. **Super Admin**:
   - Can view the entire multi-company tree.
   - Can optionally filter via `?companyId={id}` or `?tenantId={id}`.
2. **Company Admin** (`caller.companyId` is set, `scopeType === 'COMPANY'`):
   - Enforce `effectiveCompanyId = caller.companyId`.
   - Cannot view other companies.
3. **Tenant Admin / Tenant Users** (`caller.tenantId` is set):
   - Enforce `effectiveTenantId = caller.tenantId`.
   - If Company mode is requested, only their parent company is returned containing exclusively their tenant.
4. **Site / Granular Users** (`caller.zoneLocations` assigned):
   - If the user has restricted site entitlements, prune branches that do not lead to permitted sites.

---

## Phase 4 — Controller & API Design

### 1. API Contract & Versioning Strategy
To guarantee **zero downtime and 100% backward compatibility** for existing frontend pickers and test suites, we adopt:

**Strategy: Additive Query Parameter on `/api/v1/locations/tree`**

```http
GET /api/v1/locations/tree
GET /api/v1/locations/tree?includeCompany=true
GET /api/v1/locations/tree?tenantId={tenantId}
GET /api/v1/locations/tree?companyId={companyId}
```

### 2. Backward Compatibility Matrix
| Request | Root Level | Hierarchy Returned | Compatibility |
| :--- | :--- | :--- | :--- |
| `GET /locations/tree` (Default) | `TENANT` | `TENANT → ZONE → AREA → SITE → (BUILDING/FLOOR/ROOM/ASSET)` | 100% compatible with existing frontend & tests |
| `GET /locations/tree?includeCompany=true` | `COMPANY` | `COMPANY → TENANT → ZONE → AREA → SITE → (BUILDING/FLOOR/ROOM/ASSET)` | Full new enterprise hierarchy |
| Caller is Company Admin | `COMPANY` | `COMPANY → TENANT → ...` | Auto-detects Company context |

### 3. Zod Query Validation Schema
In [src/modules/location/location.dto.ts](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/modules/location/location.dto.ts):

```typescript
export const locationTreeQuerySchema = z.object({
  tenantId: z.string().optional(),
  companyId: z.string().optional(),
  includeCompany: z
    .enum(['true', 'false'])
    .optional()
    .transform((val) => val === 'true'),
  includeAssets: z
    .enum(['true', 'false'])
    .optional()
    .default('true')
    .transform((val) => val === 'true'),
});
```

### 4. Target JSON Response Example (`includeCompany=true`)
```json
{
  "success": true,
  "data": [
    {
      "id": "cm1company001",
      "name": "SAAS Headquarters",
      "type": "COMPANY",
      "children": [
        {
          "id": "cm1tenant001",
          "name": "sochiot",
          "type": "TENANT",
          "parentId": "cm1company001",
          "children": [
            {
              "id": "cm1zone001",
              "name": "Noida",
              "type": "ZONE",
              "parentId": "cm1tenant001",
              "children": [
                {
                  "id": "cm1area001",
                  "name": "Sector 63",
                  "type": "AREA",
                  "parentId": "cm1zone001",
                  "children": [
                    {
                      "id": "7",
                      "name": "Testing Site",
                      "type": "SITE",
                      "siteId": 7,
                      "sochiotLocationId": 7,
                      "parentId": "cm1area001",
                      "children": [
                        {
                          "id": "building_main",
                          "name": "Main Building",
                          "type": "BUILDING",
                          "parentId": "7",
                          "children": [
                            {
                              "id": "floor_1",
                              "name": "Floor 1",
                              "type": "FLOOR",
                              "parentId": "building_main",
                              "children": [
                                {
                                  "id": "room_101",
                                  "name": "Room 101",
                                  "type": "ROOM",
                                  "parentId": "floor_1",
                                  "children": []
                                }
                              ]
                            }
                          ]
                        }
                      ]
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    }
  ]
}
```

---

## Phase 5 — Frontend Consumers Audit

The following frontend consumers require verification or updates when migrating to the Company-first tree:

1. **`LocationInput` Component (`UserForm` Modal)**:
   - **Location**: Frontend User Management modal.
   - **Current Behavior**: Renders tree expecting root nodes to be Tenants (`type: 'TENANT'`).
   - **Change Needed**:
     - When `includeCompany=true` is used, ensure the tree component handles node `type: 'COMPANY'`.
     - Disable checkbox selection on `COMPANY` if user assignment only allows `TENANT`, `ZONE`, `AREA`, `SITE`, or `ASSET`.
2. **User Scope Assignment (`zoneLocations`)**:
   - `ScopeType` already supports `COMPANY` ([enums.prisma:253](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/prisma/schema/enums.prisma#L253)).
   - [user.service.ts:828-832](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/modules/user/user.service.ts#L828-L832) should validate `COMPANY` nodes via `companyService.findById(id)` rather than aliasing to `tenantService`.
3. **Invitation Modal (`InviteUserModal`)**:
   - Supports selecting organization level. Add Company selector if inviting Company Admins.
4. **Site Selectors & Dashboards**:
   - Dashboards grouping sites by hierarchy should support grouping by Company -> Tenant -> Zone.

---

## Phase 6 — Comprehensive Test Plan

Tests will be added to [src/__tests__/invitation-and-location.test.ts](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/__tests__/invitation-and-location.test.ts) using the project's native `assert` runner:

1. **Company Tree Test**: Verify `GET /locations/tree?includeCompany=true` returns root nodes with `type: 'COMPANY'`.
2. **Tenant Tree Test (Backward Compatibility)**: Verify default `GET /locations/tree` returns root nodes with `type: 'TENANT'` and `id === caller.tenantId`.
3. **Zone Tree Test**: Verify Zone nodes have `parentId` matching parent Tenant.
4. **Area Tree Test**: Verify TenantArea nodes have `parentId` matching parent Zone.
5. **Site Tree Test**: Verify Site nodes contain `siteId`, `sochiotLocationId`, and correct parentage.
6. **Building Tree Test**: Verify Building assets appear under Site.
7. **Floor Tree Test**: Verify Floor assets appear nested under Building.
8. **Room Tree Test**: Verify Room assets appear nested under Floor.
9. **Asset / Equipment Tree Test**: Verify equipment assets appear nested under Room.
10. **Empty Children Test**: Verify leaf nodes return `children: []` rather than `undefined` or `null`.
11. **Missing Parent Test (Orphan Recovery)**: Seed an asset with an invalid `parentId`; assert it attaches to Site root without crashing.
12. **Invalid Hierarchy / Cycle Protection**: Seed two assets referencing each other as parent; assert tree builder detects cycle and terminates safely.
13. **Unauthorized Tenant Isolation**: Verify Tenant A user cannot view Tenant B nodes under any query parameter.
14. **Multiple Companies Test**: Verify SuperAdmin receives multiple Company trees when multiple companies exist.
15. **Multiple Tenants under Single Company**: Verify a Company with 2+ Tenants nests all tenants under the single Company root.
16. **Large Tree Scale Test**: Verify performance with 1,000+ mock nodes constructs within < 50ms in memory.
17. **Regression Test Suite**: Re-run existing security assertions (`auth-security.test.ts`, `invitation-and-location.test.ts`) to ensure 100% pass rate.

---

## Phase 7 — Rollout & Review Milestones

1. **Review**: Present schema extraction and implementation plan for engineering sign-off.
2. **Repository Enhancement**: Implement `LocationRepository.getCompanyHierarchyData` with unified Asset projection.
3. **Service Refactor**: Implement Company mapping, sub-site asset tree assembly, and cycle guards.
4. **Controller Integration**: Add `includeCompany` query parameter to `LocationController`.
5. **Validation**: Execute all 17 tests via `npm test`.
