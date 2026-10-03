# Location Tree — Schema Extraction Report

## Executive Summary
This document provides an exhaustive architectural extraction and audit of the location hierarchy and multi-tenant spatial models within the **iSmartAccess BMS Backend**. It analyzes the existing PostgreSQL/Prisma database schema, current `/api/v1/locations/tree` implementation, authorization boundaries, frontend consumers, and architectural gaps between the current implementation and the desired multi-level hierarchy:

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

## Current Database Models

The relational schema is defined using Prisma multi-file schemas in [prisma/schema/](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/prisma/schema/). The primary models defining spatial, organizational, and physical hierarchy reside in [prisma/schema/core.prisma](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/prisma/schema/core.prisma) and [prisma/schema/enums.prisma](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/prisma/schema/enums.prisma).

### 1. `Company` (Table: `companies`)
- **Primary Key**: `id` (`String` @default(cuid()))
- **Important Fields**: `name` (`String`), `code` (`String?` @unique), `email` (`String?`), `phone` (`String?`), `address` (`String?`), `sochiotOrgId` (`Int?` @unique), `status` (`CompanyStatus` @default(ACTIVE)), `createdAt`, `updatedAt`, `deletedAt` (`DateTime?`)
- **Foreign Keys**: None (top-level entity)
- **Relations**:
  - `tenants`: 1-to-many with `Tenant`
  - `users`: 1-to-many with `User`
- **Nullable Relationships**: None
- **Unique Constraints**: `code`, `sochiotOrgId`
- **Indexes**: Primary key index on `id`
- **Enums**: `CompanyStatus` (`ACTIVE`, `INACTIVE`, `SUSPENDED`)
- **Delete Behavior**: Soft deletion (`deletedAt` timestamp, `status = INACTIVE`). [company.service.ts](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/modules/company/company.service.ts) cascades soft deletion to its child tenants.

### 2. `Tenant` (Table: `tenants`)
- **Primary Key**: `id` (`String` @default(cuid()))
- **Important Fields**: `name` (`String`), `email` (`String`), `phone` (`String?`), `address` (`String?`), `sochiotOrgId` (`Int?` @unique), `subscription` (`SubscriptionType`), `subscriptionPeriod` (`SubscriptionPeriod`), `licenseValidity` (`DateTime?`), `features` (`Json`), `dashboardTemplate` (`BMSServiceTemplate`), `status` (`TenantStatus`), `createdAt`, `updatedAt`, `deletedAt`
- **Foreign Keys**: `companyId` (`String?`) referencing `Company.id`
- **Relations**:
  - `company`: Belongs to optional `Company`
  - `zones`: 1-to-many with `Zone`
  - `tenantAreas`: 1-to-many with `TenantArea`
  - `sites`: 1-to-many with `Site`
  - `users`: 1-to-many with `User`
  - `roles`: 1-to-many with `Role`
- **Nullable Relationships**: `companyId` is **nullable** (`String?`). A Tenant can exist independently without a parent Company.
- **Unique Constraints**: `sochiotOrgId`
- **Indexes**: `@@index([companyId])`
- **Enums**: `SubscriptionType`, `SubscriptionPeriod`, `TenantStatus`, `BMSServiceTemplate`
- **Delete Behavior**: Soft deletion (`deletedAt`). In database schema, no cascading delete constraint is specified on `companyId` foreign key.

### 3. `Zone` (Table: `zones`)
- **Primary Key**: `id` (`String` @default(cuid()))
- **Important Fields**: `name` (`String`), `region` (`String?`), `timezone` (`String`), `country` (`String?`), `description` (`String?`), `features` (`Json?`), `dashboardTemplate` (`BMSServiceTemplate`), `status` (`ZoneStatus`), `createdAt`, `updatedAt`, `deletedAt`
- **Foreign Keys**: `tenantId` (`String`) referencing `Tenant.id` (onDelete: Cascade)
- **Relations**:
  - `tenant`: Belongs to `Tenant`
  - `tenantAreas`: 1-to-many with `TenantArea`
  - `sites`: 1-to-many with `Site`
