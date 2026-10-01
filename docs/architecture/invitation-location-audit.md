# Invitation & Location Architecture Audit

**Status**: Completed  
**Author**: Senior Software Architect (Production Node.js / TypeScript Systems)  
**Date**: October 2026  
**Audited Modules**: `src/modules/invitation/`, `src/modules/location/`  
**Reference Baseline**: Mature BMS Modules (`site`, `user`, `building`, `area`, `zone`, `rbac`, `identity`)  

---

## 1. Executive Summary

This architecture audit evaluates the newly introduced **Invitation** and **Location** modules in the iSmartAccess Building Management System (BMS) backend. The assessment benchmarked both modules against three rigorous criteria:
1. **BMS Domain Standard**: Consistency with mature BMS modules (`site`, `user`, `building`, `zone`, `tenant-area`).
2. **Enterprise Production Standards**: Strict separation of concerns, data integrity, atomic transaction orchestration, input validation, and observability.
3. **Enterprise Security & Multi-Tenancy**: Zero-trust tenant isolation, privilege escalation barriers, secure token lifecycle, and replay defense.

### Key Audit Conclusions
- **Architecture Deviation**: Both modules bypass the project's established 5-file architecture (`*.dto.ts`, `*.repository.ts`, `*.service.ts`, `*.controller.ts`, `*.routes.ts`). All data access, business logic, authorization branches, and response formatting are compressed directly into single controller files (`invitation.controller.ts` and `location.controller.ts`).
- **Critical Security Gaps (P0/P1)**:
  - **Privilege Escalation**: `POST /api/v1/invitations` permits a tenant administrator to invite users with elevated roles (`SUPER_ADMIN`, `ADMIN`, or custom roles containing `role:manage` / `*`) without undergoing the role-escalation validation present in `user.service.ts`.
  - **Cross-Tenant IDOR / BOLA**: `DELETE /api/v1/invitations/:id` does not enforce tenant boundary checks on the targeted user, permitting cross-tenant cancellation of pending invitations.
  - **Missing Authorization**: `GET /api/v1/locations/tree` applies authentication but omits the required permission guard (`requirePermission('site:read')`), exposing organizational hierarchy data to unauthorized accounts.
  - **Non-Atomic Token Acceptance**: Invitation acceptance updates user credentials and marks tokens as used across separate queries outside a database transaction, creating window-of-vulnerability replay risks.
  - **Token At-Rest Storage**: Invitation tokens are stored in plaintext in the database rather than hashed with SHA-256 (contrasting with the pattern in `auth.service.ts`).
- **Domain Truncation**: `LocationController` truncates the BMS spatial hierarchy by retrieving only `Tenant -> Zone -> Site`, completely omitting `TenantArea`, `Building`, and `Asset` (Floor/Room) layers.

---

## 2. Existing Architecture

The iSmartAccess BMS backend is an enterprise Node.js/Express application written in TypeScript (ES2022, Node 20+, Strict Mode). 

### High-Level Topology
```
HTTP Client (Web / Mobile)
       │
       ▼
 [Express Middleware Pipeline]
   ├── Helmet & CORS
   ├── Cookie Parser & Body Parsers
   ├── Request Logging (Winston / Morgan)
   ├── Rate Limiting (Redis Token Bucket / Sliding Window)
   ├── Authentication (JWT Bearer Token / HttpOnly Cookies)
   └── Authorization (requirePermission / requireSuperAdmin / requireSiteAccess)
       │
       ▼
 [Feature Domain Modules (src/modules/*)]
       │
       ▼
 [Shared Infrastructure (src/common/*, src/config/*)]
   ├── Prisma ORM Client (PostgreSQL)
   ├── Redis Client (Caching, Revocation, Rate Limits)
   └── Notification Engine (SMTP / Nodemailer)
```

---

## 3. Existing BMS Module Pattern

Inspection of mature domain modules (`site`, `user`, `building`, `zone`, `tenant-area`) demonstrates a clean, layered architectural convention:

```
src/modules/<entity>/
├── <entity>.dto.ts        # Zod validation schemas, TypeScript request/response types
├── <entity>.repository.ts  # Database access layer using Prisma Client
├── <entity>.service.ts     # Business logic, authorization decisions, transactions, caching
├── <entity>.controller.ts  # HTTP transport, parameter extraction, response serialization
└── <entity>.routes.ts      # Express Router, route definition, middleware binding
```

