# Inbound Service-to-Service API Key Access Matrix

This document defines how internal platform engines (**Config Engine**, **Scheduler Engine**, and **Device Event Engine**) authenticate to `ismartaccess_bms_backend`, how keys are issued/rotated/revoked, and which endpoints each service is permitted to access.

---

## 1. Authentication & Authorization Contract

- **Header:** `X-API-Key: <raw-secret>` ([authenticate.ts](../src/common/middleware/authenticate.ts))
  - Bearer JWT auth (`Authorization: Bearer <jwt>`) and legacy user `ApiKey` rows (`serviceIdentity = null`) remain backward-compatible.
- **Secret Storage & Redaction:**
  - Secret format: `bms_cfg_<token>` (`CONFIG_ENGINE`), `bms_sch_<token>` (`SCHEDULER_ENGINE`), `bms_evt_<token>` (`EVENT_ENGINE`), `bms_key_<token>` (legacy/user).
  - The raw secret is returned **once** on issue/rotate. PostgreSQL stores only `key` (16-char non-secret prefix) and `hash` (64-char SHA-256 hex verifier) in `api_keys` ([core.prisma](../prisma/schema/core.prisma)).
  - Raw keys and `X-API-Key` headers are redacted in logs via [log-redaction.ts](../src/common/utils/log-redaction.ts).
- **Status Codes:**
  - **`401 Unauthorized`**: Missing/malformed/unknown key (`API_KEY_INVALID`), expired key (`API_KEY_EXPIRED`), revoked key (`API_KEY_REVOKED`), inactive tenant (`TENANT_INACTIVE`), or inactive user (`ACCOUNT_INACTIVE`).
  - **`403 Forbidden`**: Unapproved route (`SERVICE_ENDPOINT_FORBIDDEN` — deny by default), disallowed calling service (`SERVICE_IDENTITY_FORBIDDEN`), missing operation scope (`INSUFFICIENT_SCOPE`), or target site/device/tenant outside granted scope (`FORBIDDEN_SITE_ACCESS`, `FORBIDDEN_DEVICE_ACCESS`, `FORBIDDEN_TENANT_ACCESS`).

---

## 2. Calling Identities & Allowed Scopes

Wildcard scopes (`*`, `*:*`) are strictly disallowed on service keys. Every key must bind to an active `tenantId`, explicit `siteIds` (or `allTenantSites: true`), and a subset of scopes allowed for its identity ([service-access.policy.ts](../src/modules/service-auth/service-access.policy.ts)):

| Service Identity | Key Prefix | Distinct Principal ID | Permitted Scopes |
|---|---|---|---|
| `CONFIG_ENGINE` | `bms_cfg_` | `svc:<apiKeyId>` | `site:read`, `asset:read`, `device:read`, `device:write`, `template:read`, `tag:read` |
| `SCHEDULER_ENGINE` | `bms_sch_` | `svc:<apiKeyId>` | `site:read`, `device:read`, `device:write`, `device:control` |
| `EVENT_ENGINE` | `bms_evt_` | `svc:<apiKeyId>` | `site:read`, `device:read`, `device:write`, `aqi:read` |

### Location & Ownership Enforcement
1. `AccessScopeResolver` resolves `svc:<apiKeyId>` strictly from active `api_keys` (`tenantId`, `siteIds`, `allTenantSites`), defaulting to empty access (`[]`) if unset or inactive.
2. `GET /api/v1/locations/tree` rejects cross-tenant/cross-company query parameters with `403` and filters the returned hierarchy tree through [LocationService](../src/modules/location/location.service.ts).
3. Scoped resource guards (`requireSiteAccess`, `requireDeviceAccess`, `requireAssetAccess`) verify resource ownership within the key's `tenantId` and `siteIds`.

---

## 3. Admin Key Lifecycle (`/api/v1/api-keys`)

Key management endpoints accept user JWT auth with `role:manage` (never callable via service API keys):

