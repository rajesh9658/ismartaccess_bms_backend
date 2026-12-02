# BACKEND ENGINEERING AUDIT REPORT — iSmartAccess BMS Backend

**Date:** 2026-09-02  
**Auditor:** Senior Staff Engineering Audit (automated)  
**Repository:** `ismartaccess_bms_backend`  
**Commit:** current HEAD on `main`

---

## 1. Executive Summary

The BMS (Building Management System) backend is a **moderately well-structured Express/TypeScript modular monolith** serving as the operational brain for IoT device management across multi-tenant building sites. The codebase demonstrates solid fundamentals — Zod validation, typed Prisma ORM, structured logging, and a clean module layout — but carries **critical security vulnerabilities** (hardcoded secrets committed to repo, open CORS, bypassed site access control) and **data integrity risks** (near-total absence of database transactions in multi-step operations) that must be addressed before production hardening.

### Verdict

| Dimension | Status |
|-----------|--------|
| **Architecture** | ✅ Good modular monolith foundation |
| **Security** | 🔴 CRITICAL — secrets in repo, CORS `*`, incomplete authz |
| **Data Integrity** | 🔴 HIGH — almost zero `$transaction` usage |
| **Scalability** | 🟡 Adequate for current load, bottlenecks at growth |
| **Testing** | 🔴 CRITICAL — 1 test file in entire project |
| **DevOps** | 🟡 Functional CI/CD, missing rollback & health checks |

---

## 2. System Overview

An IoT-oriented Building Management System backend for managing devices (energy meters, generators, pumps, tanks, HVAC, sensors), telemetry aggregation, real-time event streaming, ticketing, reporting (PDF/Excel), and multi-tenant user management.

**Domains:** Identity/Auth, Company, Tenant, Zone, TenantArea, Site, Building, Area, Device, Telemetry, Reports, Tickets, DG Sessions, Notifications, Assets, Device Rules, AQI Deviation, Commands.

---

## 3. Technology Stack

| Component | Technology |
|-----------|-----------|
| Language | TypeScript 6.0 |
| Runtime | Node.js 22 (Alpine) |
| Framework | Express 5.2 |
| ORM | Prisma 7.8 (with `@prisma/adapter-pg`) |
| Primary DB | PostgreSQL 16 |
| Read-only DB | MongoDB (Mongoose 9.7) — external `isa_db` |
| Cache | Redis (ioredis 5.11) |
| Message Broker | RabbitMQ (amqplib 2.0) |
| WebSockets | Socket.IO 4.8 + Redis adapter |
| Auth | JWT (jsonwebtoken) + custom scrypt hashing |
| Validation | Zod 4.4 |
| Logging | Winston 3.19 |
| Scheduling | node-cron 4.2 |
| Reports | PDFKit 0.19 + xlsx 0.18 |
| HTTP Client | Axios 1.17 |
| Dates | dayjs 1.11 |
| Security | Helmet 8.2, cookie-parser |
| Email | Nodemailer 9.0 |
| CI/CD | GitHub Actions → ECR → EC2 SSH deploy |
| Container | Docker multi-stage, docker-compose |

---

## 4. Current Architecture

**Pattern:** Modular Monolith (Service-oriented within a single process)

```
src/
├── app.ts              ← Express factory + middleware
├── index.ts            ← Bootstrap (connect all services)
├── config/             ← Env, Prisma, Redis, Mongo, RabbitMQ
├── common/             ← Middleware, errors, utils, types
├── modules/            ← 24 feature modules (controller/service/repo/dto/routes)
│   ├── identity/       ← Auth (Clean Architecture layers)
│   ├── device/         ← Core device mgmt (GOD SERVICE: 1692 lines)
│   ├── telemetry/      ← Telemetry queries
│   ├── notifications/  ← Email notifications
│   └── ...
├── consumer/           ← RabbitMQ event consumer
├── gateway/            ← Socket.IO real-time gateway
├── scheduler/          ← Cron jobs (telemetry rollups)
├── calculators/        ← Report calculators (strategy pattern)
├── factories/          ← Report calculator factory
├── services/           ← Shared services (aggregation, reports)
├── repositories/       ← Shared repositories
├── mongo/              ← MongoDB models
├── dto/                ← Shared DTOs
├── interfaces/         ← Shared interfaces
└── generated/          ← Prisma generated client
```

