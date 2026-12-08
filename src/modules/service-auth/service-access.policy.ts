export const SERVICE_IDENTITIES = [
  'CONFIG_ENGINE',
  'SCHEDULER_ENGINE',
  'EVENT_ENGINE',
] as const;

export type ServiceIdentityName = (typeof SERVICE_IDENTITIES)[number];

export interface ServiceEndpointPolicy {
  id: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  pathPattern: string;
  allowedServices: readonly ServiceIdentityName[];
  requiredScopes: readonly string[];
  description: string;
}

/**
 * Explicit BMS permission codes permitted per calling service identity.
 * Wildcard '*' is strictly disallowed for service API keys.
 */
export const ALLOWED_SCOPES_BY_SERVICE: Record<ServiceIdentityName, readonly string[]> = {
  CONFIG_ENGINE: [
    'site:read',
    'asset:read',
    'device:read',
    'device:write',
    'template:read',
    'tag:read',
    'config.read',
    'gateway.claim',
    'gateway.configure',
    'gateway.approve',
    'credential.manage',
    'catalog.manage',
    'release.publish',
    'release.rollback',
  ],
  SCHEDULER_ENGINE: ['site:read', 'device:read', 'device:write', 'device:control'],
  EVENT_ENGINE: ['site:read', 'device:read', 'device:write', 'aqi:read'],
};