### Layer Rules Enforced Across Mature Modules:
1. **Controllers contain no SQL/Prisma operations**. They parse inputs via Zod DTOs and call the service.
2. **Services own business logic and transactions**. All multi-table updates use `prisma.$transaction`.
3. **Repositories isolate persistence concerns**. Queries, joins, includes, and filters live here.
4. **Tenant boundaries are strictly checked in services**. `req.user.tenantId` is always verified unless the caller is verified as `SUPER_ADMIN`.
5. **Privilege boundaries are checked in services**. An executor cannot grant permissions exceeding their own.

---

## 4. Invitation Module Audit

### 4.1 File Structure
**Current State**:
```
src/modules/invitation/
├── invitation.controller.ts  (311 lines)
└── invitation.routes.ts      (20 lines)
```
**Deficiency**:
- Missing `invitation.dto.ts`. Zod schemas (`createInvitationSchema`, `acceptInvitationSchema`) are declared inside the controller.
- Missing `invitation.repository.ts`. Prisma queries (`prisma.user.create`, `prisma.passwordReset.create`, etc.) are written directly in controller methods.
- Missing `invitation.service.ts`. Token generation, expiration calculations, password hashing, email notifications, and JWT issuance are entangled with HTTP handlers.

### 4.2 Layer Responsibilities
- **Controller Overreach**: `InvitationController` orchestrates five distinct sub-systems:
  1. Input validation via Zod.
  2. Direct database CRUD (`User` and `PasswordReset` models).
  3. Security token generation (`PasswordService.generateToken`).
  4. Notification delivery (`NotificationService.sendInvitation`).
  5. Authentication issuance (`JwtService.generateTokenPair`).
- **Testability**: Because logic is tightly coupled to `Request` and `Response`, business rules cannot be unit tested without mocking Express objects.

### 4.3 API Design
- **Endpoints Defined**:
  - `POST /api/v1/invitations` (`user:write`): Create and email invitation.
  - `GET /api/v1/invitations` (`user:read`): List pending invitations.
  - `DELETE /api/v1/invitations/:id` (`user:write`): Revoke invitation.
  - `GET /api/v1/invitations/:token` (Public): Fetch invitation details by token.
  - `POST /api/v1/invitations/:token/accept` (Public): Set password, activate user, return JWT.
  - `POST /api/v1/invitations/:token/decline` (Public): Mark invitation inactive.
- **API Issues**:
  - `DELETE /:id` accepts either `PasswordReset.id` or `User.id` ambiguously.
  - No explicit `POST /api/v1/invitations/:id/resend` endpoint; re-sending requires re-invoking `POST /api/v1/invitations` with full payload.
  - In `src/app.ts`, routes are mounted twice: `/api/v1/invitations` and `/invitations`. While providing frontend convenience, this should be clearly structured and typed.

### 4.4 Database Design
- **Model Re-use**: The implementation re-uses the existing `User` model (`status: PENDING`) and `PasswordReset` model (`token`, `expiresAt`, `used`, `usedAt`).
- **Prisma Schema Gaps**:
  - `PasswordReset` was designed for password resets (`1 hour` expiry) rather than account invitations (`7 days` default).
  - No foreign key relationship between `Tenant` and an `Invitation` entity. The invitation status depends entirely on `User.status === PENDING` and an unconsumed `PasswordReset` row.
  - While pragmatic and requiring zero database migrations, lack of an explicit `Invitation` model means metadata (inviter ID, invitation message, custom role assignment payload) cannot be permanently tracked independently of `User`.

### 4.5 Security
- **Privilege Escalation (P0)**: In `InvitationController.create`, `validated.role` and `validated.roleId` are written directly to the database without checking whether the caller has authority to assign them. A tenant administrator can invite a user with `role: SUPER_ADMIN` or assign a role containing `role:manage` or `*`.
- **Cross-Tenant IDOR / BOLA (P1)**: In `InvitationController.delete`, the target user is fetched by `id` without scoping to `caller.tenantId`. An admin from Tenant A can delete pending users from Tenant B.
- **Plaintext Token Storage (P1)**: Tokens are stored in plaintext in `PasswordReset.token`. If the database is compromised, all active invitation links can be hijacked before recipients claim them. Contrast with `auth.service.ts:396` which stores `passwordService.hashToken(token)`.
- **Token Replay & Race Conditions (P1)**: `InvitationController.accept` reads `reset.used`, hashes the password, updates the user, and then marks `reset.used = true`. Two concurrent requests with the same token can race, creating concurrent active sessions.
- **Weak Password Validation (P2)**: `acceptInvitationSchema` enforces only `min(8)`, omitting the project's standard `passwordService.validatePasswordStrength` checks (uppercase, lowercase, number, special character).
- **Empty Permissions in JWT (P2)**: In `accept`, `jwtService.generateTokenPair` is called with empty permissions `[]` (`updatedUser.role, []`), resulting in an incomplete token payload upon immediate login.

