# iSmartAccess BMS Backend — Architecture, Modules & Engineering Guide

> Comprehensive system architecture, data model, authorization model, runtime workflows, and developer onboarding reference for **iSmartAccess BMS Backend** (`ismartaccess_bms_backend`).
>
> **Companion documents:**
> - API Contract: [docs/openapi.yaml](./openapi.yaml)
> - Inbound Service API Key Matrix: [docs/SERVICE_ACCESS_MATRIX.md](./SERVICE_ACCESS_MATRIX.md)
> - Live Permission Matrix: [docs/ROLE_ROUTE_MATRIX.md](./ROLE_ROUTE_MATRIX.md)
> - Security, Data & Reliability Audit Ledger: [docs/audit/backend-architecture-review.md](./audit/backend-architecture-review.md)

---

## 1. System Overview & Tech Stack

The iSmartAccess Building Management System (BMS) Backend is a multi-tenant REST and real-time WebSocket service managing organizations, physical sites, IoT hardware devices, device rules, operational ticketing, Diesel Generator (DG) sessions, analytics exports, and PDF reporting.

It acts as the **domain, authorization, and derived-analytics layer** sitting alongside the external **Sochiot IoT / Config Engine & Auth Engine**.

| Layer | Technology | Role & Ownership Boundary | Source |
|---|---|---|---|
| **Runtime & Language** | Node.js 22 (Docker) / TypeScript 6 | Strict typed modular monolith | [tsconfig.json](../tsconfig.json), [package.json](../package.json) |
| **HTTP API** | Express 5 | Versioned REST API (`/api/v1`) + compression & error middleware | [src/app.ts](../src/app.ts) |
| **Primary Database** | PostgreSQL 16 via Prisma 7 (`@prisma/adapter-pg`, `pg` pool) | **Source of truth** for tenants, users, RBAC, devices, rules, snapshots, DG, tickets, reports, commands | [src/config/prisma.ts](../src/config/prisma.ts), [prisma/schema/](../prisma/schema/) |
| **Event History Store** | MongoDB via Mongoose 9 (`deviceEvents` collection) | **Read-only** upstream raw telemetry owned by the Sochiot event engine (`autoCreate: false`, `autoIndex: false`) | [src/config/mongo.ts](../src/config/mongo.ts), [src/mongo/models/deviceEvent.model.ts](../src/mongo/models/deviceEvent.model.ts) |
| **Cache, Locks & Pub/Sub** | Redis 7 via `ioredis` | Token revocation, rate limits, lockouts, permission/scope/report caches (`bms:` prefix), cron locks, Socket.IO adapter & live relay | [src/config/redis.ts](../src/config/redis.ts) |
| **Message Broker** | RabbitMQ via `amqplib` | Upstream live telemetry delivery (`amq.topic`, routing key `event.logging`) | [src/config/rabbitmq.ts](../src/config/rabbitmq.ts), [src/consumer/rabbitmq.consumer.ts](../src/consumer/rabbitmq.consumer.ts) |
| **Real-Time WebSockets** | Socket.IO 4 + `@socket.io/redis-adapter` | Authenticated room subscriptions (`site:<id>`, `area:<id>`, `device:<id>`) & live event broadcast | [src/gateway/socket.gateway.ts](../src/gateway/socket.gateway.ts), [src/gateway/live-device-events.ts](../src/gateway/live-device-events.ts) |
| **Background Jobs** | `node-cron` + interval recovery sweeps | Telemetry rollups (`MIN_15`, `HOURLY`, `DAILY`, `MONTHLY`), late-arrival replay, PDF job worker & command reconciliation | [src/scheduler/index.ts](../src/scheduler/index.ts), [src/scheduler/telemetryRollup.ts](../src/scheduler/telemetryRollup.ts) |
| **Exports & Validation** | Zod, PDFKit, `xlsx` (SheetJS), `handlebars` | Request DTO validation, PDF rendering (`report_artifacts`), CSV/XLSX report export | [src/modules/report/pdf.generator.ts](../src/modules/report/pdf.generator.ts), [src/services/report.service.ts](../src/services/report.service.ts) |

### Process Roles (`PROCESS_ROLE`)

[src/index.ts](../src/index.ts) runs one codebase in three selectable modes via the `PROCESS_ROLE` environment variable:

- **`all`** *(default)* — Runs HTTP API, Socket.IO gateway, RabbitMQ consumer, and cron scheduler in a single container/process.
- **`web`** — Runs HTTP API and Socket.IO gateway only (horizontally scalable behind a load balancer; receives worker live events via Redis Pub/Sub).
- **`worker`** — Runs cron telemetry rollups, late-event replay, report generation/recovery workers, stale command reconciliation, and the RabbitMQ consumer (if enabled).

```mermaid
flowchart LR
  Clients["Web / Mobile Clients"] -->|HTTPS REST /api/v1| Web["BMS Web Process (Express 5)"]
  Clients -->|WebSocket /socket.io| Socket["SocketGateway (Socket.IO)"]

  subgraph BMS["iSmartAccess BMS Backend (PROCESS_ROLE: all | web | worker)"]
    Web --> Auth["Auth, RBAC & Spatial Scope Guards"]
    Auth --> Domain["Domain Modules (Services & Repositories)"]
    Worker["BMS Worker (node-cron + AMQP Consumer + Recovery Loops)"]
  end

  Domain --> PG[("PostgreSQL (Source of Truth)")]
  Domain --> Redis[("Redis (bms:* cache, revocation, locks, Pub/Sub)")]
  Domain -->|Axios + API Key / Bearer| Gateway["Upstream Sochiot API Gateway / Config Engine"]
  Domain -->|SMTP| SMTP["SMTP Server (Invitations / Resets / Notifications)"]

  Upstream["Upstream Sochiot Event Engine"] -.->|Writes raw events| Mongo[("MongoDB isa_db (BMS Read-Only)")]
  Upstream -.->|"amq.topic (event.logging)"| RMQ["RabbitMQ"]

  Worker -->|Read-only aggregates| Mongo
  Worker -->|Transactional snapshot publish & job claims| PG
  Worker -->|Distributed locks & live relay publish| Redis
  RMQ -->|prefetch=20| Worker
  Redis -->|"Pub/Sub bms:live_device_events:*"| Socket
```

---

## 2. Repository Layout & Layering Conventions