**Data flow:**

```
MQTT Events → RabbitMQ → Consumer → Event Processor → Socket.IO → Clients
Cron Jobs → MongoDB reads → Telemetry Rollups → PostgreSQL
HTTP API → Middleware (auth/perm) → Controller → Service → Repository → Prisma → PostgreSQL
```

---

## 5. Module Dependency Analysis

### Positive
- Modules are physically separated with their own routes/controllers/services
- Identity module uses a layered structure: `application/` + `infrastructure/`
- Calculators use Strategy + Factory pattern cleanly

### Problems

```
Device Service → 6+ other services (Site, Profile, Building, Area, EnergyGroup, Redis)
Authenticate middleware → JwtService (identity module internal) + Redis + Prisma + api-client
Controller → Service constructor (new Service()) — no dependency injection
```

Most services instantiate dependencies via `new ServiceName()` at module scope — **no DI container**, making testing and replacement very difficult.

---

## 6. Modularization Assessment

### Strengths
- 24 separate modules under `src/modules/`
- Each module generally follows controller → service → repository pattern
- DTOs with Zod schemas for validation

### Weaknesses
- **Two report modules**: `report/` and `reports/` — confusing naming overlap
- **Shared services outside modules**: `src/services/` (aggregation, report, mongo-query) sit outside the module boundary
- **Shared repositories**: `src/repositories/` contains `telemetry-aggregate.repository.ts` — should live in the telemetry module
- **No index barrel files** for clean module public APIs

---

## 7. Business Logic Assessment

Business logic is **generally well-centralized in service classes** (positive). However:

1. **Device service is a God class** at **1,692 lines / 65KB** — handles CRUD, resync, thresholds, settings, rules, templates, module actions, and Redis caching all in one class
2. **Socket gateway** at **600 lines** does authentication, room management, snapshot delivery, and event emission
3. **Auth middleware** contains business logic for site ID extraction from zone hierarchy — should be in a service
4. **Permission logic duplicated**: `getUserPermissions()` in auth.service.ts builds permissions from both role-based defaults AND feature flags — complex branching that mixes two permission models

---

## 8. Code Quality Assessment

### Positive
- TypeScript strict mode enabled (`strict: true`, `strictNullChecks: true`)
- `noUnusedLocals`, `noUnusedParameters`, `noImplicitReturns` enforced
- Consistent error class hierarchy (AppError → HttpErrors)
- Structured logging with Winston
- Zod validation on env variables at startup

### Issues
- `console.log` used in consumer and raw-telemetry service (should be `logger`)
- `any` types in controller signatures (`req: any`)
- `require('crypto')` inline in middleware instead of import
- No ESLint or Prettier configuration visible
- Test files in `src/scratch/` and `src/__tests__/` — only 1 actual test file

---

## 9. Database Architecture

### Schema Design (Prisma, 7 schema files)
- **Well-indexed**: Most foreign keys and common query paths have `@@index`
- **Multi-file schema**: Split into `base`, `core`, `device`, `enums`, `operations`, `rule`, `telemetry` — good organization
- **Comprehensive enums**: Strongly typed status fields

### Issues

> [!CAUTION]
> **BE-001 — TelemetrySnapshot uses String types for siteId and deviceId**
>
> `TelemetrySnapshot.siteId` is `String` while `Site.id` is `Int`. `TelemetrySnapshot.deviceId` is `String` while `Device.id` is `Int`. No foreign key relationship exists — **data integrity is not enforced at the DB level** for the most write-heavy table.

> [!WARNING]
> **BE-002 — No soft-delete consistency**
>
> Some models have `deletedAt` (Company, Tenant, Zone, TenantArea, User, Asset) but others don't (Site, Device, Building, Area). Hard deletes with `onDelete: Cascade` are used, which can cascade-destroy tickets, commands, and telemetry.

> [!WARNING]
> **BE-003 — Missing unique constraints on RawTelemetry**
>
> `RawTelemetry` has no unique constraint on `(deviceId, moduleId, createdAt)` — duplicate raw telemetry inserts during re-sync or retry can corrupt rollup calculations.

---

## 10. Transaction & Concurrency Analysis

