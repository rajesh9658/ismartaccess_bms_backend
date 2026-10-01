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
    description: 'Create, edit, calibrate, delete devices, control actuators, and manage widgets',
    implies: ['device:read'],
  },
  {
    code: 'profile:manage',
    name: 'Manage Device Profiles',
    category: 'device',
    description: 'Create, update, and delete hardware device profiles and registers',
    implies: ['device:read'],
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

/**
 * Predefined Roles Baseline Definition (All 15 UserRole enum values)
 * Baseline from AuthService.getUserPermissions + strictly necessary guard parity additions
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
      // Legacy baseline
      'user:read',
      'user:write',
      'device:read',
      'device:write',
      'report:read',
      'ticket:read',
      'ticket:write',
      // Guard parity additions
      'role:manage',
      'site:manage',
      'zone:manage',
      'area:manage',
      'profile:manage',
      'report:manage',
      'ticket:manage',
      'dg:manage',
      'energy:manage',
    ],
  },
  MANAGER: {
    name: 'MANAGER',
    description: 'Operations Manager with cross-site operational access',
    permissions: [
      'device:read',
      'device:write',
      'report:read',
      'ticket:read',
      'ticket:write',
    ],
  },
  OPERATOR: {
    name: 'OPERATOR',
    description: 'Building Operator with telemetry reading, ticket reporting, and alarm monitoring',
    permissions: ['device:read', 'report:read', 'ticket:read'],
  },
  VIEWER: {
    name: 'VIEWER',
    description: 'Read-only observer for telemetry and reports',
    permissions: ['device:read', 'report:read'],
  },

  // 10 Scoped Roles (Legacy Default Branch Quirk Preserved: exactly 'device:read')
  ZONE_MANAGER: {
    name: 'ZONE_MANAGER',
    description: 'Zone-scoped operations manager',
    permissions: ['device:read'],
  },
  ZONE_OPERATOR: {
    name: 'ZONE_OPERATOR',
    description: 'Zone-scoped building operator',
    permissions: ['device:read'],
  },
  ZONE_VIEWER: {
    name: 'ZONE_VIEWER',
    description: 'Zone-scoped observer',
    permissions: ['device:read'],
  },
  AREA_MANAGER: {
    name: 'AREA_MANAGER',
    description: 'Area-scoped operations manager',
    permissions: ['device:read'],
  },
  AREA_OPERATOR: {
    name: 'AREA_OPERATOR',
    description: 'Area-scoped building operator',
    permissions: ['device:read'],
  },
  AREA_VIEWER: {
    name: 'AREA_VIEWER',
    description: 'Area-scoped observer',
    permissions: ['device:read'],
  },
  SITE_INCHARGE: {
    name: 'SITE_INCHARGE',
    description: 'Site supervisor in charge',
    permissions: ['device:read'],
  },
  SITE_OPERATOR: {
    name: 'SITE_OPERATOR',
    description: 'Site-level equipment operator',
    permissions: ['device:read'],
  },
  SITE_VIEWER: {
    name: 'SITE_VIEWER',
    description: 'Site-level read-only observer',
    permissions: ['device:read'],
  },
  INSTALLER: {
    name: 'INSTALLER',
    description: 'Field device installer and technician',
    permissions: ['device:read'],
  },
};