```text
ismartaccess_bms_backend/
├── .github/workflows/deploy.yml   # Verify -> immutable ECR SHA -> migrate -> readiness-gated EC2 deploy & rollback
├── Dockerfile                     # Multi-stage Node 22 Alpine build, non-root `node` user, /health HEALTHCHECK
├── docker-compose.yml             # Local/Compose stack: postgres -> migrate (one-shot) -> backend + redis
├── prisma.config.ts               # Prisma CLI configuration
├── prisma/
│   ├── schema/                    # Multi-file Prisma schema (8 .prisma files)
│   └── migrations/                # Ordered SQL migrations applied via `prisma migrate deploy`
├── docs/                          # Architecture docs, openapi.yaml, ROLE_ROUTE_MATRIX.md, audits
├── scripts/
│   ├── ci/                        # Static architectural checks (layering & route-scope guards)
│   ├── rbac/                      # RBAC seeding, deployment, cache flush, verification scripts
│   └── generate-role-route-matrix.ts
└── src/
    ├── index.ts                   # Bootstrapper (PROCESS_ROLE, DB/Redis init, graceful shutdown)
    ├── app.ts                     # Express app factory, global middleware, MOUNTED_ROUTERS registry
    ├── config/                    # Env validation (Zod), PostgreSQL, MongoDB, Redis, RabbitMQ, CORS
    ├── common/
    │   ├── errors/                # AppError hierarchy & HTTP error classes
    │   ├── middleware/            # authenticate, requirePermission, requireScopeAccess, errorHandler, compression
    │   ├── types/                 # Express request extensions & shared types
    │   └── utils/                 # api-client, concurrency, distributedLock, energyAggregation, health, shutdown, logger
    ├── modules/                   # Vertical business domain modules (controller -> service -> repository)
    ├── mongo/                     # Read-only Mongoose model, unified clock & telemetry-source helpers
    ├── repositories/              # Shared cross-module repositories (health, telemetry-snapshot)
    ├── scheduler/                 # Cron job orchestration & batch telemetry rollup engine
    ├── consumer/                  # Resilient RabbitMQ consumer & event processor
    ├── gateway/                   # Authenticated Socket.IO gateway & Redis live-event subscriber
    ├── calculators/               # Strategy implementations for energy, DG, T&H, tank, pump, default
    ├── factories/                 # ReportCalculatorFactory
    ├── interfaces/                # ReportCalculator interface
    ├── dto/                       # Shared analytics report query DTOs
    ├── services/                  # Legacy analytics/export ReportService (JSON/CSV/XLSX)
    ├── workers/                   # Worker module directory
    ├── generated/prisma/          # Generated Prisma Client (output by `npx prisma generate`)
    └── __tests__/                 # Isolated unit/contract tests & PostgreSQL integration suites
```

### Layered Module Pattern & Enforced Rule

Standard modules follow a strict four-file pattern:

```text
*.routes.ts      -> Middleware chain: authenticate -> requirePermission(...) -> require*Access() -> catchAsync(Controller)
*.dto.ts         -> Zod input schemas & inferred TypeScript types
*.controller.ts  -> Parse params/query/body, delegate to Service, return uniform envelope via sendSuccess()
*.service.ts     -> Business logic, external gateway calls, cache coordination, transaction orchestration
*.repository.ts  -> All Prisma SQL/ORM queries for the domain
```

**Prisma Layering Guard:** [scripts/ci/check-prisma-layering.ts](../scripts/ci/check-prisma-layering.ts) enforces in CI that `src/config/prisma` is only imported inside `*.repository.ts`, `src/config/prisma.ts`, tests, or the shrinking list of **21 dated legacy exceptions** in `DATED_EXCEPTIONS`. New code outside repositories will fail CI.

---

## 3. Data Model & Entity Relationships (PostgreSQL + MongoDB)

PostgreSQL schemas live across 8 files in [prisma/schema/](../prisma/schema/):
- [base.prisma](../prisma/schema/base.prisma) — Prisma generator (`src/generated/prisma`) & PostgreSQL datasource
- [enums.prisma](../prisma/schema/enums.prisma) — All domain enums (`UserRole`, `ScopeType`, `DeviceCategory`, `SnapshotInterval`, `ReportStatus`, `CommandStatus`, etc.)
- [core.prisma](../prisma/schema/core.prisma) — Hierarchy, identity, RBAC, spatial grants, physical areas
- [device.prisma](../prisma/schema/device.prisma) — Devices, profiles, widgets, settings, commands, action logs
- [template.prisma](../prisma/schema/template.prisma) — Tag dictionary, tag aliases, device templates & register maps
- [rule.prisma](../prisma/schema/rule.prisma) — Rule engine rules, rule fields, execution logs
- [telemetry.prisma](../prisma/schema/telemetry.prisma) — Telemetry snapshots, rollup claims/checkpoints, aggregates, DG sessions
- [operations.prisma](../prisma/schema/operations.prisma) — Reports, PDF binary artifacts, ticketing, in-app notifications

> **Note on ID conventions:** Organizational, identity, RBAC, asset, template, and notification models use string **`cuid()`** IDs; site, physical area/building, energy group, device, command, rule, ticket, report, and DG tables use integer **`autoincrement()`** IDs.

### 3.1 Multi-Tenant Hierarchy, RBAC & Spatial Access ER Diagram

```mermaid
erDiagram
  Company ||--o{ Tenant : "has tenants"
  Company ||--o{ User : "members"
  Company ||--o{ Role : "company roles"
  Company ||--o{ UserLocationMapping : "grants"

  Tenant ||--o{ Zone : "has zones"
  Tenant ||--o{ TenantArea : "has tenant areas"
  Tenant ||--o{ Site : "owns sites"
  Tenant ||--o{ User : "members"
  Tenant ||--o{ Role : "custom roles"
  Tenant ||--o{ DeviceTemplate : "tenant templates"
  Tenant ||--o{ UserLocationMapping : "grants"

  Zone ||--o{ TenantArea : "contains"
  Zone ||--o{ Site : "groups"
  Zone ||--o{ UserLocationMapping : "grants"

  TenantArea ||--o{ Site : "groups"
  TenantArea ||--o{ UserLocationMapping : "grants"

  Site ||--o{ Building : "physical buildings"
  Site ||--o{ Area : "physical areas"
  Site ||--o{ EnergyGroup : "energy groups"
  Site ||--o{ Asset : "asset tree"
  Site ||--o{ Device : "hosts devices"
  Site ||--o{ UserLocationMapping : "grants"

  Building ||--o{ Area : "contains"
  Building ||--o{ Device : "hosts"
  Area ||--o{ Device : "hosts"
  Area ||--o{ UserLocationMapping : "grants"
  Asset ||--o{ Asset : "parent/children tree"
  Asset ||--o{ Device : "hosts"
  Asset ||--o{ UserLocationMapping : "grants"
  EnergyGroup ||--o{ Device : "groups"

  Role ||--o{ RolePermission : "assigns"
  FeaturePermission ||--o{ RolePermission : "granted in"
  Role ||--o{ User : "assignedRole"
  User ||--o{ RefreshToken : "sessions"
  User ||--o{ Session : "sessions"
  User ||--o{ LoginHistory : "audits"
  User ||--o{ ApiKey : "keys"
  User ||--o{ PasswordReset : "invites & resets"
  User ||--o{ UserLocationMapping : "spatial scope"
```

