# Part B Required: Endpoints Requiring Location/Entity Resolvers

> [!CAUTION]
> **DO NOT SHIP PART A ALONE TO A SHARED OR MULTI-TENANT PRODUCTION ENVIRONMENT.**
> While Part A enforces role permission capabilities (WHAT a user can do), the endpoints listed below lack granular entity-level (`:siteId`, `:assetId`, or `:deviceId`) scoping or fall back to cross-site/cross-tenant queries.
> In Part B, every endpoint in this list must have its queries scoped through the Location/Device Resolver (`AccessibleSiteIds` / `AccessibleDeviceIds` / `AccessibleAssetIds`).

---

## Unscoped / Cross-Site Route Registry

### 1. Cross-Site Devices (`src/modules/device/device.routes.ts`)
Mounted at `/api/v1/devices`:
- `GET /api/v1/devices`: Lists devices across sites without site restriction.
- `POST /api/v1/devices/events/latest/batch`: Batch telemetry retrieval for arbitrary `bmsDeviceId` list.
- `GET /api/v1/devices/:deviceId/events/latest`: Direct telemetry retrieval by numeric device ID.
- `GET /api/v1/devices/:deviceId/latest`: Alias for direct telemetry retrieval.
- `GET /api/v1/devices/:id`: Direct device detail by numeric ID or `bmsDeviceId`.
- `PATCH /api/v1/devices/:id`: Direct device update without site-scoped parent parameter.

### 2. Standalone Widgets (`src/modules/device/widget/widget.routes.ts`)
Mounted at `/api/v1/widgets`:
- `GET /api/v1/widgets`: Global widget list.
- `POST /api/v1/widgets`: Create standalone widget.
- `GET /api/v1/widgets/:widgetId`: Get widget by ID.
- `PUT /api/v1/widgets/:widgetId`: Update widget by ID.
- `DELETE /api/v1/widgets/:widgetId`: Delete widget by ID.

### 3. Cross-Site Reports (`src/modules/reports/reports.routes.ts`)
Mounted at `/api/v1/reports`:
- `GET /api/v1/reports/energy`: Cross-site aggregate energy report.
- `GET /api/v1/reports/dg`: Cross-site aggregate DG report.
- `GET /api/v1/reports/temperature-humidity`: Cross-site aggregate climate report.

### 4. Cross-Site Assets (`src/modules/asset/asset.routes.ts`)
Mounted at `/api/v1/assets`:
- `GET /api/v1/assets/tree`: Full asset tree.
- `GET /api/v1/assets`: All assets across sites.
- `POST /api/v1/assets`: Create unparented or cross-site asset.
- `GET /api/v1/assets/:id`: Get asset by ID.
- `PATCH /api/v1/assets/:id`: Update asset by ID.
- `DELETE /api/v1/assets/:id`: Delete asset by ID.

### 5. Cross-Site Zones (`src/modules/zone/zone.routes.ts`)
Mounted at `/api/v1/zones`:
- `GET /api/v1/zones`: Lists zones across tenants when `tenantId` query param is omitted.
- `POST /api/v1/zones`: Create zone without `:tenantId` route parameter.
- `GET /api/v1/zones/:zoneId`: Get zone by ID.
- `PATCH /api/v1/zones/:zoneId`: Update zone by ID.
- `DELETE /api/v1/zones/:zoneId`: Delete zone by ID.
- `GET /api/v1/zones/:zoneId/hierarchy`: Get hierarchy by zone ID.
- `GET /api/v1/zones/:zoneId/stats`: Get stats by zone ID.
- `POST /api/v1/zones/:zoneId/reactivate`: Reactivate zone by ID.

### 6. Cross-Site Tenant Areas (`src/modules/tenant-area/tenant-area.routes.ts`)
Mounted at `/api/v1/areas`:
- `GET /api/v1/areas`: Lists tenant areas across zones/tenants when unparented.
- `POST /api/v1/areas`: Create area without `:tenantId` route parameter.
- `GET /api/v1/areas/:areaId`: Get area by ID.
- `PATCH /api/v1/areas/:areaId`: Update area by ID.
- `DELETE /api/v1/areas/:areaId`: Delete area by ID.

### 7. Device Profiles (`src/modules/profile/profile.routes.ts`)
Mounted at `/api/v1/profiles`:
- `GET /api/v1/profiles`: Global hardware device profile catalog.
- `POST /api/v1/profiles`: Create hardware profile.
- `GET /api/v1/profiles/:id`: Get profile by ID.
- `PATCH /api/v1/profiles/:id`: Update profile by ID.
- `DELETE /api/v1/profiles/:id`: Delete profile by ID.

### 8. Location Tree (`src/modules/location/location.routes.ts`)
Mounted at `/api/v1/locations`:
- `GET /api/v1/locations/tree`: Global location hierarchy tree.
- `GET /api/v1/locations`: Flat location nodes.
- `POST /api/v1/locations`: Create location node.
- `GET /api/v1/locations/:id`: Get location node by ID.
- `PATCH /api/v1/locations/:id`: Update location node by ID.
- `DELETE /api/v1/locations/:id`: Delete location node by ID.
- `POST /api/v1/locations/reorder`: Reorder location hierarchy.
- `POST /api/v1/locations/move`: Move location node.

### 9. User Scope Validation (`src/modules/user/user.service.ts`)
- `scopeType` and `scopeId` assigned during `POST /api/v1/users` and `PATCH /api/v1/users/:userId` are validated for existence, but **not yet constrained to the caller's authorized tenant or site hierarchy**. Part B must enforce that callers cannot scope users to sites or zones outside their own tenant.