- **Nullable Relationships**: `tenantId` is non-null.
- **Unique Constraints**: `@@unique([tenantId, name])`
- **Indexes**: Compound unique index on `[tenantId, name]`
- **Enums**: `ZoneStatus` (`ACTIVE`, `INACTIVE`), `BMSServiceTemplate`
- **Delete Behavior**: Hard cascade onDelete from Tenant; soft deletion in application code.

### 4. `TenantArea` (Table: `tenant_areas`)
- **Primary Key**: `id` (`String` @default(cuid()))
- **Important Fields**: `name` (`String`), `description` (`String?`), `features` (`Json?`), `dashboardTemplate` (`BMSServiceTemplate`), `status` (`AreaStatus`), `createdAt`, `updatedAt`, `deletedAt`
- **Foreign Keys**:
  - `tenantId` (`String`) referencing `Tenant.id`
  - `zoneId` (`String`) referencing `Zone.id` (onDelete: Cascade)
- **Relations**:
  - `tenant`: Belongs to `Tenant`
  - `zone`: Belongs to `Zone`
  - `sites`: 1-to-many with `Site`
- **Nullable Relationships**: Both `tenantId` and `zoneId` are non-null.
- **Unique Constraints**: `@@unique([zoneId, name])`
- **Indexes**: Compound unique index on `[zoneId, name]`
- **Enums**: `AreaStatus` (`ACTIVE`, `INACTIVE`), `BMSServiceTemplate`
- **Delete Behavior**: Hard cascade onDelete from Zone; soft deletion in application code.

### 5. `Site` (Table: `sites`)
- **Primary Key**: `id` (`Int` @default(autoincrement()))
- **Important Fields**: `name` (`String`), `sochiotLocationId` (`Int?` @unique), `organizationId` (`Int?`), `organizationType` (`String?`), `address` (`String?`), `city` (`String?`), `state` (`String?`), `pincode` (`String?`), `latitude` (`Float?`), `longitude` (`Float?`), `timezone` (`String`), `isActive` (`Boolean` @default(true)), `createdAt`, `updatedAt`
- **Foreign Keys**:
  - `tenantId` (`String?`) referencing `Tenant.id`
  - `zoneId` (`String?`) referencing `Zone.id`
  - `areaId` (`String?`) referencing `TenantArea.id`
- **Relations**:
  - `tenant`: Belongs to optional `Tenant`
  - `zone`: Belongs to optional `Zone`
  - `areaRef`: Belongs to optional `TenantArea` (`fields: [areaId]`)
  - `buildings`: 1-to-many with `Building`
  - `areas`: 1-to-many with `Area` (micro site/building areas)
  - `assets`: 1-to-many with `Asset`
  - `energyGroups`, `devices`, `commands`, `actionLogs`, `dgSessions`, `reports`, `tickets`, `aqiDeviationRanges`
- **Nullable Relationships**: `tenantId`, `zoneId`, `areaId` are ALL nullable (legacy Sochiot compatibility).
- **Unique Constraints**: `sochiotLocationId`
- **Indexes**: `@@index([sochiotLocationId])`, `@@index([tenantId])`, `@@index([zoneId])`, `@@index([areaId])`
- **Delete Behavior**: Soft deletion via `isActive = false`.

### 6. `Building` (Table: `buildings`)
- **Primary Key**: `id` (`Int` @default(autoincrement()))
- **Important Fields**: `siteId` (`Int`), `name` (`String`), `code` (`String?`), `totalFloors` (`Int?`), `rooms` (`Int?`), `description` (`String?`), `isActive` (`Boolean` @default(true)), `displayOrder` (`Int` @default(0)), `createdAt`, `updatedAt`
- **Foreign Keys**: `siteId` (`Int`) referencing `Site.id` (onDelete: Cascade)
- **Relations**:
  - `site`: Belongs to `Site`
  - `areas`: 1-to-many with `Area`
  - `devices`: 1-to-many with `Device`
  - `tickets`: 1-to-many with `Ticket`
