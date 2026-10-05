# RBAC & User Management Architecture Guide

**Platform:** iSmartAccess BMS Backend (`ismartaccess_bms_backend`)  
**Status:** Production-Ready Relational RBAC (v3.2)  
**Last Updated:** October 2026  

---

## 1. Executive Summary & Core Principles

The iSmartAccess BMS platform employs an enterprise-grade **Relational Role-Based Access Control (RBAC)** architecture that replaces legacy static role enums and freeform user features JSON with a fully relational, database-backed, and dynamically cached permission evaluation engine.

### Core Architectural Principles
1. **Decoupled Relational Authorization:** Permissions are fine-grained catalog entities (`FeaturePermission`) grouped into system predefined or tenant-scoped custom `Role` records.
2. **Deterministic Dynamic Resolution:** Authorization decisions never rely on static tokens. The `PermissionResolver` calculates user permissions dynamically with a high-performance 60-second Redis cache (`bms:rbac:user:{userId}`).
3. **Session Cache Decoupling:** Authentication session caches (`bms:auth:<md5(token)>`) intentionally store `permissions: []` so that permission revocations or role reassignments take effect in near real-time (within 60 seconds) without waiting for 15-minute JWT or 5-minute session expirations.
4. **Zero-Downtime Rollback Parity:** Legacy `user.role` (enum) and `user.features` (JSON) remain populated in the database. If the new code is ever rolled back to a previous build, legacy permission resolution continues to function seamlessly.
5. **Strict Multi-Tenant Isolation:** Custom roles are strictly partitioned by `tenantId`. A tenant administrator cannot inspect, alter, clone, or assign roles outside their organization.

---

## 2. Database Schema & Data Models

The relational RBAC subsystem is modeled in PostgreSQL via Prisma ORM:

```mermaid
erDiagram
    TENANT ||--o{ ROLE : "owns"
    ROLE ||--o{ ROLE_PERMISSION : "maps"
    FEATURE_PERMISSION ||--o{ ROLE_PERMISSION : "granted by"
    ROLE ||--o{ USER : "assigned to"
    TENANT ||--o{ USER : "belongs to"

    ROLE {
        string id PK "cuid"
        string tenantId FK "nullable (null = system predefined)"
        string name "unique per tenant where deletedAt IS NULL"
        string description
        boolean isPredefined "true = system immutable"
        boolean isDeleted
        datetime deletedAt
        datetime createdAt
        datetime updatedAt
    }

    FEATURE_PERMISSION {
        string code PK "e.g. 'device:read'"
        string name "Human-readable label"
        string category "e.g. 'device', 'ticket', 'user'"
        string description
    }

    ROLE_PERMISSION {
        string roleId FK "composite PK"
        string permissionCode FK "composite PK"
    }

    USER {
        string id PK "cuid"
        string email UK
        string tenantId FK
        string roleId FK "references Role.id"
        UserRole role "legacy fallback enum"
        Json features "legacy fallback JSON"
    }
```

### Constraints & Indexes
- **Soft-Delete Unique Role Name:** `CREATE UNIQUE INDEX "roles_name_tenant_idx" ON "roles"("name", "tenantId") WHERE "deletedAt" IS NULL;`
- **Cascade Deletion:** Role permissions are linked via `onDelete: Cascade` to their parent `Role`.
- **Delete Guard:** A role currently assigned to active users (`deletedAt IS NULL`) cannot be deleted; the API returns HTTP 409 Conflict (`ROLE_IN_USE`).

---

## 3. Permissions Catalog & Hierarchy

The permissions catalog defines **49 standardized permission codes** across 18 functional domains.

### Implied Permission Expansion
Permissions support directed graph implications (`implies`). When a role grants a higher-level permission, lower-level permissions are automatically inherited:
- `user:write` $\implies$ `user:read`
- `role:manage` $\implies$ `user:write` $\implies$ `user:read`
- `device:write` $\implies$ `device:read`
- `dg:manage` $\implies$ `dg:read`
- `energy:manage` $\implies$ `energy:read`

### Administrative Route-Guard Parity
Administrative route guards use explicit `:manage` codes:
- `dg:manage`: Dedicated to Diesel Generator administrative routes (`/dg/*`).
- `energy:manage`: Dedicated to Energy Group administrative routes (`/energy-group/*`).
- `site:manage`: Dedicated to Site creation and lifecycle management (`/sites/*`).
- `user:write`: Dedicated to User CRUD administration (`/users/*`).
- `role:manage`: Dedicated strictly to Custom Role management (`/roles/*`).

---

## 4. Predefined vs. Custom Roles

| Aspect | Predefined System Roles | Tenant Custom Roles |
|---|---|---|
| **`tenantId`** | `null` (Global) | Specific `tenantId` UUID |
| **`isPredefined`** | `true` | `false` |
| **Immutability** | **Immutable**: Cannot be modified, renamed, or deleted via API. Returns HTTP 400 `PREDEFINED_ROLE_IMMUTABLE`. | **Mutable**: Can be updated, renamed, cloned, or soft-deleted by tenant administrators. |
| **Available Baseline** | 15 roles mirroring the legacy `UserRole` enum (`SUPER_ADMIN`, `ADMIN`, `MANAGER`, `OPERATOR`, `ZONE_*`, `AREA_*`, `SITE_*`, `VIEWER`, etc.). | Created dynamically by tenant administrators. |

---

## 5. Permission Resolution & Request Flow

