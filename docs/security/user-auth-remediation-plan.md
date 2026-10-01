# User Authentication and Identity Remediation Plan

**Platform:** iSmartAccess BMS Backend  
**Document Version:** 1.0.0  
**Target Path:** `docs/security/user-auth-remediation-plan.md`  
**Reference Audit:** `docs/security/user-auth-security-audit.md`

---

## Remediation Roadmap

The remediation plan is organized into 7 focused engineering phases. Each phase defines exact target files, required changes, dependencies, migration notes, risks, rollback strategies, and automated tests.

---

### Phase 1: Authentication & Token Lifecycle Correctness

#### 1.1 Objectives
- Fix the logout refresh token revocation defect (runtime P2025 crash).
- Enforce token blacklist check in `authenticate` middleware.
- Expand cookie path to allow proper session clearance on logout.
- Enforce `algorithms: ['HS256']` on JWT verification.
- Harmonize refresh token format between login and rotation.

#### 1.2 Files to Modify
- `src/modules/identity/infrastructure/repositories/refresh-token.repository.ts`
- `src/modules/identity/application/refresh-token.service.ts`
- `src/modules/identity/application/auth.service.ts`
- `src/modules/identity/infrastructure/cookie.service.ts`
- `src/modules/identity/application/jwt.service.ts`
- `src/common/middleware/authenticate.ts`

#### 1.3 Changes
1. **`refresh-token.repository.ts`**:
   - Add `revokeByTokenHash(tokenHash: string)`: Updates `where: { token: tokenHash }` to `revoked: true, revokedAt: new Date()`.
   - Update `revoke(identifier: string)` to accept either ID or token hash gracefully.
2. **`refresh-token.service.ts`**:
   - In `revoke(rawOrHashedToken: string)`: Compute `hashToken(rawOrHashedToken)` and call repository `revokeByTokenHash`.
   - In `logSecurityEvent()`: Replace the failing `prisma.moduleActionLog.create` (which fails on `siteId: 0`) with structured security warning logging and/or `login_history` note, preventing FK constraint failures.
3. **`cookie.service.ts`**:
   - Change `cookiePath` from `/api/v1/auth/refresh` to `/api/v1/auth`.
   - Both `/refresh` and `/logout` will now receive the `refresh_token` cookie.
4. **`jwt.service.ts`**:
   - In `verifyAccessToken` and `verifyRefreshToken`, add `algorithms: ['HS256']` to `jwt.verify` options.
5. **`authenticate.ts`**:
   - Call `await jwtService.isTokenRevoked(token)`. If revoked, reject with 401 `TOKEN_REVOKED`.
   - Prevent fallback leakage: If token has local issuer `bms-platform` but is expired/invalid, return 401 immediately without delegating to external auth engine.

#### 1.4 Dependencies & Migration
- No database migration required (schema already supports hashes).
- Existing active refresh tokens in DB remain valid.

#### 1.5 Risks & Rollback Strategy
- **Risk**: Stricter algorithm check could reject tokens signed with different alg. (Code only uses HS256, so zero real risk).
- **Rollback**: Revert `jwt.service.ts` and `authenticate.ts` edits.

#### 1.6 Verification Tests
- Self-check test: Test logout with raw refresh token; verify 200 OK and DB token status `revoked: true`.
- Blacklist check: Revoke access token; verify immediate 401.

---

### Phase 2: RBAC & Permission Evaluation Hardening

#### 2.1 Objectives
- Unify role and permission evaluation so that `requirePermission('ADMIN')` and similar checks work properly for administrators.
- Support wildcard permission patterns (`*`, `module:*`).
- Protect `/api/v1/auth/Access-token` endpoint at the route middleware layer.

#### 2.2 Files to Modify
- `src/common/utils/api-client.ts`
- `src/common/middleware/requirePermission.ts`
- `src/modules/identity/auth.routes.ts`

#### 2.3 Changes
1. **`api-client.ts` (`hasPermission`, `hasAnyPermission`)**:
   - Check if caller is SuperAdmin (`isSuperAdminUser(user)`).
   - Check if `requiredPermission` matches any of `user.roles` (case-insensitive or exact).
   - Check if `user.permissions` contains `requiredPermission` or a wildcard pattern matching it (`*`, or `prefix:*` matching `prefix:action`).
2. **`auth.routes.ts`**:
   - Add `requirePermission('SUPER_ADMIN')` middleware directly to `GET /api/v1/auth/Access-token`.

#### 2.4 Dependencies & Migration
- None. Fully backward-compatible.

#### 2.5 Risks & Rollback Strategy
- **Risk**: Over-permissive if wildcard regex is loose. (Keep regex strict: exact prefix match before `:`).
- **Rollback**: Revert `hasPermission` implementation.

#### 2.6 Verification Tests
- Test user with `roles: ['ADMIN']` against `requirePermission('ADMIN')`; verify allowed.
- Test user with `roles: ['VIEWER']` against `requirePermission('ADMIN')`; verify 403 Forbidden.

---

### Phase 3: Multi-Tenant Isolation & BOLA Elimination

#### 3.1 Objectives
- Enforce strict tenant isolation across all user management, tenant, site, zone, and asset endpoints.
- Close cross-tenant parameter tampering vectors (IDOR / BOLA).

#### 3.2 Files to Modify
- `src/modules/user/user.routes.ts`
- `src/modules/user/user.service.ts`
- `src/modules/tenant/tenant.controller.ts`
- `src/modules/tenant/tenant.routes.ts`
- `src/modules/site/site.controller.ts`
- `src/modules/site/site.service.ts`
- `src/modules/asset/asset.controller.ts`
- `src/modules/asset/asset.routes.ts`

#### 3.3 Changes
1. **`user.routes.ts`**:
   - Add `requirePermission('user:read')` on `GET /` and `GET /:userId`.