- **Nullable Relationships**: `siteId` is non-null. Note: `totalFloors` and `rooms` are integer scalar counts, NOT relational children.
- **Unique Constraints**: None
- **Indexes**: `@@index([siteId])`
- **Delete Behavior**: Cascade on delete of parent `Site`.

### 7. `Area` (Table: `areas` — Micro / Facility Area)
- **Primary Key**: `id` (`Int` @default(autoincrement()))
- **Important Fields**: `siteId` (`Int`), `buildingId` (`Int?`), `scope` (`AreaScope`: `SITE | BUILDING`), `functionalSystem` (`FunctionalSystem`), `name` (`String`), `description` (`String?`), `floorNumber` (`Int?`), `isActive` (`Boolean` @default(true)), `displayOrder` (`Int`), `createdAt`, `updatedAt`
- **Foreign Keys**:
  - `siteId` (`Int`) referencing `Site.id` (onDelete: Cascade)
  - `buildingId` (`Int?`) referencing `Building.id`
- **Relations**:
  - `site`: Belongs to `Site`
  - `building`: Belongs to optional `Building`
  - `devices`: 1-to-many with `Device`
- **Nullable Relationships**: `buildingId` is nullable (when `scope === 'SITE'`).
- **Unique Constraints**: None
- **Indexes**: `@@index([siteId])`, `@@index([buildingId])`, `@@index([siteId, scope])`, `@@index([siteId, functionalSystem])`

### 8. `Asset` (Table: `assets` — Unified Spatial & Equipment Node)
- **Primary Key**: `id` (`String` @default(cuid()))
- **Important Fields**: `siteId` (`Int`), `name` (`String`), `assetType` (`AssetType`), `description` (`String?`), `parentId` (`String?` @map("parent_id")), `depth` (`Int` @default(0)), `path` (`String?`), `order` (`Int` @default(0)), `status` (`AssetStatus`), `sochiotDeviceIds` (`Int[]`), `widgetConfig` (`Json?`), `createdAt`, `updatedAt`, `deletedAt`
- **Foreign Keys**:
  - `siteId` (`Int`) referencing `Site.id` (onDelete: Cascade)
  - `parentId` (`String?`) referencing `Asset.id` (self-relation `AssetHierarchy`)
- **Relations**:
  - `site`: Belongs to `Site`
  - `parent`: Self-relation to parent `Asset`
  - `children`: Self-relation to child `Asset[]`
  - `devices`: 1-to-many with `Device`
- **Nullable Relationships**: `parentId` is nullable for root assets (e.g., Building level).
- **Unique Constraints**: None in DB (uniqueness enforced in service within same parent/site).
- **Indexes**: `@@index([siteId])`, `@@index([parentId])`, `@@index([assetType])`, `@@index([depth])`, `@@index([path])`, `@@index([order])`
- **Enums**: `AssetType` (`BUILDING`, `FLOOR`, `AREA`, `ROOM`, `CUBICLE`, `EQUIPMENT`, `MACHINE`, `LINE`, `PANEL`, `DG`, `LT_ROOM`, `PUMP_ROOM`, `OTHER`), `AssetStatus` (`ACTIVE`, `INACTIVE`, `MAINTENANCE`)
- **Delete Behavior**: Soft deletion (`deletedAt`).

---

## Detailed Entity Deep-Dives

### Company
- **Does it exist?**: **YES**. Table `companies` and model `Company` exist in [prisma/schema/core.prisma](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/prisma/schema/core.prisma).
- **Role**: Top-level SaaS organization / multi-tenant owner.
- **Module**: [src/modules/company/](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/modules/company/) with full controller, service, repository, and routes.
- **Tenant link**: `Tenant.companyId` foreign key.
- **Default Company**: `CompanyService.getOrCreateDefaultCompany()` provisions `"Default SAAS Organization"` (`code: 'DEFAULT_SAAS'`).
- **Missing link**: `LocationRepository` does NOT query or include `Company`.

