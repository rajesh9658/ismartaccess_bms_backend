import { z } from 'zod';
import { DeviceCategory, FieldDataType } from '../../generated/prisma/client';

/**
 * DTOs for Device module with new schema
 */

// Device Setting schema for template fields
export const deviceSettingSchema = z.object({
  // Optional ID for updates (omit for new)
  id: z.number().int().optional(),
  
  // Graph/Display configuration
  graphId: z.number().int().optional(),
  displayOrder: z.number().int().default(0),
  
  // Sochiot mapping
  fieldId: z.number().int().optional().nullable(),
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
  
  // Additional metadata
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
  areaId: z.number().int().optional().nullable(),
  buildingId: z.number().int().optional().nullable(),
  roomNo: z.number().int().optional().nullable(),
  floorNo: z.number().int().optional().nullable(),
  energyGroupId: z.number().int().optional().nullable(),
  sochiotTemplateId: z.number().int().optional().nullable(),
  templateName: z.string().optional().nullable(),
  displayOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
  installedAt: z.string().datetime({ offset: true }).optional().nullable(),
  settings: z.array(deviceSettingSchema).optional()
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
  areaId: z.string().optional(),
  buildingId: z.string().optional(),
  functionalSystem: z.string().optional(),
  isActive: z.boolean().optional(),
  search: z.string().optional(),
  templateName: z.string().optional(),
});

// Query params for superadmin device list (cross-site)
export const superAdminDeviceQuerySchema = z.object({
  category: z.nativeEnum(DeviceCategory).optional(),
  areaId: z.preprocess((val) => val === undefined || val === '' ? undefined : Number(val), z.number().int().optional()),
  buildingId: z.preprocess((val) => val === undefined || val === '' ? undefined : Number(val), z.number().int().optional()),
  functionalSystem: z.string().optional(),
  isActive: z.preprocess(
    (val) => val === 'true' || val === true ? true : val === 'false' || val === false ? false : undefined,
    z.boolean().optional()
  ),
  search: z.string().optional(),
  templateName: z.string().optional(),
  siteId: z.preprocess((val) => val === undefined || val === '' ? undefined : Number(val), z.number().int().optional()),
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