const POLICY_DEFINITIONS: readonly ServiceEndpointPolicy[] = [
  // Internal token introspection (Config Engine & Event Engine)
  {
    id: 'internal.auth.introspect',
    method: 'POST',
    pathPattern: '/api/v1/internal/auth/introspect',
    allowedServices: ['CONFIG_ENGINE', 'EVENT_ENGINE'],
    requiredScopes: [],
    description: 'Introspect a user bearer JWT or service credential for Config Engine / Event Engine authorization',
  },

  // Location & Site hierarchy
  {
    id: 'locations.tree.read',
    method: 'GET',
    pathPattern: '/api/v1/locations/tree',
    allowedServices: ['CONFIG_ENGINE', 'SCHEDULER_ENGINE', 'EVENT_ENGINE'],
    requiredScopes: ['site:read'],
    description: 'Resolve authorized Company -> Tenant -> Zone -> TenantArea -> Site -> Asset tree',
  },
  {
    id: 'sites.list',
    method: 'GET',
    pathPattern: '/api/v1/sites',
    allowedServices: ['CONFIG_ENGINE', 'SCHEDULER_ENGINE', 'EVENT_ENGINE'],
    requiredScopes: ['site:read'],
    description: 'List active sites within granted tenant/site scope',
  },
  {
    id: 'sites.filter',
    method: 'GET',
    pathPattern: '/api/v1/sites/filter',
    allowedServices: ['CONFIG_ENGINE'],
    requiredScopes: ['site:read'],
    description: 'Filter accessible sites by hierarchy attributes',
  },
  {
    id: 'sites.read',
    method: 'GET',
    pathPattern: '/api/v1/sites/:siteId',
    allowedServices: ['CONFIG_ENGINE', 'SCHEDULER_ENGINE', 'EVENT_ENGINE'],
    requiredScopes: ['site:read'],
    description: 'Read a single site after tenant and site ownership validation',
  },
  {
    id: 'sites.hierarchy.read',
    method: 'GET',
    pathPattern: '/api/v1/sites/:siteId/hierarchy',
    allowedServices: ['CONFIG_ENGINE', 'EVENT_ENGINE'],
    requiredScopes: ['site:read'],
    description: 'Read site asset/building hierarchy',
  },

  // Assets (Config Engine)
  {
    id: 'assets.list',
    method: 'GET',
    pathPattern: '/api/v1/sites/:siteId/assets',
    allowedServices: ['CONFIG_ENGINE'],
    requiredScopes: ['asset:read'],
    description: 'List physical/equipment assets for an authorized site',
  },
  {
    id: 'assets.hierarchy.read',
    method: 'GET',
    pathPattern: '/api/v1/sites/:siteId/assets/hierarchy',
    allowedServices: ['CONFIG_ENGINE'],
    requiredScopes: ['asset:read'],
    description: 'Read asset subtree hierarchy for an authorized site',
  },
  {
    id: 'assets.read',
    method: 'GET',
    pathPattern: '/api/v1/assets/:assetId',
    allowedServices: ['CONFIG_ENGINE'],
    requiredScopes: ['asset:read'],
    description: 'Read a direct asset record after tenant/site ownership validation',
  },

  // Devices & Metadata
  {
    id: 'devices.list',
    method: 'GET',
    pathPattern: '/api/v1/sites/:siteId/devices',
    allowedServices: ['CONFIG_ENGINE', 'SCHEDULER_ENGINE', 'EVENT_ENGINE'],
    requiredScopes: ['device:read'],
    description: 'List devices inside an authorized site',
  },
  {
    id: 'devices.read',
    method: 'GET',
    pathPattern: '/api/v1/sites/:siteId/devices/:deviceId',
    allowedServices: ['CONFIG_ENGINE', 'SCHEDULER_ENGINE', 'EVENT_ENGINE'],
    requiredScopes: ['device:read'],
    description: 'Read device detail within an authorized site',
  },
  {
    id: 'devices.direct.read',
    method: 'GET',
    pathPattern: '/api/v1/devices/:id',
    allowedServices: ['CONFIG_ENGINE', 'SCHEDULER_ENGINE', 'EVENT_ENGINE'],
    requiredScopes: ['device:read'],
    description: 'Read device detail directly by ID or bmsDeviceId within tenant/site scope',
  },
  {
    id: 'devices.settings.read',
    method: 'GET',
    pathPattern: '/api/v1/sites/:siteId/devices/:deviceId/settings',
    allowedServices: ['CONFIG_ENGINE', 'EVENT_ENGINE'],
    requiredScopes: ['device:read'],
    description: 'Read device settings and module mappings',
  },
  {
    id: 'devices.update.patch',
    method: 'PATCH',
    pathPattern: '/api/v1/sites/:siteId/devices/:deviceId',
    allowedServices: ['CONFIG_ENGINE'],
    requiredScopes: ['device:write'],
    description: 'Update device configuration within an authorized site',
  },
  {
    id: 'devices.update.put',
    method: 'PUT',
    pathPattern: '/api/v1/sites/:siteId/devices/:deviceId',
    allowedServices: ['CONFIG_ENGINE'],
    requiredScopes: ['device:write'],
    description: 'Replace device configuration within an authorized site',
  },
  {
    id: 'devices.sync',
    method: 'POST',
    pathPattern: '/api/v1/sites/:siteId/devices/:deviceId/sync',
    allowedServices: ['CONFIG_ENGINE'],
    requiredScopes: ['device:write'],
    description: 'Synchronize device metadata and modules with Config Engine',
  },
  {
    id: 'devices.settings.write',
    method: 'PUT',
    pathPattern: '/api/v1/sites/:siteId/devices/:deviceId/settings',
    allowedServices: ['CONFIG_ENGINE'],
    requiredScopes: ['device:write'],
    description: 'Update device settings and field mappings',
  },
  {
    id: 'devices.thresholds.write',
    method: 'PATCH',
    pathPattern: '/api/v1/sites/:siteId/devices/:deviceId/thresholds',
    allowedServices: ['CONFIG_ENGINE'],
    requiredScopes: ['device:write'],
    description: 'Update device warning/critical thresholds',
  },

  // Profiles, Templates & Tags (Config Engine)
  {
    id: 'profiles.list',
    method: 'GET',
    pathPattern: '/api/v1/profiles',
    allowedServices: ['CONFIG_ENGINE'],
    requiredScopes: ['device:read'],
    description: 'List shared device category profiles',
  },
  {
    id: 'profiles.read',
    method: 'GET',
    pathPattern: '/api/v1/profiles/:profileId',
    allowedServices: ['CONFIG_ENGINE'],
    requiredScopes: ['device:read'],
    description: 'Read a single device category profile',
  },
  {
    id: 'templates.list',
    method: 'GET',
    pathPattern: '/api/v1/device-templates',
    allowedServices: ['CONFIG_ENGINE'],
    requiredScopes: ['template:read'],
    description: 'List system and owning-tenant device templates',
  },
  {
    id: 'templates.read',
    method: 'GET',
    pathPattern: '/api/v1/device-templates/:id',
    allowedServices: ['CONFIG_ENGINE'],
    requiredScopes: ['template:read'],
    description: 'Read a device template belonging to system or owning tenant',
  },
  {
    id: 'tags.list',
    method: 'GET',
    pathPattern: '/api/v1/tags',
    allowedServices: ['CONFIG_ENGINE'],
    requiredScopes: ['tag:read'],
    description: 'Read canonical telemetry tag dictionary and aliases',
  },

  // Rules
  {
    id: 'devices.rules.list',
    method: 'GET',
    pathPattern: '/api/v1/sites/:siteId/devices/:deviceId/rules',
    allowedServices: ['CONFIG_ENGINE', 'SCHEDULER_ENGINE'],
    requiredScopes: ['device:read'],
    description: 'List device automation/schedule rules',
  },
  {
    id: 'devices.rules.read',
    method: 'GET',
    pathPattern: '/api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId',
    allowedServices: ['CONFIG_ENGINE', 'SCHEDULER_ENGINE'],
    requiredScopes: ['device:read'],
    description: 'Read a single device rule and field parameters',
  },
  {
    id: 'devices.rules.bulkSync',
    method: 'POST',
    pathPattern: '/api/v1/sites/:siteId/devices/:deviceId/rules/sync',
    allowedServices: ['CONFIG_ENGINE'],
    requiredScopes: ['device:write'],
    description: 'Sync device rules catalog for a device',
  },
  {
    id: 'devices.rules.sync',
    method: 'POST',
    pathPattern: '/api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId/sync',
    allowedServices: ['CONFIG_ENGINE', 'SCHEDULER_ENGINE'],
    requiredScopes: ['device:write'],
    description: 'Sync a specific device rule payload upstream',
  },
  {
    id: 'devices.rules.syncFields',
    method: 'POST',
    pathPattern: '/api/v1/sites/:siteId/devices/:deviceId/rules/:ruleId/sync-with-fields',
    allowedServices: ['CONFIG_ENGINE', 'SCHEDULER_ENGINE'],
    requiredScopes: ['device:write'],
    description: 'Sync a device rule by field names',
  },

  // Commands (Scheduler Engine)
  {
    id: 'commands.send',
    method: 'POST',
    pathPattern: '/api/v1/sites/:siteId/devices/:deviceId/commands',
    allowedServices: ['SCHEDULER_ENGINE'],
    requiredScopes: ['device:control'],
    description: 'Dispatch an automated/scheduled control command to a device',
  },
  {
    id: 'commands.list',
    method: 'GET',
    pathPattern: '/api/v1/sites/:siteId/devices/:deviceId/commands',
    allowedServices: ['SCHEDULER_ENGINE'],
    requiredScopes: ['device:read'],
    description: 'Read command history for an authorized device',
  },
  {
    id: 'commands.read',
    method: 'GET',
    pathPattern: '/api/v1/sites/:siteId/devices/:deviceId/commands/:commandId',
    allowedServices: ['SCHEDULER_ENGINE'],
    requiredScopes: ['device:read'],
    description: 'Read single command outcome/status for reconciliation',
  },

  // Live Events, Telemetry Snapshots & Resync
  {
    id: 'events.live',
    method: 'GET',
    pathPattern: '/api/v1/sites/:siteId/devices/:deviceId/live',
    allowedServices: ['EVENT_ENGINE'],
    requiredScopes: ['device:read'],
    description: 'Read live fields with profile and settings metadata',
  },
  {
    id: 'events.latest',
    method: 'GET',
    pathPattern: '/api/v1/sites/:siteId/devices/:deviceId/events/latest',
    allowedServices: ['EVENT_ENGINE'],
    requiredScopes: ['device:read'],
    description: 'Read latest formatted device events',
  },
  {
    id: 'events.latestAlias',
    method: 'GET',
    pathPattern: '/api/v1/sites/:siteId/devices/:deviceId/latest',
    allowedServices: ['EVENT_ENGINE'],
    requiredScopes: ['device:read'],
    description: 'Read latest formatted device events (alias)',
  },
  {
    id: 'events.recentSite',
    method: 'GET',
    pathPattern: '/api/v1/sites/:siteId/recent_events',
    allowedServices: ['EVENT_ENGINE'],
    requiredScopes: ['device:read'],
    description: 'Read paginated recent events for an authorized site',
  },
  {
    id: 'events.recentDevices',
    method: 'GET',
    pathPattern: '/api/v1/sites/:siteId/devices/recent_events',
    allowedServices: ['EVENT_ENGINE'],
    requiredScopes: ['device:read'],
    description: 'Read paginated recent events under site devices route',
  },
  {
    id: 'telemetry.snapshots.read',
    method: 'GET',
    pathPattern: '/api/v1/sites/:siteId/devices/:deviceId/telemetry/snapshots',
    allowedServices: ['SCHEDULER_ENGINE', 'EVENT_ENGINE'],
    requiredScopes: ['device:read'],
    description: 'Read rolled-up telemetry snapshots for a device',
  },
  {
    id: 'telemetry.energySummary.read',
    method: 'GET',
    pathPattern: '/api/v1/sites/:siteId/telemetry/energy-summary',
    allowedServices: ['SCHEDULER_ENGINE'],
    requiredScopes: ['device:read'],
    description: 'Read site energy summary from daily snapshots',
  },
  {
    id: 'telemetry.site.resync',
    method: 'POST',
    pathPattern: '/api/v1/sites/:siteId/telemetry/resync',
    allowedServices: ['SCHEDULER_ENGINE'],
    requiredScopes: ['device:write'],
    description: 'Trigger site-scoped snapshot telemetry resync',
  },
  {
    id: 'telemetry.device.resync',
    method: 'POST',
    pathPattern: '/api/v1/sites/:siteId/devices/:deviceId/telemetry/resync',
    allowedServices: ['SCHEDULER_ENGINE', 'EVENT_ENGINE'],
    requiredScopes: ['device:write'],
    description: 'Trigger device-scoped snapshot telemetry resync',
  },
  {
    id: 'aqi.deviation.read',
    method: 'GET',
    pathPattern: '/api/v1/sites/:siteId/aqi-deviation-range',
    allowedServices: ['EVENT_ENGINE'],
    requiredScopes: ['aqi:read'],
    description: 'Read site AQI temperature deviation band configuration',
  },
];

