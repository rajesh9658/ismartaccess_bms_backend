# User Authentication and Identity Architecture Map

**Platform:** iSmartAccess BMS Backend  
**Document Version:** 1.0.0  
**Status:** Baseline Architectural Map  
**Target Path:** `docs/security/user-auth-architecture.md`

---

## 1. System Overview & Context

The iSmartAccess BMS (Building Management System) backend is a modular Express/TypeScript platform orchestrating IoT telemetry, device commands, alarming, energy groups, ticketing, and reporting across hierarchical multi-tenant physical spaces:

```text
Company (SaaS Root)
  └── Tenant (Organization Level)
        └── Zone (Regional / City Level)
              └── TenantArea (District / Campus Level)
                    └── Site (Physical Facility / Building Complex)
                          ├── Building (Structure)
                          │     └── Area (Floor / Room / Operational Area)
                          │           └── Asset (Equipment / Panel / System)
                          │                 └── Device (IoT Sensor / Meter / Controller)
                          └── EnergyGroup / DG / Tickets / Reports
```

Authentication and Identity management in this platform operate in a **hybrid mode**:
1. **Local BMS Identity**: Database-backed users, credentials, refresh tokens, and permissions stored in PostgreSQL (managed via Prisma ORM) and cached in Redis.
2. **External Sochiot Auth Engine Integration**: Legacy external OAuth/SSO-style auth engine (`/api/auth-engine/*`) accessed via an API Gateway with fallback token verification and bidirectional synchronization for Sochiot-linked accounts.

---

## 2. Authentication Components & Lifecycle

### 2.1 Complete Authentication Lifecycle

```text
1. User Login (POST /api/v1/auth/login)
   ├── Rate Limit Check (IP-based sliding window in Redis: 5 attempts / 15m)
   ├── Account Lockout Check (Email-based progressive backoff in Redis: up to 1 hr)
   ├── User Lookup (PostgreSQL: find user by normalized email)
   ├── Constant-time Password Hash Verification (scrypt with salt)
   ├── Status & Activation Check (UserStatus.ACTIVE)
   ├── Role & Permission Computation:
   │   ├── Primary: Relational `Role` and `RolePermission` via `PermissionResolver`
   │   ├── Fallback: If `user.roleId` is null, resolve to Predefined System Role matching `user.role` enum
   │   └── Cache: Cached in Redis (`bms:rbac:user:<userId>`) with 60-second TTL
   ├── Token Generation (JWT access token: 15 min; Refresh token: 7 days; legacy permissions in claims for rollback safety)
   ├── Refresh Token Storage (SHA-256 hash stored in PostgreSQL `refresh_tokens`)
   ├── Cookie Dispatch (Optional HttpOnly, SameSite=Lax cookie for refresh token)
   └── Audit Logging (PostgreSQL `login_history` record)

2. Authenticated API Request (Header: `Authorization: Bearer <accessToken>`)
   ├── Express App Pipeline (Helmet, CORS validation, Body parsers, Cookie parser)
   ├── `authenticate` Middleware:
   │   ├── Extract Bearer token
   │   ├── Check Redis cache (`auth:<md5(token)>`) for pre-resolved `BMSUser` (decoupled with `permissions: []`)
   │   ├── [Cache Miss] Verify JWT signature with `JWT_ACCESS_SECRET` / `JWT_SECRET`
   │   ├── Validate issuer (`bms-platform`), audience (`bms-api`), and `type === 'access'`
   │   ├── Check token revocation status in Redis blacklist
   │   ├── Resolve local active user from PostgreSQL
   │   ├── [Fallback] If token is not local BMS, query `/api/auth-engine/user/me`
   │   ├── Resolve dynamic permissions via `permissionResolver.resolve(user.id)` (cached 60s in Redis)
   │   ├── Resolve tenant & primary site access from zone locations
   │   ├── Cache resolved `BMSUser` in Redis for 5 minutes (permissions decoupled)
   │   └── Attach `req.user`, `req.token`, and `req.siteId` to Express Request
   │
   ├── `requirePermission` / `requireAnyPermission` Middleware:
   │   ├── Verify authenticated user context
   │   ├── Check SuperAdmin override (`*` wildcard or `SUPER_ADMIN` role)
   │   └── Evaluate required permission (e.g. `device:read`, `dg:manage`, `user:write`) against expanded permissions array
   │
   ├── `requireSiteAccess` Middleware:
   │   ├── SuperAdmin bypass
   │   ├── Extract target `siteId` from URL route params, query, or body
   │   ├── Lookup cached user accessible site IDs (`bms:user:sites:<userId>`)
   │   ├── [Cache Miss] Query `siteService.getAccessibleSites` via hierarchy
   │   └── Block unauthorized cross-tenant / cross-site requests with 403 Forbidden
   │
   └── Domain Controller / Service Execution
```