### 4.6 Transactions
- **Non-Atomic Creation**: Creating the `PENDING` user, invalidating prior tokens, creating the new token, and dispatching the email are executed without `prisma.$transaction`. A crash leaves a stranded user.
- **Non-Atomic Acceptance**: Updating user status to `ACTIVE`, hashing password, and marking token `used = true` are performed in separate queries. A failure in step 2 leaves the user active while leaving the token valid for replay.

### 4.7 Performance
- `getAll` executes `prisma.user.findMany` with `include: { passwordResets: { where: { used: false }, take: 1 } }`. This performs an efficient indexed query (`userId` index on `PasswordReset`), but lacks cursor/offset pagination for high-volume tenant user bases.

### 4.8 Testing
- **Zero test coverage**: No tests existed for invitation creation, acceptance, revocation, expiration, token hashing, or tenant isolation.

### 4.9 Documentation
- Endpoints are documented in `docs/openapi.yaml`, but DTO files and JSDoc comments were omitted in the code.

---

## 5. Location Module Audit

### 5.1 File Structure
**Current State**:
```
src/modules/location/
├── location.controller.ts  (79 lines)
└── location.routes.ts      (16 lines)
```
**Deficiency**:
- Missing `location.dto.ts`.
- Missing `location.repository.ts`.
- Missing `location.service.ts`.
- Prisma queries and JSON tree assembly are coupled directly in the controller.

### 5.2 Layer Responsibilities
- `LocationController.getTree` directly accesses `prisma.tenant.findMany`, processes relational data structures, formats tree nodes, and returns HTTP responses.
- Lacks a service layer for caching, filtering, and authorization validation.

### 5.3 API Design & Routing
- Route: `GET /api/v1/locations/tree?tenantId={tenantId}`
- Query parameter: `tenantId` (optional, SuperAdmin only).
- **Route Authorization Bug (P1)**: In `location.routes.ts:13`, the route is mounted with `authenticate` but **without** `requirePermission('site:read')`.

### 5.4 Domain Model & Database Design
- "Location" in this BMS is not a physical database table; it is an aggregated hierarchical taxonomy:
  $$\text{Tenant (L1)} \longrightarrow \text{Zone (L2)} \longrightarrow \text{TenantArea (L3)} \longrightarrow \text{Site (L4)} \longrightarrow \text{Building (L5)} \longrightarrow \text{Asset/Floor/Room (L6)}$$
- **Truncated Tree (P1)**: The current implementation only queries `Tenant -> Zone -> Site`. It omits `TenantArea`, `Building`, and `Asset`.

### 5.5 Multi-Tenant Isolation
- In `location.controller.ts:16-24`:
  ```typescript
  const effectiveTenantId = isSuper ? queryTenantId || req.user.tenantId : req.user.tenantId;
  const tenants = await prisma.tenant.findMany({
    where: {
      deletedAt: null,
      ...(effectiveTenantId ? { id: effectiveTenantId } : {}),
    },
    ...
  ```
  If a non-superadmin user has `req.user.tenantId === null` or undefined, `effectiveTenantId` evaluates to undefined, causing `prisma.tenant.findMany` to return **all tenants in the system**.

### 5.6 Performance
- Deep recursive joins can produce large payloads. Fetching the complete hierarchy down to assets must be projection-optimized, selecting only `id`, `name`, `type`, and relational identifiers.

### 5.7 Testing & Documentation
- No test files existed in `src/__tests__/`.
- Documented in `openapi.yaml`, but missing in-code DTO contracts.

---

## 6. Findings by Severity

