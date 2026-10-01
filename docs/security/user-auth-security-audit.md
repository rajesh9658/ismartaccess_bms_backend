# User Authentication and Identity Security Audit Report

**Platform:** iSmartAccess BMS Backend (`ismartaccess_bms_backend`)  
**Auditor:** Senior Principal Backend & Security Architect  
**Date:** September 30, 2026  
**Assessment Standard:** OWASP ASVS v4.0 / OWASP Top 10 API Security Risks (2023) / Multi-Tenant Isolation Standard  
**Document Target:** `docs/security/user-auth-security-audit.md`

---

## 1. Executive Summary

A comprehensive architectural and security audit of the User Management and Authentication subsystem was conducted across all routes, middleware, controllers, services, repositories, and Prisma models in `ismartaccess_bms_backend`.

The platform serves as the central IoT and operations brain for commercial multi-tenant buildings. While modern security fundamentals (Zod request validation, scrypt password hashing, Redis-based sliding rate-limiting, and `requireSiteAccess()` middleware) were recently introduced, the audit discovered **critical multi-tenant isolation breaches (BOLA / IDOR), privilege escalation paths in user management, broken refresh-token revocation on logout, algorithmic flaws in RBAC evaluation, and plaintext storage of password reset tokens**.

### Risk Posture Overview

| Severity | Count | Primary Impact |
|---|---|---|
| **P0 — Critical** | 4 | Complete cross-tenant data access, privilege escalation to `SUPER_ADMIN`, unauthorized user manipulation |
| **P1 — High** | 6 | Broken refresh token revocation on logout (P2025 DB crash), RBAC role/permission mismatch, plaintext reset tokens, token blacklist bypass |
| **P2 — Medium** | 5 | Information leakage in error handler, lack of algorithm whitelist in JWT verification, missing email verification route, fallback secret confusion |
| **P3 — Low** | 3 | Inconsistent refresh token representation (JWT vs 96-char hex), unused legacy session model, OpenAPI documentation contract drift |
| **P4 — Informational**| 2 | Hardcoded secret placeholders in dev `.env`, Redis cache invalidation strategies on user deactivation |

---

## 2. Current Authentication Architecture

The application implements a hybrid authentication pipeline supporting local BMS identity alongside external Sochiot Auth Engine fallback:

1. **Authentication Engine**: Express 5.2 application mounted in `src/app.ts` with API routes under `/api/v1/auth`, `/api/v1/users`, `/api/v1/tenants`, `/api/v1/sites`, and other resources.
2. **Local Identity**: User records stored in PostgreSQL via Prisma (`User`, `RefreshToken`, `LoginHistory`, `PasswordReset`). Password verification uses Node.js standard `crypto.scrypt` with a 16-byte random salt.
3. **Session & Token Format**: Access tokens are signed JWTs (`HS256`, 15-minute validity). Refresh tokens are 7-day credentials whose SHA-256 hashes are stored in the `refresh_tokens` table.
4. **Middleware Stack**:
   - `authenticate` in [authenticate.ts](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/common/middleware/authenticate.ts): Extracts `Bearer` token from `Authorization` header, checks 5-minute Redis cache (`auth:<md5(token)>`), attempts local JWT verification with `JwtService`, falls back to `/api/auth-engine/user/me` on the API Gateway, and extracts primary `siteId`.
   - `requirePermission` in [requirePermission.ts](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/common/middleware/requirePermission.ts): Evaluates permissions against `req.user.permissions`.
   - `requireSiteAccess` in [requirePermission.ts](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/common/middleware/requirePermission.ts): Checks target `siteId` against user's permitted sites resolved from `siteService.getAccessibleSites()`.

---

## 3. Authentication Flow Review

### 3.1 Login Flow
- **Path**: `POST /api/v1/auth/login` handled by `AuthController.login` → `AuthService.login`.
- **Defenses Present**:
  - IP-based sliding window rate limiter: 5 attempts per 15 minutes, with a 1-hour block (`rateLimiter.check`).
  - Account lockout: Progressive lock durations (1m, 5m, 15m, 1h) based on consecutive failed attempts.
  - Constant-time verification: Uses `DUMMY_HASH` when user is not found to defend against user enumeration timing attacks.
- **Weaknesses Identified**:
  - Initial login produces a signed JWT refresh token via `jwtService.generateRefreshToken()`, but upon refresh, `refreshTokenService.rotate()` generates a 96-character random hex string. The client receives two completely different token types depending on whether it is initial login or rotation.
  - When setting cookies, `cookieService.setRefreshToken()` sets `path: '/api/v1/auth/refresh'`. Browsers do not submit this cookie to `/api/v1/auth/logout`.

### 3.2 Token Refresh Flow
- **Path**: `POST /api/v1/auth/refresh` handled by `AuthController.refresh` → `AuthService.refreshToken`.
- **Defenses Present**: Refresh token rotation with reuse detection. If a revoked token is reused, all refresh tokens for that user are revoked.
- **Weaknesses Identified**:
  - Token reuse security event logging fails silently with foreign key errors because it attempts to log into `module_action_logs` with `siteId: 0` and `deviceId: 0`.