### 3.2 Devices, Templates, Rules, Telemetry & Operations ER Diagram

```mermaid
erDiagram
  DeviceProfile ||--o{ Device : "category profile"
  DeviceTemplate ||--o{ Device : "instantiates"
  DeviceTemplate ||--o{ DeviceTemplate : "lineage"
  DeviceTemplate ||--o{ DeviceTemplateTag : "binds tags"
  DeviceTemplate ||--o{ DeviceRegisterMap : "default registers"
  TagDefinition ||--o{ TagAlias : "source aliases"
  TagDefinition ||--o{ DeviceTemplateTag : "referenced by"
  TagDefinition ||--o{ DeviceRegisterMap : "mapped in"

  Device ||--o{ DeviceWidget : "UI widgets"
  Device ||--o{ DeviceSetting : "telemetry & command fields"
  Device ||--o{ DeviceRegisterMap : "device registers"
  Device ||--o{ DeviceRule : "rules"
  Device ||--o{ DeviceCommand : "commands"
  Device ||--o{ ModuleActionLog : "action history"
  Device ||--o{ DgSession : "generator runs"
  Device ||--o{ Ticket : "incidents"
  Device ||--o{ ReportDevice : "report scope"

  DeviceSetting ||--o{ TelemetrySnapshot : "rolled-up series"
  DeviceSetting ||--o{ TelemetryAggregate : "legacy aggregate table"

  DeviceRule ||--o{ DeviceRuleField : "parameters"
  DeviceRule ||--o{ DeviceRuleLog : "execution logs"

  Report ||--o| ReportArtifact : "PDF bytes"
  Report ||--o{ ReportDevice : "targeted devices"
  Site ||--o{ Report : "owns"
  Site ||--o{ DgSession : "owns"
  Site ||--o{ AqiDeviationRange : "thresholds"
  Site ||--o{ Ticket : "owns"
  Ticket ||--o{ TicketComment : "discussion"
  Ticket ||--o{ TicketAttachment : "files"
```

### 3.3 Complete PostgreSQL Model Inventory

| Schema File | Model (DB Table) | Purpose & Key Invariants |
|---|---|---|
| **core.prisma** | `Company` (`companies`) | Top-level enterprise entity; optional `sochiotOrgId`; soft delete via `deletedAt` |
| | `Tenant` (`tenants`) | Organization / client under `Company`; holds subscription metadata, feature flags JSON, `dashboardTemplate` |
| | `Zone` (`zones`) | Level-2 geographic/logical group inside a `Tenant`; unique `[tenantId, name]` |
| | `TenantArea` (`tenant_areas`) | Level-3 administrative area inside a `Zone` (distinct from physical `Area`); unique `[zoneId, name]` |
| | `Site` (`sites`) | Operational facility (`Int` ID); links `tenantId`, `zoneId`, `areaId` + optional `sochiotLocationId` (`@unique`) |
| | `Building` (`buildings`) | Physical building within a `Site` |
| | `Area` (`areas`) | Physical zone/floor inside a `Site` or `Building`, categorized by `AreaScope` (`SITE`/`BUILDING`) and `FunctionalSystem` |
| | `EnergyGroup` (`energy_groups`) | Named grouping of meters/devices within a `Site`; unique `[siteId, name]` |
| | `Asset` (`assets`) | Self-referential equipment/room hierarchy within a `Site` (`parentId`, `depth`, `path`, `sochiotDeviceIds`) |
| | `AqiDeviationRange` (`aqi_deviation_ranges`) | Site-level AQI temperature deviation tolerances |
| | `User` (`users`) | Account with `companyId`/`tenantId`, legacy `role` (`UserRole`), relational `roleId` (`Role`), `scrypt` `passwordHash` + `salt` |
| | `RefreshToken` (`refresh_tokens`) | Persisted SHA-256 token hash with atomic single-use rotation & revocation |
| | `Session`, `LoginHistory`, `ApiKey`, `PasswordReset` | User login audits, API keys, and hashed invitation/password-reset tokens (`token`, `used`) |
| | `FeaturePermission`, `Role`, `RolePermission` | Relational RBAC permission definitions (`code`, `implies`), predefined/custom roles, and role-permission links |
| | `UserLocationMapping` (`user_location_mappings`) | Fine-grained spatial grants tying a `User` to `companyId`, `tenantId`, `zoneId`, `tenantAreaId`, `siteId`, `areaId`, `assetId`, or `deviceId` |
| **device.prisma** | `DeviceProfile` (`device_profiles`) | Singleton per `DeviceCategory` (`@@unique([category])`), storing default `fieldMappings`, `defaultThresholds`, `dashboardConfig` |
| | `Device` (`devices`) | Managed asset/IoT controller in a `Site` (`bmsDeviceId`, `sochiotDeviceIds`, `liveFields`, `thresholdConfig`) |
| | `DeviceWidget` (`device_widgets`) | Hardware/UI widget bindings (`moduleId`, `eventId`, `eventKey`, telemetry/report settings); unique `[deviceId, widgetId]` |
| | `DeviceSetting` (`device_settings`) | Canonical mapping between upstream `moduleId` + `sochiotFieldName` and BMS display/unit/command/threshold metadata |
| | `DeviceCommand` (`device_commands`) | Control command ledger (`SENT`, `ACKNOWLEDGED`, `FAILED`, `UNKNOWN`) with unique `[siteId, deviceId, idempotencyKey]` |
| | `ModuleActionLog` (`module_action_logs`) | Audit trail of device/module mutations and actions |
| **template.prisma** | `TagDefinition` (`tag_definitions`) | Canonical telemetry tag dictionary (`key`, `label`, `unit`, `dataType`, `category`) |
| | `TagAlias` (`tag_aliases`) | Maps raw vendor/template parameter names (`alias` `@unique`) onto a canonical `TagDefinition` |
| | `DeviceTemplate` (`device_templates`) | System or tenant-scoped reusable device blueprint with inheritance (`parentId`) and versioning |
| | `DeviceTemplateTag` (`device_template_tags`) | Required/sorted tags attached to a `DeviceTemplate`; unique `[templateId, tagId]` |
| | `DeviceRegisterMap` (`device_register_maps`) | Register address & `scaleFactor` mapping on a template or concrete `Device` |
| **rule.prisma** | `DeviceRule` (`device_rules`) | Synced automation/schedule/alarm rules per `Device` and `sochiotModuleId`; unique `[deviceId, name]` |
| | `DeviceRuleField` (`device_rule_fields`) | Typed rule parameter values (`CONDITION`, `COMPARISON`, `CONSEQUENCE`), unique `[ruleId, fieldName]` |
| | `DeviceRuleLog` (`device_rule_logs`) | Historical log of rule triggers and outcomes |
| **telemetry.prisma** | `TelemetrySnapshot` (`telemetry_snapshots`) | Primary derived time-series table (`MIN_15`, `HOURLY`, `DAILY`, `MONTHLY`) with `avg/min/max/first/last/delta/sum` + alarm counts; unique `[internalDeviceId, fieldKey, interval, windowStart]` |
| | `TelemetryRollupClaim` (`telemetry_rollup_claims`) | Optimistic fencing lease (`[deviceId, interval, windowStart]` -> `token`) preventing overlapping rollup writers |
| | `TelemetryReplayCheckpoint` (`telemetry_replay_checkpoints`) | Durable arrival watermark (`nextArrivalAt`) for `checkAndAutoResync` |
| | `TelemetryAggregate` (`telemetry_aggregates`) | Legacy rollup schema retained for compatibility; active writers write exclusively to `telemetry_snapshots` |
| | `DgSession` (`dg_sessions`) | Diesel generator runtime, kWh, fuel, and cost sessions per `Site`/`Device`; DB partial unique index limits each device to one open (`stoppedAt IS NULL`) session |
| **operations.prisma** | `Report` (`reports`) | Async site/building/area/device/energy-group PDF report job with DB lease columns (`jobToken`, `jobLeaseUntil`, `jobAttempts`) |
| | `ReportArtifact` (`report_artifacts`) | Binary PDF payload (`Bytes`) stored in PostgreSQL so any replica can serve downloads |
| | `ReportDevice` (`report_devices`) | Join table linking a `Report` to its target `Device` rows |
| | `Ticket`, `TicketComment`, `TicketAttachment` | Site/building/area/device maintenance/incident tickets with SLA tracking & attachments |
| | `InAppNotification` (`in_app_notifications`) | Persisted in-app notification records per `User` (`ALARM`, `TICKET`, `REPORT`, `SYSTEM`) |

