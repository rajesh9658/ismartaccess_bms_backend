import { z } from 'zod';
import { DeviceCategory, FieldDataType } from '../../generated/prisma/client';

/**
 * DTOs for Device module with new schema
 */



// Rule Field Schema
export const ruleFieldSchema = z.object({
  fieldName: z.string(),
  displayName: z.string(),
  fieldGroup: z.enum(['CONDITION', 'COMPARISON', 'CONSEQUENCE', 'GENERAL']).optional(),
  value: z.string().nullable().optional(),
  dataType: z.string().default('TEXT_SHORT'),
  supportedValues: z.array(z.string()).default([]),
  displayOrder: z.number().int().default(0),
  isRequired: z.boolean().default(true),
  // For Sochiot sync
  moduleFieldMappingId: z.number().int().optional(),
  settingFieldId: z.number().int().optional(),
  sochiotFieldName: z.string().optional(),
});

// Rule Schema
export const ruleSchema = z.object({
  name: z.string().min(1, 'Rule name is required'),
  description: z.string().optional().nullable(),
  ruleType: z.enum(['SCHEDULE', 'CONDITION', 'ALARM', 'AUTOMATION']).default('CONDITION'),
  priority: z.number().int().default(0),
  isActive: z.boolean().default(true),
  sochiotModuleId: z.number().int().optional(),
  fields: z.array(ruleFieldSchema),
});

// Device Setting schema for template fields
export const deviceSettingSchema = z.object({
  // Optional ID for updates (omit for new)
  id: z.number().int().optional(),
  
  // Graph/Display configuration
  graphId: z.number().int().optional(),
  displayOrder: z.number().int().default(0),
  
  // Sochiot mapping
  fieldId: z.number().int().optional().nullable(),
  sochiotFieldId: z.number().int().optional().nullable(),
  moduleId: z.number().int(),
  eventId: z.number().int().optional().nullable(),
  eventKey: z.string().optional().nullable(),
  
  // Field metadata
  sochiotFieldName: z.string(),
  displayName: z.string(),
  dataType: z.nativeEnum(FieldDataType),
  unit: z.string().optional().nullable(),
  enumValues: z.array(z.string()).default([]),
  
  // Thresholds - can come from defaultThresholds or direct fields
  defaultThresholds: z.object({
    warningHigh: z.number().optional().nullable(),
    criticalHigh: z.number().optional().nullable(),
    warningLow: z.number().optional().nullable(),
    criticalLow: z.number().optional().nullable(),
  }).optional(),
  warningHigh: z.number().optional().nullable(),
  criticalHigh: z.number().optional().nullable(),
  warningLow: z.number().optional().nullable(),
  criticalLow: z.number().optional().nullable(),

  // Command configuration
  isCommand: z.boolean().default(false),
  commandAlias: z.string().optional().nullable(),
  
  // Display options
  isReadable: z.boolean().default(true),
  isDisplayed: z.boolean().default(true),
  graphable: z.boolean().default(true),
  isTelemetry: z.boolean().default(true),
  isCumulative: z.boolean().default(false),
  
  // Additional metadata
  deviceName: z.string().optional().nullable(),
  moduleName: z.string().optional().nullable(),
  meta: z.record(z.string(), z.unknown()).optional().nullable(),
});

// Default values for device
export const deviceDefaultValuesSchema = z.object({
  plannedDownTime: z.number().default(0),
  plannedProduction: z.number().default(1000),
  cycleTime: z.number().default(25),
  machiningCycle: z.number().default(1),
  wagesPerHour: z.number().default(500),
}).catchall(z.unknown());

// Complete template payload from frontend
export const deviceTemplateSchema = z.object({
  // Device basic info
  sochiotDeviceIds: z.preprocess(
    (val) => {
      if (typeof val === 'number') return [val];
      if (Array.isArray(val)) return val;
      return val;
    },
    z.array(z.number().int().positive()).min(1)
  ),
  name: z.string().min(1),
  deviceId: z.number().int().optional().nullable(),
  description: z.string().optional().nullable(),
  serialNumber: z.string().optional().nullable(),
  category: z.nativeEnum(DeviceCategory),
  profileId: z.string().optional().nullable(),
  areaId: z.number().int().optional().nullable(),
  buildingId: z.number().int().optional().nullable(),
  assetId: z.string().optional().nullable(),
  roomNo: z.number().int().optional().nullable(),
  floorNo: z.number().int().optional().nullable(),
  energyGroupId: z.number().int().optional().nullable(),
  sochiotTemplateId: z.number().int().optional().nullable(),
  templateName: z.string().optional().nullable(),
  displayOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
  installedAt: z.string().datetime({ offset: true }).optional().nullable(),
  
  // Settings
  template_settings: z.array(deviceSettingSchema),
  default_values: deviceDefaultValuesSchema.optional(),

 // Rules (NEW)
  rules: z.array(ruleSchema).optional(),
});




