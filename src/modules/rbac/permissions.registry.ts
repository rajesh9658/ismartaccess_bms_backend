import { UserRole } from '../../generated/prisma';

export interface PermissionDefinition {
  code: string;
  name: string;
  category: string;
  description: string;
  implies: string[];
}

export const PERMISSION_DEFINITIONS: PermissionDefinition[] = [
  // User & Role Management
  {
    code: 'user:read',
    name: 'Read Users',
    category: 'user',
    description: 'View user profiles, search users, and list tenant users',
    implies: [],
  },
  {
    code: 'user:write',
    name: 'Manage Users',
    category: 'user',
    description: 'Create, update, delete users, reset passwords, and toggle active status',
    implies: ['user:read'],
  },
  {
    code: 'role:manage',
    name: 'Manage Custom Roles',
    category: 'role',
    description: 'Create, edit, delete, and clone custom tenant roles and permission mappings',
    implies: ['user:write', 'user:read'],
  },

  // Device & Telemetry Management
  {
    code: 'device:read',
    name: 'Read Devices & Telemetry',
    category: 'device',
    description: 'View device telemetry, device profiles, sensors, and status',
    implies: [],
  },
  {
    code: 'device:write',
    name: 'Manage Devices',
    category: 'device',
    description: 'Create, edit, calibrate devices, configure thresholds/settings/rules, and resync telemetry',
    implies: ['device:read'],
  },
  {
    code: 'device:control',
    name: 'Send Device Commands',
    category: 'device',
    description: 'Send actuator commands, toggle relays, reboot, and dispatch control signals to devices',
    implies: ['device:read'],
  },
  {
    code: 'device:delete',
    name: 'Delete Devices',
    category: 'device',
    description: 'Soft delete or permanently remove devices from the system',
    implies: ['device:write'],
  },
  {
    code: 'profile:manage',
    name: 'Manage Device Profiles',
    category: 'device',
    description: 'Create, update, and delete hardware device profiles and registers',
    implies: ['device:read'],
  },
  {
    code: 'tag:read',
    name: 'Read Tag Dictionary',
    category: 'device',
    description: 'View canonical tag dictionary, categories, and alias mappings',
    implies: [],
  },
  {
    code: 'template:read',
    name: 'Read Device Templates',
    category: 'device',
    description: 'View system and tenant device templates and tag bindings',
    implies: ['tag:read'],
  },
  {
    code: 'template:manage',
    name: 'Manage Device Templates',
    category: 'device',
    description: 'Create, clone, edit, and manage tags on tenant device templates',
    implies: ['template:read', 'tag:read'],
  },

  // Ticketing
  {
    code: 'ticket:read',
    name: 'Read Tickets',
    category: 'ticket',
    description: 'View incident and maintenance tickets and comments',
    implies: [],
  },
  {
    code: 'ticket:write',
    name: 'Create & Update Tickets',
    category: 'ticket',
    description: 'Create new tickets and add status comments',
    implies: ['ticket:read'],
  },
  {
    code: 'ticket:manage',
    name: 'Manage & Assign Tickets',
    category: 'ticket',
    description: 'Update ticket priority, assign tickets to technicians, and delete tickets',
    implies: ['ticket:write', 'ticket:read'],
  },

  // Reports
  {
    code: 'report:read',
    name: 'Read Reports',
    category: 'report',
    description: 'View saved and historical system reports',
    implies: [],
  },
  {
    code: 'report:generate',
    name: 'Generate Reports',
    category: 'report',
    description: 'Trigger ad-hoc report generation and export CSV/PDF',
    implies: ['report:read'],
  },
  {
    code: 'report:manage',
    name: 'Manage Report Templates',
    category: 'report',
    description: 'Save custom report configurations and delete saved reports',
    implies: ['report:generate', 'report:read'],
  },

  // Site, Building, Area & Zone Management
  {
    code: 'site:read',
    name: 'Read Sites & Hierarchy',
    category: 'site',
    description: 'View physical sites, buildings, floor areas, and zones',
    implies: [],
  },
  {
    code: 'site:manage',
    name: 'Manage Sites & Areas',
    category: 'site',
    description: 'Create, update, and delete sites, buildings, and physical floor areas',
    implies: ['site:read'],
  },
  {
    code: 'zone:manage',
    name: 'Manage Zones',
    category: 'site',
    description: 'Create, update, and delete geographic zones',
    implies: ['site:read'],
  },
  {
    code: 'area:manage',
    name: 'Manage Tenant Areas',
    category: 'site',
    description: 'Create, update, and delete logical tenant areas',
    implies: ['site:read'],
  },

  // Alarm System
  {
    code: 'alarm:read',
    name: 'Read Alarms',
    category: 'alarm',
    description: 'View active and historical system alarms',
    implies: [],
  },
  {
    code: 'alarm:write',
    name: 'Configure Alarms',
    category: 'alarm',
    description: 'Create and update alert thresholds and automation rules',
    implies: ['alarm:read'],
  },
  {
    code: 'alarm:ack',
    name: 'Acknowledge Alarms',
    category: 'alarm',
    description: 'Acknowledge, silence, and clear alarms',
    implies: ['alarm:read'],
  },

  // Dashboard & Widgets
  {
    code: 'dashboard:read',
    name: 'View Dashboards',
    category: 'dashboard',
    description: 'View dashboard metrics, charts, and telemetry widgets',
    implies: [],
  },
  {
    code: 'dashboard:write',
    name: 'Manage Dashboards',
    category: 'dashboard',
    description: 'Customize layout, add/edit widgets, and configure dashboard templates',
    implies: ['dashboard:read'],
  },

  // DG (Diesel Generator)
  {
    code: 'dg:read',
    name: 'Read DG Telemetry',
    category: 'dg',
    description: 'View DG operational parameters, run hours, and fuel levels',
    implies: [],
  },
  {
    code: 'dg:write',
    name: 'Control DG (UI)',
    category: 'dg',
    description: 'UI-level DG operations and parameter views',
    implies: ['dg:read'],
  },
  {
    code: 'dg:manage',
    name: 'Manage DG Operations',
    category: 'dg',
    description: 'Record DG run hours, fuel delivery logs, and battery maintenance',
    implies: ['dg:write', 'dg:read'],
  },

  // Energy & Power Metering
  {
    code: 'energy:read',
    name: 'Read Energy Meters',
    category: 'energy',
    description: 'View energy consumption, active power, and demand profiles',
    implies: [],
  },
  {
    code: 'energy:write',
    name: 'Configure Energy (UI)',
    category: 'energy',
    description: 'UI-level energy configurations and views',
    implies: ['energy:read'],
  },
  {
    code: 'energy:manage',
    name: 'Manage Energy Groups',
    category: 'energy',
    description: 'Create, update, and delete logical energy aggregation groups',
    implies: ['energy:write', 'energy:read'],
  },

  // HVAC, VRV & AC
  {
    code: 'hvac:read',
    name: 'Read HVAC & Climate',
    category: 'hvac',
    description: 'View chillers, AHUs, cooling towers, VRV, and AC status',
    implies: [],
  },
  {
    code: 'hvac:write',
    name: 'Control HVAC & Setpoints',
    category: 'hvac',
    description: 'Adjust temperature setpoints, fan speeds, and chiller schedules',
    implies: ['hvac:read'],
  },

  // Water Management
  {
    code: 'water:read',
    name: 'Read Water Systems',
    category: 'water',
    description: 'View underground / overhead tank levels, flow rates, and water quality',
    implies: [],
  },
  {
    code: 'water:write',
    name: 'Control Water Systems',
    category: 'water',
    description: 'Operate water pumps and motorized valves',
    implies: ['water:read'],
  },

  // Motors
  {
    code: 'motor:read',
    name: 'Read Motors',
    category: 'motor',
    description: 'View motor status, vibration, current, and run hours',
    implies: [],
  },
  {
    code: 'motor:write',
    name: 'Control Motors',
    category: 'motor',
    description: 'Start/stop motors and set operational modes',
    implies: ['motor:read'],
  },

  // LT Panel
  {
    code: 'ltpanel:read',
    name: 'Read LT Panels',
    category: 'ltpanel',
    description: 'View breaker status, bus voltage, and feeder load',
    implies: [],
  },
  {
    code: 'ltpanel:write',
    name: 'Control LT Panels',
    category: 'ltpanel',
    description: 'Configure breakers and feeder thresholds',
    implies: ['ltpanel:read'],
  },

  // Transformer
  {
    code: 'transformer:read',
    name: 'Read Transformers',
    category: 'transformer',
    description: 'View winding/oil temperatures, tap positions, and loading',
    implies: [],
  },
  {
    code: 'transformer:write',
    name: 'Configure Transformers',
    category: 'transformer',
    description: 'Set temperature alert limits and transformer parameters',
    implies: ['transformer:read'],
  },

  // Fire Safety
  {
    code: 'fire:read',
    name: 'Read Fire Systems',
    category: 'fire',
    description: 'View fire alarm panels, smoke detectors, and jockey pumps',
    implies: [],
  },
  {
    code: 'fire:write',
    name: 'Control Fire Panels',
    category: 'fire',
    description: 'Silence, reset, and test fire alarm systems',
    implies: ['fire:read'],
  },

  // Daily DPR
  {
    code: 'dpr:read',
    name: 'Read Daily DPR',
    category: 'dpr',
    description: 'View daily plant progress reports and checklists',
    implies: [],
  },
  {
    code: 'dpr:write',
    name: 'Submit Daily DPR',
    category: 'dpr',
    description: 'Fill, submit, and approve daily plant operational reports',
    implies: ['dpr:read'],
  },

  // Service History
  {
    code: 'service:read',
    name: 'Read Service History',
    category: 'service',
    description: 'View equipment servicing, breakdown history, and repair logs',
    implies: [],
  },
  {
    code: 'service:write',
    name: 'Record Service History',
    category: 'service',
    description: 'Log vendor service visits, part replacements, and repairs',
    implies: ['service:read'],
  },

  // Maintenance
  {
    code: 'maintenance:read',
    name: 'Read Maintenance Schedules',
    category: 'maintenance',
    description: 'View scheduled preventive maintenance and calibration routines',
    implies: [],
  },
  {
    code: 'maintenance:write',
    name: 'Configure Maintenance',
    category: 'maintenance',
    description: 'Create and update preventive maintenance tasks and schedules',
    implies: ['maintenance:read'],
  },

  // AQI (Air Quality)
  {
    code: 'aqi:read',
    name: 'Read AQI Monitors',
    category: 'aqi',
    description: 'View PM2.5, PM10, CO2, TVOC, temperature, and humidity sensors',
    implies: [],
  },
  {
    code: 'aqi:write',
    name: 'Configure AQI Ranges',
    category: 'aqi',
    description: 'Configure AQI warning thresholds and acceptable ranges',
    implies: ['aqi:read'],
  },

  // Asset Tree
  {
    code: 'asset:read',
    name: 'Read Asset Hierarchy',
    category: 'asset',
    description: 'View physical and logical asset tree',
    implies: [],
  },
  {
    code: 'asset:write',
    name: 'Manage Asset Hierarchy',
    category: 'asset',
    description: 'Create, move, update, and delete equipment in the asset hierarchy',
    implies: ['asset:read'],
  },

  // Config Engine Granular Capabilities
  {
    code: 'config.read',
    name: 'Read Config Engine',
    category: 'config_engine',
    description: 'View gateways, drafts, catalogs, and release metadata in Config Engine',
    implies: [],
  },
  {
    code: 'gateway.claim',
    name: 'Claim Gateways',
    category: 'config_engine',
    description: 'Claim hardware gateways into an assigned site',
    implies: ['config.read'],
  },
  {
    code: 'gateway.configure',
    name: 'Configure Gateways',
    category: 'config_engine',
    description: 'Draft and edit gateway device/module configuration in Config Engine',
    implies: ['config.read'],
  },
  {
    code: 'gateway.approve',
    name: 'Approve Gateway Configurations',
    category: 'config_engine',
    description: 'Approve drafted gateway configurations for deployment',
    implies: ['config.read'],
  },
  {
    code: 'credential.manage',
    name: 'Manage Config Engine Credentials',
    category: 'config_engine',
    description: 'Issue, rotate, and revoke gateway/device credentials',
    implies: ['config.read'],
  },
  {
    code: 'catalog.manage',
    name: 'Manage Config Engine Catalog',
    category: 'config_engine',
    description: 'Create and edit device profiles, templates, and tag definitions',
    implies: ['config.read'],
  },
  {
    code: 'release.publish',
    name: 'Publish Config Releases',
    category: 'config_engine',
    description: 'Publish approved gateway configuration releases',
    implies: ['config.read'],
  },
  {
    code: 'release.rollback',
    name: 'Rollback Config Releases',
    category: 'config_engine',
    description: 'Roll back published gateway configuration releases',
    implies: ['config.read'],
  },
  {
    code: 'tag.global.manage',
    name: 'Manage Global Tag Dictionary',
    category: 'config_engine',
    description: 'Create, edit, and deprecate global canonical tags across all tenants in Config Engine',
    implies: ['config.read', 'catalog.manage'],
  },
];