> **Retired table note:** The legacy `raw_telemetry` and `raw_telemetry_source_events` mirror tables and `src/modules/raw-telemetry/` endpoints were removed (drop migration: [20261204160000_drop_raw_telemetry](../prisma/migrations/20261204160000_drop_raw_telemetry/migration.sql)). Raw event reads come directly from MongoDB `deviceEvents`.

### 3.4 Upstream MongoDB Model (`deviceEvents`)

Defined as strictly read-only in [src/mongo/models/deviceEvent.model.ts](../src/mongo/models/deviceEvent.model.ts) (`autoCreate: false`, `autoIndex: false`, `strict: false`):

- **Key metadata fields:** `module_id` (globally unique upstream module ID used to match BMS `DeviceSetting.moduleId`), `device_id`, `location_id`, `event_type`, `module_type`, `_status`, `generated_at` (device clock), `created_at_timestamp` / `createdAt` (server arrival clock), `eventSync` (`1` = buffered/memory-card sync, `0` = live telemetry).
- **Dynamic reading payload keys:** Metric values sit at dynamic top-level keys matching `DeviceSetting.sochiotFieldName` (for example `"1,1"`, `"TEMP"`, `"KWH"`).

---

## 4. Authentication, RBAC & Multi-Tenant Authorization

Every protected HTTP endpoint passes through a standardized multi-layer boundary before touching business data:

```mermaid
flowchart LR
  Req["HTTP Request"] --> Auth["authenticate middleware"]
  Auth -->|"1. Verify Bearer JWT (strict algorithm allowlist)<br/>2. Fail-closed Redis revocation check (SHA-256 key, 1.5s timeout)<br/>3. Verify active User & Tenant status"| Perm["requirePermission(code)"]
  Perm -->|"Check cached/DB role & implied permissions<br/>(SUPER_ADMIN wildcard '*')"| Scope["requireScopeAccess middleware"]
  Scope -->|"Resolve AccessScope (singleflight + 60s Redis cache)<br/>Verify active ownership & tenant/company hierarchy"| Handler["Controller -> Service -> Repository (scoped query predicates)"]
```

### 4.1 Identity & Token Security ([src/modules/identity](../src/modules/identity/))
- **Passwords:** Salted `scrypt` hashing (`salt:derivedKey` format) verified in constant time ([password.service.ts](../src/modules/identity/application/password.service.ts)).
- **JWTs:** Signed access tokens verified with explicit issuer/audience/algorithm allowlists ([jwt.service.ts](../src/modules/identity/application/jwt.service.ts)).
- **Revocation:** Logged-out/revoked tokens are stored under SHA-256 hashed Redis keys (`bms:revoked:<hash>` with legacy raw fallback during TTL window). `authenticate` fails closed (`503`) if Redis revocation checks time out (`1500ms`) or error.
- **Brute-force protection:** IP rate limiting ([rate-limiter.service.ts](../src/modules/identity/infrastructure/rate-limiter.service.ts)) and account lockout tracking ([account-lockout.service.ts](../src/modules/identity/infrastructure/account-lockout.service.ts)).
- **Transactional Credential Integrity:** Refresh token rotation and password reset (`CredentialRepository`) use row-level locking and conditional single-use consumption inside Prisma `$transaction`.
- **Log Redaction:** HTTP access logs (`morgan`) and error logs strip query strings, sensitive invitation tokens, passwords, and upstream credential payloads ([log-redaction.ts](../src/common/utils/log-redaction.ts)).