// Create Device request schema
export const createDeviceSchema = z.object({
  sochiotDeviceIds: z.preprocess(
    (val) => {
      if (typeof val === 'number') return [val];
      if (Array.isArray(val)) return val;
      return val;
    },
    z.array(z.number().int().positive()).min(1)
  ),
  name: z.string().min(1).max(255),
  description: z.string().optional().nullable(),
  serialNumber: z.string().optional().nullable(),
  category: z.nativeEnum(DeviceCategory),
  profileId: z.string().min(1),
  siteId: z.number().int().positive().optional().nullable(),
  areaId: z.number().int().optional().nullable(),
  buildingId: z.number().int().optional().nullable(),
  assetId: z.string().optional().nullable(),
  roomNo: z.number().int().optional().nullable(),
  floorNo: z.number().int().optional().nullable(),
  energyGroupId: z.number().int().optional().nullable(),
  sochiotTemplateId: z.number().int().optional().nullable(),
  templateName: z.string().optional().nullable(),
  displayOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
  installedAt: z.string().datetime({ offset: true }).optional().nullable(),
  settings: z.array(deviceSettingSchema).optional(),
  template_settings: z.array(deviceSettingSchema).optional(),
  moduleIds: z.array(z.number().int()).optional()
});

// Update Device request schema
export const updateDeviceSchema = createDeviceSchema.partial().extend({
  template_settings: z.array(deviceSettingSchema).optional(),
  default_values: deviceDefaultValuesSchema.optional(),
  rules: z.array(z.unknown()).optional(),
});

// Update thresholds request schema
export const updateThresholdsSchema = z.object({
  thresholds: z.record(z.string(), z.object({
    warningHigh: z.number().optional().nullable(),
    criticalHigh: z.number().optional().nullable(),
    warningLow: z.number().optional().nullable(),
    criticalLow: z.number().optional().nullable(),
  })),
});

// Device setting update schema
export const updateDeviceSettingsSchema = z.object({
  settings: z.array(deviceSettingSchema),
  meta: z.any().optional(),
});

// Query params for device list
export const deviceQuerySchema = z.object({
  category: z.nativeEnum(DeviceCategory).optional(),
  areaId: z.preprocess((val) => val === undefined || val === '' ? undefined : Number(val), z.number().int().optional()),
  buildingId: z.preprocess((val) => val === undefined || val === '' ? undefined : Number(val), z.number().int().optional()),
  assetId: z.string().optional(),
  functionalSystem: z.string().optional(),
  isActive: z.preprocess(
    (val) => val === 'true' || val === true ? true : val === 'false' || val === false ? false : undefined,
    z.boolean().optional()
  ),
  search: z.string().optional(),
  templateName: z.string().optional(),
  include: z.string().optional(),
});

// Query params for superadmin device list (cross-site)
export const superAdminDeviceQuerySchema = z.object({
  category: z.nativeEnum(DeviceCategory).optional(),
  areaId: z.preprocess((val) => val === undefined || val === '' ? undefined : Number(val), z.number().int().optional()),
  buildingId: z.preprocess((val) => val === undefined || val === '' ? undefined : Number(val), z.number().int().optional()),
  assetId: z.string().optional(),
  functionalSystem: z.string().optional(),
  isActive: z.preprocess(
    (val) => val === 'true' || val === true ? true : val === 'false' || val === false ? false : undefined,
    z.boolean().optional()
  ),
  search: z.string().optional(),
  templateName: z.string().optional(),
  siteId: z.preprocess((val) => val === undefined || val === '' ? undefined : Number(val), z.number().int().optional()),
  include: z.string().optional(),
});

// Audit log query params
export const auditLogQuerySchema = z.object({
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  source: z.enum(['USER', 'RULE_ENGINE', 'SCHEDULE', 'SYSTEM']).optional(),
  page: z.string().optional(),
  pageSize: z.string().optional(),
});

// Add this helper function to map data types
export function mapFieldDataType(dataType: string): FieldDataType {
  const typeMap: Record<string, FieldDataType> = {
    'INTEGER': 'INTEGER',
    'FLOAT': 'FLOAT',
    'DOUBLE': 'FLOAT',
    'STRING': 'STRING',
    'BOOLEAN': 'BOOLEAN',
    'ENUM': 'ENUM',
  };
  return typeMap[dataType] || 'STRING';
}


// Update Rule Request Schema
export const updateRuleSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional().nullable(),
  ruleType: z.enum(['SCHEDULE', 'CONDITION', 'ALARM', 'AUTOMATION']).optional(),
  priority: z.number().int().optional(),
  isActive: z.boolean().optional(),
  fields: z.array(z.object({
    id: z.number().int().optional(),
    fieldName: z.string(),
    value: z.string().nullable().optional(),
    displayName: z.string().optional(),
    fieldGroup: z.string().optional(),
    dataType: z.string().optional(),
    supportedValues: z.array(z.string()).optional(),
    displayOrder: z.number().int().optional(),
  })),
});

// Update Device Rule Field Schema
export const updateRuleFieldSchema = z.object({
  fieldName: z.string(),
  value: z.string().nullable(),
});