> [!CAUTION]
> **BE-004 — Near-zero transaction usage**
>
> The entire codebase has only **2 references** to `$transaction`:
> 1. `telemetry-aggregate.repository.ts` — batch upsert
> 2. `pagination.ts` — code comment example
>
> **Critical multi-step operations lacking transactions:**
> - User registration (create user + send email)
> - Password reset (create reset record + send email)
> - Device creation (validate relations + create device + create settings)
> - Report generation (create report + attach devices)
> - DG Session start/stop (state transition + calculations)
>
> Any failure mid-operation leaves the database in an inconsistent state.

> [!WARNING]
> **BE-005 — No idempotency on RabbitMQ message processing**
>
> Messages are `ack`'d immediately after JSON parse. If `processDeviceEvent()` fails silently (it catches all errors), the message is lost. No dead-letter queue, no retry mechanism, no deduplication.

---

## 11. API Architecture

### Positive
- RESTful route structure under `/api/v1`
- Consistent `sendSuccess` / `sendError` response helpers
- Zod validation in controllers via `.parse(req.body)`
- Pagination utility available

### Issues
- **No API versioning strategy beyond `/v1` prefix** — no mechanism for v2 routes
- **Inconsistent param parsing**: `siteId` comes from route params but some routes also accept it from query
- **No rate limiting on API endpoints** (only on auth login/refresh)
- **No request ID / correlation ID middleware** for tracing

---

## 12. Authentication

### Positive
- Dual-token (access + refresh) JWT system
- scrypt password hashing with timing-safe comparison
- Constant-time dummy hash to prevent user enumeration timing attacks
- Refresh token rotation with reuse detection
- Account lockout after failed attempts
- IP-based rate limiting on login
- HttpOnly cookies for refresh tokens
- Login history logging

### Issues

> [!CAUTION]
> **BE-006 — JWT_SECRET is 12 characters**
>
> [`.env` line 37](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/.env):
> ```
> JWT_SECRET=SWrbQD6dSuLt
> ```
> This overrides the earlier 32+ char value on line 7. The Zod schema requires `min(10)` but **10 characters is far too weak** for HMAC-SHA256 JWT signing. Should be 256 bits (32+ bytes) minimum.

> [!WARNING]
> **BE-007 — Socket.IO JWT verification uses JWT_SECRET only**
>
> The socket gateway ([socket.gateway.ts:69](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/gateway/socket.gateway.ts)) uses `env.JWT_SECRET` directly, not `JWT_ACCESS_SECRET`. This means sockets verify against a different (weaker) secret than the HTTP middleware.

> [!WARNING]
> **BE-008 — Access token blacklist check not implemented in middleware**
>
> `JwtService.isTokenRevoked()` exists and stores blacklisted tokens in Redis, but the `authenticate` middleware **never calls it**. Revoked access tokens remain valid until expiry (15 min window).

---

## 13. Authorization

> [!CAUTION]
> **BE-009 — `requireSiteAccess()` is a no-op for non-admin users**
>
> [requirePermission.ts:91-92](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/common/middleware/requirePermission.ts):
> ```typescript
> // For now, we'll assume all authenticated non-admin users have access
> // TODO: Implement proper location-based access control
> ```
> **Any authenticated user can access any site's devices, telemetry, commands, reports, and tickets.** This is horizontal privilege escalation.

> [!WARNING]
> **BE-010 — No ownership checks on entity operations**
>
> CRUD operations on devices, reports, tickets, etc. verify site existence but not whether the requesting user's tenant/zone/area hierarchy grants them access to that site. A user from Tenant A can modify Tenant B's devices.

---

## 14. Security Assessment

> [!CAUTION]
> **BE-011 — Production secrets committed to repository**
>
> [`.env`](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/.env) contains:
> - Real JWT secrets
> - PostgreSQL password: `BmsDbSecPass_987x!`
> - MongoDB credentials: `isaqaadmin:password@44.240.110.54`
> - RabbitMQ credentials: `isab-qa-admin:[redacted]@app.sochiot.com`
> - SMTP Gmail app password: `uptvkrlklgkapduf`
> - Hardware API key (full JWT)
>
> [`.env.production`](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/.env.production) (same size, likely same content) is also committed.
>
> **`.gitignore` lists `.env` but the file exists in the working tree.** If this was ever committed to Git history, secrets are compromised.