export const PERMISSION_MAP = new Map<string, PermissionDefinition>(
  PERMISSION_DEFINITIONS.map(p => [p.code, p])
);

export const ALL_PERMISSION_CODES: Set<string> = new Set(
  PERMISSION_DEFINITIONS.map(p => p.code)
);

export function isValidPermissionCode(code: string): boolean {
  return ALL_PERMISSION_CODES.has(code);
}

/**
 * Expand a list of permission codes to include all implied codes.
 */
export function expandPermissions(codes: string[]): string[] {
  if (codes.includes('*')) return ['*'];

  const expanded = new Set<string>();

  function addWithImplies(code: string) {
    if (expanded.has(code)) return;
    expanded.add(code);
    const def = PERMISSION_MAP.get(code);
    if (def && Array.isArray(def.implies)) {
      for (const implied of def.implies) {
        addWithImplies(implied);
      }
    }
  }

  for (const code of codes) {
    addWithImplies(code);
  }

  return Array.from(expanded);
}

export const CONFIG_ENGINE_PERMISSION_CODES = [
  'config.read',
  'gateway.claim',
  'gateway.configure',
  'gateway.approve',
  'credential.manage',
  'catalog.manage',
  'release.publish',
  'release.rollback',
] as const;

export const CONFIG_ENGINE_SUPER_ADMIN_PERMISSION_CODES = [
  ...CONFIG_ENGINE_PERMISSION_CODES,
  'tag.global.manage',
] as const;

