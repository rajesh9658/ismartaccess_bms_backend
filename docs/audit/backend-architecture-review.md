# SochIOT-BMS backend audit and architecture review

See [Remediation status](#remediation-status) for fixes made after the audited revision.

## 1. Executive verdict

**Blocked for new feature work on the shared backend.** Fix tenant authorization and telemetry replay before extending access or building features that depend on historical telemetry.

- **The shared site guard can admit callers outside their organization.** The scope resolver uses `null` for organization-wide access, and the site guard permits any site for that value without checking ownership. Building routes illustrate the impact because their repositories bind the building to the selected site and rely on the guard to authorize that site.
- **Scoped telemetry resync has a global delete side effect.** A site or device resync deletes future-ending snapshots across all sites before it limits the rebuild to the requested scope.
- **Replay can leave gaps or stale totals.** It deletes snapshots before fetching and replacing their contents. Scheduled and manual paths can overlap, the late-event detector has no durable checkpoint, and some failures are reported as successful completion.

Start with the tenant-boundary ticket and a two-organization regression suite. In parallel, ask the upstream service owners to determine whether credential-shaped values in the tracked test environment were ever valid.

## 2. Review coverage

| Item | Evidence |
|---|---|
| Repository | `rajesh9658/ismartaccess_bms_backend` |
| Branch and revision | `rajesh`, tracking `origin/rajesh`, at `4696ec6e850490ceca795e3aebe58b48540dc101` |
| Working tree | Clean before and after the audit. This Markdown report was saved in a subsequent turn. |
| Guidance | Read the supplied instructions and `RTK.md`. No repository-local `AGENTS.md` was present. Windows denied execution of `rtk.exe`, so the audit used the underlying read-only commands. |
| Source and runtime | Read bootstrap, HTTP mounts, configuration, guards, worker, scheduler, gateway and principal service/repository paths. Parsed **230** tracked source/test TypeScript files, and inventoried database, cache and scheduling calls by module. Static imports from `src/index.ts` reach **198** files. Static reachability establishes that a file can load, while calls to individual functions require separate evidence. |
| Data model and migrations | Scanned **8** active Prisma schema files and **37** migrations. Inspected current keys, relationships, grant and template checks, and indexes relevant to telemetry and DG. Reviewed root SQL utilities as manual artifacts. Schema and statement inspection is distinct from migration execution. |
| Tests and operations | Inventoried **22** source test/check files, **21** TypeScript scripts, the JavaScript matrix generator, seed, Dockerfile, Compose, workflow, manifests and environment loading. Reviewed the setup and assertions of selected tests. |
| Exclusions and limits | Excluded historical audits, planning and Office files, sample event payloads, Prisma backup, generated client, build output, graph reports, dependency internals, Git metadata and private environment values. Structural coverage of tracked TypeScript and migration statements does not establish a manual line-by-line review of every DTO, calculator branch, script or SQL statement. |

| Command or check | Local result |
|---|---|
| `git status`, `git rev-parse`, `git ls-files`, `git diff --check` | Revision and original clean status verified. |
| `node -v`, `npm -v`, `npm ls --depth=0` | Node **24.16.0**, npm **11.13.0**, TypeScript **6.0.3**, Express **5.2.1**, Prisma **7.8.0**, pg **8.21.0**, Mongoose **9.7.0**, ioredis **5.11.1**, amqplib **2.0.1**, Socket.IO **4.8.3**. Lockfile contains **422** package entries excluding the root. |
| `tsc --noEmit --incremental false`, `prisma validate` | Passed. Prisma validation used a synthetic loopback URL. |
| Prisma layering and route guard checks | Passed **6** layering fixtures and the repository scan, with **23** dated exceptions. The scope-checker fixture and scan passed against a mirrored inventory of **248** routes. |
| Isolated tests | Auth, site-access, role/route matrix and compression passed. The saved matrix matched **248 routes × 15 roles**. Site self-checks cover authentication, SuperAdmin, absent and invalid identifiers. They do not exercise foreign sites for organization-wide accounts. A sequential compression fixture reduced **21,168 bytes** to **796** Brotli bytes or **1,451** gzip bytes. These sizes describe the fixture. |
| Docker and Compose | Client **29.10.1**, Compose **5.8.1**. Sandbox permissions blocked daemon access. |

The first route scan imported repository environment configuration. It was replaced with a run from a temporary working directory using synthetic values and loopback endpoints. The tracked test configuration uses loopback for PostgreSQL and Redis and includes non-loopback MongoDB, RabbitMQ and gateway settings. The scanner does not run server bootstrap or send mail. No remote service was exercised.

The complete database-backed test chain, migration and seed execution, manual backfills, live scripts, broker and multi-instance socket tests, and workload benchmarks were skipped. They require disposable isolated services or may write data or contact upstreams. No current dependency advisory scan, production secret validity check, deployment inspection, p50/p95 measurement, query plan capture or replay throughput measurement was performed.

## 3. Current architecture

```mermaid
flowchart LR
  Client --> Web["Express /api/v1 and Socket.IO"]
  Web --> PG["PostgreSQL via Prisma"]
  Web --> Redis["Redis auth state, cache and socket adapter"]
  Web --> Mongo["MongoDB upstream deviceEvents"]
  Web --> Gateway["Sochiot gateway / config engine"]
  Web --> SMTP["Optional SMTP"]
  Web --> Disk["Local PDF files"]
  Cron["Worker cron"] --> Mongo
  Cron --> PG
  Cron --> Redis
  Producer["Upstream event writer · unverified deployment"] -.-> Mongo
  Producer -.-> Broker["RabbitMQ topic"]
  Broker -. "consumer skipped in production mode" .-> Live["In-process room publisher"]
  Live -.-> Web
```

### Runtime and ownership

| Component | Checked-out behavior |
|---|---|
| Entry points and deployment | [src/index.ts](../../src/index.ts#L21) defaults to `all`. `web` starts HTTP and Socket.IO, and `worker` starts cron and conditionally AMQP. All roles initialize PostgreSQL, MongoDB and Redis. [Compose](../../docker-compose.yml) provisions PostgreSQL **16**, Redis **7** and one backend on the Node **22 Alpine** [image](../../Dockerfile). MongoDB and AMQP configuration are external. The [workflow](../../.github/workflows/deploy.yml#L74) builds an image, runs migrations and replaces an EC2 container. Deployed topology, revision and network policy are unverified. |
| PostgreSQL | Authoritative for accounts, refresh tokens, roles, grants, hierarchy, assets, device configuration and operational records. Snapshots and raw-telemetry rows are derived. Prisma uses a pool capped at **10** per process, a 30-second connection timeout and disabled idle eviction. [Prisma config](../../src/config/prisma.ts#L13), [telemetry schema](../../prisma/schema/telemetry.prisma). |
| MongoDB | The upstream event collection supplies raw history. Its name is configurable. The application uses `secondaryPreferred`, pool bounds **5–50**, and a dynamic Mongoose model. Producer contracts, module namespace, retention, database privileges and deployed indexes are unverified. [Mongo config](../../src/config/mongo.ts#L24), [event model](../../src/mongo/models/deviceEvent.model.ts#L25). |
| Redis | Stores `bms:`-prefixed identity, token revocation, permissions, scope, rate limits, caches and locks. Also supports Socket.IO pub/sub. Permission and scope caches are **60 seconds**. Latest events cache for **30 seconds**, site recent counts for **60 seconds**, reports for **15 minutes** and several entity lookups for **5 minutes**. Cache access has different fallback behavior by path. PostgreSQL owns membership and device ownership. [Redis config](../../src/config/redis.ts#L10), [permission resolver](../../src/modules/rbac/permission-resolver.ts#L14), [latest service](../../src/modules/device/device.service.ts#L1577), [report service](../../src/services/report.service.ts#L25). |
| RabbitMQ and Socket.IO | Both are installed and wired. Connection setup asserts a configured durable queue, while the consumer subscribes using an exclusive temporary queue on `amq.topic` with `event.logging`. Production mode skips this consumer. The active socket gateway starts from `index.ts`. The separate `createSocketIO` helper in `app.ts` has no runtime caller in the checkout. [RabbitMQ config](../../src/config/rabbitmq.ts#L41), [consumer](../../src/consumer/rabbitmq.consumer.ts#L32), [bootstrap](../../src/index.ts#L41). |

### Module inventory and execution paths

The [HTTP mount table](../../src/app.ts#L88) defines the exposed paths. Routes below are relative to `/api/v1` except the duplicate root `/invitations` mount.

| Flow and modules | Trigger, enforcement, data and failure behavior |
|---|---|
| Identity, users, RBAC, invitations, notifications | Login validates input, applies Redis IP throttling and email lockout, checks the PostgreSQL account and scrypt password, issues an access JWT and persists a refresh token hash. Refresh accepts cookie/body input and rotates the token. HTTP verifies JWT signature, issuer, audience, type and expiry, checks Redis revocation, then loads cached or database identity. Permission middleware resolves relational and legacy roles. User/invitation services check role assignment and spatial grants. Core invitation create/accept changes are transactional. SMTP is a separate side effect. |
| Company, tenant, location, site, building, area, zone, tenant-area | The hierarchy is `Company → Tenant → Zone → TenantArea → Site`. Buildings and physical areas belong to sites, and physical and tenant areas have distinct models and IDs. `/locations/tree` resolves grants and builds navigation. Company administration and tenant lifecycle changes are SuperAdmin operations. Site and other resource routes combine guards, service checks and query predicates with varying coverage. Site creation can create ancestors before the site, while deactivation groups local changes in PostgreSQL. |
| Asset, energy-group, device, widget, device-template, tag, profile | Nested and standalone routes resolve local entities and apply site, asset, device or widget scope. Device writes check several child relations against the site. Profiles, tags and system templates include shared catalog data. Tenant templates are scoped to their owner. Settings and rule-field replacement use local transactions. Config-engine reads are external, and writes and cache invalidation are separate. |
| Command, device-rule, DG, ticket | Command execution requires device scope and `device:control`, records intent/status in PostgreSQL and calls the gateway. Rule operations can update local fields and call upstream in separate steps. DG start/stop manages PostgreSQL sessions with separate action logging. Tickets are site-bound and may be device-bound, with separate navigation list and detail checks. |
| Raw telemetry and latest | Nested and standalone `latest` and `events/latest` resolve an active device before accessing cache. Batch requests accept up to **20** IDs and return per-item errors. On miss, settings or metadata supply module IDs and MongoDB returns the latest event per module by `createdAt`. Site recent events returns up to **100** events and a cached total. Raw routes query PostgreSQL copies, and manual raw resync imports from MongoDB. No BMS HTTP raw-event write route or active AMQP persistence step was found. |
| Snapshots, summaries and replay | Device snapshots use a device guard with device, interval, field/setting and range filters. Default interval is `HOURLY` and the row limit defaults to **2,000**, capped at **5,000**. Area/system summaries use device state and configuration. Energy summary reads daily snapshots. Cron writes `MIN_15`, `HOURLY` and `DAILY` directly from Mongo. Readers accept `MONTHLY`, and no active monthly snapshot writer was found. Scoped replay runs within the HTTP request. SuperAdmin `/resync-event-stats` runs the raw copy followed by snapshot replay. |
| Reports, calculators, AQI deviation | Site PDF reports persist a row and return `PENDING`, then an in-process task reads scoped devices, snapshots and DG sessions, writes a local PDF and updates to `READY` or `FAILED`. `/reports/energy`, `/reports/dg` and `/reports/temperature-humidity` resolve a device, read snapshots through the category calculator and return JSON, CSV or XLSX. AQI has a site-scoped range read and SuperAdmin write, and is an accepted temperature/humidity category. A tank calculator exists, and no dedicated tank report route was found. |

Transactions are local to PostgreSQL. Redis invalidation typically follows commits. Raw copy and rollup cross MongoDB and PostgreSQL, PDF generation spans PostgreSQL and disk, and commands and rules span PostgreSQL and the upstream gateway. Failures can leave one side advanced independently of the others.

### Request authorization

```mermaid
flowchart LR
  Request --> JWT["Verify access JWT"]
  JWT --> Revocation["Redis token revocation"]
  Revocation --> Identity["Cached or current account state"]
  Identity --> Permission["Resolve route permission where declared"]
  Permission --> Scope["Entity guard or service scope"]
  Scope --> Query["Apply owner and parent predicates"]
  Query --> Data["PostgreSQL or server-resolved Mongo modules"]
```

### Telemetry ingestion and replay

```mermaid
flowchart LR
  Upstream["Upstream producer · implementation unverified"] -.-> Mongo["MongoDB deviceEvents"]
  Mongo --> Latest["Latest reads by module and arrival time"]
  Mongo --> Rollups["Cron · manual replay · late-event detector"]
  Rollups --> Snapshots["PostgreSQL snapshots"]
  Mongo --> Copy["Manual raw copy"]
  Copy --> Raw["PostgreSQL RawTelemetry"]
  Snapshots --> Readers["Charts · energy · reports"]
  Broker["RabbitMQ in non-production mode"] -.-> Socket["Socket.IO live event"]
```

Completed IST windows are stored as UTC instants. The 15-minute job runs at minutes `02,17,32,47`, hourly at minute `05` in the process timezone, and daily at **00:10 IST**, with another daily invocation at scheduler startup. Late-arrival checks run at `05,20,35,50` and search about **20 minutes** of arrivals with a default **15-day** lookback cap. The code treats `eventSync=1` as memory-card history and catches late `eventSync=0` through an age comparison. The upstream interpretation remains unverified. Manual backfill defaults to a **365-day** maximum span and iterates in 15-minute steps. [Cron](../../src/scheduler/index.ts#L45), [rollup](../../src/scheduler/telemetryRollup.ts#L133), [late-arrival detection](../../src/scheduler/telemetryRollup.ts#L742), [limits](../../src/config/env.ts#L85).

### Authorization matrix

Existing coverage below describes the checked-in tests. Section 2 identifies the executed subset.

| Operation | Capability | Boundary and enforcement | Existing coverage or gap |
|---|---|---|---|
| Login, register, refresh, reset, me | Public credential/token paths, with access JWT for `/me` | Identity service, PostgreSQL and Redis. Public registration creates an active viewer without a tenant supplied by the controller. | `auth-security`, `auth-me-profile`. Add current account/organization state and token rotation. |
| Users, roles and invitations | `user:read`, `user:write`, `role:manage` as declared; role reads accept `user:write` or `role:manage` | User and role services, role assignment guard, grants and token-based invitation acceptance. List filters have separate enforcement. | `rbac-security`, `role-crud`, `user-assignment`, `invitation-and-location`, `super-admin-protection`. Add role-filter boundary fixtures. |
| Company, tenant, location, site and hierarchy | SuperAdmin for company administration and tenant lifecycle. `site:manage`, `zone:manage`, `area:manage` for corresponding writes. | Organization and location grants. Site detail/stats/hierarchy add controller checks. Buildings and other routes depend on the site guard. | `company-location-tree`, `scope-guards`, `step3-grant-fixtures`, `requireSiteAccess`. Add organization-wide and unassigned actors. |
| Device, asset, widget, template and tag | `device:read`, `device:write`, `device:delete`, `template:read`, `template:manage`, `tag:read` as declared | Device guard resolves actual ownership and nested site. Asset/widget guards derive parent ownership. Catalog service checks tenant templates. | `device-patch`, `device-template`, `group-d-and-entity-leak`. Add numeric/external ID collisions, bulk and mixed grants. |
| Command, rules, DG and tickets | `device:control`, `device:read`, declared rule write permission, `dg:read`, `dg:write`, `ticket:read`, `ticket:write`, `ticket:manage` | Command detail binds child to device. DG detail binds session to site, and cross-site analytics filters after fetching. Tickets bind to site and optional device. | Scope/entity tests cover parts. Add per-child and side-effect checks. |
| Latest, snapshots, raw reads and summaries | `device:read` for latest, authentication plus declared resource guards on other reads | Latest checks per device before cache/Mongo; snapshots use device guard; raw details bind the row to site. Recent/summaries depend on site or area guards. | Scope tests and manual diagnostics. Add cross-tenant raw, summary and bulk tests. |
| Replay, PDF and exports | `device:write` for scoped resync, SuperAdmin for global resync, `report:read`, `report:generate`, `report:manage`. Cron uses process credentials. | Verified site/device and report scope predicates. Replay has one preliminary unscoped delete. PDF receives report and site IDs. | Report entity checks and telemetry scripts. Add ownership, recovery and multi-instance tests. |
| Socket.IO | Gateway JWT and subscription scope | Handshake, location resolver and room name. Existing subscriptions have no visible expiry/revocation enforcement. | `socket-scope` uses custom gateway JWT fixtures. Add actual login tokens, expiry, grant changes and room identity. |

**Contracts to preserve.** Response envelopes, pagination metadata, latest aliases and batch partial errors, numeric and supported BMS/external IDs, field-key and `settingId` selectors, UTC storage and IST display, per-bucket alarm and counter semantics, report formats and transitions, and the separation of navigation from operational grants.

## 4. Findings

Findings describe the audited revision. The ledger records changes made after the audit. Findings absent from the ledger remain open. Where impact depends on runtime data or controls, that dependency is stated.

### Remediation status

| Finding | Status | What changed | Verification |
|---|---|---|---|
| SEC-01 | **Fixed** | The shared site guard checks active site ownership for tenant-wide, company-wide, operational and opted-in navigation grants. Callers without an organization cannot use the guard to access a site. | Site guard regressions with synthetic owners and the 248-route scope scan passed. Database-backed route checks remain pending. |
| SEC-02 | **Fixed** | Removed the global future-snapshot delete from request-triggered site and device resync. | Mocked checks for both resync entry points passed. See DATA-01 for atomic publication. |
| SEC-03 | **Fixed** | Site updates recheck source access and validate the effective tenant, zone and area before writing the patch. Only SuperAdmin can change the tenant. Same-tenant moves check access to the changed zone and area. The write checks the original hierarchy, and scope invalidation covers grants on the previous and new hierarchy. [Site update](../../src/modules/site/site.service.ts#L420), [write predicate](../../src/modules/site/site.repository.ts#L249). | TypeScript and mocked checks passed for foreign sites, forbidden transfers, invalid partial patches, valid moves, the write predicate and grant eviction. Database-backed regressions were added and remain pending. |
| SEC-04 | **Fixed** | The role catalog rejects foreign tenants and companies and inconsistent tenant/company pairs. Tenant roles are queried within the authorized company when applicable. | Mocked role filtering checks passed. Integration cases were added to the role CRUD suite. |
| SEC-05 | **Fixed** | Socket.IO uses the BMS access-token verifier and revocation check, checks the current account and device-read permission, and resolves room ownership from current organization and location scope. Subscriptions, snapshots and broker publication use internal IDs. A site display name is still accepted when it resolves unambiguously for the caller. Sockets disconnect at token expiry or when revalidation finds lost access. [Gateway](../../src/gateway/socket.gateway.ts#L64), [broker dispatch](../../src/consumer/event.processor.ts#L8). | Real loopback Socket.IO clients with stubbed data stores passed access-token, duplicate-name isolation, delivery, scope removal, revocation and expiry checks. Database-backed and multi-instance verification remain pending. |
| SEC-06 | **Fixed** | Physical-area routes validate the numeric area ID against the selected site and the caller's operational scope. Tenant-area routes verify the area record's organization and any tenant or zone in the path, including the sites-list alias. Physical-area CRUD responses and telemetry summaries filter attached devices by site and applicable device grants. The route scanner checks for the correct guard on each area path. [Area guards](../../src/common/middleware/requireScopeAccess.ts#L94), [telemetry query](../../src/modules/telemetry/telemetry.repository.ts#L76). | Isolated area guard and query regressions, route-scope scan, role/route matrix, Prisma layering and TypeScript passed. Database-backed integration remains pending. |
| SEC-07 | **Fixed in code · rotation pending** | Checked-in test settings use synthetic loopback values and the test suite loads only `.env.test`. Explicitly injected test values take precedence. Seed and privileged bootstrap require explicit credentials, and seeded fixture accounts are opt-in. New access-token revocations use SHA-256 Redis keys while existing revocations remain readable through expiry. HTTP logs omit query strings, invitation token paths and referrers. Structured secrets, upstream error bodies and AMQP payloads are suppressed. [Test configuration](../../src/config/env.ts#L5), [bootstrap](../../scripts/rbac/create-superadmin.ts#L20), [revocation](../../src/modules/identity/application/jwt.service.ts#L158), [log redaction](../../src/common/utils/log-redaction.ts). | Auth regressions, captured-log redaction, isolated env loading, missing bootstrap credential checks, Prisma validation and TypeScript passed. A redacted scan found no copies of the identified historical credential values in tracked first-party text at checkout. Credential-owner verification and rotation remain pending. |
| SEC-08 | **Fixed in code · deployment verification pending** | Latest/recent reads, raw replay, rollups, and broker routing use the globally unique upstream module ID. BMS site and device ownership scope module selection. Redis uses new cache namespaces for latest and recent reads. The broker publishes only when an active module mapping resolves to one BMS site. MongoDB automatic collection/index creation is disabled, Compose binds PostgreSQL and Redis to loopback, and the Redis client supports ACL credentials and certificate-verified TLS. [Latest reads](../../src/modules/device/device.service.ts), [raw replay](../../src/modules/raw-telemetry/raw-telemetry.service.ts), [broker routing](../../src/consumer/event.processor.ts). | Isolated regressions cover module reads without a site mapping, differing source locations, and ambiguous broker mappings. Production source assignments and broker payloads remain unverified. |
| DATA-01 | **Fixed in code · migration and database verification pending** | Cron, manual replay and late-event replay claim each device, interval and window before reading MongoDB. All staged fields for a bucket publish in one PostgreSQL transaction. A newer claim prevents older work from publishing. Existing buckets survive fetch failures, failed writes, or a missing replacement reading for a previously published active field. Manual replay includes failed or superseded results from all intervals in its outcome. [Publication repository](../../src/repositories/telemetry-snapshot.repository.ts), [claim migration](../../prisma/migrations/20261203120000_add_telemetry_rollup_claims/migration.sql). | Isolated tests cover source failure, incomplete input, second-write rollback, repeat runs and an older run resuming after newer publication. Prisma validation and schema SQL generation passed. Applying the migration and testing with concurrent PostgreSQL sessions remain pending. |
| DATA-02 | **Fixed in code · migration and database verification pending** | Late-event replay saves the first unprocessed arrival timestamp in PostgreSQL. It scans an inclusive start and exclusive end, matches modules by ID, and recomputes the completed 15-minute, hourly, and daily buckets that contain a late event. The checkpoint advances only after successful publication. Detection and snapshot reads use the MongoDB primary so a secondary's lag does not hide events before the checkpoint advances. [Replay](../../src/scheduler/telemetryRollup.ts), [checkpoint migration](../../prisma/migrations/20261203140000_add_telemetry_replay_checkpoint/migration.sql). | Isolated regressions cover downtime, both event flags, scan boundaries, completed hour/day buckets, and retry without checkpoint advancement. Live database verification is pending. |
| DATA-03 | **Fixed in code · migration and database verification pending** | Site and device raw replay copy missing MongoDB events in half-open windows. PostgreSQL enforces uniqueness by BMS site, device, module, and source `_id`. Event identities and their raw JSON batch commit together, and device replay preserves existing batches. Both replay routes honor module exclusions and report failed copies. [Raw copy](../../src/modules/raw-telemetry/raw-telemetry.service.ts), [identity migration](../../prisma/migrations/20261203150000_add_raw_telemetry_source_identity/migration.sql). | Isolated regressions cover incomplete copies, distinct events with the same timestamp, exact boundaries, overlapping replay calls, rollback and retry. Live database verification is pending. |
| DATA-04 | **Fixed in code · MongoDB verification pending** | Latest readings, raw replay, rollups, and late-event detection share a MongoDB clock definition. Unix seconds, Unix milliseconds, BSON Dates, and date strings normalize to UTC milliseconds. Date strings with no offset use `Asia/Kolkata`. Arrival time comes from `created_at_timestamp` with `createdAt` as fallback. An invalid or missing device timestamp falls back to arrival time. Equal event times sort by arrival and then MongoDB `_id`. Cumulative readings use the preceding bucket's baseline for the first increment, and late replay also rebuilds the completed successor bucket when its counter baseline may change. [Clock rules](../../src/mongo/telemetry-clock.ts), [counter calculation](../../src/common/utils/energyAggregation.ts), [API contract](../openapi.yaml). | Isolated tests cover late arrivals, half-open replay windows, and cumulative totals. Live MongoDB conversion and query plans remain to be verified. |

Socket authorization is rechecked every **30 seconds** and on new subscriptions. Role and location changes use the existing authorization caches and their invalidation paths. A client disconnected by the server must reconnect with a currently valid access token. The broker resolves active site ownership in PostgreSQL for each event and broadcasts directly to the canonical room.

For SEC-07, confirm whether the former hardware key, upstream connection credentials, test signing secret and seed/bootstrap passwords were ever issued or used outside disposable tests. Rotate issued values and reset or disable affected seeded accounts. Repository changes do not revoke credentials in other systems or remove historical copies. Deploy the revocation change across all replicas together so older replicas cannot miss newly hashed revocations. Local seed and bootstrap accept `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD` from the environment. The standalone bootstrap also accepts `--email` and `--name`. The manual telemetry HTTP check takes a login-issued local token through `BMS_TEST_ACCESS_TOKEN`.

For SEC-08, use a MongoDB principal with read privileges on the upstream collection, and let the data owner manage indexes. Capture explain plans for the module and arrival/time predicates before proposing source-side index changes. Apply the [device setting module index](../../prisma/migrations/20261204120000_index_device_settings_module_id/migration.sql) for broker lookups. Verify that broker events include a numeric `moduleId` or `module_id` and that module assignments match the intended BMS sites. Device-write permissions can still change module assignments, so upstream module uniqueness alone does not validate ownership. Set `REDIS_USERNAME`, `REDIS_PASSWORD` and `REDIS_TLS=true` where the deployed Redis endpoint requires them, and set `REDIS_TLS_SERVER_NAME` when required by the endpoint certificate. Verify PostgreSQL and Redis are private in the deployed topology, since the Compose host bindings apply to local Compose only.

For DATA-01, apply the additive claim-table migration before starting new rollup workers. Retire old writers as part of the rollout because they do not participate in claims. Atomicity is per device, interval and window. A new run can replace a claim left by a crashed worker.

For DATA-02, apply the checkpoint migration before starting the scheduler. On first run the checkpoint starts 20 minutes before the scan cutoff. The cutoff is two minutes behind the job clock, and each run catches up at most one hour of arrivals. `AUTO_RESYNC_WINDOW_DAYS` still caps the age of measurements eligible for replay. The checkpoint covers arrivals stamped by the upstream producer and visible on the primary by the time the scan reaches them.

For DATA-03, apply the source identity migration before enabling replay with the updated backend. Existing raw batches remain readable. Legacy batches lack MongoDB `_id` values, so the first replay of an older range may copy some readings a second time alongside the legacy batches. Subsequent replays deduplicate those source events through the new identity table.

For DATA-04, cumulative readings retain their configured measurement unit. A decrease is treated as a reset to zero. The existing transient-zero and per-step ceiling heuristics still apply. Previously published snapshots use these rules after replay, and prior raw batches retain their original payloads. The recent-event feed continues to order by arrival for operational visibility.

### Snapshot device identifiers and site scope

**Fixed.** Snapshot rollups and late-event replay use the upstream contract that `module_id` is globally unique. The rollup batches by `DeviceSetting.moduleId` and time window and extracts each reading by the setting's event key. A missing or differing SochIOT location ID does not exclude an event. The internal site ID still scopes manual resync and is stored for site reporting and counter baselines. [Rollup](../../src/scheduler/telemetryRollup.ts), [Source regression](../../src/__tests__/telemetry-source.test.ts).

**Fixed.** Latest and recent readings, raw replay, and broker routing also work without `Site.sochiotLocationId`. Site listing uses BMS grants and hierarchy. Site creation no longer uses the location ID to generate a tenant email. The optional location field remains in the site schema and API for existing callers. [Site service](../../src/modules/site/site.service.ts), [API contract](../openapi.yaml).

The snapshot migration renames `telemetry_snapshots.sochiotDeviceId` to `externalDeviceId` and `telemetry_snapshots.deviceId` to `internalDeviceId`. The migration preserves existing values, data types and indexes. HTTP route parameters and response keys keep their existing names. Apply the migration during a coordinated backend rollout because clients generated against the previous schema use the old SQL column names. [Column rename](../../prisma/migrations/20261203130000_rename_telemetry_snapshot_device_ids/migration.sql).

| Consumer | How it uses the stored snapshot `siteId` |
|---|---|
| `GET /api/v1/sites/:siteId/telemetry/energy-summary` | Filters daily snapshot rows by `siteId` before calculating per-device and per-group totals. [Energy summary query](../../src/modules/telemetry/telemetry.repository.ts#L173). |
| Device snapshots and report APIs | Device snapshots validate current site membership through the Device record, then query by internal device ID. The selected snapshot `siteId` is unused by the response. Site PDFs and device reports also fetch snapshots by internal device ID. [Device snapshots](../../src/modules/telemetry/telemetry.repository.ts#L31), [site reports](../../src/modules/report/report.service.ts#L181), [device reports](../../src/repositories/telemetry-aggregate.repository.ts#L106). |
| Telemetry rollup | Writes `siteId` and includes it when matching a preceding snapshot for cumulative-counter baselines. This avoids treating a snapshot attributed to another site as the previous reading. [Rollup](../../src/scheduler/telemetryRollup.ts#L411). |

### Security and tenant isolation

| ID | Severity / confidence | Flow, observation, impact, fix and verification |
|---|---|---|
| SEC-01 | **High / High** | **Site authorization widens organization scope.** [Scope resolver](../../src/modules/rbac/access-scope-resolver.ts#L101) returns `operationalSiteIds: null` for organization-wide access, also covering an unassigned user with an empty navigation list. [Site guard](../../src/common/middleware/requireScopeAccess.ts#L38) accepts the selected site without checking ownership. [Building queries](../../src/modules/building/building.repository.ts#L17) bind the building to that site but do not bind the site to the caller. Raw, telemetry, AQI and other site routes inherit the guard. Site detail has an additional controller check. Resolve current ownership before operations. Test two companies, sibling tenants, an unassigned viewer and mixed grants across list, detail and writes. |
| SEC-02 | **High / High** | **Scoped replay can delete other tenants’ snapshots.** [Telemetry service](../../src/modules/telemetry/telemetry.service.ts#L433) deletes all rows with a future window end before applying site/device filters. Remove this cleanup from request-triggered replay or bind it to the authorized target. Verify a replay for one site or device preserves future-ending rows for another tenant. Whether deployed data contains those rows is unknown. |
| SEC-03 | **High / High** | **Site metadata edit can move ownership.** The [patch DTO](../../src/modules/site/site.dto.ts#L47) accepts tenant, zone and area. [Update](../../src/modules/site/site.service.ts#L419) checks each ID exists and applies the payload without validating destination authorization or the combined hierarchy. Move ancestry through an explicitly authorized transition and invalidate affected grants. Test foreign or inconsistent parents, partial patches and permitted moves. |
| SEC-04 | **Medium / High** | **Role list trusts organization filters.** The [controller](../../src/modules/rbac/role.controller.ts#L15) forwards query IDs, and [role list](../../src/modules/rbac/role.service.ts#L70) lets them override caller scope before [querying](../../src/modules/rbac/role.repository.ts#L8). Role names, organization metadata, permissions and user counts can cross boundaries. Detail and mutations have separate checks. Intersect list filters with authorized organizations, validate the selected tenant/company pair, and test list, detail and mutation independently. |
| SEC-05 | **Medium / High** | **Socket token and room rules diverge from HTTP.** The [gateway](../../src/gateway/socket.gateway.ts#L56) uses `JWT_SECRET` directly, expects `username` while login emits `email`, and trusts claim-derived SuperAdmin status at subscription. Site names are used as room identifiers despite [no site-name unique constraint](../../prisma/schema/core.prisma#L144). No active revalidation or expiry handler was found. Reuse the HTTP identity policy and immutable room IDs. Test login-issued tokens, two same-named sites, expiry and revocation. Broker-driven exposure depends on consumer enablement. [Room join](../../src/gateway/socket.gateway.ts#L256), [publisher](../../src/consumer/event.processor.ts#L48). |
| SEC-06 | **Medium / High** | **Physical-area routes resolve the tenant-area model.** [Area guard](../../src/common/middleware/requireScopeAccess.ts#L103) uses `tenantArea` for physical CRUD and telemetry summary IDs. The [summary query](../../src/modules/telemetry/telemetry.repository.ts#L76) reads every active device in the area after the service checks site/area membership. Give these models distinct guards, verify device visibility and test legitimate physical reads and mismatched parents. |
| SEC-07 | **Medium / High for presence** | **Credential-shaped configuration and sensitive logging.** Tracked `.env.test:10–12` contains a JWT-shaped hardware credential and credential-bearing URI syntax. Validity is unverified. Seed and privileged-user helpers contain fixed password defaults. Redis blacklist keys take raw tokens, HTTP logs can include the invitation token path, and the AMQP callback prints payloads. Inject synthetic credentials, rotate any verified issued value, remove fixed privileged defaults, hash blacklist inputs and redact logs. Verify with sentinel values and captured output. [Seed](../../prisma/seed.ts#L33), [JWT](../../src/modules/identity/application/jwt.service.ts#L149), [HTTP logging](../../src/app.ts#L65), [AMQP logging](../../src/consumer/rabbitmq.consumer.ts#L69). |
| SEC-08 | **Medium / Medium** | **External controls govern datastore isolation.** Mongo queries use module IDs from BMS mappings. Shared IDs outside the expected namespace would require an additional ownership predicate. `secondaryPreferred` selects a read preference while the model enables auto-indexing. Compose publishes PostgreSQL/Redis ports, and Redis client configuration has no password or TLS. Confirm producer identity rules, enforce least-privilege Mongo access and private service bindings, and verify with two-owner mapping fixtures and deployment evidence. [Latest query](../../src/modules/device/device.service.ts#L1462), [Mongo model](../../src/mongo/models/deviceEvent.model.ts#L34), [Compose](../../docker-compose.yml#L15), [Redis client](../../src/config/redis.ts#L10). |

HTTP JWT verification uses an algorithm allowlist, issuer, audience and token type. The fallback JWT secret minimum is shorter than its validation message claims. CORS permits credentials, localhost and multiple domain families. No explicit Express trust-proxy configuration was found. Verify `req.ip` behind the deployed ingress before relying on IP limits. Production unknown errors use a generic response, while some expected error paths and logs retain details. Examined runtime raw SQL uses Prisma tagged SQL, while manual scripts and checks use unsafe raw calls. DTO validation is common, and ownership fields still require business authorization.

### Performance

| ID | Severity / confidence | Flow, observation, impact, fix and verification |
|---|---|---|
| PERF-01 | Medium / High | **Latest fan-out and recent counts.** [Latest](../../src/modules/device/device.service.ts#L1462) queries per module, and [batch latest](../../src/modules/device/device.controller.ts#L400) runs up to 20 devices concurrently. Site recent events returns a fixed 100 rows with pagination metadata, and a cold count can scan matching history. Bound query concurrency and align count/page behavior. Measure cold, warm, single and max-batch calls with deep histories. |
| PERF-02 | Medium / High | **Replay and reports materialize large result sets.** [Rollup](../../src/scheduler/telemetryRollup.ts#L585) chunks module IDs but retains the combined event map and writes per field. Reports materialize snapshots, exports format data in process, raw copy loops over modules/time with secondary counts on misses, and DG cross-site analytics fetches before scope filtering. Push filters into queries, cap working sets and isolate sustained workloads. Measure queries, rows, heap, pool wait, event-loop delay and throughput. [PDF assembly](../../src/modules/report/report.service.ts#L163), [raw replay](../../src/modules/raw-telemetry/raw-telemetry.service.ts#L209), [DG](../../src/modules/dg/dg.service.ts#L240). |
| PERF-03 | Medium / High for query shape | **Raw history and deep offset need query plans.** [Raw reads](../../src/modules/raw-telemetry/raw-telemetry.repository.ts#L154) combine site/device/module and timestamp filters, while schema indexes those columns separately. Page size is bounded, but the [offset](../../src/common/utils/pagination.ts#L39) can grow without limit. Snapshot setting queries already have a matching compound index. Evaluate keyset pagination and measured compound-index candidates. Compare plans, write cost and deeper-page p95. |

### Data integrity

| ID | Severity / confidence | Flow, observation, impact, fix and verification |
|---|---|---|
| DATA-01 | **High / High** | **Replay deletes before replacing.** [Custom rollup](../../src/scheduler/telemetryRollup.ts#L560) deletes, fetches Mongo, and upserts independently. Manual and scheduled jobs lack shared target-level coordination; cron uses separate fixed-expiry leases. Partial failure can expose gaps, and overlap can replace a newer source view. Stage complete buckets and publish atomically with fencing. Test crash at each phase, simultaneous runs, expiry and deterministic reruns. [Cron locks](../../src/scheduler/index.ts#L45), [lock helper](../../src/common/utils/distributedLock.ts#L25). |
| DATA-02 | Medium / High | **Late-event replay has cursor and boundary gaps.** The [detector](../../src/scheduler/telemetryRollup.ts#L742) scans a short arrival lookback with no durable checkpoint, rounds the 15-minute end without considering seconds/milliseconds, and may exclude completed hour/day buckets that contain the last late event. Recompute exact impacted targets with a persisted checkpoint and half-open windows. Test cutoff, downtime, exact boundary values and both event flags. |
| DATA-03 | Medium / High | **Raw copy lacks a canonical source key.** [Raw replay](../../src/modules/raw-telemetry/raw-telemetry.service.ts#L66) can skip an incomplete interval when one matching record exists and queries with inclusive bounds. [Batch insert](../../src/modules/raw-telemetry/raw-telemetry.repository.ts#L124) asks to skip duplicates without a source event key in [the table](../../prisma/schema/telemetry.prisma#L72). Persist scoped source identity and reconcile using half-open ranges. Test partial import, same-time distinct events, overlapping runs and retry. |
| DATA-04 | Medium / High | **Latest and historical paths disagree on clocks.** Latest selects by arrival, while [rollup](../../src/scheduler/telemetryRollup.ts#L590) filters numeric event time before parsing. Late history may appear current and other timestamp encodings may never reach normalization. [Counter math](../../src/common/utils/energyAggregation.ts#L16) uses prior-bucket baseline/reset heuristics. Define event and arrival time, source tie-breaking, canonical units and reset semantics. Verify golden totals for out-of-order, duplicate and missing events, multiple epoch representations and resets. |
| DATA-05 | Medium / High | **Concurrency can break state invariants.** [Refresh rotation](../../src/modules/identity/application/refresh-token.service.ts#L130) revokes then creates; [reset](../../src/modules/identity/application/auth.service.ts#L433) changes a password then marks tokens used. [DG start](../../src/modules/dg/dg.service.ts#L53) checks before creating an open session with no partial unique index. [Role delete](../../src/modules/rbac/role.repository.ts#L303) counts in a transaction while assignment validates the role separately. Use transactionally consumed tokens and state constraints/shared locks. Verify a single winner and consistent rollback under parallel operations. |

### Reliability

| ID | Severity / confidence | Flow, observation, impact, fix and verification |
|---|---|---|
| REL-01 | Medium / High | **AMQP live delivery can drop or silently stop.** [Consumer](../../src/consumer/rabbitmq.consumer.ts#L64) acknowledges before async processing, [reconnect](../../src/config/rabbitmq.ts#L49) does not restore subscription, and worker-only has no [local gateway](../../src/gateway/socket.gateway.ts#L619). The publisher fetches sockets cluster-wide per event. Production mode disables the path. Define guarantees, restore subscriptions, bound work and select a publisher usable from the worker. Test disconnect/reconnect, duplicate delivery and both process roles. |
| REL-02 | Medium / High | **PDF and command state can remain ambiguous.** [PDF jobs](../../src/modules/report/report.service.ts#L61) use an in-process callback and local disk. Restart can strand status or make downloads replica-dependent. [Commands](../../src/modules/command/command.service.ts#L47) persist a record, call upstream and update status, with no visible reconciliation for uncertain upstream outcome. Use recoverable claims and shared artifacts, plus upstream correlation/idempotency where supported. Test restart, competing claims, alternate-instance downloads and partial failures. |
| REL-03 | Medium / High | **Health and shutdown miss workload failures.** [Health](../../src/app.ts#L78) is a process response, while [shutdown](../../src/index.ts#L81) has no explicit drain of reports, consumer handlers or Socket.IO. Redis outages block HTTP token revocation checks and scheduled locks, while ordinary cache fallback varies. Split liveness and readiness, define time budgets and drain, and expose skipped/partial work. Verify isolated outages, forced restart and in-flight shutdown. |

### Architecture and delivery

| ID | Severity / confidence | Flow, observation, impact, fix and verification |
|---|---|---|
| ARCH-01 | Medium / High | **Structural inventory and telemetry names hide behavior.** The [guard scanner](../../scripts/ci/check-route-scope-guards.ts#L27) checks declared guard names in a [mirrored router inventory](../../src/modules/rbac/matrix-generator.ts#L36). It cannot establish query ownership or background behavior. The named [aggregate repository](../../src/repositories/telemetry-aggregate.repository.ts#L106) serves snapshots, and the separate aggregate service has no active server import. Monthly remains readable without an active writer. Test the mounted app and formalize one projection writer per supported interval. Compare OpenAPI/route parity and report/chart totals. |
| ARCH-02 | Medium / High | **Deployment lacks visible promotion gates.** [Workflow](../../.github/workflows/deploy.yml#L79) deploys mutable `latest`, migrates before container replacement and has no visible test/readiness gate. [Dockerfile](../../Dockerfile#L31) has no `USER` instruction and also migrates at startup. Use an immutable image SHA, one migration phase, least-privilege runtime identity and readiness-gated promotion. Verify upgrades, concurrent releases and rollback to a compatible image. |

## 5. Target architecture

Keep one modular codebase. Establish a shared authorization boundary and a single telemetry projection writer. Reuse the existing web and worker roles once durable execution and publishing can run independently of the HTTP process.

```mermaid
flowchart LR
  Adapters["HTTP and Socket.IO"] --> Policy["Shared identity and ownership policy"]
  Policy --> Domain["Domain services"]
  Domain --> PG["PostgreSQL ownership and operation state"]
  Domain --> Jobs["Durable claims and checkpoints"]
  Jobs --> Workers["Bounded replay and report workers"]
  Workers --> Source["Upstream raw events"]
  Workers --> Stage["Stage and validate complete buckets"]
  Stage --> PG
  Workers --> Artifacts["Shared report artifacts"]
  PG --> Reads["Authorized reads"]
  Domain --> External["Gateway with correlation and reconciliation"]
```

- Resolve the actor’s current organization and grants in one policy layer. Carry verified parent/child ownership to queries, bulk operations, exports, socket subscriptions and job records. Resolve legacy IDs to canonical IDs before cache access or side effects.
- Reuse settings, alarm mapping, calculators, snapshot identity and Mongo read access. Persist the target, source checkpoint, interval, attempts, progress and outcome. Fetch in bounded ranges, stage and validate the bucket, then publish it atomically. Share target-level contention rules across cron, replay and retry.
- Use PostgreSQL for durable operation state and an outbox or durable queue where retry is required. Reconcile uncertain gateway results with a stable correlation ID. Use canonical Redis keys and invalidate report caches when a projection changes, or key the cache by projection version.
- Start with PostgreSQL-backed job claims where volume and retention allow. Separate worker capacity when long jobs affect API latency or heap. Reuse RabbitMQ for a supported upstream live-event contract. Consider a separate service or additional broker when measured throughput, scaling or isolation requirements justify it.

Rollout order:

1. Tighten site and role ownership and remove scoped replay’s global delete.
2. Add durable replay state and compare staged buckets with current snapshots on selected sites.
3. Backfill affected windows after comparisons pass. Switch readers by cohort and retain the previous projection until rollback is proven.
4. Move PDFs to shared artifacts and persistent claims behind the existing HTTP contract.
5. Separate migration execution from startup, promote by image SHA and use additive schemas while old and new versions coexist.

## 6. Implementation backlog

| Timing | Scope and dependencies | Acceptance criteria |
|---|---|---|
| Before general feature work | **SEC-01–06**. Site/role ownership, hierarchy edits, physical-area guards, socket policy and scoped replay cleanup. Agree how company-wide, tenant-wide and granular grants intersect. | Allowed same-owner cases pass. Two-organization list, detail, nested, bulk and worker cases prove zero foreign side effects. |
| Before telemetry-dependent work | **DATA-01–04, PERF-02**. Restartable scoped replay, clocks, dedupe and accounting. Confirm producer identity, retention and time semantics. | Normal, manual and late replay converge. Replays and overlaps yield the same buckets. Recovery keeps the last complete version. |
| Parallel | **SEC-07–08, DATA-05, REL-01–03, ARCH-02**. Secrets, session/resource concurrency, recoverability and release gates. Requires disposable services and upstream credential ownership. | Synthetic fixtures, atomic operations, recoverable reports, observable readiness and verified rollback. |
| After measurements | **PERF-01–03, ARCH-01**. Query plans, pagination, concurrency, process sizing and telemetry consolidation. Requires baseline measurements and client contract checks. | Measured improvement with consistent contracts and documented index/operational costs. |

Feature-specific questions remain open. Which actors and ownership boundaries apply? Does the feature change device state or require realtime delivery or notifications? Which historical intervals, retention, freshness and units are contractual? What device count, event rate, query concurrency and report size determine capacity? Does it require legacy identifiers or a backfill?

## 7. Verification plan

Run the existing suite against disposable PostgreSQL, MongoDB, Redis and RabbitMQ with synthetic fixtures, local gateway/SMTP substitutes and disabled remote egress. Separate fixture configuration from normal application settings. Exercise both empty and upgrade databases, including grant constraints, template ownership and snapshot uniqueness.

| Check | Proposed workload and release evidence |
|---|---|
| Authorization | Seed two companies, multiple tenants, duplicate display names, unassigned actors and mixed grants. Exercise list, detail, nested, bulk, export, replay and jobs through normal entry points. Assert no foreign database rows or side effects, including cache hits and revocation after membership changes. |
| Latest and recent | Measure p50/p95 at concurrency **1, 10 and 50**, with warm and cold cache, one device, maximum batch and recent count misses. Report device and module counts, events per module, query count, cache hit ratio, Mongo documents/keys examined and pool wait. |
| Snapshots, DG, lists and reports | Compare single/multiple settings, summaries, deep offsets, DG analytics, PDFs and XLSX. Capture p50/p95, query count, rows scanned/returned, sort spills, artifact size, RSS and event-loop delay at disclosed fixture sizes. Set rollout thresholds after collecting a baseline. |
| Replay | Measure 1-day, 15-day and max configured history with sparse/dense samples and controlled late or duplicate input. Capture events/s, windows/s, SQL writes, pool wait, retries, recovery time and peak RSS. Verify count, first/last, extrema, alarms, counters and units across UTC/IST boundaries and all written intervals. |
| Release | Restart mid-job, expire a lease, interrupt Redis and RabbitMQ, start competing reports and attempt migration rollback. Gate rollout on shadow-result parity, zero scope regressions, recovered jobs and acceptable latency/error baselines. |

| Query shape | Candidate and write/storage trade-off |
|---|---|
| Mongo latest by module + descending arrival; rollup by module + event-time range | Verify declared `(module_id, createdAt)` and `(module_id, generated_at)` and capture plans. Evaluate an owner or tie-breaker component only if the source contract or plans require it. Further indexes add upstream insert and storage cost. |
| Mongo late-arrival query with `eventSync=1` or older event time | Explain both branches. The declared `(eventSync, created_at_timestamp)` supports flagged events. An arrival-leading index is a candidate if the other branch scans too much. Evaluate durable cursor semantics before adding write and storage cost. |
| PostgreSQL raw history by site/device ordered by timestamp | Compare `(siteId, createdAt)` and `(siteId, deviceId, createdAt)` with current plans. Select based on selectivity, cursor shape, backfill write cost and disk/cache footprint. |
| Snapshot by device, setting, interval and time | Confirm current `(deviceId, settingId, interval, windowStart)` and device/site interval indexes. Explain both field-key and multi-setting `OR` branches before adding another index. |

### First three implementation tickets

1. **Enforce tenant ownership on site operations and role filters.** Scope the site guard, role catalog filters, physical-area guards and site ancestry edits. Depends on agreeing the company/tenant/granular grant policy. Accept when same-owner operations remain functional and two-organization regressions prove denied foreign reads and writes across nested, standalone and bulk paths.
2. **Make snapshot replay scoped and atomic per bucket.** Remove global cleanup, stage before replacing and share concurrency and checkpoint rules across cron and manual replay. Depends on Ticket 1 for caller scope and on the upstream event identity/clock contract. Accept when foreign rows survive, a crash preserves the last complete bucket, and overlapping or repeated runs converge on identical results.
3. **Establish an isolated release verification gate.** Add synthetic service configuration and run existing checks plus tenant and replay regressions before promotion. This can start alongside Tickets 1 and 2. Accept when the suite runs with remote egress disabled, verifies clean and upgrade migrations, records the immutable image SHA and demonstrates rollback to the previous compatible image.