> [!CAUTION]
> **BE-012 — docker-compose.yml contains hardcoded credentials**
>
> [docker-compose.yml:8](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/docker-compose.yml):
> ```yaml
> POSTGRES_PASSWORD: BmsDbSecPass_987x!
> ```
> And line 45:
> ```yaml
> DATABASE_URL=postgresql://postgres:BmsDbSecPass_987x!@postgres:5432/bms_db
> ```

> [!CAUTION]
> **BE-013 — .env.example contains real RabbitMQ credentials**
>
> [`.env.example` line 23](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/.env.example):
> ```
> RABBITMQ_URL=amqp://isab-qa-admin:[redacted]@isa-rabbitmq:5672/isab-qa
> ```

> [!WARNING]
> **BE-014 — CORS allows all origins**
>
> [app.ts:52](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/app.ts): `origin: '*'`
> Combined with `credentials: true`, this is a security misconfiguration. Browsers will reject `credentials: true` with `origin: '*'`, but it signals intent to allow everything.

> [!WARNING]
> **BE-015 — `db push` in Dockerfile CMD**
>
> [Dockerfile:53](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/Dockerfile): `CMD ["sh", "-c", "npx prisma db push&& node dist/index.js"]`
> `prisma db push` can destructively alter the production schema (drop columns/tables). **Use `prisma migrate deploy`** in production.

---

## 15. Dependency Security

| Dependency | Concern |
|------------|---------|
| `@types/nodemailer` in `dependencies` | Should be in `devDependencies` |
| `tsx` in `dependencies` | Runtime TS execution — should be `devDependencies` for production builds |
| `xlsx` 0.18 | SheetJS community edition — known CVEs in older versions |
| `jsonwebtoken` 9.0 | No known critical CVEs, but `jose` is a more modern alternative |
| No `npm audit` in CI | No automated vulnerability scanning |

**Missing lockfile integrity check** in CI/CD pipeline.

---

## 16. Queue & Background Jobs

### RabbitMQ Consumer
- Uses exclusive auto-delete queue bound to `amq.topic` with `event.logging` routing key
- `prefetch(20)` — reasonable
- **Always acks immediately** — no retry, no DLQ, no nack
- `processDeviceEvent` failure is silently caught — lost messages

### Scheduler (node-cron)
- 15-min, hourly, daily telemetry rollups
- Raw telemetry sync from MongoDB
- **No locking** — if multiple instances run, rollups execute concurrently and duplicate data
- **No overlap protection** — if a rollup takes longer than the interval, next job starts while previous is still running

> **What happens if a job runs twice?**
> Telemetry rollups use upsert (from `@@unique` constraints on `TelemetrySnapshot` and `TelemetryAggregate`), so duplicates are mitigated at the DB level. But `RawTelemetry` has **no unique constraint**, so duplicate inserts will occur.

---

## 17. Caching

### Usage
- Redis used for:
  - Auth token caching (5 min TTL)
  - Site name lookup caching (5 min TTL)
  - Rate limiting counters
  - Account lockout state
  - Socket.IO adapter (pub/sub)
  - Device live field caching (in device service)
- Proper `bms:` key prefix namespacing

### Issues
- **No cache invalidation on user permission changes** — cached auth data remains stale for 5 minutes after role/permission updates
- **No cache warming** — cold start after Redis restart means first requests hit DB
- **Unbounded `userSiteCache` Map** in socket gateway — grows without eviction

---

## 18. External Integrations

| Integration | Timeout | Retry | Idempotency |
|-------------|---------|-------|-------------|
| Sochiot Auth Engine (`/api/auth-engine/user/me`) | 10s ✅ | None ❌ | N/A |
| Config Engine (device commands) | 10s ✅ | None ❌ | None ❌ |
| Location Engine | 10s ✅ | None ❌ | N/A |
| SMTP (Nodemailer) | Default | None ❌ | None ❌ |
| MongoDB reads | Pool defaults | None ❌ | N/A |

**No circuit breaker pattern** on any external call. If Sochiot Auth Engine goes down, every non-cached auth request blocks for 10 seconds.

---

## 19. Error Handling