### Tenant
- **Does it exist?**: **YES**. Table `tenants` and model `Tenant` exist.
- **Role**: Primary isolation boundary for BMS users, licenses, subscriptions, and RBAC roles.
- **Relations**: Has 1 optional parent `Company`, 1-to-many `Zone[]`, 1-to-many `TenantArea[]`, 1-to-many `Site[]`.
- **Top of Tree today**: Currently serves as the root node returned by `GET /api/v1/locations/tree`.

### Zone
- **Does it exist?**: **YES**. Table `zones` and model `Zone` exist.
- **Role**: Geographic/administrative grouping (e.g. "North India", "Noida").
- **Relations**: Belongs to `Tenant`, has 1-to-many `TenantArea[]`, has 1-to-many direct `Site[]`.

### Area (Distinction between `TenantArea` vs `Area`)
- **Critical Architectural Distinction**: The codebase contains **TWO DIFFERENT ENTITIES** named "Area":
  1. `TenantArea` (`tenant_areas`): Regional area under a `Zone` (Level 4: Tenant -> Zone -> TenantArea). Example: "Sector 63". Sites link via `Site.areaId`.
  2. `Area` (`areas`): Micro-facility spatial/functional area within a `Site` or `Building` (e.g., "AHU Room Floor 2", "Main Lobby").
- In `/locations/tree`, `LocationRepository` maps `TenantArea` as `type: 'AREA'`.

### Site
- **Does it exist?**: **YES**. Table `sites` and model `Site` exist.
- **Role**: Physical campus/facility.
- **Parentage flexibility**: A Site can attach directly to:
  - `TenantArea` (`areaId`)
  - `Zone` directly (`zoneId` with `areaId: null`)
  - `Tenant` directly (`tenantId` with `zoneId: null, areaId: null`)
- **Children**: Contains `Building[]`, `Area[]`, and `Asset[]`.

### Building, Floor, Room, and Asset (The Sub-Site Hierarchy)
- **Do separate tables for `Floor` and `Room` exist?**: **NO**.
  - There is NO `model Floor` or `model Room` in the entire Prisma schema.
  - In `model Building`, `totalFloors` and `rooms` are simple `Int?` count columns.
  - In `model Area`, `floorNumber` is an optional integer attribute.