### 2.2 Token Refresh & Rotation Lifecycle

```text
POST /api/v1/auth/refresh
  ├── Rate Limit Check (`refresh:ip:<ip>`, max 10 requests / 5m)
  ├── Extract Refresh Token (from HttpOnly cookie or request body fallback)
  ├── Compute SHA-256 Hash of incoming refresh token
  ├── Query PostgreSQL `refresh_tokens` by hash:
  │   ├── Check Existence: If not found → 401 INVALID_REFRESH_TOKEN
  │   ├── Check Revocation: If already revoked → TOKEN REUSE DETECTED!
  │   │     └── Security Reaction: Revoke ALL refresh tokens for that user immediately
  │   └── Check Expiration: If `expiresAt < now()` → 401 TOKEN_EXPIRED
  ├── Invalidate Old Refresh Token (`revoked = true`, `revokedAt = now()`)
  ├── Issue New Refresh Token (Cryptographically secure random string, hashed & stored)
  ├── Invalidate Old Excess Tokens (retention limit: keep last 10 tokens per user)
  ├── Re-fetch User from PostgreSQL & verify `status === ACTIVE`
  ├── Recompute Permissions & Issue Fresh JWT Access Token (15-min expiry)
  └── Update Cookie & Return `{ accessToken, refreshToken, expiresIn }`
```

### 2.3 Session Termination & Revocation Lifecycle

```text
1. Single-Device Logout (POST /api/v1/auth/logout)
   ├── Invalidate specific incoming refresh token in PostgreSQL
   ├── Blacklist active JWT access token in Redis until expiry
   ├── Evict user authentication cache in Redis
   └── Clear HttpOnly cookies on client

2. Universal Logout (POST /api/v1/auth/logout-all)
   ├── Revoke all active refresh tokens for user in PostgreSQL (`revoked = true`)
   ├── Increment user token version / session epoch in Redis
   ├── Invalidate all user site access caches
   └── Clear HttpOnly cookies

3. Password Change / Reset Invalidation
   ├── Update password hash in PostgreSQL
   ├── Immediately revoke ALL refresh tokens for user
   ├── Purge user cached permissions and profile in Redis
   └── Force re-authentication on all client sessions
```

---

## 3. Data Stores & Storage Mapping