### 3.3 Logout Flow
- **Path**: `POST /api/v1/auth/logout` handled by `AuthController.logout` → `AuthService.logout`.
- **Defenses Present**: Attempts token revocation and clears cookies.
- **Critical Flaw**: `AuthController.logout` passes the raw refresh token string from `req.body.refreshToken` directly to `refreshTokenService.revoke(refreshToken)`. In `RefreshTokenRepository.revoke(tokenId)`, Prisma executes `where: { id: tokenId }`. Searching the primary key `id` with a raw token string or hash throws Prisma error `P2025: Record to update not found`, causing the logout endpoint to crash or fail.
- Furthermore, because `refresh_token` cookie is scoped to `/api/v1/auth/refresh`, calling logout from a cookie-based client sends no refresh token in the body, causing `authService.logout` to revoke ALL active sessions for that user across all devices.

---

## 4. Authorization Architecture Review

1. **Role Model**: `UserRole` enum (`SUPER_ADMIN`, `ADMIN`, `MANAGER`, `OPERATOR`, `VIEWER`, etc.).
2. **Permission Evaluation**: `hasPermission()` in [api-client.ts](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/common/utils/api-client.ts) evaluates `user.permissions.includes(requiredPermission)` or `isSuperAdminUser(user)`.
3. **Severe RBAC Disconnect**:
   - Routes in `site.routes.ts`, `zone.routes.ts`, `tenant-area.routes.ts`, `profile.routes.ts`, `ticket.routes.ts`, and `report.routes.ts` call `requirePermission('ADMIN')`.
   - However, `getUserPermissions()` computes permissions based on the role and returns strings like `'user:read'`, `'user:write'`, `'device:read'`, `'device:write'`, `'report:read'`, `'ticket:write'`. It does NOT include the literal string `'ADMIN'`!
   - As a result, users with `role: 'ADMIN'` have `hasPermission(user, 'ADMIN') === false`. Only users with `SUPER_ADMIN` or `isRootUser: true` can access any route protected by `requirePermission('ADMIN')`. Standard administrators are completely locked out of administrative endpoints.

---

## 5. Multi-Tenant Security Model Review (P0)

In a multi-tenant BMS, physical and logical data boundaries must follow strict hierarchical scoping:
`Tenant → Zone → Area → Site → Building → Area → Asset → Device`.