const CONFIG_ENGINE_ROLE_TIERS: Partial<Record<UserRole, readonly string[]>> = {
  SUPER_ADMIN: CONFIG_ENGINE_SUPER_ADMIN_PERMISSION_CODES,
  ADMIN: CONFIG_ENGINE_PERMISSION_CODES,
  MANAGER: ['config.read', 'gateway.claim', 'gateway.configure', 'gateway.approve', 'release.publish', 'release.rollback'],
  ZONE_MANAGER: ['config.read', 'gateway.claim', 'gateway.configure', 'gateway.approve'],
  AREA_MANAGER: ['config.read', 'gateway.claim', 'gateway.configure', 'gateway.approve'],
  SITE_INCHARGE: ['config.read', 'gateway.claim', 'gateway.configure', 'gateway.approve'],
  INSTALLER: ['config.read', 'gateway.claim', 'gateway.configure'],
  OPERATOR: ['config.read'],
  ZONE_OPERATOR: ['config.read'],
  AREA_OPERATOR: ['config.read'],
  SITE_OPERATOR: ['config.read'],
  VIEWER: ['config.read'],
  ZONE_VIEWER: ['config.read'],
  AREA_VIEWER: ['config.read'],
  SITE_VIEWER: ['config.read'],
};

/**
 * Full effective permission set emitted for SUPER_ADMIN across auth, profile, and token introspection.
 */
