# Invitation & Location Modules — Remediation Plan

**Status**: Ready for Implementation  
**Architect**: Senior Software Architect (16+ yrs Node.js/TypeScript Production Systems)  
**Target Modules**: `src/modules/invitation/`, `src/modules/location/`  
**Reference Document**: [docs/architecture/invitation-location-audit.md](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/docs/architecture/invitation-location-audit.md)  

---

## 1. Overview & Strategy

This remediation plan translates the findings of the architectural audit into an actionable, phased execution roadmap. The objectives are:
1. Establish the standard 5-file enterprise domain module architecture (`dto`, `repository`, `service`, `controller`, `routes`).
2. Resolve all P0/P1 security and data integrity vulnerabilities (privilege escalation, IDOR, race conditions, plaintext tokens, missing authorization).
3. Expand the spatial location tree to cover the complete multi-level taxonomy (`Tenant -> Zone -> Area -> Site -> Building -> Asset`).
4. Implement automated integration and security test suites without breaking existing API contracts.

---

## 2. Phase 1 — Structural Cleanup

### Item 1.1: Modular Structure for Invitation
- **File**: `src/modules/invitation/`
- **Current Implementation**: All responsibilities inside `invitation.controller.ts` and `invitation.routes.ts`.
- **Proposed Implementation**:
  - `src/modules/invitation/invitation.dto.ts`
  - `src/modules/invitation/invitation.repository.ts`
  - `src/modules/invitation/invitation.service.ts`
  - `src/modules/invitation/invitation.controller.ts`
  - `src/modules/invitation/invitation.routes.ts`
- **Reason**: Decouple HTTP transport from business logic and database persistence; conform to the established BMS domain pattern.
- **Dependencies**: None.
- **Migration Requirement**: None (code refactor only).
- **Test Requirement**: Verify all existing endpoints continue responding identically.
- **Regression Risk**: Low.

### Item 1.2: Modular Structure for Location
- **File**: `src/modules/location/`
- **Current Implementation**: Only `location.controller.ts` and `location.routes.ts`.
- **Proposed Implementation**:
  - `src/modules/location/location.dto.ts`
  - `src/modules/location/location.repository.ts`
  - `src/modules/location/location.service.ts`
  - `src/modules/location/location.controller.ts`
  - `src/modules/location/location.routes.ts`
- **Reason**: Conform to the established BMS architecture; extract Prisma queries from the controller.
- **Dependencies**: None.
- **Migration Requirement**: None.
- **Test Requirement**: Hierarchy tree endpoint retains contract compatibility.
- **Regression Risk**: Low.

---

## 3. Phase 2 — Domain & Service Separation

### Item 2.1: Invitation Service & Repository Responsibilities
- **File**: `src/modules/invitation/invitation.service.ts` & `invitation.repository.ts`
- **Current Implementation**: Controller directly performs token generation, password hashing, email sending, and database writes.
- **Proposed Implementation**:
  - `InvitationRepository`: Handles Prisma queries for `User` (`status: PENDING`), `PasswordReset` creation, token queries, and atomic transactions.
  - `InvitationService`: Enforces business rules (privilege escalation, tenant isolation, single-use token checks, SHA-256 token hashing, password strength validation, atomic acceptance, and notification queuing).
  - `InvitationController`: Handles parameter parsing, Zod validation invocation, and HTTP status/response formatting.
- **Reason**: Separation of concerns, enabling unit testing of business rules independent of HTTP request objects.
- **Dependencies**: `prisma`, `passwordService`, `jwtService`, `notificationService`.
- **Migration Requirement**: None.
- **Test Requirement**: Service methods unit testable with mock data.
- **Regression Risk**: Low.

### Item 2.2: Location Service & Repository Responsibilities
- **File**: `src/modules/location/location.service.ts` & `location.repository.ts`
- **Current Implementation**: Controller directly issues queries to `prisma.tenant.findMany`.
- **Proposed Implementation**:
  - `LocationRepository`: Queries relational hierarchy with selective field projections.
  - `LocationService`: Enforces tenant scoping, filters inactive nodes, and formats recursive tree structures.
  - `LocationController`: Validates query parameters and returns formatted response.