### 4.2 Role-Based Access Control ([src/modules/rbac](../src/modules/rbac/))
- **15 Predefined Roles** (`UserRole` enum): `SUPER_ADMIN`, tenant-wide (`ADMIN`, `MANAGER`, `OPERATOR`, `VIEWER`), zone-level (`ZONE_MANAGER`, `ZONE_OPERATOR`, `ZONE_VIEWER`), tenant-area-level (`AREA_MANAGER`, `AREA_OPERATOR`, `AREA_VIEWER`), site-level (`SITE_INCHARGE`, `SITE_OPERATOR`, `SITE_VIEWER`), plus `INSTALLER`.
- **Custom Roles:** Tenants/companies can define custom `Role` records backed by `FeaturePermission` and `RolePermission` tables, validated by [entitlement.service.ts](../src/modules/rbac/entitlement.service.ts) and [role-assignment.guard.ts](../src/modules/rbac/role-assignment.guard.ts) (prevents privilege escalation and locks roles during deletion/assignment in `role.repository.ts`).
- **Live Truth Table:** [src/modules/rbac/matrix-generator.ts](../src/modules/rbac/matrix-generator.ts) imports `MOUNTED_ROUTERS` directly from `src/app.ts` and evaluates every route across all 15 roles to produce [docs/ROLE_ROUTE_MATRIX.md](./ROLE_ROUTE_MATRIX.md). CI asserts both files never drift (`role-route-matrix.test.ts` and `architecture-parity.test.ts`).

### 4.3 Spatial Scope & Operational vs. Navigation Grants
[AccessScopeResolver](../src/modules/rbac/access-scope-resolver.ts) collapses concurrent resolution per user (singleflight) and caches for **60s** (`bms:user:sites:<userId>`):
- Computes **`operationalSiteIds`** (`null` means organization-wide access—still filtered by active `tenantId`/`companyId` ownership inside guards & queries; `number[]` limits to specific sites; `[]` blocks site-wide operations when a user only holds device/asset grants).
- Computes **`navSiteIds`**, **`assetIds`**, and **`deviceIds`** so users granted access to a single device or asset can navigate the hierarchy tree (`allowNavSite: true` on read-only endpoints) without gaining access to sibling devices on that site.
- **Physical vs. Tenant Area Guarding:** [requireScopeAccess.ts](../src/common/middleware/requireScopeAccess.ts) separates `requireTenantAreaAccess()` (string CUID `TenantArea`) from `requirePhysicalAreaAccess()` (numeric `Area` validated against site and device grants) and exports `.scopeGuard` metadata verified across **248 active route endpoints** by [check-route-scope-guards.ts](../scripts/ci/check-route-scope-guards.ts).

---

## 5. Module Directory & Mounted API Map