| Entity | Primary Store | Storage Format / Mechanism | Access Patterns & Indexes |
|---|---|---|---|
| **Users** | PostgreSQL (`users`) | Prisma ORM: `id` (cuid), `email` (unique), `passwordHash`, `roleId` (FK to `roles`), `role` (legacy fallback enum), `status`, `tenantId`, `companyId`, `features` (legacy JSON) | `email` index, `tenantId` index, `companyId` index, `roleId` index, composite `(scopeType, scopeId)` |
| **Roles** | PostgreSQL (`roles`) | Cuid, `name`, `description`, `isPredefined`, `tenantId`, `isDeleted`, `deletedAt` | Unique index on `(name, tenantId) WHERE deletedAt IS NULL`, index on `tenantId` |
| **Feature Permissions** | PostgreSQL (`feature_permissions`) | `code` (string PK), `name`, `category`, `description` | 49 system permission catalog definitions |
| **Role Permissions** | PostgreSQL (`role_permissions`) | `roleId` (FK), `permissionCode` (FK) | Composite primary key `(roleId, permissionCode)`, index on `permissionCode` |
| **Password Hashes** | PostgreSQL (`users.passwordHash`) | Node.js `crypto.scrypt` with 16-byte random salt: `salt:derivedKey` (hex encoded) | Stored only in `passwordHash` column; never selected in public DTOs |
| **Refresh Tokens** | PostgreSQL (`refresh_tokens`) | Stored as SHA-256 hex digest (`token`); raw token never stored | Unique index on `token`, index on `userId`, retention limit: 10 per user |
| **Sessions** | PostgreSQL (`sessions`) | Model defined in schema (cuid, userId, token, expiresAt, isActive) | Currently dormant; refresh tokens handle session lifecycle |
| **Password Resets** | PostgreSQL (`password_resets`) | Token, 6-digit numeric resetCode, 1-hour expiration | Index on `token`, index on `userId` |
| **Tenants** | PostgreSQL (`tenants`) | Cuid, companyId, name, email, subscription, features JSON | Index on `companyId`, unique on `sochiotOrgId` |
| **Sites** | PostgreSQL (`sites`) | Int autoincrement, tenantId, zoneId, areaId, sochiotLocationId | Indexed on `tenantId`, `zoneId`, `areaId`, `sochiotLocationId` |
| **Login History** | PostgreSQL (`login_history`) | Cuid, userId, email, success, IP, User-Agent, timestamp | Index on `userId`, index on `createdAt` |
| **Auth Session Cache** | Redis | Key `bms:auth:<md5(token)>`, TTL: 300s, Value: serialized `BMSUser` (permissions decoupled: `permissions: []`) | Key-value lookup on every request |
| **RBAC Permission Cache** | Redis | Key `bms:rbac:user:<userId>`, TTL: 60s, Value: string array of resolved & expanded permission codes | Dynamic lookup by `PermissionResolver` |
| **Site Access Cache** | Redis | Key `bms:user:sites:<userId>`, TTL: 300s, Value: JSON array `number[]` | Read on `requireSiteAccess()` evaluation |
| **Rate Limit Counters** | Redis | Keys `bms:ratelimit:login:ip:*`, sliding window sorted sets (`ZADD`, `ZREMRANGEBYSCORE`) | Evaluated atomically via Lua script |
| **Account Lockout** | Redis | Keys `bms:lockout:<email>`, TTL: 86400s; lock duration keys with TTL | Incremented on failed login |
| **Token Blacklist** | Redis | Keys `bms:blacklist:<token>`, TTL: token remaining lifetime | Checked during token validation |

---

## 4. Trust Boundaries & Enforcement Architecture