- **Reason**: Separation of concerns; enables future caching in Redis (`bms:location:tree:{tenantId}`).
- **Dependencies**: `prisma`.
- **Migration Requirement**: None.
- **Test Requirement**: Tree generation tested with varied tenant scopes.
- **Regression Risk**: Low.

---

## 4. Phase 3 — Database Improvements & Integrity

### Item 3.1: Atomic Invitation Acceptance & Revocation Transactions
- **File**: `src/modules/invitation/invitation.repository.ts`
- **Current Implementation**: Independent sequential queries (`prisma.user.update` then `prisma.passwordReset.update`).
- **Proposed Implementation**: Execute acceptance and revocation inside `prisma.$transaction(async (tx) => { ... })`. For acceptance:
  ```typescript
  return tx.$transaction(async (tx) => {
    // 1. Lock/validate unused token atomically
    const reset = await tx.passwordReset.findFirst({
      where: {
        OR: [{ token: tokenHash }, { token: rawToken }],
        used: false,
        expiresAt: { gt: new Date() },
      },
      include: { user: true },
    });
    if (!reset || !reset.user) throw new BadRequestError('Invalid or expired token', 'TOKEN_EXPIRED');

    // 2. Mark token used
    await tx.passwordReset.update({
      where: { id: reset.id },
      data: { used: true, usedAt: new Date() },
    });

    // 3. Update user status and credentials
    const updatedUser = await tx.user.update({
      where: { id: reset.userId },
      data: { name, passwordHash, status: UserStatus.ACTIVE },
    });

    return updatedUser;
  });
  ```
- **Reason**: Guarantees zero window-of-vulnerability for token reuse; guarantees atomic credential activation.
- **Dependencies**: Prisma transaction API.
- **Migration Requirement**: None (uses existing schema).
- **Test Requirement**: Concurrent acceptance requests tested for race conditions.
- **Regression Risk**: Very low.

### Item 3.2: Complete Spatial Hierarchy Traversal
- **File**: `src/modules/location/location.repository.ts`
- **Current Implementation**: Traverses only `Tenant -> Zone -> Site`.
- **Proposed Implementation**: Query and assemble the full hierarchy:
  - `Tenant` (Level 1)
  - `Zone` (Level 2)
  - `TenantArea` (Level 3)
  - `Site` (Level 4: under Area or Zone or Tenant)
  - `Building` (Level 5: under Site)
  - `Asset` (Level 6: under Site/Building for Floors/Rooms)
- **Reason**: Aligns with OpenAPI `LocationTreeNode` schema and fulfills frontend zoneLocations assignment requirements.
- **Dependencies**: Prisma relations on `Tenant`, `Zone`, `TenantArea`, `Site`, `Building`, `Asset`.
- **Migration Requirement**: None.
- **Test Requirement**: Hierarchy tree asserts presence of multi-tier child nodes.
- **Regression Risk**: Low.

---

## 5. Phase 4 — Security & Authorization Hardening

### Item 4.1: Role Escalation Barrier in Invitation Creation (INV-01)
- **File**: `src/modules/invitation/invitation.service.ts`
- **Current Implementation**: Caller can assign any `role` or `roleId` directly.
- **Proposed Implementation**:
  ```typescript
  // Enforce role escalation check
  if (!isSuperAdminUser(executor)) {
    if (data.role === UserRole.SUPER_ADMIN || data.role === UserRole.ADMIN) {
      throw new ForbiddenError(
        'Access denied: Only Super Administrators can invite Administrator accounts',
        'ROLE_ESCALATION_FORBIDDEN'
      );
    }
    if (data.roleId) {
      const roleRecord = await prisma.role.findFirst({
        where: { id: data.roleId, isDeleted: false },
        include: { rolePermissions: { include: { permission: true } } },
      });
      if (!roleRecord) throw new NotFoundError('Role not found', 'ROLE_NOT_FOUND');
      
      const roleCodes = roleRecord.rolePermissions.map((rp) => rp.permission.code);
      if (roleCodes.includes('*') || roleCodes.includes('role:manage')) {
        throw new ForbiddenError('Access denied: Cannot invite user with role-management privileges', 'ROLE_ESCALATION_FORBIDDEN');
      }
      if (roleRecord.tenantId && executor.tenantId && roleRecord.tenantId !== executor.tenantId) {
        throw new ForbiddenError('Access denied: Cannot assign role from another organization', 'CROSS_TENANT_ROLE_FORBIDDEN');
      }
    }
  }
  ```