All HTTP routers are registered centrally in `MOUNTED_ROUTERS` in [src/app.ts](../src/app.ts#L47-L85).

### 5.1 Identity, Users, Access & Organization

| Module (`src/modules/...`) | Mounted Path(s) | Core Responsibilities |
|---|---|---|
| `identity` | `/api/v1/auth` | Login, public viewer registration, JWT refresh rotation, logout revocation, `/me` profile, forgot/reset password |
| `user` | `/api/v1/users` | Tenant-scoped user CRUD, role/location assignment, password reset, admin account unlock (`/users/:id/unlock`) |
| `rbac` | `/api/v1/roles`, `/api/v1/permissions` | Predefined/custom role CRUD, feature permission catalog, entitlement checks, matrix generator |
| `invitation` | `/api/v1/invitations`, `/invitations` | Admin user invitations (`PasswordReset` hashed tokens), token validation, invitation acceptance |
| `notifications` | *(internal service)* | Transactional HTML email templates & dispatch via SMTP (`NotificationService`, `emailService`) |
| `company` | `/api/v1/companies` | SuperAdmin enterprise company CRUD (`sochiotOrgId` mapping) |
| `tenant` | `/api/v1/tenants` | SuperAdmin tenant lifecycle, subscription plans, feature entitlements |
| `zone` | `/api/v1/tenants/:tenantId/zones`, `/api/v1/zones` | Zone CRUD within a tenant (`Zone`) |
| `tenant-area` | `/api/v1/tenants/:tenantId/zones/:zoneId/areas`, `/api/v1/tenants/:tenantId/areas`, `/api/v1/areas` | Administrative tenant areas (`TenantArea`) and site-list alias |
| `location` | `/api/v1/locations` | Hierarchical `/tree` navigation builder honoring user grants + `UserLocationMapping` repository |

### 5.2 Sites, Physical Facilities & Hardware Inventory

| Module (`src/modules/...`) | Mounted Path(s) | Core Responsibilities |
|---|---|---|
| `site` | `/api/v1/sites` | Site CRUD (hierarchical `tenantId`/`zoneId`/`areaId` validation), site stats & activation/deactivation |
| `building` | `/api/v1/sites/:siteId/buildings` | Physical `Building` management inside a site |
| `area` | `/api/v1/sites/:siteId/areas` | Physical `Area` management (`SITE`/`BUILDING` scope, `FunctionalSystem`), filtered device lists |
| `energy-group` | `/api/v1/sites/:siteId/energy-groups` | Logical meter groupings (`EnergyGroup`) for site energy rollups |
| `asset` | `/api/v1/sites/:siteId/assets`, `/api/v1/assets` | Multi-level `Asset` tree (`parentId`, `depth`, `path`) & widget configuration |
| `device` | `/api/v1/sites/:siteId/devices`, `/api/v1/devices`, `/api/v1/resync-event-stats` | Device CRUD, Sochiot Config Engine sync, template instantiation, threshold/setting configuration, recent & batch-latest MongoDB reads (`Map`/singleflight bounded concurrency), cross-site device lookup, snapshot resync trigger |
| `device/widget` | `/api/v1/sites/:siteId/devices/:deviceId/widgets`, `/api/v1/widgets` | Device widget CRUD & config binding |
| `profile` | `/api/v1/profiles` | Shared `DeviceProfile` catalog per `DeviceCategory` (`fieldMappings`, `defaultThresholds`) |
| `tag` | `/api/v1/tags` | Canonical `TagDefinition` & `TagAlias` dictionary |
| `device-template` | `/api/v1/device-templates` | System & tenant-owned `DeviceTemplate`, lineage cloning, tags & `DeviceRegisterMap` |

### 5.3 Operations, Automation & Telemetry

| Module (`src/modules/...`) | Mounted Path(s) | Core Responsibilities |
|---|---|---|
| `device-rule` | `/api/v1/sites/:siteId/devices/:deviceId` | Syncs automation rules from Sochiot config engine, edits `DeviceRuleField`, pushes rule payloads upstream via [sochiot-payload.builder.ts](../src/modules/device-rule/sochiot-payload.builder.ts) |
| `command` | `/api/v1/sites/:siteId/devices/:deviceId` | Validates commandable field, records `DeviceCommand` + `ModuleActionLog`, dispatches upstream via gateway with `X-Correlation-Id` & `Idempotency-Key`, classifies ambiguous upstream failures as `UNKNOWN` |
| `dg` | `/api/v1/sites/:siteId`, `/api/v1/dg` | Diesel Generator start/stop session lifecycle (`DgSession`) and cross-site DB-aggregated analytics (`groupBy`) |
| `ticket` | `/api/v1/sites/:siteId/tickets` | Site/building/area/device maintenance ticketing, comments, attachments & SLA fields |
| `aqi-deviation` | `/api/v1/sites/:siteId/aqi-deviation-range` | Site AQI temperature deviation band reads & SuperAdmin updates |
| `telemetry` | `/api/v1/sites/:siteId` | Read endpoints for `TelemetrySnapshot` (`/telemetry/snapshots`, `/telemetry/area/:areaId/summary`, `/telemetry/system/:functionalSystem/summary`, `/telemetry/energy-summary`) and manual site/device snapshot replay (`/telemetry/resync`) |
| `report` | `/api/v1/sites/:siteId/reports` | Asynchronous DB-leased PDF site/subsystem reports persisted in `reports` + `report_artifacts` |
| `reports` *(plural)* | `/api/v1/reports` | Synchronous analytics exports (`/energy`, `/dg`, `/temperature-humidity`) in JSON/CSV/XLSX powered by [src/services/report.service.ts](../src/services/report.service.ts) + [ReportCalculatorFactory](../src/factories/report-calculator.factory.ts) (`EnergyMeterCalculator`, `DgCalculator`, `TemperatureHumidityCalculator`, `TankCalculator`, `PumpCalculator`, `DefaultCalculator`) |
| `debug` | *(empty directory, unmounted)* | Reserved placeholder; not mounted in `src/app.ts` |

> **Important distinction (`report` vs. `reports`):**
> - `/api/v1/sites/:siteId/reports` (`src/modules/report/`) creates queued PDF jobs rendered with `pdfkit` and stored in PostgreSQL `report_artifacts`.
> - `/api/v1/reports/*` (`src/modules/reports/` -> `src/services/report.service.ts`) computes device-level analytics on demand using category calculators in `src/calculators/` (cached 15 min in Redis under `bms:report:v4:...`) and formats JSON, CSV, or XLSX.

---

## 6. Core Runtime Workflows

### 6.1 Telemetry Ingestion, Clock Normalization & Atomic Snapshot Rollups

BMS never writes to MongoDB (`isa_db.deviceEvents`). Instead, **TelemetrySnapshot** serves as the single normalized PostgreSQL time-series projection across all 4 intervals (`MIN_15`, `HOURLY`, `DAILY`, `MONTHLY`).

```mermaid
flowchart TD
  Trigger["Trigger:<br/>1) Cron (MIN_15, HOURLY, DAILY, MONTHLY)<br/>2) Cron checkAndAutoResync (5,20,35,50)<br/>3) Boot DAILY catch-up<br/>4) HTTP /telemetry/resync or /resync-event-stats"] --> Claim["Acquire Redis distributed lock (cron)<br/>& Claim (deviceId, interval, windowStart) token in PG (TelemetryRollupClaim)"]

  Claim --> Fetch["Chunked MongoDB Read (50 devices/batch, concurrency=4)<br/>Match module_id ($in), Project active fieldKeys only"]
  Fetch --> Normalize["Normalize Clocks (telemetry-clock.ts):<br/>Unix sec/ms, BSON Date, ISO/local string -> UTC ms<br/>Window math in IST calendar boundaries"]
  Normalize --> Compute["Compute Bucket Stats & Counter Deltas:<br/>min/max/avg/first/last/sum/delta + GlitchFilter + AlarmCounts<br/>(Preceding bucket baseline for cumulative meters)"]
  Compute --> Publish["Single PG Transaction (TelemetrySnapshotRepository.publishBucket):<br/>Verify claim token matches -> Delete obsolete inactive fields -> Upsert bucket -> Advance checkpoint"]

  Publish -->|Claim token superseded by newer writer| Abort["Fenced abort (preserves newer data)"]
  Publish -->|Token valid| Done["Committed atomically (existing bucket preserved if fetch fails)"]
```

#### Scheduled Jobs ([src/scheduler/index.ts](../src/scheduler/index.ts))
- **`rollup:15min`:** `2,17,32,47 * * * *` (2-minute ingestion buffer after each quarter hour).
- **`rollup:hourly`:** `5 * * * *` (runs 5 minutes past each hour).
- **`rollup:daily`:** `40 18 * * *` UTC (`00:10 IST` daily) + **`rollup:daily-startup`** once at worker boot.
- **`rollup:monthly`:** `45 18 1 * *` UTC (`00:15 IST` on the 1st of each month).
- **`rollup:auto-resync`:** `5,20,35,50 * * * *` — queries MongoDB primary using durable watermark `TelemetryReplayCheckpoint` for memory-card (`eventSync=1`) and late-arriving (`eventSync=0`) events within `AUTO_RESYNC_WINDOW_DAYS` (default `15`), rebuilding affected `MIN_15`, `HOURLY`, `DAILY` buckets (plus successor buckets for cumulative counters).

#### Live & Recent Device Reads ([device.service.ts](../src/modules/device/device.service.ts))
- **`getLatestDeviceEvents` / `getBatchLatestEventsDirect`:** Deduplicates requested IDs, caps batch fan-out concurrency (`4`), uses per-device `inFlightLatest` singleflight deduplication, reads `bms:latest:v3:...` cache (30s TTL), and on miss queries MongoDB in 20-module chunks ordered by descending `(eventTimeMs, arrivalTimeMs, _id)`.
- **`getRecentEvents`:** Paginated (`page`/`pageSize`, max `100`), fetches module events without site `location_id` restrictions, and bounds cold `countDocuments` scans (`limit: 10000`, `maxTimeMS: 1500`) falling back to `skip + data.length`.

---

### 6.2 Real-Time Event Pipeline (`RabbitMQ -> Redis -> Socket.IO`)

```mermaid
sequenceDiagram
  participant Up as Upstream Event Engine
  participant RMQ as RabbitMQ (amq.topic / event.logging)
  participant W as Worker (rabbitmq.consumer.ts)
  participant PG as PostgreSQL (DeviceRepository)
  participant Red as Redis Pub/Sub (bms:live_device_events:db)
  participant Web as Web SocketGateway (socket.gateway.ts)
  participant UI as Browser Client

  UI->>Web: Connect with Bearer JWT (handshake auth)
  Web->>Red: Verify JWT & fail-closed revocation check
  UI->>Web: subscribe(site / area / device)
  Web->>PG: AccessScopeResolver check & subscribe room (e.g. site:12)

  Up->>RMQ: Publish device event payload
  RMQ->>W: Deliver (prefetch=20, manual ack)
  W->>PG: Lookup active site(s) for moduleId/module_id
  alt Ambiguous (0 or >1 sites) or malformed payload
    W->>RMQ: ack (discard)
  else Single active site resolved
    W->>Red: PUBLISH live_device_events
    alt Subscribers == 0
      W->>RMQ: Delay & nack(requeue=true)
    else Delivered to web gateways
      W->>RMQ: ack
      Red->>Web: onMessage(siteId, event)
      Web->>UI: io.local.to("site:" + siteId).emit("device:event", event)
    end
  end

  Note over Web,UI: SocketGateway re-validates session token & grants every 30s,<br/>disconnecting clients on token expiry, revocation, or scope removal.
```

---

### 6.3 Durable Async PDF Reports & Command Reconciliation

- **Reports (`src/modules/report`):** `POST /api/v1/sites/:siteId/reports` inserts a `Report` (`PENDING`) and returns immediately. The worker loop in `src/scheduler/index.ts` polls every 5s (and on startup) using PostgreSQL `FOR UPDATE SKIP LOCKED` claims (`jobToken`, `jobLeaseUntil`, bounded `jobAttempts`). Once rendered by [pdf.generator.ts](../src/modules/report/pdf.generator.ts), PDF bytes are persisted in `report_artifacts` (`ReportArtifact`) via fenced completion so downloads work across any web replica. Snapshot queries select only narrow columns and filter to `graphable` field keys (`PERF-02`).
- **Commands (`src/modules/command`):** `sendCommand` validates field commandability against `DeviceProfile.fieldMappings`, persists `DeviceCommand` (`SENT`) and optional `Idempotency-Key`, and calls `sendDeviceCommand` upstream with `X-Correlation-Id` and `Idempotency-Key` headers. Network timeouts, resets, 5xx responses, or stale `SENT` records on worker recovery are marked **`UNKNOWN`** rather than **`FAILED`**, while 4xx/connection-refused errors mark `FAILED`.

---

### 6.4 Redis Key Namespaces & Failure Semantics ([src/config/redis.ts](../src/config/redis.ts))

All Redis keys **must** be built via `redisKey(...parts)`, enforcing the `bms:` prefix.

| Purpose | Namespace Pattern | Failure Mode |
|---|---|---|
| Token revocation | `bms:revoked:<sha256>` (and legacy raw lookup) | **Fail-closed** (503 on timeout > 1500ms / Redis error) |
| Login IP / account lockout | Rate limiter & lockout keys under `bms:` | Protects auth endpoints ([identity/infrastructure/](../src/modules/identity/infrastructure/)) |
| Permissions & scope cache | User role permissions & `bms:user:sites:<userId>` (60s TTL) | Falls back to PostgreSQL on Redis read/write error |
| Latest / Recent / Report caches | `bms:latest:...` (30s), `bms:recent:...` (60s), `bms:report:v4:...` (15m) | Bounded 500ms helpers (`safeRedisGet`/`safeRedisSet`); fall back to DB/Mongo |
| Distributed scheduler locks | `bms:lock:rollup:*` ([distributedLock.ts](../src/common/utils/distributedLock.ts)) | Marks run `skipped` (`lock_held` or `lock_unavailable`) on `/ready` |
| Live event relay | `bms:live_device_events:<REDIS_DB>` | Redis Pub/Sub bridging worker AMQP consumer to web Socket.IO rooms |

---

## 7. Deployment, Health & Graceful Shutdown

### 7.1 Container & CI/CD Pipeline
- **Container Image ([Dockerfile](../Dockerfile)):** Multi-stage Node 22 Alpine build. Stage 1 runs `npm ci`, `prisma generate`, `tsc`, and copies generated Prisma `.js` runtime into `dist/generated/prisma`. Stage 2 installs production dependencies only, runs as non-root `USER node`, defines a Docker `HEALTHCHECK` on `/health`, and starts `node dist/index.js` directly without running migrations inside every container boot.
- **Local Docker Compose ([docker-compose.yml](../docker-compose.yml)):**
  1. `postgres` (`postgres:16`, bound to `127.0.0.1:5432`, `pg_isready` healthcheck) & `redis` (`redis:7-alpine`, bound to `127.0.0.1:6379`, `redis-cli ping` healthcheck).
  2. `migrate` (`bms-migrate`, `restart: "no"`): waits for `postgres` healthy, runs `npx prisma migrate deploy`, then exits cleanly.
  3. `backend` (`bms-backend`): waits for `postgres`, `redis`, and `migrate` (`service_completed_successfully`), monitored via `GET /ready`.
- **Production CI/CD ([.github/workflows/deploy.yml](../.github/workflows/deploy.yml)):**
  1. **`verify` job:** `prisma validate`, `prisma generate`, `tsc --noEmit --incremental false`, `npm run test:layering`, `check-route-scope-guards.ts`, and all isolated test suites.
  2. **`build-and-push` job:** Builds Docker image and pushes immutable `@sha256:...` digest to Amazon ECR.
  3. **`deploy` job:** Pulls the immutable digest over SSH on EC2, runs one explicit `npx prisma migrate deploy` container (unless `skip_migrate` is passed during compatible rollback), replaces the running container, polls `http://127.0.0.1:<port>/ready`, and automatically rolls back to `${CONTAINER_NAME}-prev` if readiness fails. Manual `workflow_dispatch` supports explicit `rollback_image_digest`.

### 7.2 Health Probes & Shutdown ([health.ts](../src/common/utils/health.ts), [shutdown.ts](../src/common/utils/shutdown.ts))
- **`GET /health` & `GET /api/v1/health` (Liveness):** Fast process `200 { status: 'ok', timestamp }` check (never stalls on DB hangs).
- **`GET /ready` & `GET /api/v1/ready` (Readiness):** Returns `200` (`503` if shutting down or any core dependency fails) with timed probes (`postgres`, `redis`, `mongo`) plus live workload telemetry (`consumer` state, `scheduler` per-job `lastStatus`/`skippedCount`/`partialCount`/`failedCount`, active report count).
- **Graceful Shutdown (`SIGTERM` / `SIGINT`):** Sets shutdown flag (turning `/ready` to `503`), closes Socket.IO & HTTP server (`10s` web drain budget), stops scheduler & drains RabbitMQ consumer, active PDF jobs, and running rollups (`15s` worker drain budget), and disconnects PostgreSQL, MongoDB, and Redis (`5s` disconnect budget) within a `30s` total ceiling.

---

## 8. Developer Onboarding & Verification Guide

### 8.1 Environment Variables ([src/config/env.ts](../src/config/env.ts))

Create a local `.env` from `.env.example` (never commit real secrets). When `NODE_ENV=test` or running test scripts, `src/config/env.ts` automatically loads `.env.test`.

| Group | Variables | Notes |
|---|---|---|
| **Server** | `PORT` (`3001`), `NODE_ENV`, `PROCESS_ROLE` (`all` \| `web` \| `worker`) | Controls HTTP port and process mode |
| **PostgreSQL** | `DATABASE_URL` | Required by Prisma & `pg` pool |
| **MongoDB** | `MONGODB_URI`, `MONGODB_EVENTS_COLLECTION` (`deviceEvents`) | Upstream **read-only** connection |
| **Redis** | `REDIS_HOST`, `REDIS_PORT`, `REDIS_DB`, `REDIS_USERNAME`, `REDIS_PASSWORD`, `REDIS_TLS` (`true`/`false`), `REDIS_TLS_SERVER_NAME` | TLS & ACL supported |
| **RabbitMQ** | `RABBITMQ_URL`, `RABBITMQ_DEVICE_QUEUE` (`rule-engine.events.bms`), `RABBITMQ_CONSUMER_ENABLED` | Defaults off in `production` unless explicitly `true` |
| **Auth / JWT** | `JWT_SECRET` (min 10 / recommended 32+ chars), `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ACCESS_EXPIRY` (`900`), `JWT_REFRESH_EXPIRY` (`604800`), `COOKIE_DOMAIN` | Access/refresh signing & cookie config |
| **Sochiot Gateway** | `ISA_API_GATEWAY_URL`, `HARDWARE_API_KEY`, `SOCHIOT_EMAIL` / `USER_NAME`, `SOCHIOT_PASSWORD` / `PASSWORD`, `CONFIG_ENGINE_COMMAND_PATH`, `CONFIG_ENGINE_DEVICE_PATH` | Required at boot for gateway auth & device/rule/command calls |
| **SMTP & URLs** | `FRONTEND_URL`, `COMPANY_NAME`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_FROM_NAME`, `SMTP_REPLY_TO`, `SMTP_TLS` | Optional email delivery (disables gracefully if absent) |
| **Telemetry / Reports** | `REPORT_OUTPUT_DIR`, `AUTO_RESYNC_WINDOW_DAYS` (`15`), `MAX_BACKFILL_DAYS` (`365`), `BACKFILL_BATCH_DAYS` (`1`) | Bounds replay windows & report settings |

### 8.2 Essential Local Commands

```powershell
# 1. Install dependencies & generate Prisma Client
npm ci
npx prisma generate

# 2. Start PostgreSQL, Redis, run migrations & start app in Docker
docker compose up --build -d

# 3. Local dev hot-reload (requires reachable PG, Redis, MongoDB)
npm run dev

# 4. Type-check & production build (copies generated Prisma client into dist/)
npx tsc --noEmit --incremental false
npm run build

# 5. Prisma schema check & migrations
npx prisma validate
npx prisma migrate deploy

# 6. Regenerate live Role x Route matrix after adding/changing routes or guards
npx tsx src/modules/rbac/matrix-generator.ts

# 7. Seed or bootstrap RBAC (explicit credentials via env / CLI flags)
npm run rbac:deploy
```

### 8.3 Testing & Static Guards

Run the full test chain from a host shell with reachable local PostgreSQL & Redis:

```powershell
npm test
```

What `npm test` runs in order:
1. **Static Architectural Checks:**
   - [scripts/ci/check-prisma-layering.ts](../scripts/ci/check-prisma-layering.ts) (`--test` + repo scan) — verifies no new direct Prisma imports outside `*.repository.ts`.
   - [scripts/ci/check-route-scope-guards.ts](../scripts/ci/check-route-scope-guards.ts) (`--test` + repo scan) — verifies all scoped routes have valid spatial scope guards (248 route endpoints).
2. **Isolated / Stubbed Fast Suites** (no live DB required):
   - `auth-security.test.ts`, `requireSiteAccess.test.ts`, `area-scope.test.ts`, `telemetry-source.test.ts`, `snapshot-publication.test.ts`, `rabbitmq-consumer.test.ts`, `report-command-recovery.test.ts`, `health-shutdown-resilience.test.ts`, `architecture-parity.test.ts`, `deploy-config.test.ts`, `performance-bounds.test.ts`, `role-route-matrix.test.ts`.
3. **Database-Backed Integration Suites** (require live PostgreSQL `.env.test` instance):
   - `scope-guards.test.ts`, `role-crud.test.ts`, `user-assignment.test.ts`, `rbac-security.test.ts`, `invitation-and-location.test.ts`, `company-location-tree.test.ts`, `part-a1-rbac-guard.test.ts`, `access-scope-resolver.test.ts`, `step3-grant-fixtures.test.ts`, `group-d-and-entity-leak.test.ts`, `socket-scope.test.ts`, `super-admin-protection.test.ts`, `auth-me-profile.test.ts`, `concurrency-guard.test.ts`, `http-compression.test.ts`, `device-template.test.ts`.

### 8.4 Rules for Making Safe Changes
1. **Never import `prisma` into controllers or services** — add query methods to the module's `*.repository.ts` and re-run `npm run test:layering`.
2. **Always keep route guards + [openapi.yaml](./openapi.yaml) + [ROLE_ROUTE_MATRIX.md](./ROLE_ROUTE_MATRIX.md) in sync** — run `check-route-scope-guards.ts`, `architecture-parity.test.ts`, and `role-route-matrix.test.ts` after route/middleware changes.
3. **Never write to MongoDB `deviceEvents`** — all BMS writes belong in PostgreSQL; historical/snapshot writes go solely through `TelemetrySnapshotRepository` using claim tokens.
4. **Always namespace Redis keys with `redisKey(...)` (`bms:...`)** — avoid blocking requests when ordinary caches fail, while keeping token revocation fail-closed.
5. **Preserve schema backward-compatibility during migrations** — `deploy.yml` runs `prisma migrate deploy` before swapping containers and supports image rollback to the previous `@sha256:` digest.