- **How is Building -> Floor -> Room -> Asset actually modeled?**:
  - The unified spatial model is **`model Asset`**!
  - In [prisma/seed.ts:184-245](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/prisma/seed.ts#L184-L245), the hierarchy is seeded as:
    ```text
    Asset (assetType: 'BUILDING', depth: 0, path: '/building_main')
      └── Asset (assetType: 'FLOOR', depth: 1, path: '/building_main/floor_1')
           └── Asset (assetType: 'ROOM', depth: 2, path: '/building_main/floor_1/room_101')
                └── Device (connected to room asset)
    ```
  - `Asset` has an `AssetType` enum explicitly containing: `BUILDING`, `FLOOR`, `AREA`, `ROOM`, `EQUIPMENT`, `PANEL`, etc.
  - `AssetRepository.getHierarchy` in [src/modules/asset/asset.repository.ts](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/modules/asset/asset.repository.ts) builds this recursive tree using `parentId` and `path`.
- **The Disconnect**:
  - `LocationRepository` currently queries `prisma.building` (the legacy table) and stops at Building!
  - It does NOT query `Asset` table, and therefore does NOT return Floor, Room, or Asset nodes!

---

## Actual Database Relationship Diagram

```mermaid
erDiagram
    Company ||--o{ Tenant : "has (0..N)"
    Company ||--o{ User : "has (0..N)"
    Tenant ||--o{ Zone : "has (0..N)"
    Tenant ||--o{ TenantArea : "has (0..N)"
    Tenant ||--o{ Site : "owns (0..N)"
    Tenant ||--o{ User : "employs (0..N)"
    Tenant ||--o{ Role : "defines (0..N)"
    Zone ||--o{ TenantArea : "divides into (0..N)"
    Zone ||--o{ Site : "direct sites (0..N)"
    TenantArea ||--o{ Site : "regional sites (0..N)"
    Site ||--o{ Building : "legacy buildings (0..N)"
    Building ||--o{ Area : "sub-areas (0..N)"
    Site ||--o{ Area : "site-level areas (0..N)"
    Site ||--o{ Asset : "unified spatial tree (0..N)"
    Asset ||--o{ Asset : "parent-child (AssetHierarchy)"
    Asset ||--o{ Device : "attached devices (0..N)"
```

### Relationship Classifications:
1. **Optional / Nullable Relations**:
   - `Tenant.companyId`: Nullable (standalone tenants).
   - `Site.tenantId`: Nullable (unassigned or legacy sites).
   - `Site.zoneId`: Nullable (direct tenant sites).
   - `Site.areaId`: Nullable (direct zone sites or direct tenant sites).
   - `Area.buildingId`: Nullable (site-wide outdoor areas).
   - `Asset.parentId`: Nullable (root assets, e.g. Buildings).
2. **Missing / Indirect Relationships**:
   - `Site` has NO direct foreign key to `Company`. Company relation is indirect: `Site -> Tenant -> Company`.
   - `Building` has NO relational link to `Floor` or `Room` (only scalar integers `totalFloors`, `rooms`).
   - `Building` (table `buildings`) and `Asset` (table `assets` with `assetType: 'BUILDING'`) are completely separate tables with NO foreign key between them.

---

## Audit of the Current `/locations/tree` Implementation

### 1. Request Flow Trace
```text
HTTP GET /api/v1/locations/tree?tenantId={tenantId}
  ↓
Route: [location.routes.ts:14]
  → authenticate middleware (validates JWT, resolves BMSUser)
  → requirePermission('site:read') (verifies user has site:read permission)
  ↓
Controller: [location.controller.ts:14-19]
  → validates query using locationTreeQuerySchema (tenantId: string optional)
  → calls locationService.getHierarchyTree(req.user, query.tenantId)
  ↓
Service: [location.service.ts:15-28]
  → evaluates caller: isSuperAdminUser(caller)
  → tenant isolation guard: if (!isSuper && !caller.tenantId) return []
  → resolves effectiveTenantId = isSuper ? (queryTenantId || caller.tenantId) : caller.tenantId
  → calls locationRepository.getHierarchyData(effectiveTenantId)
  ↓
Repository: [location.repository.ts:7-95]
  → single nested prisma.tenant.findMany query
  ↓
In-Memory Transformation: [location.service.ts:29-111]
  → procedural loop over rawTenants
  → maps zones -> tenantAreas -> sites -> buildings
  → maps zones -> direct sites -> buildings
  → maps direct tenant sites -> buildings
  ↓
Response:
  → sendSuccess(res, data) (HTTP 200 { success: true, data: LocationTreeNode[] })
```

### 2. Query Strategy Analysis
- **Current Approach**: **Single query with deeply nested Prisma `select`** on `prisma.tenant`.
- **Query count**: 1 SQL query (Prisma compiles nested includes/selects into either a single JOIN or batch IN-queries).
- **Execution pattern**:
  - `prisma.tenant.findMany` with 3 separate site branches:
    1. `zones.tenantAreas.sites.buildings`
    2. `zones.sites(where: { areaId: null }).buildings`
    3. `sites(where: { zoneId: null, areaId: null }).buildings`
- **Memory transformation**: In-memory procedural loop assembling arrays of `LocationTreeNode`.
- **Recursion**: No recursive DB calls; recursion is purely structural mapping in memory.

---

## Current API Contract

### HTTP Endpoint
`GET /api/v1/locations/tree`

### Query Parameters
| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `tenantId` | `string` | No | Target tenant CUID (honored only for Super Admin; ignored for regular users). |

### Response Schema
```typescript
interface LocationTreeResponse {
  success: boolean;
  data: LocationTreeNode[];
}

interface LocationTreeNode {
  id: string;                      // CUID for Tenant/Zone/Area; String(number) for Site/Building
  name: string;                    // Entity display name
  type: LocationNodeType;          // 'TENANT' | 'ZONE' | 'AREA' | 'SITE' | 'BUILDING'
  parentId?: string | null;        // ID of parent node
  siteId?: number;                 // Present ONLY on type: 'SITE'
  sochiotLocationId?: number | null; // Present ONLY on type: 'SITE'
  address?: string | null;         // Present ONLY on type: 'SITE'
  city?: string | null;            // Present ONLY on type: 'SITE'
  children?: LocationTreeNode[];   // Nested children array
}
```

### Actual Payload Example (Current)
```json
{
  "success": true,
  "data": [
    {
      "id": "cm1tenant0001",
      "name": "Acme Global",
      "type": "TENANT",
      "children": [
        {
          "id": "cm1zone0001",
          "name": "North Region",
          "type": "ZONE",
          "parentId": "cm1tenant0001",
          "children": [
            {
              "id": "cm1area0001",
              "name": "Sector 63",
              "type": "AREA",
              "parentId": "cm1zone0001",
              "children": [
                {
                  "id": "7",
                  "siteId": 7,
                  "sochiotLocationId": 7,
                  "name": "Testing Site",
                  "address": "Sector 63, Noida",
                  "city": "Noida",
                  "type": "SITE",
                  "parentId": "cm1area0001",
                  "children": [
                    {
                      "id": "1",
                      "name": "Main Building",
                      "type": "BUILDING",
                      "parentId": "7"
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

### Field Breakdown:
- **Universal Fields**: `id`, `name`, `type`, `children`.
- **Parent Link**: `parentId` (present on all nodes except the root `TENANT` node).
- **Site-Specific Fields**: `siteId`, `sochiotLocationId`, `address`, `city`.
- **Legacy Fields**: `sochiotLocationId` (retained for Sochiot IoT gateway telemetry correlation).

---

## Authorization & Multi-Tenant Security Audit

### 1. Current Authorization Mechanism
- Route Guard: `requirePermission('site:read')`.
- Tenant Scoping in [location.service.ts:19-25](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/modules/location/location.service.ts#L19-L25):
  ```typescript
  if (!isSuper && !caller.tenantId) {
    return [];
  }
  const effectiveTenantId = isSuper
    ? queryTenantId || caller.tenantId
    : caller.tenantId;
  ```

### 2. Security Strengths
- **No Cross-Tenant Spoofing**: Regular users cannot pass `?tenantId=other_tenant`. The service ignores `queryTenantId` unless `isSuperAdminUser(caller)` returns true.
- **Unassigned User Isolation**: Users with no `tenantId` receive an empty tree `[]`.

### 3. Critical Security Gaps Identified
1. **No Granular Scoping (Site / Zone / Area Leakage)**:
   - A tenant operator or viewer who is assigned exclusively to `Site #7` via `zoneLocations` receives the **ENTIRE tenant hierarchy** (all zones, all areas, all sites, all buildings).
   - The tree service does NOT filter by `caller.zoneLocations` or user's assigned site entitlements.
2. **Company Admin Lockout**:
   - A SaaS Company Admin (`User.companyId` is set, but `User.tenantId` is null) calling `GET /locations/tree` receives `[]` because `!isSuper && !caller.tenantId` triggers.
   - There is no company-level hierarchy query or filtering.
3. **SuperAdmin Global Dump**:
   - If SuperAdmin omits `tenantId`, the endpoint returns EVERY tenant and site in the entire database. For large enterprise deployments, this causes unbounded memory usage and payload size.

---

## Frontend Consumers

The primary consumer of `GET /api/v1/locations/tree` is the frontend tree picker and assignment system documented in [docs/RBAC_USER_MODULE_INTEGRATION.md](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/docs/RBAC_USER_MODULE_INTEGRATION.md):
1. **`LocationInput` Component**:
   - Renders a multi-level collapsible checkbox tree in the User Creation and Edit Modal (`UserForm`).
   - Consumers select nodes to populate `zoneLocations: [{ zoneNodeType, zoneNodeId }]`.
   - **Expectation**: Expects the root nodes to represent organizational/tenant boundaries (`type: 'TENANT'`).
2. **Zone & Area Assignment Selectors**:
   - Used when configuring devices, energy groups, or assigning zone managers.
3. **Invitation Flow**:
   - Used when inviting new users with scoped roles (`POST /api/v1/invitations`).

### Backward Compatibility Impact:
- If root nodes change from `TENANT` to `COMPANY`:
  - **BREAKING RISK**: Any frontend tree traversal assuming `data[0].type === 'TENANT'` or looking for `tenantId` at depth 0 will fail or misclassify Company as Tenant.
  - Automated tests in [src/__tests__/invitation-and-location.test.ts:270](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/__tests__/invitation-and-location.test.ts#L270) explicitly assert:
    `assert(tenantTree.every(t => t.id === tenantA), 'Tenant tree contains only tenant A nodes')`!
  - Changing root nodes to Company would immediately break this test suite and existing frontend tree pickers unless backward compatibility is designed.

---

## Missing & Inferred Relationships Summary

| Level | Existing Prisma Model | Relationship in Code Today | Architectural Reality |
| :--- | :--- | :--- | :--- |
| **Company** | `model Company` | Not queried in `/locations/tree` | Exists in DB. Has 1:N `tenants`. Many tenants have `companyId: null`. |
| **Tenant** | `model Tenant` | Root of `/locations/tree` | Exists in DB. Foreign key `companyId` is nullable. |
| **Zone** | `model Zone` | Child of Tenant | Exists in DB. Has `tenantAreas` and direct `sites`. |
| **Area** | `model TenantArea` | Child of Zone | Exists in DB. Named `TenantArea` to distinguish from micro-`Area`. |
| **Site** | `model Site` | Child of TenantArea, Zone, or Tenant | Exists in DB. Has nullable `tenantId`, `zoneId`, `areaId`. |
| **Building** | `model Building` | Child of Site | Exists in DB (`buildings` table). Contains only scalar floor/room counts. |
| **Floor** | **None** | NOT in `/locations/tree` | Exists ONLY as `Asset` (`assetType: 'FLOOR'`) or `Area.floorNumber`. |
| **Room** | **None** | NOT in `/locations/tree` | Exists ONLY as `Asset` (`assetType: 'ROOM'`). |
| **Asset** | `model Asset` | NOT in `/locations/tree` | Exists in DB (`assets` table) with full recursive hierarchy and devices. |

---

## Open Questions for Alignment

1. **Sub-Site Source of Truth (Building / Floor / Room / Asset)**:
   - Should sub-site nodes come from `model Asset` (which natively supports Building -> Floor -> Room -> Asset with parent-child trees as in `seed.ts`), OR should `model Building` and `model Area` be used?
   - *Recommendation*: Use `model Asset` for Floor, Room, and Equipment, as `model Building` has no relational floor or room children.
2. **Tenants without a Company**:
   - Existing tenants in development and production may have `companyId: null`.
   - When building a Company-first tree, how should standalone tenants appear?
     - Option 1: Wrap in a virtual/default company node (e.g. "Default Organization").
     - Option 2: Render them alongside Company nodes at the top level.
3. **Multi-Tenant User View**:
   - When a tenant-scoped user (non-SuperAdmin) requests the tree:
     - Should they see their parent `Company` node with only their `Tenant` under it?
     - OR should they receive their `Tenant` as the root node (preserving existing frontend contracts)?
4. **Site / User Scope Filtering**:
   - Should `GET /locations/tree` filter the branches to only include sites/zones that the calling user actually has permission to view (via `zoneLocations`), or remain an organizational directory for all sites in the tenant?