export type CreateDeviceInput = z.infer<typeof createDeviceSchema>;
export type UpdateDeviceInput = z.infer<typeof updateDeviceSchema>;
export type UpdateThresholdsInput = z.infer<typeof updateThresholdsSchema>;
export type UpdateDeviceSettingsInput = z.infer<typeof updateDeviceSettingsSchema>;
export type DeviceTemplateInput = z.infer<typeof deviceTemplateSchema>;
export type DeviceSettingInput = z.infer<typeof deviceSettingSchema>;
export type DeviceQueryParams = z.infer<typeof deviceQuerySchema>;
export type SuperAdminDeviceQueryParams = z.infer<typeof superAdminDeviceQuerySchema>;

// Resync event stats schema
export const resyncEventStatsSchema = z.object({
  dateTime: z.string(),
  id: z.union([z.string(), z.number()]).transform(val => Number(val))
});

export type ResyncEventStatsInput = z.infer<typeof resyncEventStatsSchema>;
export type AuditLogQueryParams = z.infer<typeof auditLogQuerySchema>;

export type RuleInput = z.infer<typeof ruleSchema>;
export type RuleFieldInput = z.infer<typeof ruleFieldSchema>;
export type UpdateRuleInput = z.infer<typeof updateRuleSchema>;
export type UpdateRuleFieldInput = z.infer<typeof updateRuleFieldSchema>;

// ============================================================
// Response DTOs & Serialization Helpers
// ============================================================

export interface DeviceListItemDto {
  id: number;
  bmsDeviceId: string | null;
  name: string;
  category: DeviceCategory;
  serialNumber: string | null;
  description: string | null;
  isActive: boolean;
  siteId: number | null;
  buildingId: number | null;
  areaId: number | null;
  assetId: string | null;
  profileId: string | null;
  sochiotDeviceIds: number[];
  installedAt: string | null;
  lastSeenAt: string | null;
  createdAt: string;
  updatedAt: string;
  asset?: {
    id: string;
    name: string;
    assetType: string;
    serialNumber?: string | null;
  } | null;
  building?: {
    id: number;
    name: string;
  } | null;
  area?: {
    id: number;
    name: string;
  } | null;
  energyGroup?: {
    id: number;
    name: string;
  } | null;
  profile?: {
    id: string;
    name: string;
    category: DeviceCategory;
    functionalSystem: string;
  } | null;
  settings?: any[];
  rules?: any[];
}

export interface DeviceDetailDto extends DeviceListItemDto {
  roomNo: number | null;
  floorNo: number | null;
  displayOrder: number;
  templateType: string;
  templateView: string;
  dashboardView: string;
  sochiotTemplateId: number | null;
  templateName: string | null;
  thresholdConfig: Record<string, any> | null;
  sochiotMeta: Record<string, any> | null;
  liveFields: Record<string, any> | null;
  profile?: any;
  asset?: any;
  settings?: any[];
  rules?: any[];
  widgets?: any[];
}

export function serializeDeviceListItem(dev: any): DeviceListItemDto {
  const item: DeviceListItemDto = {
    id: dev.id,
    bmsDeviceId: dev.bmsDeviceId ?? null,
    name: dev.name,
    category: dev.category,
    serialNumber: dev.serialNumber ?? null,
    description: dev.description ?? null,
    isActive: dev.isActive !== false,
    siteId: dev.siteId ?? null,
    buildingId: dev.buildingId ?? null,
    areaId: dev.areaId ?? null,
    assetId: dev.assetId ?? null,
    profileId: dev.profileId ?? null,
    sochiotDeviceIds: Array.isArray(dev.sochiotDeviceIds) ? dev.sochiotDeviceIds : [],
    installedAt: dev.installedAt ? (dev.installedAt instanceof Date ? dev.installedAt.toISOString() : dev.installedAt) : null,
    lastSeenAt: dev.lastSeenAt ? (dev.lastSeenAt instanceof Date ? dev.lastSeenAt.toISOString() : dev.lastSeenAt) : null,
    createdAt: dev.createdAt instanceof Date ? dev.createdAt.toISOString() : dev.createdAt,
    updatedAt: dev.updatedAt instanceof Date ? dev.updatedAt.toISOString() : dev.updatedAt,
  };

  if (dev.asset) {
    item.asset = {
      id: dev.asset.id,
      name: dev.asset.name,
      assetType: dev.asset.assetType,
      serialNumber: dev.asset.serialNumber ?? null,
    };
  } else {
    item.asset = null;
  }

  if (dev.building) {
    item.building = {
      id: dev.building.id,
      name: dev.building.name,
    };
  } else {
    item.building = null;
  }

  if (dev.area) {
    item.area = {
      id: dev.area.id,
      name: dev.area.name,
    };
  } else {
    item.area = null;
  }

  if (dev.energyGroup) {
    item.energyGroup = {
      id: dev.energyGroup.id,
      name: dev.energyGroup.name,
    };
  }

  if (dev.profile) {
    item.profile = {
      id: dev.profile.id,
      name: dev.profile.name,
      category: dev.profile.category,
      functionalSystem: dev.profile.functionalSystem,
    };
  }

  // Preserve explicit relation inclusions if present
  if (Array.isArray(dev.settings)) {
    item.settings = dev.settings;
  }
  if (Array.isArray(dev.rules)) {
    item.rules = dev.rules;
  }

  return item;
}