export function getSuperAdminPermissions(): string[] {
  return Array.from(
    new Set(['*', ...ALL_PERMISSION_CODES, ...CONFIG_ENGINE_SUPER_ADMIN_PERMISSION_CODES])
  );
}

/**
 * Derive fine-grained Config Engine capabilities from the user's BMS role and resolved permissions.
 * Additive: never replaces coarse BMS permission codes.
 */
export function deriveConfigEnginePermissions(
  role: string | undefined,
  resolvedPermissions: readonly string[]
): string[] {
  const out = new Set<string>();

  if (resolvedPermissions.includes('*') || role === UserRole.SUPER_ADMIN) {
    CONFIG_ENGINE_SUPER_ADMIN_PERMISSION_CODES.forEach((c) => out.add(c));
    return Array.from(out);
  }

  if (role && role in CONFIG_ENGINE_ROLE_TIERS) {
    for (const cap of CONFIG_ENGINE_ROLE_TIERS[role as UserRole] || []) {
      out.add(cap);
    }
  }

  for (const perm of resolvedPermissions) {
    if ((CONFIG_ENGINE_SUPER_ADMIN_PERMISSION_CODES as readonly string[]).includes(perm)) {
      out.add(perm);
    }
    if (perm === 'site:read' || perm === 'device:read' || perm === 'template:read' || perm === 'tag:read' || perm === 'asset:read') {
      out.add('config.read');
    }
    if (perm === 'device:write') {
      out.add('config.read');
      out.add('gateway.claim');
      out.add('gateway.configure');
    }
    if (perm === 'site:manage') {
      out.add('config.read');
      out.add('gateway.approve');
    }
    if (perm === 'role:manage') {
      out.add('config.read');
      out.add('credential.manage');
    }
    if (perm === 'profile:manage' || perm === 'template:manage') {
      out.add('config.read');
      out.add('catalog.manage');
    }
  }

  return Array.from(out);
}