```text
Incoming HTTP Request
  │
  ├── 1. `authenticate` Middleware
  │     ├── Extract Bearer JWT
  │     ├── Decoupled Session Cache Check: `bms:auth:<md5(token)>` (returns BMSUser with permissions: [])
  │     └── Attach `req.user`
  │
  ├── 2. `requirePermission('device:read')` Middleware
  │     ├── Check SuperAdmin Override: `*` wildcard or `SUPER_ADMIN` role → PASS
  │     │
  │     ├── Dynamic Permission Resolution (`PermissionResolver.resolve(userId)`):
  │     │     ├── Step A: Check Redis Cache: `bms:rbac:user:{userId}` (TTL: 60s)
  │     │     │     └── [Hit] Return cached permission string array
  │     │     │
  │     │     └── [Miss] Query PostgreSQL via Prisma:
  │     │           ├── Fetch User with `role` relation
  │     │           ├── If `user.roleId` is set:
  │     │           │     └── Fetch all `RolePermission` records for roleId
  │     │           └── Fallback: If `user.roleId` is null:
  │     │                 └── Resolve Predefined Role matching `user.role` enum
  │     │           ├── Expand implications via `expandPermissions()`
  │     │           ├── Store expanded array in Redis (`bms:rbac:user:{userId}`, TTL 60s)
  │     │           └── Return resolved permissions
  │     │
  │     └── Verify Required Permission:
  │           ├── Evaluates `hasPermission(simulatedUser, 'device:read')`
  │           ├── [Authorized] → `next()`
  │           └── [Denied] → HTTP 403 Forbidden (`INSUFFICIENT_PERMISSIONS`)
  │
  └── 3. Domain Controller / Service Execution
```

---

## 6. User Management & Assignment Workflow

### Dual-State Sync (`roleId` & `role`)
To ensure zero degradation during transitions and complete backward compatibility:
1. **Assigning a Predefined Role:**
   - Setting a predefined role (e.g. `MANAGER`) sets `user.roleId` to the matching predefined role's ID AND keeps `user.role = 'MANAGER'`.
2. **Assigning a Custom Role:**
   - Setting a custom role sets `user.roleId` to the custom role's ID AND sets `user.role = 'VIEWER'`. This ensures that if the system is rolled back to legacy code, the user degrades safely to read-only access rather than an escalated state.

### Option (b) Automatic Feature-to-Role Conversion
When users are created or updated via legacy endpoints with a non-empty `features` JSON object:
1. `featureRoleConverter.convertFeaturesToRole()` extracts individual feature permissions across all 4 legacy schemas (Shapes A, B, C, D).
2. **Security Barrier:** Any administrative `:manage` codes (`dg:manage`, `energy:manage`, `site:manage`, `role:manage`, `user:write`) are **strictly filtered out**.
3. A tenant custom role is automatically synthesized and assigned (e.g., `"Custom - User Name"`).
4. The user's legacy column is set to `user.role = 'VIEWER'`.

### Last-Admin Protection Guard (`ensureNotLastAdmin`)
The system prevents accidental tenant lockout:
- If a user is an active administrator (`user.role === 'ADMIN'` or assigned a role containing `user:write` / `role:manage`), the system counts other active administrators in the same tenant.
- If `otherAdminCount === 0`, attempts to:
  - Deactivate the user (`status = INACTIVE / SUSPENDED`)
  - Soft-delete the user (`deletedAt = now()`)
  - Demote the user to a non-admin role
  are strictly rejected with HTTP 400 Bad Request (`LAST_ADMIN_CANNOT_BE_REMOVED`).

---

## 7. Role CRUD API Reference

Base Path: `/api/v1/roles` (Guarded by `requirePermission('role:manage')`)

| Method | Path | Description | Access Rules & Barriers |
|---|---|---|---|
| `GET` | `/roles` | List predefined system roles and tenant custom roles. | Returns predefined roles + custom roles matching caller's tenant. |
| `POST` | `/roles` | Create a new custom tenant role. | **Subset Rule:** Caller can only grant permissions they possess. Non-SuperAdmins cannot grant `role:manage` or `*`. |
| `GET` | `/roles/:id` | Get detailed role metadata and permissions. | Tenant isolation enforced. Returns 404 for other tenants' roles. |
| `PATCH` | `/roles/:id` | Update custom role name, description, or permissions. | Predefined roles are immutable (400 `PREDEFINED_ROLE_IMMUTABLE`). |
| `DELETE`| `/roles/:id` | Soft-delete a custom tenant role. | Blocked if role is assigned to active users (409 `ROLE_IN_USE`). |
| `POST` | `/roles/:id/clone` | Clone an existing role into a new custom tenant role. | Requires explicit unique name (`NAME_REQUIRED`). Copies all permissions. |
| `GET` | `/api/v1/permissions` | List catalog permissions filtered by tenant hardware entitlement. | Modules not entitled for tenant/site are omitted. |

---

## 8. Verification & Parity Guarantees

The codebase includes automated verification and regression test suites:

```bash
# 1. Full Unit & Security Integration Test Suite
npm test
# Runs:
#  - auth-security.test.ts (Token lifecycle, refresh rotation, rate limiting)
#  - requireSiteAccess.test.ts (Multi-tenant site hierarchy boundaries)
#  - role-crud.test.ts (Role CRUD, entitlement filtering, clone validation)
#  - user-assignment.test.ts (Dual sync, Option b conversion, rollback parity)
#  - rbac-security.test.ts (Immutability, cross-tenant isolation, last-admin guard)

# 2. Comprehensive Matrix Route Parity
npm run rbac:verify-matrix
# 330/330 checks passed (100.0% parity across all 15 roles and 22 route groups)

# 3. Live Active Database User Parity
npm run rbac:verify-users
# 418/418 checks passed (100.0% parity across all 19 active DB users and 22 route groups)
```