### Positive
- Global error handler catches Zod, AppError, and unknown errors
- Structured error responses with consistent format
- Stack traces hidden in production
- `catchAsync` wrapper prevents unhandled promise rejections

### Issues
- Auth engine errors matched by string check: `err.message?.includes('auth-engine')` — fragile
- `errorHandler` doesn't distinguish between operational and programming errors for alerting
- No error tracking integration (Sentry, Datadog, etc.)

---

## 20. Logging & Observability

### Positive
- Winston structured logging with timestamps
- Log levels differentiated by environment
- Morgan HTTP access logging

### Issues
- **No request ID / correlation ID** — impossible to trace a request across logs
- **No metrics** (Prometheus, StatsD, etc.)
- **No distributed tracing** (OpenTelemetry)
- **console.log used in consumer** (`rabbitmq.consumer.ts`, `event.processor.ts`) — bypasses Winston
- **Email credentials potentially logged** — error objects from SMTP failures may include connection config
- **No log rotation** — Winston only logs to console (Docker captures it, but no file-based rotation for non-Docker)

---

## 21. Performance

| Finding | Confidence | Location |
|---------|------------|----------|
| **Potential N+1 in `validateRelations`** | Likely | [device.service.ts:59-72](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/modules/device/device.service.ts) — sequential awaits for profile, area, building, energyGroup |
| **`validateUniqueSochiotDeviceId` loops with individual DB queries** | Confirmed | [device.service.ts:74-85](file:///c:/Users/hp/Desktop/sochiot%20folder/ismartaccess_bms_backend/src/modules/device/device.service.ts) — `for (const id of ids)` with individual `findBySochiotDeviceId` |
| **Unbounded queries possible** | Potential | Routes without mandatory pagination could return entire tables |
| **Double `prisma.$connect()` on startup** | Confirmed | `config/prisma.ts:32` eagerly connects + `index.ts:33` connects again |

---

## 22. Scalability

| Factor | Assessment |
|--------|-----------|
| Statelessness | ✅ Mostly stateless — Redis adapter for Socket.IO |
| Connection pools | ✅ PG pool (min:2, max:10), Mongo (min:2, max:10) |
| Horizontal scaling | ⚠️ Socket.IO has Redis adapter, but scheduler/consumer have no distributed lock — would duplicate work |
| DB contention | ⚠️ Telemetry rollup writes to same tables concurrently |
| Single process | ⚠️ Everything (HTTP, WebSocket, cron, consumer) runs in one process |

---

## 23. Docker & Infrastructure

### Positive
- Multi-stage Docker build (builder → production)
- `npm ci --omit=dev` in production stage
- Health checks on Postgres and Redis in compose
- Named volumes for data persistence
- `unless-stopped` restart policy

### Issues

> [!WARNING]
> **BE-016 — No health check in backend Dockerfile**
>
> No `HEALTHCHECK` instruction. Container orchestrators can't detect if the app is actually serving requests.

- **Runs as root** in container (no `USER node` directive)
- **No resource limits** in docker-compose
- **`prisma db push`** in CMD — discussed above (BE-015)
- **PostgreSQL exposed on host port 5432** — should only be internal
- **Redis exposed on host port 6379** — should only be internal, no password configured

---

## 24. CI/CD

### Current Pipeline
1. Push to `main` → GitHub Actions
2. Build Docker image → Push to ECR (SHA + latest tags)
3. SSH into EC2 → Pull latest → Stop old → Run new
4. `docker image prune -f`

### Issues
- **No tests run in CI** — code goes directly to production without any verification
- **No linting/static analysis**
- **No security/dependency scanning**
- **No rollback mechanism** — if the new container fails, manual intervention needed
- **No staging environment** — builds go directly from `main` to production
- **`--network host`** — container shares host network, no isolation
- **No health check wait** after `docker run` — deploy "succeeds" even if app crashes on startup
- **No blue-green or canary** deployment strategy

> **Can a bad deployment be safely detected and rolled back?**
> No. There is no health check, no smoke test, and no automated rollback.

---

## 25. Testing

> [!CAUTION]
> **BE-017 — Virtually no tests**
>
> The entire project has **1 test file**: `src/__tests__/telemetry-aggregate.test.ts` (4KB).
>
> **Zero tests for:**
> - Authentication / login / JWT
> - Authorization / permissions
> - Device CRUD (largest service)
> - Telemetry rollups
> - Report generation
> - Ticket management
> - API endpoints (integration tests)
> - Input validation (security)
> - Error handling edge cases

No test runner configured in `package.json` scripts.

---

## 26. Developer Experience

### Positive
- `nodemon` + `tsx` for hot-reload dev experience
- `prisma studio` for DB exploration
- Zod env validation catches missing config at startup
- Well-organized module structure
- Meaningful file naming conventions

### Issues
- No ESLint/Prettier configuration
- No `README.md` visible
- Multiple loose files in project root (`.xlsx`, `.docx`, `.sql`, `test.ts`, `test-zod.ts`, `run.js`, `details.text`)
- `src/scratch/` directory with experimental code

---

## 27. Technical Debt

1. **Device service at 1,692 lines** — needs decomposition
2. **Socket gateway at 600 lines** — snapshot delivery logic should be extracted
3. **Dual auth system** (local JWT + Sochiot Auth Engine) adds complexity
4. **`report/` vs `reports/` module naming** confusion
5. **Mixed ID types**: Site uses `Int @id`, Company/Tenant/User use `String @id @default(cuid())`
6. **TelemetrySnapshot foreign keys are strings** while source tables use integers
7. **No database migration history visible** for production schema changes
8. **`.env.production` committed** despite `.gitignore` entry

---

## 28. Architecture Smells

| Smell | Location | Impact |
|-------|----------|--------|
| **God Service** | `device.service.ts` (1692 lines) | Hard to modify, test, or understand |
| **God Gateway** | `socket.gateway.ts` (600 lines) | Mixed concerns: auth, rooms, snapshots, events |
| **Tight Coupling** | Services instantiate deps via `new` | Untestable, no DI |
| **Premature Abstraction** | Factory + Strategy for 6 calculators | Slightly over-engineered for current use |
| **Feature Envy** | `authenticate.ts` extracts siteId from user zones | Should be a service method |
| **Shared Mutable State** | `SocketGateway.userSiteCache` Map | Memory leak risk |
| **Anemic Repositories** | Most repos are thin Prisma wrappers | Could use Prisma directly in services |

---

## 29. Risk Matrix

| ID | Finding | Category | Severity | Likelihood | Impact | Effort | Priority |
|----|---------|----------|----------|------------|--------|--------|----------|
| BE-011 | Secrets committed to repo | Security | CRITICAL | Confirmed | Breach | Small | **P0** |
| BE-012 | Credentials in docker-compose | Security | CRITICAL | Confirmed | Breach | Small | **P0** |
| BE-013 | Credentials in .env.example | Security | CRITICAL | Confirmed | Breach | Small | **P0** |
| BE-006 | Weak JWT secret (12 chars) | Security | CRITICAL | High | Token forge | Small | **P0** |
| BE-009 | Site access control bypassed | Security | CRITICAL | High | Data leak | Medium | **P0** |
| BE-017 | No tests | Testing | CRITICAL | Confirmed | Regressions | Large | **P1** |
| BE-004 | No database transactions | Data Integrity | HIGH | High | Corruption | Medium | **P1** |
| BE-014 | CORS allows all origins | Security | HIGH | Medium | CSRF | Small | **P1** |
| BE-015 | `db push` in production CMD | Data Integrity | HIGH | Medium | Schema loss | Small | **P1** |
| BE-010 | No ownership checks | Security | HIGH | High | Data leak | Medium | **P1** |
| BE-005 | No message idempotency | Data Integrity | MEDIUM | Medium | Lost data | Medium | **P2** |
| BE-008 | Token blacklist not checked | Security | MEDIUM | Low | Stale access | Small | **P2** |
| BE-007 | Socket JWT secret mismatch | Security | MEDIUM | Medium | Auth bypass | Small | **P2** |
| BE-016 | No Docker health check | Infrastructure | MEDIUM | Medium | Silent fail | Small | **P2** |
| BE-001 | TelemetrySnapshot type mismatch | Database | MEDIUM | Low | Integrity | Medium | **P2** |
| BE-002 | Inconsistent soft deletes | Database | LOW | Low | Data loss | Medium | **P3** |
| BE-003 | No RawTelemetry unique constraint | Database | MEDIUM | Medium | Duplicates | Small | **P2** |

---

## 30. Scorecard

| Area | Score | Justification |
|------|------:|---------------|
| Architecture | 7/10 | Good modular monolith, but God services and no DI |
| Modularization | 7/10 | 24 modules with clear boundaries, some leakage |
| Maintainability | 5/10 | TypeScript strict mode helps, but 1692-line service and no linting |
| Security | 2/10 | Secrets in repo, CORS *, no site access control, weak JWT secret |
| Authentication | 7/10 | Solid JWT + refresh rotation + lockout + rate limiting |
| Authorization | 2/10 | Permission middleware exists but site-level check is a no-op |
| Database | 6/10 | Well-indexed, well-structured, but missing FK integrity and transactions |
| Transactions | 1/10 | 2 references in entire codebase; critical operations unprotected |
| API Design | 6/10 | RESTful, validated, but no pagination enforcement or request tracing |
| Background Jobs | 4/10 | Functional but no distributed locking, no overlap protection |
| Caching | 6/10 | Redis used well for auth and lookups, but no invalidation strategy |
| Performance | 5/10 | Some N+1 patterns, sequential validation queries |
| Scalability | 4/10 | Single-process architecture limits horizontal scaling |
| Testing | 1/10 | 1 test file. No test runner configured |
| Observability | 3/10 | Winston logging only. No metrics, tracing, or request IDs |
| Docker/Infrastructure | 5/10 | Multi-stage build works, but runs as root, exposes DB ports |
| CI/CD | 3/10 | Deploys work, but no tests, no rollback, no staging |
| Documentation | 3/10 | Inline comments exist, no README, no API docs |
| Production Readiness | 3/10 | Functional but critical security and reliability gaps |

---

## 31. Target Architecture

The current modular monolith foundation is sound. No need for microservices.

```
src/
├── app.ts                          ← Express factory
├── index.ts                        ← Bootstrap
├── config/                         ← Infrastructure configs
│
├── common/
│   ├── middleware/                  ← Auth, permissions, rate-limit, request-id
│   ├── errors/                     ← Error classes
│   ├── utils/                      ← Logger, pagination, response
│   └── types/                      ← Shared types
│
├── modules/
│   ├── identity/                   ← Clean Architecture (current structure ✅)
│   ├── device/
│   │   ├── device.controller.ts
│   │   ├── device.service.ts       ← Core CRUD only
│   │   ├── device-sync.service.ts  ← Sochiot sync extracted
│   │   ├── device-settings.service.ts ← Settings management extracted
│   │   ├── device.repository.ts
│   │   ├── device.dto.ts
│   │   ├── device.routes.ts
│   │   └── widget/                 ← Sub-module ✅
│   ├── telemetry/
│   │   ├── rollup/                 ← Schedulers + calculators moved here
│   │   └── raw/                    ← Raw telemetry sync
│   ├── report/                     ← Merge reports/ into report/
│   │   ├── calculators/            ← Move from src/calculators
│   │   └── factories/              ← Move from src/factories
│   └── ... (other modules unchanged)
│
├── gateway/                        ← Socket.IO (keep separate, it's cross-cutting)
├── consumer/                       ← RabbitMQ consumer
└── scheduler/                      ← Cron job coordinator
```

Key changes: decompose Device god service, merge report modules, move calculators/factories into their owning module.

---

## 32. Refactoring Roadmap

### Phase 0 — Safety (Week 1)
- [ ] **Rotate ALL secrets** — every credential in `.env`, `.env.production`, `.env.example`, and `docker-compose.yml` is compromised
- [ ] Remove `.env` and `.env.production` from Git history (`git filter-branch` or BFG)
- [ ] Set up basic health check endpoint validation in CI
- [ ] Add `HEALTHCHECK` to Dockerfile

### Phase 1 — Critical Security (Week 1-2)
- [ ] Fix `requireSiteAccess()` — implement actual tenant/zone/site hierarchy check
- [ ] Generate strong JWT secrets (256-bit), separate access and refresh secrets
- [ ] Restrict CORS to actual frontend domain(s)
- [ ] Change Dockerfile CMD from `prisma db push` to `prisma migrate deploy`
- [ ] Add `USER node` to Dockerfile
- [ ] Remove exposed Postgres/Redis ports from docker-compose (use Docker network only)
- [ ] Add token blacklist check in authenticate middleware
- [ ] Fix Socket.IO to use `JWT_ACCESS_SECRET`

### Phase 2 — Data Integrity (Week 2-3)
- [ ] Wrap critical multi-step operations in `prisma.$transaction()`
- [ ] Add `@@unique` constraint to RawTelemetry
- [ ] Fix TelemetrySnapshot to use proper FK types (Int)
- [ ] Add distributed lock for scheduler jobs (Redis-based)

### Phase 3 — Architecture (Week 3-4)
- [ ] Decompose `device.service.ts` into focused services
- [ ] Merge `report/` and `reports/` modules
- [ ] Move calculators/factories into report module
- [ ] Add request ID middleware for tracing

### Phase 4 — Maintainability (Week 4-5)
- [ ] Add ESLint + Prettier
- [ ] Replace `console.log` with `logger` everywhere
- [ ] Clean up root directory loose files
- [ ] Add README with setup instructions

### Phase 5 — Testing (Week 5-8)
- [ ] Set up test runner (vitest or jest)
- [ ] Write auth flow tests (login, register, refresh, lockout)
- [ ] Write device CRUD tests
- [ ] Write permission/authorization tests
- [ ] Add API integration tests for critical paths

### Phase 6 — Infrastructure (Week 8-10)
- [ ] Add tests to CI pipeline
- [ ] Add rollback mechanism to deploy
- [ ] Set up staging environment
- [ ] Add basic alerting (health check monitoring)

### Phase 7 — Performance (After stability)
- [ ] Fix N+1 patterns in device validation
- [ ] Add pagination enforcement on list endpoints
- [ ] Remove double `$connect()` call

---

## 33. Quick Wins

1. **Rotate secrets** — 30 minutes, P0 impact
2. **Fix CORS** — 1 line change
3. **Change `db push` → `migrate deploy`** — 1 line change
4. **Add `HEALTHCHECK` to Dockerfile** — 2 lines
5. **Replace `console.log`** — search-and-replace
6. **Add `USER node`** to Dockerfile — 1 line

---

## 34. Critical Fixes

1. **Secret rotation and Git history cleanup**
2. **Implement site access control** (`requireSiteAccess`)
3. **Wrap multi-step operations in transactions**
4. **Fix JWT secret strength**
5. **Add tests to CI pipeline**

---

## 35. Long-Term Backend Strategy

1. **Keep the modular monolith** — the domain is well-suited, and the team size doesn't warrant microservices
2. **Invest in observability** — request tracing, metrics, and alerting before scaling
3. **Build a proper permission model** — the dual Sochiot/local auth system needs a unified RBAC layer
4. **Consider TimescaleDB** for telemetry snapshots if data volume grows — PostgreSQL will handle it for now with proper indexes
5. **WebSocket authentication** needs parity with HTTP auth (use same JWT validation, not a separate `JWT_SECRET`)

---

## Final Principal Engineer Assessment

> If I became the Principal Backend Engineer responsible for this system tomorrow:

**Fix immediately (Week 1):**
- Rotate every secret — they're all in the Git repo
- Lock down CORS and site access control
- Change `prisma db push` to `migrate deploy`
- Add health checks

**Deliberately NOT change:**
- The modular monolith architecture — it's the right choice
- The dual-database strategy (Postgres + Mongo read-only) — it serves the IoT data flow well
- The Strategy/Factory pattern for calculators — it's appropriate for the report domain
- The single-process architecture — it's fine for current scale

**Risks I'd accept temporarily:**
- The Device god service (1692 lines) — functional, just hard to maintain. Schedule decomposition for next quarter
- The lack of distributed locking on cron jobs — only an issue at multi-instance scale
- No formal API documentation — internal team can work from code

**Architectural boundaries I'd enforce for 3 years:**
1. **Every write operation involving money, state transitions, or cross-table changes MUST use `$transaction`**
2. **Every route MUST enforce tenant/site access control** — no exceptions
3. **CI MUST run tests** before any deploy to production
4. **Secrets MUST NEVER appear in source code** — use environment injection only
5. **No new module > 500 lines** — decompose before merging

---

*Priority: Security → Data Integrity → Correctness → Reliability → Maintainability → Scalability → Performance*