- `POST /api/v1/api-keys` — Issue a key; restricts non-SuperAdmin issuers to their own `tenantId`, their own held permissions, and sites within their `AccessScopeResolver` scope (`allTenantSites` disallowed for location-restricted managers).
- `GET /api/v1/api-keys` — List administrable keys (`hash` omitted, `keyPrefix` only).
- `POST /api/v1/api-keys/:id/rotate` — Creates replacement key and caps previous key expiration to `overlapSeconds` (`0..86400`, default `300s`; `0` revokes immediately).
- `POST /api/v1/api-keys/:id/revoke` (`DELETE /api/v1/api-keys/:id`) — Immediately revokes the key and invalidates cached scope.

---

## 4. Caller → BMS Endpoint → Scope Matrix

> **Deny by default:** Any endpoint not listed below (including `/api/v1/auth/*`, `/api/v1/api-keys/*`, `/api/v1/users/*`, `/api/v1/roles/*`, `/api/v1/tenants/*`, `/api/v1/companies/*`, `/api/v1/resync-event-stats`, site create/update/delete, device create/delete, reports, tickets, and DG routes) returns `403 SERVICE_ENDPOINT_FORBIDDEN`.

| Endpoint | Method | Callers Permitted | Required Scope | Site / Ownership Guard |
|---|---|---|---|---|
| `/api/v1/locations/tree` | `GET` | `CONFIG_ENGINE`, `SCHEDULER_ENGINE`, `EVENT_ENGINE` | `site:read` | `LocationService` tenant + granted sites filter |
| `/api/v1/sites` | `GET` | `CONFIG_ENGINE`, `SCHEDULER_ENGINE`, `EVENT_ENGINE` | `site:read` | `SiteService.getAccessibleSites` (`tenantId` + `siteIds`) |
| `/api/v1/sites/filter` | `GET` | `CONFIG_ENGINE` | `site:read` | `SiteService.findAll` (`tenantId` + `siteIds`) |
| `/api/v1/sites/:siteId` | `GET` | `CONFIG_ENGINE`, `SCHEDULER_ENGINE`, `EVENT_ENGINE` | `site:read` | `requireSiteAccess()` |
| `/api/v1/sites/:siteId/hierarchy` | `GET` | `CONFIG_ENGINE`, `EVENT_ENGINE` | `site:read` | `requireSiteAccess()` |
| `/api/v1/sites/:siteId/assets` | `GET` | `CONFIG_ENGINE` | `asset:read` | `requireSiteAccess({ allowNavSite: true })` |
| `/api/v1/sites/:siteId/assets/hierarchy` | `GET` | `CONFIG_ENGINE` | `asset:read` | `requireSiteAccess({ allowNavSite: true })` |
| `/api/v1/sites/:siteId/devices` | `GET` | `CONFIG_ENGINE`, `SCHEDULER_ENGINE`, `EVENT_ENGINE` | `device:read` | `requireSiteAccess({ allowNavSite: true })` |
| `/api/v1/sites/:siteId/devices/:deviceId` | `GET` | `CONFIG_ENGINE`, `SCHEDULER_ENGINE`, `EVENT_ENGINE` | `device:read` | `requireDeviceAccess()` |
| `/api/v1/devices/:id` | `GET` | `CONFIG_ENGINE`, `SCHEDULER_ENGINE`, `EVENT_ENGINE` | `device:read` | `requireDeviceAccess()` |
| `/api/v1/sites/:siteId/devices/:deviceId/settings` | `GET` | `CONFIG_ENGINE`, `EVENT_ENGINE` | `device:read` | `requireDeviceAccess()` |
| `/api/v1/sites/:siteId/devices/:deviceId` | `PATCH` | `CONFIG_ENGINE` | `device:write` | `requireDeviceAccess()` |
| `/api/v1/sites/:siteId/devices/:deviceId` | `PUT` | `CONFIG_ENGINE` | `device:write` | `requireDeviceAccess()` |
| `/api/v1/sites/:siteId/devices/:deviceId/sync` | `POST` | `CONFIG_ENGINE` | `device:write` | `requireDeviceAccess()` |
| `/api/v1/sites/:siteId/devices/:deviceId/settings` | `PUT` | `CONFIG_ENGINE` | `device:write` | `requireDeviceAccess()` |
| `/api/v1/sites/:siteId/devices/:deviceId/thresholds` | `PATCH` | `CONFIG_ENGINE` | `device:write` | `requireDeviceAccess()` |
| `/api/v1/profiles` | `GET` | `CONFIG_ENGINE` | `device:read` | Authenticated catalog read |
| `/api/v1/profiles/:profileId` | `GET` | `CONFIG_ENGINE` | `device:read` | Authenticated catalog read |
| `/api/v1/device-templates` | `GET` | `CONFIG_ENGINE` | `template:read` | Filtered to system + key's `tenantId` |
| `/api/v1/device-templates/:id` | `GET` | `CONFIG_ENGINE` | `template:read` | System or key's `tenantId` (`404` other tenants) |
| `/api/v1/tags` | `GET` | `CONFIG_ENGINE` | `tag:read` | Authenticated catalog read |
| `/api/v1/sites/:siteId/devices/:deviceId/rules` | `GET` | `CONFIG_ENGINE`, `SCHEDULER_ENGINE` | `device:read` | `requireDeviceAccess()` |
| `/api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId` | `GET` | `CONFIG_ENGINE`, `SCHEDULER_ENGINE` | `device:read` | `requireDeviceAccess()` |
| `/api/v1/sites/:siteId/devices/:deviceId/rules/sync` | `POST` | `CONFIG_ENGINE` | `device:write` | `requireDeviceAccess()` |
| `/api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId/sync` | `POST` | `CONFIG_ENGINE`, `SCHEDULER_ENGINE` | `device:write` | `requireDeviceAccess()` |
| `/api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId/sync-with-fields` | `POST` | `CONFIG_ENGINE`, `SCHEDULER_ENGINE` | `device:write` | `requireDeviceAccess()` |
| `/api/v1/sites/:siteId/devices/:deviceId/commands` | `POST` | `SCHEDULER_ENGINE` | `device:control` | `requireDeviceAccess()` |
| `/api/v1/sites/:siteId/devices/:deviceId/commands` | `GET` | `SCHEDULER_ENGINE` | `device:read` | `requireDeviceAccess()` |
| `/api/v1/sites/:siteId/devices/:deviceId/commands/:commandId` | `GET` | `SCHEDULER_ENGINE` | `device:read` | `requireDeviceAccess()` |
| `/api/v1/sites/:siteId/devices/:deviceId/live` | `GET` | `EVENT_ENGINE` | `device:read` | `requireDeviceAccess()` |
| `/api/v1/sites/:siteId/devices/:deviceId/events/latest` | `GET` | `EVENT_ENGINE` | `device:read` | `requireDeviceAccess()` |
| `/api/v1/sites/:siteId/devices/:deviceId/latest` | `GET` | `EVENT_ENGINE` | `device:read` | `requireDeviceAccess()` |
| `/api/v1/sites/:siteId/recent_events` | `GET` | `EVENT_ENGINE` | `device:read` | `requireSiteAccess()` |
| `/api/v1/sites/:siteId/devices/recent_events` | `GET` | `EVENT_ENGINE` | `device:read` | `requireSiteAccess()` |
| `/api/v1/sites/:siteId/devices/:deviceId/telemetry/snapshots` | `GET` | `SCHEDULER_ENGINE`, `EVENT_ENGINE` | `device:read` | `requireDeviceAccess()` |
| `/api/v1/sites/:siteId/telemetry/energy-summary` | `GET` | `SCHEDULER_ENGINE` | `device:read` | `requireSiteAccess()` |
| `/api/v1/sites/:siteId/telemetry/resync` | `POST` | `SCHEDULER_ENGINE` | `device:write` | `requireSiteAccess()` |
| `/api/v1/sites/:siteId/devices/:deviceId/telemetry/resync` | `POST` | `SCHEDULER_ENGINE`, `EVENT_ENGINE` | `device:write` | `requireDeviceAccess()` |
| `/api/v1/sites/:siteId/aqi-deviation-range` | `GET` | `EVENT_ENGINE` | `aqi:read` | `requireSiteAccess()` |