| Finding ID | Severity | Module | File | Classification | Description |
|---|---|---|---|---|---|
| **INV-01** | **P0 Critical** | Invitation | `invitation.controller.ts` | Confirmed Issue | Privilege Escalation: Non-SuperAdmin can invite accounts with `SUPER_ADMIN` or unconstrained permissions. |
| **INV-02** | **P1 High** | Invitation | `invitation.controller.ts` | Confirmed Issue | Cross-Tenant BOLA / IDOR in `DELETE /api/v1/invitations/:id`. |
| **INV-03** | **P1 High** | Invitation | `invitation.controller.ts` | Confirmed Issue | Non-Atomic Invitation Acceptance & Token Invalidation Race Condition. |
| **INV-04** | **P1 High** | Invitation | `invitation.controller.ts` | Confirmed Issue | Plaintext Token Storage in Database violating project security standards. |
| **LOC-01** | **P1 High** | Location | `location.routes.ts` | Confirmed Issue | Missing `requirePermission('site:read')` on `GET /locations/tree`. |
| **LOC-02** | **P1 High** | Location | `location.controller.ts` | Confirmed Issue | Incomplete Spatial Hierarchy: Omits TenantArea, Building, and Asset levels. |
| **INV-05** | **P2 Medium** | Invitation | `src/modules/invitation/` | Architectural Improvement | Architectural Layer Violation: Missing DTO, Service, and Repository layers. |
| **INV-06** | **P2 Medium** | Invitation | `invitation.controller.ts` | Confirmed Issue | Cross-Tenant Pending User Hijacking / Resend Overwrite. |
| **INV-07** | **P2 Medium** | Invitation | `invitation.controller.ts` | Confirmed Issue | Weak Password Validation and Empty Permissions Payload in issued JWT. |
| **LOC-03** | **P2 Medium** | Location | `location.controller.ts` | Confirmed Issue | Null Tenant Fallthrough leaking all tenants to unassigned users. |
| **LOC-04** | **P2 Medium** | Location | `src/modules/location/` | Architectural Improvement | Architectural Layer Violation: Missing DTO, Service, and Repository layers. |
| **INV-08** | **P3 Low** | Invitation | `invitation.controller.ts` | Architectural Improvement | Hard deletion of users instead of soft-delete on invitation revocation. |
| **INV-09** | **P3 Low** | Invitation | `src/__tests__/` | Confirmed Issue | Complete lack of unit, integration, and security tests. |
| **LOC-05** | **P3 Low** | Location | `src/__tests__/` | Confirmed Issue | Complete lack of unit, integration, and hierarchy tests. |

---

## 7. Detailed Finding Reports