```text
+-----------------------------------------------------------------------------------+
| UNTRUSTED EXTERNAL ZONE                                                           |
| Browser / Web App (React)  •  Mobile Client  •  External Third-Party Integrations |
+-----------------------------------------------------------------------------------+
                                         │
                         HTTPS Request with Bearer Token / Cookie
                                         ▼
+-----------------------------------------------------------------------------------+
| DMZ / INGRESS BOUNDARY                                                            |
| Reverse Proxy (Nginx / AWS ALB)                                                   |
| - SSL/TLS Termination                                                             |
| - Header Sanitization (`X-Forwarded-For`, `Host`)                                 |
+-----------------------------------------------------------------------------------+
                                         │
                                         ▼
+-----------------------------------------------------------------------------------+
| APPLICATION BOUNDARY (Express.js 5.2 Node.js Process)                             |
|                                                                                   |
|  1. Global Middleware: Helmet, CORS Whitelist, Cookie Parser, JSON Body Parser    |
|                                                                                   |
|  2. Authentication Barrier (`authenticate`):                                      |
|     - Verifies token signature & claims OR delegates to API Gateway               |
|     - Checks revocation and blacklist in Redis                                    |
|     - Reconstructs trusted `AuthenticatedRequest` (`req.user`)                    |
|                                                                                   |
|  3. Authorization Barrier (`requirePermission` / `requireAnyPermission`):         |
|     - Validates role/permission requirements server-side                          |
|     - Front-end assertions are NEVER trusted                                      |
|                                                                                   |
|  4. Multi-Tenant Isolation Barrier (`requireSiteAccess` / Tenant Scope Guard):    |
|     - Rejects any request attempting to access resources outside allowed sites   |
|     - Prevents BOLA / IDOR across tenant boundaries                               |
|                                                                                   |
|  5. Domain Services & Repositories:                                               |
|     - Explicit parameter allowlisting (No mass assignment)                        |
|     - Parameterized SQL / Prisma queries                                          |
+-----------------------------------------------------------------------------------+
                   │                     │                    │
                   ▼                     ▼                    ▼
+-----------------------+ +--------------------+ +----------------------------------+
| PERSISTENCE TIER      | | CACHE TIER         | | EVENT / STREAMING TIER           |
| PostgreSQL 16 (Prisma)| | Redis 7 (ioredis)  | | RabbitMQ & Socket.IO             |
| - Relational integrity| | - Token Cache      | | - Internal event bus             |
| - Foreign keys        | | - Rate limiting    | | - Real-time push (Redis adapter) |
| - Transactions        | | - Blacklist        | | - Worker task distribution       |
+-----------------------+ +--------------------+ +----------------------------------+
```

---

## 5. Decision Points Summary

1. **Authentication Decision**: Made in `src/common/middleware/authenticate.ts`. Verifies local JWT first. If invalid/expired/absent and a token is supplied, queries external auth engine. Attaches canonical `BMSUser` to `req.user`. Session cache in Redis decouples permissions (`permissions: []`) so permission changes take effect without waiting for 5-minute token cache expiry.
2. **Permission Decision**: Made in `src/common/middleware/requirePermission.ts` (`requirePermission` and `requireAnyPermission`). Evaluates dynamic permissions resolved via `PermissionResolver`. SuperAdmin bypasses using `*` wildcard or `SUPER_ADMIN` role.
3. **RBAC Permission Resolution**: Handled by `PermissionResolver` (`src/modules/rbac/permission-resolver.ts`). Resolves user permissions via `user.roleId` → `Role` → `RolePermission` → `FeaturePermission` with 60s Redis caching (`bms:rbac:user:{userId}`). If `user.roleId` is null, falls back seamlessly to the system predefined role matching `user.role` enum.
4. **Tenant / Site Isolation Decision**: Made in `requireSiteAccess()` and in domain services (e.g. `siteService.getAccessibleSites`, `tenantService.findAll`). Maps user permissions and zone hierarchy down to permitted site IDs using standardized cache key `bms:user:sites:{userId}`.
5. **Role Management & Entitlement Boundary**: Handled by `RoleService` and `EntitlementService` (`src/modules/rbac`). Predefined roles are immutable. Tenant Admins can create and clone custom roles strictly for their tenant and entitled site hardware modules. Privilege escalation (granting `role:manage`, `*` wildcard, or permissions outside caller's own set) is blocked.
6. **Last-Admin Protection Guard**: Enforced in `UserService` (`src/modules/user/user.service.ts`). Ensures that the last active administrator of any tenant cannot be deleted, deactivated, or demoted to a non-admin role (`LAST_ADMIN_CANNOT_BE_REMOVED`).
7. **Option (b) Automatic Feature-to-Role Conversion**: Handled by `featureRoleConverter` (`src/modules/rbac/feature-role-converter.ts`). When users are created or updated with non-empty `features` JSON, the system automatically synthesizes a custom tenant role while setting legacy `role=VIEWER` and strictly barring administrative `:manage` codes.
8. **Credential Verification**: Made in `AuthService.login()` via `PasswordService.verify()` using constant-time comparison against scrypt hash.