const BASE_OPERATIONAL_READS = [
  'site:read',
  'device:read',
  'energy:read',
  'dg:read',
  'aqi:read',
  'asset:read',
  'alarm:read',
  'dashboard:read',
  'ticket:read',
  'report:read',
  'hvac:read',
  'water:read',
  'motor:read',
  'ltpanel:read',
  'transformer:read',
  'fire:read',
  'dpr:read',
  'service:read',
  'maintenance:read',
];

const MANAGER_PERMISSIONS = [
  ...BASE_OPERATIONAL_READS,
  'device:write',
  'device:control',
  'ticket:write',
  'ticket:manage',
  'report:generate',
  'alarm:ack',
  'dg:write',
  'asset:write',
  'dashboard:write',
];

const OPERATOR_PERMISSIONS = [
  ...BASE_OPERATIONAL_READS,
  'device:control',
  'ticket:write',
  'alarm:ack',
];

const VIEWER_PERMISSIONS = [
  ...BASE_OPERATIONAL_READS,
];

const INSTALLER_PERMISSIONS = [
  'site:read',
  'asset:read',
  'asset:write',
  'device:read',
  'device:write',
  'device:control',
  'ticket:read',
  'ticket:write',
  'alarm:read',
  'dashboard:read',
];

/**
 * Predefined Roles Baseline Definition (All 15 UserRole enum values)
 * Deliberately defined with non-breaking reads (minimum site:read) and explicit functional tiers
 */
export const PREDEFINED_ROLES_CONFIG: Record<
  UserRole,
  {
    name: string;
    description: string;
    permissions: string[];
  }