### Finding INV-01: Privilege Escalation in Invitation Creation
- **Severity**: P0 Critical
- **Module**: Invitation
- **File**: [src/modules/invitation/invitation.controller.ts](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/modules/invitation/invitation.controller.ts#L41-L73)
- **Current Behavior**: Controller accepts `role`, `roleId`, and `zoneLocations` directly from request body and writes them into `prisma.user.create`.
- **Why it is a problem**: A tenant administrator possessing only `user:write` can invite an external email with `role: SUPER_ADMIN` or a role with wildcard `*` permissions. When the recipient accepts, they gain complete system administrative control.
- **Evidence**: Contrast with `user.service.ts:78`, which invokes `checkRoleEscalation(executorUser, data.role, data.roleId)`. In `invitation.controller.ts`, no role escalation checks exist.
- **Recommended Change**: Delegate creation to `InvitationService`, which invokes `UserService.checkRoleEscalation` or enforces equivalent permission subset verification.
- **Priority**: Immediate

### Finding INV-02: Cross-Tenant BOLA / IDOR in Invitation Revocation
- **Severity**: P1 High
- **Module**: Invitation
- **File**: [src/modules/invitation/invitation.controller.ts](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/modules/invitation/invitation.controller.ts#L169-L194)
- **Current Behavior**: `DELETE /api/v1/invitations/:id` resolves `user` by `targetUserId` and executes deletion without verifying `user.tenantId === caller.tenantId`.
- **Why it is a problem**: A malicious tenant administrator can delete pending invitations and user records of any competing tenant.
- **Evidence**: Line 178: `const user = await prisma.user.findUnique({ where: { id: targetUserId } });` followed directly by deletion without tenant checking.
- **Recommended Change**: Add `if (!isSuper && user.tenantId !== caller.tenantId) throw new ForbiddenError(...)`.
- **Priority**: Immediate

### Finding INV-03: Non-Atomic Invitation Acceptance & Replay Race Condition
- **Severity**: P1 High
- **Module**: Invitation
- **File**: [src/modules/invitation/invitation.controller.ts](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/modules/invitation/invitation.controller.ts#L229-L281)
- **Current Behavior**: `prisma.user.update` and `prisma.passwordReset.update` run sequentially outside a transaction.
- **Why it is a problem**: In failure scenarios, a user account becomes active while the token remains unused. In concurrent scenarios, two identical requests can execute simultaneously and both receive valid JWT sessions.
- **Evidence**: Lines 246-258 have separate non-transactional database updates.
- **Recommended Change**: Wrap user update and token invalidation in an atomic `prisma.$transaction`, verifying `used: false` inside the transaction condition.
- **Priority**: Immediate

### Finding INV-04: Plaintext Token Storage at Rest
- **Severity**: P1 High
- **Module**: Invitation
- **File**: [src/modules/invitation/invitation.controller.ts](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/modules/invitation/invitation.controller.ts#L75-L90)
- **Current Behavior**: Raw 32-byte hex token is stored unhashed in `PasswordReset.token`.
- **Why it is a problem**: Database breaches expose live invitation tokens. Violates NIST SP 800-63B and conflicts with `auth.service.ts:396` which stores SHA-256 hashed tokens.
- **Evidence**: `auth.service.ts:396` uses `passwordService.hashToken(token)` and queries via `OR: [{ token: tokenHash }, { token: rawToken }]`. `invitation.controller.ts` stores only plaintext.
- **Recommended Change**: Hash token with SHA-256 before storage, and query by `hashToken(token)` with fallback to raw token for backward compatibility.
- **Priority**: High

### Finding LOC-01: Missing Route Permission Authorization
- **Severity**: P1 High
- **Module**: Location
- **File**: [src/modules/location/location.routes.ts](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/modules/location/location.routes.ts#L13)
- **Current Behavior**: `router.get('/tree', catchAsync(LocationController.getTree))` has no `requirePermission` middleware.
- **Why it is a problem**: Any authenticated user can dump the entire location hierarchy regardless of their assigned permissions.
- **Evidence**: Route lacks `requirePermission('site:read')`.
- **Recommended Change**: Add `requirePermission('site:read')` middleware.
- **Priority**: High

### Finding LOC-02: Incomplete Spatial Hierarchy Mapping
- **Severity**: P1 High
- **Module**: Location
- **File**: [src/modules/location/location.controller.ts](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/modules/location/location.controller.ts#L20-L74)
- **Current Behavior**: Queries only `Tenant -> Zone -> Site`. Omits `TenantArea`, `Building`, and `Asset`.
- **Why it is a problem**: Frontend tree pickers cannot assign users to Areas, Buildings, or Floors/Rooms. Conflicts with `LocationTreeNode` schema in OpenAPI.
- **Evidence**: Lines 26-44 include only `zones` and `sites`, omitting `tenantAreas`, `buildings`, and `assets`.
- **Recommended Change**: Expand hierarchy query to include `tenantAreas` (and their sites), site `buildings`, and building `assets` (floors/rooms).
- **Priority**: High

---

## 8. Recommended Architecture & File Structure

To align both modules with the enterprise BMS standard, the modules must be refactored into clean 5-file domain architectures:

```
src/modules/invitation/
├── invitation.dto.ts         # Zod schemas, input types, response contracts
├── invitation.repository.ts   # Prisma operations for User & PasswordReset
├── invitation.service.ts      # Business rules, role escalation, token hashing, email, transactions
├── invitation.controller.ts   # Express request extraction, response formatting
└── invitation.routes.ts       # Route declarations, authenticate & requirePermission guards

src/modules/location/
├── location.dto.ts           # Location tree query schemas, TreeNode types
├── location.repository.ts     # Multi-level hierarchical queries with projection
├── location.service.ts        # Hierarchy assembly, tenant scoping, caching
├── location.controller.ts     # Express request handler
└── location.routes.ts         # Route declarations with requirePermission('site:read')
```

---

## 9. Remediation & Verification Plan

1. **Phase 1: Architecture Separation**: Create DTO, Repository, and Service layers for Invitation and Location.
2. **Phase 2: Security & Authorization Hardening**:
   - Implement `checkRoleEscalation` in `InvitationService`.
   - Enforce tenant isolation in `InvitationService.revokeInvitation`.
   - Add SHA-256 token hashing at rest.
   - Enforce atomic transactions in `acceptInvitation` and `revokeInvitation`.
   - Add `requirePermission('site:read')` to `location.routes.ts`.
3. **Phase 3: Domain Completeness**:
   - Enrich `LocationRepository.getHierarchyTree` to traverse `Tenant -> Zone -> TenantArea -> Site -> Building -> Asset`.
   - Prevent null-tenant leakage.
4. **Phase 4: Comprehensive Test Suite**:
   - Create `src/__tests__/invitation-lifecycle.test.ts` testing create, accept, decline, revoke, privilege escalation prevention, and cross-tenant isolation.
   - Create `src/__tests__/location-tree.test.ts` testing tree assembly, tenant filtering, and authorization guards.
5. **Phase 5: Verification**:
   - Run `npx tsc --noEmit`
   - Run `npm test`
   - Verify OpenAPI sync.