- **Reason**: Prevents privilege escalation from tenant admins to SuperAdmin or unconstrained roles.
- **Dependencies**: `isSuperAdminUser`, `prisma.role`.
- **Migration Requirement**: None.
- **Test Requirement**: Test rejecting non-SuperAdmin attempting to invite `SUPER_ADMIN` or privileged custom roles.
- **Regression Risk**: Zero for legitimate use cases.

### Item 4.2: Tenant Isolation Enforcement in Invitation Revocation (INV-02)
- **File**: `src/modules/invitation/invitation.service.ts`
- **Current Implementation**: Deletes target user without checking caller's tenant.
- **Proposed Implementation**:
  ```typescript
  if (!isSuperAdminUser(executor) && user.tenantId !== executor.tenantId) {
    throw new ForbiddenError('Access denied: Cannot revoke invitation belonging to another organization', 'CROSS_TENANT_FORBIDDEN');
  }
  ```
- **Reason**: Fixes P1 BOLA / IDOR vulnerability.
- **Dependencies**: None.
- **Migration Requirement**: None.
- **Test Requirement**: Test cross-tenant deletion rejection (403 Forbidden).
- **Regression Risk**: Low.

### Item 4.3: Secure Token Hashing at Rest (INV-04)
- **File**: `src/modules/invitation/invitation.service.ts`
- **Current Implementation**: Stores raw token in plaintext in `PasswordReset.token`.
- **Proposed Implementation**: Hash token with SHA-256 (`passwordService.hashToken(token)`) before storage; query using `OR: [{ token: tokenHash }, { token: rawToken }]` to maintain backward compatibility for existing unexpired links.
- **Reason**: Conforms to NIST SP 800-63B and matches `auth.service.ts:396`.
- **Dependencies**: `PasswordService.hashToken`.
- **Migration Requirement**: None (fallback query supports pre-existing tokens).
- **Test Requirement**: Token stored in database is verified to be 64-char hex hash.
- **Regression Risk**: Zero (fallback ensures old tokens continue working).

### Item 4.4: Enforce Route Permission on Location Tree (LOC-01)
- **File**: `src/modules/location/location.routes.ts`
- **Current Implementation**: `router.get('/tree', catchAsync(LocationController.getTree));`
- **Proposed Implementation**:
  ```typescript
  router.get('/tree', requirePermission('site:read'), catchAsync(LocationController.getTree));
  ```
- **Reason**: Restricts location hierarchy access to authorized principals.
- **Dependencies**: `requirePermission`.
- **Migration Requirement**: None.
- **Test Requirement**: Unpermitted caller receives 403 Forbidden.
- **Regression Risk**: Low.

### Item 4.5: Strict Multi-Tenant Fallback in Location Service (LOC-03)
- **File**: `src/modules/location/location.service.ts`
- **Current Implementation**: Fallthrough allows non-superadmin without tenant to see all tenants.
- **Proposed Implementation**:
  ```typescript
  if (!isSuper && !caller.tenantId) {
    return []; // Non-superadmin without tenant receives empty tree
  }
  ```
- **Reason**: Strict multi-tenant isolation.
- **Dependencies**: None.
- **Migration Requirement**: None.
- **Test Requirement**: Test unassigned user receives empty array.
- **Regression Risk**: Low.

---

## 6. Phase 5 — Performance Optimizations