### Critical Isolation Flaws Found:
1. **Unprotected User Enumeration and Cross-Tenant Modification (`user.routes.ts`)**:
   - `GET /api/v1/users` has NO permission check and NO tenant parameter validation. If `req.siteId` is not set on the caller, it calls `findAll(skip, pageSize, filters)` with NO tenant filter, dumping ALL users across all tenants.
   - `GET /api/v1/users/:userId` has NO permission check.
   - In `checkUserManagementAccess()` ([user.service.ts](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/modules/user/user.service.ts#L650)), `targetUser.scopeId` is converted to `Number(targetUser.scopeId)`. For any user with `scopeType: ScopeType.TENANT`, `scopeId` is a CUID (NaN). If `targetSiteId` is NaN or undefined, the site check is bypassed, and `tenantId` is NEVER checked. A tenant admin from Tenant A can view, edit, or delete users belonging to Tenant B.
2. **Unrestricted Tenant and Hierarchy Querying (`tenant.routes.ts`, `site.routes.ts`)**:
   - `GET /api/v1/tenants/:tenantId`: No authorization check. Any authenticated user can read any tenant's profile, contact info, subscription, and license status.
   - `GET /api/v1/tenants/:tenantId/dashboard`: No authorization check. Any authenticated user can inspect any tenant's device counts, active alarms, and operational summary.
   - `GET /api/v1/tenants/:tenantId/sites`: No tenant authorization check. Exposes all site IDs and metadata for any tenant.
   - `GET /api/v1/zones/:zoneId/sites` and `GET /api/v1/areas/:areaId/sites`: No authorization check.
   - `GET /api/v1/sites/filter`: Allows arbitrary `tenantId`, `zoneId`, `areaId` query parameters with no check against caller's assigned tenant.
3. **Cross-Tenant Asset Inspection & Modification (`asset.routes.ts`)**:
   - `GET /api/v1/assets/:assetId`, `GET /api/v1/assets/:assetId/tree`, `GET /api/v1/assets/:assetId/devices`, `PATCH /api/v1/assets/:assetId`, `DELETE /api/v1/assets/:assetId`: Routes mounted under `/assets` lack `siteId` in the URL. `requireSiteAccess()` skips evaluation when `siteId` is undefined, and `AssetController` / `AssetService` perform no validation verifying whether `asset.siteId` is in the user's permitted sites. Any user who knows an `assetId` can view, mutate, or delete another tenant's building assets.
4. **Tenant Assignment Bypass in `site.service.ts`**:
   - Line 333: `if (tenantId && accessibleTenantIds.size > 0 && !accessibleTenantIds.has(tenantId))`. If a user does not have any `accessibleTenantIds` populated, `accessibleTenantIds.size > 0` evaluates to `false`, allowing them to assign sites to arbitrary tenants.

---

## 6. JWT Security Review

1. **Algorithms & Confusion**: `JwtService.verifyAccessToken()` does not pass `algorithms: ['HS256']` to `jwt.verify()`.
2. **Secret Separation & Fallback**:
   - `this.accessSecret = env.JWT_ACCESS_SECRET || env.JWT_SECRET;`
   - `this.refreshSecret = env.JWT_REFRESH_SECRET || env.JWT_SECRET;`
   - If dedicated secrets are not provided, both default to `JWT_SECRET`. While the token payload carries a `type: 'access' | 'refresh'` check, using separate cryptographic keys is required for production defense-in-depth.
3. **Revocation & Blacklist Bypass**:
   - `JwtService.revokeToken()` writes revoked tokens to Redis key `bms:blacklist:<token>`.
   - However, `authenticate.ts` NEVER calls `jwtService.isTokenRevoked(token)`.
   - Tokens blacklisted upon logout remain fully valid until their 15-minute expiration window closes.
4. **Redis Cache Staleness**:
   - `authenticate.ts` caches authenticated users in Redis by MD5 hash of the token for 300 seconds (5 minutes).
   - If a user is deactivated, deleted, or their permissions are altered in PostgreSQL, the cached user object continues to authorize requests for up to 5 minutes.

---

## 7. Refresh Token Security Review

1. **Storage Security**: Refresh tokens are properly hashed using SHA-256 prior to database storage in `refresh_tokens.token`.
2. **Rotation & Reuse Detection**: Rotation logic is implemented. When token reuse is detected, all tokens for the user are revoked.
3. **Storage Retention**: `cleanupOldTokens(userId, 10)` enforces a maximum of 10 active tokens per user.
4. **Defect**: The logout route crashes when attempting to revoke by token string instead of token hash/ID.
5. **Defect**: Initial login returns a JWT refresh token, whereas rotated tokens return a 96-char hex string.

---

## 8. Password Security Review

1. **Hashing Algorithm**: `crypto.scrypt` with a 16-byte random salt, derived key length 64 bytes, constant-time verification via `crypto.timingSafeEqual`.
2. **Password Complexity**: Minimum 8 characters with uppercase, lowercase, number, and special character required during registration, password change, and password reset.
3. **Plaintext Password Reset Tokens**:
   - `PasswordReset` stores `token` and `resetCode` in PLAINTEXT in PostgreSQL table `password_resets`.
   - If database read access is compromised, active password reset tokens can be intercepted to take over accounts.
   - Recommended fix: Store the SHA-256 hash of reset tokens, matching the pattern used for refresh tokens.
4. **Orphaned Reset Tokens**: Upon successful password reset, only the specific token is marked `used: true`. All other pending tokens for that user remain active.

---

## 9. Session Management Review

- The Prisma schema defines a `Session` model with `userAgent`, `ipAddress`, `isActive`, `createdAt`, `endedAt`.
- However, the application currently manages user sessions purely through the `RefreshToken` table and JWTs; the `Session` model is completely dormant.
- Session invalidation on password change correctly calls `refreshTokenService.revokeAllForUser(userId)`.

---

## 10. RBAC / Permission Review

1. **SuperAdmin Privileges**: SuperAdmins bypass all permission and site checks.
2. **Role Name vs Permission String Mismatch**: `requirePermission('ADMIN')` fails for users whose `role === 'ADMIN'` because permissions array only contains action strings.
3. **Role Escalation**: `createUser` and `updateUser` accept `role: z.nativeEnum(UserRole)` without verifying that the caller has sufficient authority to grant that role. An administrator can escalate any existing viewer or newly created user to `SUPER_ADMIN`.

---

## 11. User Management API Review

| Endpoint | Method | Auth Required | Permission Required | Vulnerabilities Found |
|---|---|---|---|---|
| `/users` | `GET` | Yes | None | Information disclosure: Returns all users across all tenants if siteId is omitted |
| `/users/:userId` | `GET` | Yes | None | IDOR: Any authenticated user can view any user's profile |
| `/users` | `POST` | Yes | `PERM_MANAGE_ADMINISTRATORS` | Privilege escalation: Can create `SUPER_ADMIN`; cross-tenant creation if tenantId manipulated |
| `/users/:userId` | `PATCH` | Yes | `PERM_MANAGE_ADMINISTRATORS` | Privilege escalation: Can update target to `SUPER_ADMIN`; BOLA: Cross-tenant modification |
| `/users/:userId` | `DELETE` | Yes | `PERM_MANAGE_ADMINISTRATORS` | BOLA: Cross-tenant deletion due to missing tenantId verification |
| `/users/:userId/change-password` | `POST` | Yes | `PERM_MANAGE_ADMINISTRATORS` | BOLA: Can force reset password of users in other tenants |
| `/users/:userId/unlock` | `POST` | Yes | `PERM_MANAGE_ADMINISTRATORS` | BOLA: Cross-tenant account state modification |
| `/users/:userId/permissions` | `PATCH` | Yes | `PERM_MANAGE_ADMINISTRATORS` | Privilege escalation: Arbitrary feature permission assignment |

---

## 12. Database / Prisma Security Review

1. **Raw SQL Parameterization**: All `$queryRaw` instances use Prisma's tagged template literals (which use prepared statement parameterization). No SQL injection vulnerabilities found.
2. **Data Sanitization**: `sanitizeUser()` correctly strips `passwordHash`, `salt`, `mfaSecret`, and `mfaBackupCodes` from user API responses.
3. **Transaction Safety**: Multi-step user creations and updates operate without `$transaction`. While not causing immediate vulnerabilities, concurrent deletions or unique constraint collisions can leave orphaned reset tokens.

---

## 13. CORS / Browser Security Review

1. **CORS Configuration**: [cors.ts](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/config/cors.ts) dynamically checks origins against localhost, `sochiot.com` subdomains, `apptrueisense.in` subdomains, and `ALLOWED_ORIGINS`.
2. **Credentials**: `credentials: true` is configured with exact origin reflection (no wildcard `*` with credentials).
3. **Cookie Configuration**: Refresh token cookie is configured with `httpOnly: true`, `sameSite: 'lax'`, `secure: isProduction`.
4. **Defect**: Cookie path is set to `/api/v1/auth/refresh`, which prevents the browser from sending it during `/api/v1/auth/logout`.

---

## 14. Frontend Authentication Contract Review

1. **Storage Contract**: The frontend expects `{ accessToken, refreshToken, expiresIn, user }` from `/api/v1/auth/login`.
2. **Route Authorization**: Frontend route guards check user roles and features. However, backend must enforce all boundaries.
3. **Contract Discrepancy**: The frontend refresh interceptor calls `/api/v1/auth/refresh` sending `refreshToken` in request body or via cookie. Both are supported in `auth.service.ts`.

---

## 15. Logging and Audit Trail Review

1. **Audit Logs**:
   - `login_history` records login attempts (email, success, IP, User-Agent).
   - Sensitive fields (passwords, tokens) are NOT logged in `login_history`.
2. **Defect in Security Event Logging**:
   - `refreshTokenService.logSecurityEvent()` attempts to write security events (`REFRESH_TOKEN_REUSE_DETECTED`) to `module_action_logs` with `siteId: 0` and `deviceId: 0`. Since foreign key constraints require valid `siteId` and `deviceId`, the database insert fails every time.

---

## 16. Performance and N+1 Review

1. **Authentication Caching**: Token resolution is cached in Redis for 5 minutes (`auth:<md5(token)>`), avoiding database round-trips for high-frequency telemetry API calls.
2. **Site Access Caching**: Accessible site IDs for a user are cached in Redis (`auth:user_sites:<userId>`) for 5 minutes.
3. **N+1 Avoidance**: User queries use composite indexes on `tenantId`, `email`, and `(scopeType, scopeId)`.

---

## 17. Findings by Severity

### Finding P0-1: Cross-Tenant User Management & Unrestricted BOLA / IDOR
- **Severity**: P0 — Critical
- **Category**: Broken Object Level Authorization (OWASP API1:2023) / Multi-Tenant Isolation
- **Affected Module**: `src/modules/user/`
- **Affected Endpoints**: `GET /api/v1/users`, `GET /api/v1/users/:userId`, `PATCH /api/v1/users/:userId`, `DELETE /api/v1/users/:userId`
- **Affected Files**: `src/modules/user/user.routes.ts`, `src/modules/user/user.service.ts`, `src/modules/user/user.controller.ts`
- **Evidence**:
  1. `user.routes.ts` mounts `GET /` and `GET /:userId` without `requirePermission` or tenant validation.
  2. In `user.service.ts` line 661: `const targetSiteId = targetUser.scopeId ? Number(targetUser.scopeId) : targetUser.siteId;`. When targetUser has `scopeType: TENANT`, `scopeId` is a CUID (NaN). The check `executorSiteId !== targetSiteId` fails to match numeric IDs, and `tenantId` is never validated.
- **Attack Scenario**: An authenticated tenant administrator from Tenant A sends `GET /api/v1/users` or `PATCH /api/v1/users/<tenant_b_user_id>` and modifies or deletes user accounts belonging to Tenant B.
- **Impact**: Total compromise of user data isolation across all tenants.
- **Root Cause**: Reliance on optional `siteId` without verifying `tenantId` parity between caller and target.
- **Recommended Fix**:
  1. Add `requirePermission('user:read')` and `requirePermission('user:write')` (or role checks) on user management routes.
  2. Enforce tenant boundary: `if (!isSuperAdmin && targetUser.tenantId !== callerTenantId) throw new ForbiddenError(...)`.
  3. Default `getUsers()` to filter by caller's `tenantId` when not SuperAdmin.
- **Implementation Complexity**: Low-Medium
- **Regression Risk**: Low (SuperAdmin behavior preserved)
- **Verification Method**: Test cross-tenant access between two tenant admin accounts; verify 403 Forbidden.

---

### Finding P0-2: Arbitrary Privilege Escalation to `SUPER_ADMIN` in User Management
- **Severity**: P0 — Critical
- **Category**: Broken Function Level Authorization (OWASP API5:2023) / Privilege Escalation
- **Affected Module**: `src/modules/user/`
- **Affected Endpoints**: `POST /api/v1/users`, `PATCH /api/v1/users/:userId`
- **Affected Files**: `src/modules/user/user.service.ts`, `src/modules/user/user.dto.ts`
- **Evidence**:
  `createUserSchema` and `updateUserSchema` accept `role: z.nativeEnum(UserRole)`. `UserService.updateUser()` applies `data.role` directly to the database update payload. While `checkUserManagementAccess()` checks `if (/admin/i.test(targetUser.role))`, it only inspects the *existing* role, not the *new* role being granted.
- **Attack Scenario**: A tenant manager or admin sends `PATCH /api/v1/users/<viewer_id>` with payload `{"role": "SUPER_ADMIN"}`. The viewer is promoted to global SuperAdmin.
- **Impact**: Full administrative takeover of the entire BMS infrastructure and all tenant sites.
- **Root Cause**: Missing role hierarchy enforcement comparing caller role against target role and new role.
- **Recommended Fix**: Enforce that non-SuperAdmins cannot grant `SUPER_ADMIN` or `ADMIN` roles, and cannot promote any user to or above their own role level.
- **Implementation Complexity**: Low
- **Regression Risk**: Low
- **Verification Method**: Attempt to create or update a user with `role: SUPER_ADMIN` using a tenant admin token; verify 403 Forbidden.

---

### Finding P0-3: Multi-Tenant Hierarchy Exposure and Unauthenticated BOLA
- **Severity**: P0 — Critical
- **Category**: Broken Object Level Authorization (OWASP API1:2023)
- **Affected Module**: `src/modules/tenant/`, `src/modules/site/`, `src/modules/asset/`
- **Affected Endpoints**:
  - `GET /api/v1/tenants/:tenantId`
  - `GET /api/v1/tenants/:tenantId/dashboard`
  - `GET /api/v1/tenants/:tenantId/sites`
  - `GET /api/v1/zones/:zoneId/sites`
  - `GET /api/v1/areas/:areaId/sites`
  - `GET /api/v1/assets/:assetId`
- **Affected Files**: `src/modules/tenant/tenant.controller.ts`, `src/modules/site/site.controller.ts`, `src/modules/asset/asset.controller.ts`
- **Evidence**:
  `TenantController.getOne` and `getDashboard` call `tenantService.findById(tenantId)` without validating caller's tenant affiliation. `SiteController.getByTenant` queries sites directly by tenant ID. `AssetController.getOne` queries assets directly without site access verification.
- **Attack Scenario**: A user from Tenant A queries `/api/v1/tenants/<tenantB_id>/dashboard` or `/api/v1/tenants/<tenantB_id>/sites` and extracts sensitive facility topology, alarm counts, and site locations of competitor Tenant B.
- **Impact**: Cross-tenant operational and corporate intelligence leakage.
- **Root Cause**: Missing tenant/site ownership check on hierarchical parameter routes.
- **Recommended Fix**: Validate caller's tenant/site access on all parameter routes. Non-SuperAdmins can only query resources under their own tenant/sites.
- **Implementation Complexity**: Medium
- **Regression Risk**: Low
- **Verification Method**: Execute curl requests from Tenant A user targeting Tenant B identifiers; verify 403 Forbidden.

---

### Finding P0-4: Unrestricted Resource Tenant Assignment Bypass
- **Severity**: P0 — Critical
- **Category**: Security Misconfiguration / Tenant Isolation Bypass
- **Affected Module**: `src/modules/site/`
- **Affected Files**: `src/modules/site/site.service.ts#L333`
- **Evidence**:
  `if (tenantId && accessibleTenantIds.size > 0 && !accessibleTenantIds.has(tenantId))`
  If a caller has no tenant IDs in `accessibleTenantIds` (e.g. newly created user or user without zoneLocations), `accessibleTenantIds.size > 0` is false, bypassing the guard entirely.
- **Attack Scenario**: A rogue operator assigns newly created physical sites or devices to an arbitrary high-value tenant organization.
- **Impact**: Unauthorized cross-tenant resource injection.
- **Root Cause**: Flawed defensive logic that only enforces restrictions if the whitelist is non-empty.
- **Recommended Fix**: If user is not SuperAdmin, `accessibleTenantIds` MUST be non-empty AND contain `tenantId`.
- **Implementation Complexity**: Low
- **Regression Risk**: Low
- **Verification Method**: Test site creation with non-superadmin having empty accessible tenants; verify 403 Forbidden.

---

### Finding P1-1: Broken Refresh Token Revocation on Logout (Runtime Error P2025)
- **Severity**: P1 — High
- **Category**: Broken Authentication / Runtime Crash
- **Affected Module**: `src/modules/identity/`
- **Affected Endpoints**: `POST /api/v1/auth/logout`
- **Affected Files**: `src/modules/identity/auth.controller.ts`, `src/modules/identity/application/auth.service.ts`, `src/modules/identity/infrastructure/repositories/refresh-token.repository.ts`
- **Evidence**:
  `AuthController.logout` passes `req.body.refreshToken` to `authService.logout()`, which passes it to `refreshTokenService.revoke(rawToken)`. In `RefreshTokenRepository.revoke(tokenId)`, Prisma runs `where: { id: tokenId }`. Passing a raw token string or hash to `where: { id }` fails because `id` is a CUID. Prisma throws `P2025 Record to update not found`.
- **Attack Scenario**: Legitimate user attempts to log out; request crashes with database error, token is not revoked, session remains active.
- **Impact**: Logout failure; active refresh tokens remain valid on the server.
- **Root Cause**: Confusion between token primary key `id` and the token value hash `token`.
- **Recommended Fix**:
  1. In `RefreshTokenService.revoke(rawOrHashedToken)`: Hash the token with SHA-256 and revoke via `where: { token: hash }` or find record first.
  2. When caller logs out without a body token, extract refresh token from cookies or revoke current session safely.
- **Implementation Complexity**: Low
- **Regression Risk**: Low
- **Verification Method**: Send `POST /api/v1/auth/logout` with a valid refresh token; verify 200 OK and database record marked `revoked: true`.

---

### Finding P1-2: RBAC Role Name vs Permission String Mismatch Locking Out Administrators
- **Severity**: P1 — High
- **Category**: Broken Access Control (OWASP API5:2023)
- **Affected Module**: `src/common/middleware/requirePermission.ts`, `src/common/utils/api-client.ts`, all routes requiring `'ADMIN'`
- **Affected Files**: `src/common/middleware/requirePermission.ts`, `src/common/utils/api-client.ts`, `src/modules/identity/application/auth.service.ts`
- **Evidence**:
  1. Routes specify `requirePermission('ADMIN')`.
  2. `auth.service.ts` grants permissions: `'user:read'`, `'user:write'`, `'device:read'`, `'device:write'`, `'report:read'`, `'ticket:read'`, `'ticket:write'`.
  3. `hasPermission` only checks `user.permissions.includes(requiredPermission)` and `isSuperAdminUser`.
  4. Standard administrators do NOT have `'ADMIN'` in `user.permissions`, so they receive 403 Forbidden on all admin endpoints.
- **Attack / Operational Scenario**: System administrators are unable to perform their duties unless granted global `SUPER_ADMIN`.
- **Impact**: Broken authorization model forcing over-privileging of staff to SuperAdmin.
- **Root Cause**: Conflation of role names (`ADMIN`) and fine-grained permission strings (`user:write`).
- **Recommended Fix**:
  1. Update `hasPermission()` to check:
     - `isSuperAdminUser(user)`
     - `user.roles?.includes(requiredPermission)` (role-based match)
     - `user.permissions?.includes(requiredPermission)` (permission-based match)
     - Wildcard matches (`*`, `module:*`)
- **Implementation Complexity**: Low
- **Regression Risk**: Low
- **Verification Method**: Authenticate as `role: ADMIN` and query `/api/v1/sites` POST; verify permission is granted.

---

### Finding P1-3: Plaintext Storage of Password Reset Tokens
- **Severity**: P1 — High
- **Category**: Cryptographic Failures (OWASP API2:2023)
- **Affected Module**: `src/modules/identity/`
- **Affected Endpoints**: `POST /api/v1/auth/forgot-password`, `POST /api/v1/auth/reset-password`
- **Affected Files**: `src/modules/identity/application/auth.service.ts`
- **Evidence**:
  In `auth.service.ts#L396`, `token` is stored as plaintext in `prisma.passwordReset.create({ data: { token } })`.
- **Attack Scenario**: Read-only database breach or backup exposure allows attacker to extract active reset tokens and reset passwords for administrative accounts.
- **Impact**: Account takeover via database exposure.
- **Root Cause**: Failing to hash one-time credential tokens before database storage.
- **Recommended Fix**: Store SHA-256 hash of reset token in `password_resets.token`. On redemption, hash incoming token before querying Prisma.
- **Implementation Complexity**: Low
- **Regression Risk**: Low
- **Verification Method**: Request reset; inspect database to confirm raw token is not stored in plaintext.

---

### Finding P1-4: JWT Blacklist Bypass in Authentication Middleware
- **Severity**: P1 — High
- **Category**: Broken Authentication
- **Affected Module**: `src/common/middleware/`
- **Affected Files**: `src/common/middleware/authenticate.ts`
- **Evidence**:
  `JwtService.revokeToken(token)` adds tokens to Redis `blacklist:<token>`. However, `authenticate.ts` NEVER checks `isTokenRevoked(token)`.
- **Attack Scenario**: User logs out or changes password; stolen access token continues to work until expiry.
- **Impact**: Inability to revoke compromised access tokens immediately.
- **Root Cause**: Missing blacklist check in `authenticate.ts`.
- **Recommended Fix**: In `authenticate.ts`, call `await jwtService.isTokenRevoked(token)` before accepting the token.
- **Implementation Complexity**: Low
- **Regression Risk**: Low
- **Verification Method**: Revoke token; verify subsequent request with that token returns 401 Unauthorized.

---

### Finding P1-5: Security Event Audit Logging Failure (PostgreSQL FK Violation)
- **Severity**: P1 — High
- **Category**: Security Logging and Monitoring Failures (OWASP API10:2023)
- **Affected Module**: `src/modules/identity/`
- **Affected Files**: `src/modules/identity/application/refresh-token.service.ts#L189`
- **Evidence**:
  `RefreshTokenService.logSecurityEvent()` inserts into `module_action_logs` with `siteId: 0` and `deviceId: 0`. Foreign key constraints on `siteId` and `deviceId` cause PostgreSQL to reject the insert every time.
- **Attack Scenario**: Refresh token reuse attacks or security events occur without any persistent security audit trail.
- **Impact**: Silent failure of critical security logging.
- **Root Cause**: Attempting to reuse a device-scoped table for system-level security events.
- **Recommended Fix**: Write security events to `login_history` or structured logger with alert level, avoiding foreign key violations.
- **Implementation Complexity**: Low
- **Regression Risk**: None
- **Verification Method**: Trigger token reuse; verify security log is persisted.

---

### Finding P1-6: Dual-Token Verification Fallback Leak
- **Severity**: P1 — High
- **Category**: Information Disclosure / Unintended External Delegation
- **Affected Module**: `src/common/middleware/`
- **Affected Files**: `src/common/middleware/authenticate.ts#L102`
- **Evidence**:
  If a token fails local BMS verification or the user is inactive in PostgreSQL, line 102 falls back to `getUserMeDetails(token)` sending the local token to the external Sochiot API Gateway.
- **Attack Scenario**: Internal local JWTs with BMS-specific claims are transmitted to external services during failed or inactive logins.
- **Impact**: Token leakage to external services.
- **Root Cause**: Unconditional fallback to external auth engine even when token was signed by local BMS.
- **Recommended Fix**: Check if token was issued by `bms-platform`. If it is a local token that is invalid or belongs to an inactive user, reject immediately with 401 instead of sending to external gateway.
- **Implementation Complexity**: Low
- **Regression Risk**: Low
- **Verification Method**: Submit invalid BMS token; verify no external API call is made.

---

### Finding P2-1: Missing Algorithm Allowlist in JWT Verification
- **Severity**: P2 — Medium
- **Category**: Cryptographic Failures
- **Affected Files**: `src/modules/identity/application/jwt.service.ts#L96`
- **Evidence**: `jwt.verify(token, secret, { issuer, audience })` does not enforce `algorithms: ['HS256']`.
- **Recommended Fix**: Explicitly pass `algorithms: ['HS256']` in verification options.

### Finding P2-2: Database and Schema Internals Leaked in Production Error Handler
- **Severity**: P2 — Medium
- **Category**: Security Misconfiguration / Information Disclosure
- **Affected Files**: `src/common/middleware/errorHandler.ts#L63`
- **Evidence**: `PrismaClientValidationError` returns `details: err.message`, and `PrismaClientKnownRequestError` returns `details: prismaErr.meta`.
- **Recommended Fix**: In production (`NODE_ENV === 'production'`), omit raw Prisma error messages and metadata from API responses.

### Finding P2-3: Scoped Cookie Path Breaking Multi-Page Logout
- **Severity**: P2 — Medium
- **Category**: Session Management
- **Affected Files**: `src/modules/identity/infrastructure/cookie.service.ts#L16`
- **Evidence**: `cookiePath = '/api/v1/auth/refresh'`. Browser does not send `refresh_token` to `/api/v1/auth/logout`.
- **Recommended Fix**: Set cookie path to `/api/v1/auth` so both `/refresh` and `/logout` receive the cookie.

### Finding P2-4: Missing Endpoint for Account Email Verification
- **Severity**: P2 — Medium
- **Category**: Functional Security
- **Affected Files**: `src/modules/identity/auth.routes.ts`
- **Evidence**: `POST /api/v1/auth/register` sends an email with a verification token, but `POST /api/v1/auth/verify-email` is never registered in `auth.routes.ts`.
- **Recommended Fix**: Wire `verifyEmail` in `auth.routes.ts` and `auth.controller.ts`.

### Finding P2-5: Fallback Secret Reuse Risk
- **Severity**: P2 — Medium
- **Category**: Cryptographic Failures
- **Affected Files**: `src/config/env.ts`, `src/modules/identity/application/jwt.service.ts`
- **Evidence**: `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` fall back to `JWT_SECRET`.
- **Recommended Fix**: In production, require distinct secrets for access and refresh tokens.

---

## 18. Attack Scenarios

### Scenario 1: Cross-Tenant User Hijacking & Data Exfiltration
```text
Attacker (Tenant A Admin)
  │
  ├── 1. Sends: GET /api/v1/users
  │      Result: Backend omits tenant filter and dumps user list of Tenant B.
  │
  ├── 2. Attacker selects target: Tenant B Manager (ID: usr_tenantB_99)
  │
  ├── 3. Sends: POST /api/v1/users/usr_tenantB_99/change-password
  │      Payload: {"newPassword": "HackedPassword123!"}
  │      Result: checkUserManagementAccess() evaluates targetSiteId (NaN) and ignores tenantId.
  │      Password of Tenant B Manager is overridden.
  │
  └── 4. Attacker logs in as Tenant B Manager:
         Accesses all competitor telemetry, cameras, alarms, and HVAC controls.
```

### Scenario 2: Privilege Escalation to Global Overseer (`SUPER_ADMIN`)
```text
Attacker (Tenant A Operator with `PERM_MANAGE_ADMINISTRATORS`)
  │
  ├── 1. Creates new user or updates self:
  │      PATCH /api/v1/users/<own_id>
  │      Payload: {"role": "SUPER_ADMIN"}
  │
  ├── 2. UserService.updateUser() applies role update directly to PostgreSQL.
  │
  └── 3. Attacker logs in with newly escalated credentials:
         isSuperAdminUser() evaluates true.
         Attacker gains unhindered access to ALL tenants, companies, and devices.
```

---

## 19. Recommended Architecture & Remediation

```text
                                  AUTHENTICATED REQUEST
                                            │
                                            ▼
                           +---------------------------------+
                           |   `authenticate` Middleware     |
                           |   - Verify JWT (alg: HS256)     |
                           |   - Check Redis Blacklist       |
                           |   - Resolve Active DB User      |
                           |   - Attach `req.user` & tenant  |
                           +---------------------------------+
                                            │
                                            ▼
                           +---------------------------------+
                           |   `requirePermission` Guard     |
                           |   - Match Role OR Permission    |
                           |   - Support Wildcards           |
                           |   - SuperAdmin Override         |
                           +---------------------------------+
                                            │
                                            ▼
                           +---------------------------------+
                           |   Tenant / Site Isolation Guard |
                           |   - Verify `req.user.tenantId`  |
                           |   - Check allowed site IDs      |
                           |   - Block cross-tenant BOLA     |
                           +---------------------------------+
                                            │
                                            ▼
                           +---------------------------------+
                           |   Domain Service / Repository   |
                           |   - Strict role hierarchy guard |
                           |   - Hashed tokens (SHA-256)     |
                           |   - Parameterized Prisma queries|
                           +---------------------------------+
```

---

## 20. Implementation & Remediation Phases

- **Phase 1: Authentication & Token Correctness**
  - Fix `logout` refresh token revocation (hash lookup instead of id).
  - Adjust cookie path to `/api/v1/auth`.
  - Harmonize refresh token generation (consistent format).
  - Add Redis token blacklist check in `authenticate`.
- **Phase 2: Authorization & RBAC Unification**
  - Fix `hasPermission()` to check both roles and permissions, with wildcard support.
  - Fix `requirePermission('ADMIN')` compatibility across all modules.
- **Phase 3: Multi-Tenant Isolation & BOLA Elimination**
  - Enforce tenant verification on `/users`, `/tenants/:id`, `/tenants/:id/sites`, `/tenants/:id/dashboard`.
  - Enforce site/tenant verification on `/assets/:id` endpoints.
  - Fix `checkUserManagementAccess()` to strictly enforce `tenantId` match.
- **Phase 4: Privilege Escalation Prevention**
  - Add role escalation guard in `createUser` and `updateUser` (non-SuperAdmin cannot assign `SUPER_ADMIN` or roles above their rank).
- **Phase 5: Password & Credential Hardening**
  - Hash password reset tokens (SHA-256) before storing in DB.
  - Invalidate all pending reset tokens upon successful reset.
  - Fix security event logging avoiding FK constraints.
- **Phase 6: Error Handling & Contract Integrity**
  - Sanitize production error details in `errorHandler.ts`.
  - Wire email verification endpoint.
  - Update OpenAPI documentation.

---

## 21. Test Plan

1. **Authentication Tests**:
   - Login with valid / invalid credentials.
   - Account lockout triggering after threshold.
   - Refresh token rotation and reuse detection.
   - Logout successfully revoking the specific refresh token in DB.
   - Blacklisted access token rejection in `authenticate`.
2. **Authorization & RBAC Tests**:
   - User with role `ADMIN` successfully accessing `requirePermission('ADMIN')`.
   - Normal viewer rejected from admin routes.
   - Prevention of privilege escalation to `SUPER_ADMIN`.
3. **Multi-Tenant Isolation Tests**:
   - Tenant A admin rejected when attempting to view/modify Tenant B user (403 Forbidden).
   - Tenant A user rejected when querying Tenant B dashboard or sites (403 Forbidden).
   - Asset access rejected when asset belongs to unauthorized site.
4. **Regression & Build**:
   - `npm run build` must compile cleanly.
   - Automated test runner verifying all security properties.

---

## 22. Remaining Risks

- Legacy Sochiot Auth Engine dependency: If external gateway credentials or network is unstable, fallback auth may experience latency.
- Future multi-database consistency: MongoDB raw telemetry events are separated from PostgreSQL relational schema; event processor relies on RabbitMQ consumers.
