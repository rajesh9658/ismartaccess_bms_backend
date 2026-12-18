# SochIoT engine migration guide

**Status** — Proposed engineering handoff · 18 December 2026  
**First task** — Run the read-only audit in section 1. Implementation starts after review of the evidence and migration plan.

**Ownership decision.** Config Engine will own the master tag and command definitions. This supersedes the BMS ownership proposal on page 3 of the earlier audit plan. BMS remains the authoritative source for existing definitions until the verified cutover. Preserve device identities, historical readings, report calculations and public API compatibility.

## 1. Establish the baseline before moving code

Run the audit from each available repository root. Record branch, commit, environment, schema version, sample period and missing access. The paths in section 2 came from preliminary source review. Reconfirm them at the actual deployment commit. All new paths, API names and event names below are proposals.

~~~sh
git status --short
git rev-parse HEAD
git grep -nE 'fieldMappings|fieldKey|sochiotFieldName|moduleFieldMappingId|displayName|isCumulative|graphable' -- '*.ts' '*.tsx' '*.prisma'
git grep -nE 'tagId|tag_id|tagKey|3151|3168|3174|commandKey|cmdField|templateRevisionId' -- '*.ts' '*.tsx' '*.prisma' '*.json' '*.c' '*.h'
git grep -nE 'ReportCalculator|telemetrySnapshot|gaugeFields|chartFields|REPLAY_ACK|telemetry/receipt|config/offer' -- '*.ts' '*.tsx' '*.c' '*.h'
~~~

These searches are starting points. Trace imports, dynamic lookups, database seeds, JSON keys, migrations, exported headers and scheduled jobs. Inspect authorized read-only PostgreSQL metadata and sanitized MongoDB samples. Include energy, DG, AQI, UPS, solar, tanks and any additional installed families. Never infer absence from missing access.

For each observed field, record source revision and location, family, model, scope, observed ID namespace, original key, label, unit, type, scale, aggregation, flags, usage count, producer, consumer, proposed mapping, reviewer and status. Separate primary keys, field mapping IDs, telemetry tag IDs, module IDs and Modbus addresses. Similar numbers do not prove identity.

### Audit deliverables

Write only audit artifacts under Docs/audit/tag-migration/ during this phase. Exclude secrets, customer identifiers and raw customer payloads.

| Artifact | Required contents |
|---|---|
| TAG_INVENTORY.md | Sources, commits, field counts by family, gaps and blocked access |
| TAG_USAGE_MATRIX.csv | One row per observed mapping with the evidence above |
| TAG_MASTER_REGISTRY.json | Candidate canonical definitions and review status. Exclude unresolved entries from any import |
| TAG_CONFLICT_REPORT.md | Collisions, disputed meanings, missing units, affected users, decision owner and resolution |
| LEGACY_TAG_ALIASES.json | Old key, source scope, version range, destination and evidence |
| REPORT_FIELD_MAPPING.md | Report columns, source keys, units, formulas and baseline outputs |
| TAG_MIGRATION_PLAN.md | Actual source and destination symbols, affected callers, migration order, tests, flags and rollback owner |

**Audit exit.** Reconcile every pilot field with a verified definition or explicitly exclude it from the pilot. Record unverified dependencies. Review with BMS, Config, Event and reporting owners. No application edits, migrations, device commands, broker publications or deployments during audit.

## 2. Existing BMS code and replacement references

Paths below link to the BMS repository on main. Pin the links to the audited commit in the final change list. Move ownership of definitions and validation rules. Keep service-specific behavior with the service that executes it.