2. **`user.service.ts` (`checkUserManagementAccess`, `getUsers`, `getUserById`)**:
   - Check tenant parity: If executor is not SuperAdmin, verify `executor.tenantId === targetUser.tenantId`. If executor has no tenant or tenants differ, throw 403 Forbidden.
   - In `getUsers()`: If executor is not SuperAdmin and `filters.tenantId` is not provided, automatically scope query to `executor.tenantId`.
3. **`tenant.controller.ts` & `tenant.routes.ts`**:
   - In `getOne` and `getDashboard`: Verify caller is SuperAdmin OR `req.user.tenantId === tenantId`. Otherwise, return 403 Forbidden.
4. **`site.controller.ts`**:
   - In `getByTenant`: If caller is not SuperAdmin, verify `req.user.tenantId === tenantId`.
   - In `getFiltered`: Ensure `filters.tenantId` matches caller's tenant if not SuperAdmin.
5. **`site.service.ts`**:
   - Fix line 333: Enforce that if user is not SuperAdmin, they MUST have a non-empty `accessibleTenantIds` list that contains `tenantId`.
6. **`asset.controller.ts` & `asset.routes.ts`**:
   - In `getOne`, `getTree`, `getDevices`, `update`, `delete`: Resolve the asset's `siteId` and verify access using `siteService.getAccessibleSites()`. Reject with 403 if unauthorized.

#### 3.4 Dependencies & Migration
- None.

#### 3.5 Risks & Rollback Strategy
- **Risk**: Legitimate tenant users might get 403 if their JWT lacked `tenantId`.
- **Mitigation**: Resolve `tenantId` from DB if missing in JWT payload (pattern already in `siteService`).
- **Rollback**: Revert controller tenant checks.

#### 3.6 Verification Tests
- Execute cross-tenant queries: Tenant A user queries Tenant B tenant, site, asset, or user; verify 403 Forbidden.

---

### Phase 4: Privilege Escalation Prevention

#### 4.1 Objectives
- Prevent tenant administrators from granting `SUPER_ADMIN` or assigning roles above their clearance.
- Prevent non-superadmins from escalating permissions.

#### 4.2 Files to Modify
- `src/modules/user/user.service.ts`

#### 4.3 Changes
1. In `createUser()` and `updateUser()`:
   - If `data.role` is `SUPER_ADMIN` or `ADMIN`: Verify `isSuperAdminUser(executor)`. If not, throw 403 `ForbiddenError('Only Super Administrators can create or assign Administrator roles', 'ROLE_ESCALATION_FORBIDDEN')`.
   - Ensure a user cannot change their own role or modify their own account status.

#### 4.4 Dependencies & Migration
- None.

#### 4.5 Risks & Rollback Strategy
- **Risk**: Existing scripts assuming tenant admins can create other admins will fail.
- **Rollback**: Allow tenant admins to create `ADMIN` if scoped to their own tenant, but NEVER `SUPER_ADMIN`.

#### 4.6 Verification Tests
- Non-superadmin sends `{ "role": "SUPER_ADMIN" }`; verify 403 Forbidden.

---

### Phase 5: Password & Credential Security Hardening

#### 5.1 Objectives
- Store SHA-256 hash of password reset tokens instead of plaintext.
- Invalidate all pending reset tokens for a user upon successful password reset.

#### 5.2 Files to Modify
- `src/modules/identity/application/auth.service.ts`
- `src/modules/identity/application/password.service.ts`

#### 5.3 Changes
1. **`auth.service.ts`**:
   - In `forgotPassword()`: Generate raw token, compute `sha256(rawToken)`, store hash in `prisma.passwordReset.create({ data: { token: hashedToken } })`, but email the raw token in the reset URL.
   - In `resetPassword()`: Compute `sha256(input.token)`, query `prisma.passwordReset.findUnique({ where: { token: hashedToken } })`.
   - Invalidate all active reset tokens for that user: `prisma.passwordReset.updateMany({ where: { userId, used: false }, data: { used: true } })`.

#### 5.4 Dependencies & Migration
- Existing outstanding plaintext reset tokens (1-hour lifespan) will expire naturally.

#### 5.5 Risks & Rollback Strategy
- **Risk**: Pending password resets during deployment might fail. (1 hour TTL means window is brief).
- **Rollback**: Fallback to checking raw token if hash is not found during transition.

#### 5.6 Verification Tests
- Request password reset; verify DB record contains 64-char hex hash; verify reset URL works to change password.

---

### Phase 6: Error Sanitization & Functional Completeness

#### 6.1 Objectives
- Sanitize error responses in production to prevent schema/database leakage.
- Wire missing email verification route.

#### 6.2 Files to Modify
- `src/common/middleware/errorHandler.ts`
- `src/modules/identity/auth.routes.ts`
- `src/modules/identity/auth.controller.ts`

#### 6.3 Changes
1. **`errorHandler.ts`**:
   - When `NODE_ENV === 'production'`, do not send internal `err.message` in `details` for `PrismaClientValidationError` or `prismaErr.meta` for `PrismaClientKnownRequestError`. Return clean sanitized messages.
2. **`auth.routes.ts` / `auth.controller.ts`**:
   - Wire `POST /api/v1/auth/verify-email` endpoint.

#### 6.4 Dependencies & Migration
- None.

#### 6.5 Risks & Rollback Strategy
- None.

#### 6.6 Verification Tests
- Verify error response does not expose file paths or table structure.

---

### Phase 7: Verification & Build Validation

#### 7.1 Objectives
- Add comprehensive security and regression test suite `src/__tests__/auth-security.test.ts`.
- Run `npm run build` to verify type safety and compilation.
- Execute automated tests to confirm all security fixes pass without regression.