export const SERVICE_ENDPOINT_POLICIES: Readonly<Record<string, ServiceEndpointPolicy>> = Object.fromEntries(
  POLICY_DEFINITIONS.map((policy) => [policy.id, policy])
);

export const ALL_SERVICE_ENDPOINT_POLICIES: readonly ServiceEndpointPolicy[] = POLICY_DEFINITIONS;

const RESERVED_DEVICE_LITERALS = new Set(['summary', 'from-template', 'templates', 'recent_events', 'events']);
const RESERVED_ASSET_LITERALS = new Set(['stats', 'types']);
const NUMERIC_ID_PARAMS = new Set([':siteId', ':deviceId', ':commandId', ':ruleId']);

function splitPath(rawUrl: string): string[] {
  const pathOnly = rawUrl.split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/';
  return pathOnly.split('/').filter(Boolean);
}

function matchPattern(pattern: string, target: string): { matched: boolean; literalScore: number } {
  const pSegs = splitPath(pattern);
  const tSegs = splitPath(target);
  if (pSegs.length !== tSegs.length) {
    return { matched: false, literalScore: -1 };
  }

  let literalScore = 0;
  for (let i = 0; i < pSegs.length; i++) {
    const p = pSegs[i];
    const t = decodeURIComponent(tSegs[i]);
    if (p.startsWith(':')) {
      if (!t) return { matched: false, literalScore: -1 };
      if (p === ':deviceId' && RESERVED_DEVICE_LITERALS.has(t)) {
        return { matched: false, literalScore: -1 };
      }
      if (p === ':assetId' && RESERVED_ASSET_LITERALS.has(t)) {
        return { matched: false, literalScore: -1 };
      }
      if (NUMERIC_ID_PARAMS.has(p) && !/^\d+$/.test(t)) {
        return { matched: false, literalScore: -1 };
      }
      continue;
    }
    if (p !== t) {
      return { matched: false, literalScore: -1 };
    }
    literalScore += 1;
  }

  return { matched: true, literalScore };
}

export function findMatchingServicePolicy(method: string, requestUrl: string): ServiceEndpointPolicy | null {
  const upperMethod = method.toUpperCase();
  let best: ServiceEndpointPolicy | null = null;
  let bestScore = -1;

  for (const policy of POLICY_DEFINITIONS) {
    if (policy.method !== upperMethod) continue;
    const { matched, literalScore } = matchPattern(policy.pathPattern, requestUrl);
    if (matched && literalScore > bestScore) {
      best = policy;
      bestScore = literalScore;
    }
  }

  return best;
}

export function isServiceScopeAllowedForIdentity(
  serviceIdentity: ServiceIdentityName,
  scope: string
): boolean {
  if (!scope || scope === '*' || scope.endsWith(':*')) {
    return false;
  }
  return ALLOWED_SCOPES_BY_SERVICE[serviceIdentity].includes(scope);
}

export function hasExplicitScope(grantedPermissions: readonly string[], requiredScope: string): boolean {
  if (!requiredScope || requiredScope === '*') return false;
  return grantedPermissions.some((granted) => granted !== '*' && !granted.endsWith(':*') && granted === requiredScope);
}