> = {
  SUPER_ADMIN: {
    name: 'SUPER_ADMIN',
    description: 'System Super Administrator with full global bypass access',
    permissions: ['*'],
  },
  ADMIN: {
    name: 'ADMIN',
    description: 'Tenant Administrator with full access to tenant resources and custom role management',
    permissions: [
      'user:read',
      'user:write',
      'role:manage',
      'site:read',
      'site:manage',
      'zone:manage',
      'area:manage',
      'profile:manage',
      'tag:read',
      'template:read',
      'template:manage',
      'device:read',
      'device:write',
      'device:control',
      'device:delete',
      'ticket:read',
      'ticket:write',
      'ticket:manage',
      'report:read',
      'report:generate',
      'report:manage',
      'alarm:read',
      'alarm:write',
      'alarm:ack',
      'dashboard:read',
      'dashboard:write',
      'dg:read',
      'dg:write',
      'dg:manage',
      'energy:read',
      'energy:write',
      'energy:manage',
      'aqi:read',
      'aqi:write',
      'asset:read',
      'asset:write',
      'hvac:read',
      'hvac:write',
      'water:read',
      'water:write',
      'motor:read',
      'motor:write',
      'ltpanel:read',
      'ltpanel:write',
      'transformer:read',
      'transformer:write',
      'fire:read',
      'fire:write',
      'dpr:read',
      'dpr:write',
      'service:read',
      'service:write',
      'maintenance:read',
      'maintenance:write',
    ],
  },
  MANAGER: {
    name: 'MANAGER',
    description: 'Operations Manager with cross-site operational access',
    permissions: MANAGER_PERMISSIONS,
  },
  OPERATOR: {
    name: 'OPERATOR',
    description: 'Building Operator with telemetry reading, ticket reporting, and alarm monitoring',
    permissions: OPERATOR_PERMISSIONS,
  },
  VIEWER: {
    name: 'VIEWER',
    description: 'Read-only observer for telemetry and reports',
    permissions: VIEWER_PERMISSIONS,
  },

  // 10 Scoped Roles (Functionally mapped to Manager / Operator / Viewer tiers, restricted spatially in Part B)
  ZONE_MANAGER: {
    name: 'ZONE_MANAGER',
    description: 'Zone-scoped operations manager',
    permissions: MANAGER_PERMISSIONS,
  },
  ZONE_OPERATOR: {
    name: 'ZONE_OPERATOR',
    description: 'Zone-scoped building operator',
    permissions: OPERATOR_PERMISSIONS,
  },
  ZONE_VIEWER: {
    name: 'ZONE_VIEWER',
    description: 'Zone-scoped observer',
    permissions: VIEWER_PERMISSIONS,
  },
  AREA_MANAGER: {
    name: 'AREA_MANAGER',
    description: 'Area-scoped operations manager',
    permissions: MANAGER_PERMISSIONS,
  },
  AREA_OPERATOR: {
    name: 'AREA_OPERATOR',
    description: 'Area-scoped building operator',
    permissions: OPERATOR_PERMISSIONS,
  },
  AREA_VIEWER: {
    name: 'AREA_VIEWER',
    description: 'Area-scoped observer',
    permissions: VIEWER_PERMISSIONS,
  },
  SITE_INCHARGE: {
    name: 'SITE_INCHARGE',
    description: 'Site supervisor in charge',
    permissions: MANAGER_PERMISSIONS,
  },
  SITE_OPERATOR: {
    name: 'SITE_OPERATOR',
    description: 'Site-level equipment operator',
    permissions: OPERATOR_PERMISSIONS,
  },
  SITE_VIEWER: {
    name: 'SITE_VIEWER',
    description: 'Site-level read-only observer',
    permissions: VIEWER_PERMISSIONS,
  },
  INSTALLER: {
    name: 'INSTALLER',
    description: 'Field device installer and technician',
    permissions: INSTALLER_PERMISSIONS,
  },
};