| Existing reference | Change to make | What stays in BMS |
|---|---|---|
| [Profile DTO](https://github.com/rajesh9658/ismartaccess_bms_backend/blob/main/src/modules/profile/profile.dto.ts) · fieldMappingSchema | Extract canonical type, label, unit, enum values and measurement flags into registry contracts. Accept verified references in new profile writes. | Legacy request adapter, dashboard layout, display order and profile validation |
| [Profile service](https://github.com/rajesh9658/ismartaccess_bms_backend/blob/main/src/modules/profile/profile.service.ts) | Locate all profile create and update paths. Route definition edits to Config after cutover. Resolve tag references when returning existing fieldMappings responses. | Business profiles, authorization and compatibility responses |
| [Device service](https://github.com/rajesh9658/ismartaccess_bms_backend/blob/main/src/modules/device/device.service.ts) · settingsMap, sochiotFieldName, moduleFieldMappingVOS | Replace duplicate field metadata assembly with a shared resolver. Preserve existing field IDs and their crosswalk. | Asset bindings, device settings, customer aliases, thresholds and online status |
| [Telemetry service](https://github.com/rajesh9658/ismartaccess_bms_backend/blob/main/src/modules/telemetry/telemetry.service.ts) · liveFields and fieldMappings | Resolve metadata with the same precedence as device views. Read stored values using the original field key where required. | Site authorization, snapshot queries, charts and response shapes |
| [Site reports](https://github.com/rajesh9658/ismartaccess_bms_backend/blob/main/src/modules/report/report.service.ts) · telemetrySnapshot.findMany | Resolve historical aliases before querying fieldKey. Preserve existing graphable selection until report eligibility is explicitly migrated. | Period selection, aggregation and rendered reports |
| [Excel reports](https://github.com/rajesh9658/ismartaccess_bms_backend/blob/main/src/services/report.service.ts) · ReportCalculatorFactory and column headers | Replace direct measurement literals with resolved labels and units. Map calculated columns separately. | Opening, closing, consumption, session logic, formatting and column order |
| [Route registration](https://github.com/rajesh9658/ismartaccess_bms_backend/blob/main/src/app.ts) | Trace both site-scoped and global report routers, command routes, widgets, rules and profile clients. Verify both report paths independently. | Public endpoints, tenant checks and compatibility adapters |

**Do not copy entire BMS modules into Config.** Extract reusable schemas and pure validation only. Keep Prisma clients, database entities, credentials and service-specific repositories private to their engine. Resolve cross-service references through contracts and local snapshots.

## 3. Destination map by engine

Use the actual workspace layout discovered in section 1. Reuse the existing DTO, repository, service, controller and route conventions. Extend existing modules before introducing another directory.

| Destination relative to its service root | Responsibility and references |
|---|---|
| Config Engine · src/modules/tag-registry/ | Validate and publish immutable versions, resolve aliases, manage deprecation and export definitions. Only this service writes canonical tags after cutover. |
| Config Engine · src/modules/command-registry/ | Own stable command keys, argument schemas, capability restrictions, acknowledgement policy and command versioning. Keep command IDs distinct from measurement IDs. |
| Config Engine · src/modules/module-template/ and existing compiler | Select tags by ID, bind source definitions, validate units and types, pin registry and template versions, then emit the firmware-specific bundle. |
| Config Engine · existing command dispatch and worker | Resolve an approved device binding and template, encode vendor payloads, track correlation, expiry and results. Preserve existing authorization and execution journal. |
| Device Event Engine · existing MQTT ingestor and ingestion service | Resolve trusted device binding and release, decode once, validate quality, normalize and persist events. Keep original event ID, timestamp, source key and release for replay. |
| Scheduler Engine · existing worker/runtime and dispatch client | Store references to target binding, command key and compatible revision. Revalidate permission and expiry at execution. Submit through Config dispatch. Leave MQTT encoding to Config. |
| BMS backend · proposed src/integrations/tag-registry/ | Provide a local lookup client and a compatibility mapper for legacy profile, device, report and rule responses. Keep historical data and business calculations here. |
| Frontend · existing template, widget and report screens | Populate selectors from the published catalog, store stable references and render resolved labels. Remove duplicated dropdown constants after parity tests. |
| Firmware · existing protocol adapter | Consume compiled points and release IDs. Preserve the existing wire contract. Keep registry API credentials off devices. |
| Infrastructure · service configuration | Configure per-service read access, cache persistence, feature flags and version metrics. Keep credentials outside source control. |

For firmware compatibility, compare [the current lab adapter](https://github.com/rajesh9658/sochiot-embedded-firmware/blob/main/main/lab.c) with the actual deployed MQTT contract. The lightweight and managed profiles have different topic and receipt formats. Select one per provisioned gateway. Do not switch protocols as part of the tag migration.

## 4. Data contract and template design

Reuse equivalent existing tables. If missing, propose Config-owned tag_definitions, tag_definition_versions, tag_aliases, command_definitions, module_template_tags and module_template_commands. Use separate BMS crosswalks where source IDs must survive. Avoid cross-service database joins.

| Layer | Fields it owns |
|---|---|
| Registry | Immutable tagId and key, meaning, default label, canonical unit and type, precision, enum values, cumulative flag, default aggregation, graphable, reportable, status and revision |
| Model template | Tag reference, source path or register, wire type, byte and word order, scale, offset, poll interval, protocol and allowed commands |
| Device binding | Authorized identity, model revision, module mapping, ownership epoch and release |
| Presentation | Explicit scoped aliases, locale, layout and calculated column captions |

### Worked example for validation only

The following candidate values must be verified against the audit. Never seed the registry from this example.

~~~json
{
  "registryVersion": 12,
  "definition": {
    "tagId": 3168,
    "key": "voltage_r_phase",
    "label": "R-Phase Voltage",
    "unit": "V",
    "dataType": "FLOAT",
    "precision": 2
  },
  "vendorPoint": {
    "tagId": 3168,
    "sourcePath": "$.data.v1",
    "wireType": "INT32",
    "scale": 0.1,
    "offset": 0
  }
}
~~~

For an input of 2305 decivolts, the decoder produces 230.5 V. A native meter reporting the same electrical quantity in volts should yield the same canonical key and value. Verify the phase and voltage reference before mapping. Apply scaling in exactly one place. A timeout retains bad quality and must never become a zero reading.

**Conflict handling**

- Confirm whether tag 3174 means phase-specific or aggregate power factor before linking it. Split incompatible meanings. Preserve old values under their original scope.
- Reject duplicate active IDs, ambiguous aliases, cycles and incompatible changes to units or measurement meaning. Never recycle a retired identifier.
- Resolve labels consistently across device views, widgets and exports. Use the canonical label by default. Allow a documented site alias only when the same display policy applies across consumers. Preserve issued report snapshots.
- Keep enum-valued measurement states separate from generated TypeScript tag constants. Keep raw wire types separate from BMS types such as FLOAT, INTEGER, BOOLEAN, STRING and ENUM.

## 5. Replace imports and synchronize definitions

Generate a versioned package such as @sochiot/tag-contracts from an approved registry export. Reuse the existing contracts workspace if available. Generate TagId, TagKey, metadata, validation schemas and typed API models deterministically. Fail CI on drift or unsupported breaking changes. Never hand-edit generated files.

~~~ts
// Proposed API. Implement against the audited contracts.
import { TagKey } from '@sochiot/tag-contracts'

const tag = registry.requireByKey(TagKey.VOLTAGE_R_PHASE, registryVersion)
const heading = formatMeasurementLabel(tag, displayPolicy)
~~~

Use generated constants for established application logic. Resolve newly published tags at runtime by ID so templates and generic dashboards can support additions without rebuilding all services. Do not import Config source files directly into another engine.

| Proposed Config endpoint | Consumer use |
|---|---|
| GET /api/config/v1/internal/tag-registry/version | Check published version and content digest |
| GET /api/config/v1/internal/tag-registry/versions/{version} | Download a complete immutable snapshot with aliases |
| GET /api/config/v1/internal/commands?version={version} | Resolve published command schemas and capabilities |

Use existing service authentication and scoped read permissions. Browser clients use authorized application APIs. Keep internal keys out of the frontend.

1. Config commits the approved revision and a notification record atomically. Publish a version change after commit using the existing messaging mechanism.
2. Consumers fetch the exact revision, validate digest, schema and compatibility, then atomically swap their persistent local copy. Ignore repeated or older notifications for the active pointer.
3. Refresh periodically to recover missed notifications. Avoid remote lookups on the telemetry hot path. Retain versions used by active templates and historical replay.
4. If no valid copy exists, prevent new template publication and unverified control. Retain unresolved events for retry with a reason. Never silently apply the latest definition to an unknown historical revision.

## 6. Third-party integration and command boundaries

- **Config** stores topic patterns, identity extraction, source paths, accepted data types, units, payload size limits, command encoders and response correlation. Bind each model to a versioned template. Avoid executable mapping scripts.
- **Event** verifies the broker identity and authorized topic against the device binding. Resolve module and tenant server-side. Normalize vendor fields into the same tags as native devices. Preserve existing stream, deduplication and persistence contracts.
- **BMS and Scheduler** submit a canonical command and typed arguments through Config. Config checks capability, target, permissions, expiry and idempotency before dispatch. Correlate responses with the original execution. A timeout has an unknown outcome. Do not automatically repeat a physical action.
- Test command encoding with isolated mock responses only. Distinguish broker acknowledgement, device acceptance and confirmed physical state. The first pilot is read-only.

## 7. Migration order and rollback

| Change set | Work | Exit condition |
|---|---|---|
| 0 · Audit | Complete section 1 and record unresolved questions. | Reviewers approve the pilot scope and crosswalk. |
| 1 · Contracts | Add additive schema, generated types and compatibility fixtures. | Old payloads still validate. Generated output is reproducible. |
| 2 · Shadow import | Dry-run an idempotent BMS export into isolated Config staging. Preserve ID namespaces and log conflicts. | Counts and checksums reconcile. Second run produces no changes. BMS remains the writer. |
| 3 · Consumers | Install snapshot readers and compare old and new resolutions without changing public output. | No unexplained differences for pilot fields or reports. |
| 4 · Templates | Compile one meter model against a pinned registry. Test native and vendor samples separately. | Same canonical measurements reach storage, widgets and exports. Existing firmware accepts the bundle. |
| 5 · Cutover | Pause definition edits, reconcile final changes, switch the single writer to Config and enable pilot reads. Resume edits only after checks. | Confirm consumer versions, report parity and alias coverage. |
| 6 · Expansion | Enable additional families separately. Keep legacy adapters through the agreed rollback window. | Retire old writes and unused constants only after caller inventory and regression evidence are complete. |

**Rollback procedure.** Pause registry edits and new deployments. Restore the last compatible template and snapshot set. Switch affected readers to the previous resolver. Preserve raw events, revision history and command journals. If Config has accepted new edits, reconcile its delta back to BMS before returning write ownership. Verify checksums and historical reports before reopening writes. Never run two active writers.

## 8. Acceptance record

Record PASS, FAIL, BLOCKED or NOT RUN with commit, environment, fixture, actual result and evidence for each check. All checks begin as NOT RUN.

- [ ] Every pilot tag resolves to one definition. All consumers display the approved key, label and unit under the same policy.
- [ ] Existing API clients, saved widgets, alarms, thresholds and device settings work with historical IDs.
- [ ] Native and vendor fixtures agree. Missing values, invalid types, unknown tags and cross-tenant associations fail safely.
- [ ] Duplicate replay remains idempotent. A late event uses its original mapping after a new template release.
- [ ] Site reports, global reports, scheduled reports, PDF and Excel retain approved headings, units, dates, totals and rounding. Verify cumulative resets and missing periods.
- [ ] Lost notifications, Config downtime, cold restart, corrupt snapshots and out-of-order revisions behave as designed.
- [ ] Mocked commands reject unknown capabilities, invalid arguments, expired requests and duplicate execution. No physical actuation occurs.
- [ ] Rehearse rollback after a new definition is created. Verify the edit survives and exactly one writer remains.

**Release record** — Capture BMS, Config, Event, Scheduler and QA reviewers, approved registry digest, template revision, rollout scope, monitoring owner, rollback owner and decision date. Block expansion on unexplained report differences, wrong device attribution or lost historical coverage.