### Item 5.1: Projection Optimization for Location Hierarchy
- **File**: `src/modules/location/location.repository.ts`
- **Implementation**: In Prisma queries, use `select: { id: true, name: true, ... }` instead of default `include` to avoid fetching large metadata/contacts/JSON fields when only node identifiers and names are needed for the tree.
- **Reason**: Reduces payload size and query execution overhead.

### Item 5.2: Concurrent Pre-Validations in Invitation Creation
- **File**: `src/modules/invitation/invitation.service.ts`
- **Implementation**: Parallelize existing user lookup and role record verification using `Promise.all`.

---

## 7. Phase 6 — Comprehensive Testing Suite

### Item 6.1: Invitation Lifecycle Test Suite
- **File**: `src/__tests__/invitation-security.test.ts`
- **Coverage**:
  1. Creation: Successful invitation of valid user within tenant.
  2. Privilege Escalation Prevention: Non-SuperAdmin blocked from inviting `SUPER_ADMIN` (403).
  3. Privilege Escalation Prevention: Non-SuperAdmin blocked from inviting role with `role:manage` (403).
  4. Cross-Tenant Isolation: Tenant A admin blocked from revoking Tenant B invitation (403).
  5. Cross-Tenant Hijack Prevention: Tenant B admin blocked from re-inviting Tenant A pending user (409/403).
  6. Token Storage: Verifies token is stored as SHA-256 hash in DB.
  7. Public Verification: Valid token returns recipient metadata.
  8. Acceptance Transaction: Atomic activation, password strength check, token single-use invalidation.
  9. Replay Defense: Second acceptance with same token rejected (400 TOKEN_EXPIRED).
  10. Decline Workflow: Token invalidated, status marked INACTIVE.

### Item 6.2: Location Hierarchy Test Suite
- **File**: `src/__tests__/location-hierarchy.test.ts`
- **Coverage**:
  1. Authorization: Unauthenticated rejected (401), unauthorized without `site:read` rejected (403).
  2. Scoping: Tenant admin only receives their own tenant's hierarchy.
  3. Multi-Level Structure: Validates recursive tree structure containing zones, areas, sites, and buildings.
  4. SuperAdmin Filtering: SuperAdmin can filter by query parameter `tenantId`.

---

## 8. Phase 7 — Documentation & Contract Synchronization

### Item 7.1: OpenAPI Specification Verification
- **File**: `docs/openapi.yaml`
- **Verification**: Ensure `/locations/tree`, `/invitations`, `/invitations/{token}`, `/invitations/{token}/accept`, and `/invitations/{token}/decline` reflect all query parameters, request bodies, response models, and security tags.
- **Validation**: Zero syntax or reference errors.

---

## 9. Execution Schedule & Milestones

| Step | Action | Files Touched | Validation Gate |
|---|---|---|---|
| **Step 1** | Create `invitation.dto.ts` & `location.dto.ts` | `src/modules/invitation/invitation.dto.ts`, `src/modules/location/location.dto.ts` | `npx tsc --noEmit` |
| **Step 2** | Create `invitation.repository.ts` & `location.repository.ts` | `src/modules/invitation/invitation.repository.ts`, `src/modules/location/location.repository.ts` | `npx tsc --noEmit` |
| **Step 3** | Create `invitation.service.ts` & `location.service.ts` | `src/modules/invitation/invitation.service.ts`, `src/modules/location/location.service.ts` | `npx tsc --noEmit` |
| **Step 4** | Refactor `invitation.controller.ts` & `location.controller.ts` | `src/modules/invitation/invitation.controller.ts`, `src/modules/location/location.controller.ts` | `npx tsc --noEmit` |
| **Step 5** | Update `invitation.routes.ts` & `location.routes.ts` | `src/modules/invitation/invitation.routes.ts`, `src/modules/location/location.routes.ts` | `npx tsc --noEmit` |
| **Step 6** | Implement automated tests | `src/__tests__/invitation-security.test.ts`, `src/__tests__/location-hierarchy.test.ts` | `npm test` |
| **Step 7** | Run complete regression and typecheck | Entire codebase | `npm test && npm run build` |
