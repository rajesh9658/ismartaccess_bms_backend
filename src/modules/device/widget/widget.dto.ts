import { z } from 'zod';
import { TelemetryType, ReportWidgetType, SamplingInterval } from '../../../generated/prisma/client';

/**
 * Widget Configuration Schema
 */
export const widgetConfigSchema = z.object({
  // Widget identification
  widgetId: z.string().min(1).max(10),
  displayName: z.string().min(1).max(255),
  bmsName: z.string().optional().nullable(),
  
  // Sochiot mapping
  moduleId: z.number().int().optional().nullable(),
  eventId: z.number().int().optional().nullable(),
  eventKey: z.string().optional().nullable(),
  
  // Status
  isActive: z.boolean().default(true),
  
  // Telemetry configuration
  telemetryType: z.nativeEnum(TelemetryType).default(TelemetryType.AVERAGE),
  deviationRequired: z.boolean().default(false),
  lowerValue: z.number().optional().nullable(),
  upperValue: z.number().optional().nullable(),
  alarmRequired: z.boolean().default(false),
  
  // Report configuration
  reportType: z.nativeEnum(ReportWidgetType).default(ReportWidgetType.OVERALL),
  samplingInterval: z.nativeEnum(SamplingInterval).default(SamplingInterval.MIN_15),
  downloadable: z.boolean().default(false),
  
  // Attribute configuration
  firmware: z.string().optional().nullable(),
  dashboardView: z.string().optional().nullable(),
  parentWidgetId: z.string().optional().nullable(),
  parentSochiotId: z.string().optional().nullable(),
  deviceSochiotId: z.number().int().optional().nullable(),
  moduleSochiotId: z.number().int().optional().nullable(),
  locationSochiotId: z.number().int().optional().nullable(),
  installDate: z.string().datetime().optional().nullable(),
  installBy: z.string().optional().nullable(),
  visitDate: z.string().datetime().optional().nullable(),
  
  // Alarm configuration
  alarmConfig: z.record(z.string(), z.unknown()).optional(),
  
  // Display order
  displayOrder: z.number().int().default(0),
});

/**
 * Create Widget DTO
 */
export const createWidgetSchema = widgetConfigSchema;

/**
 * Update Widget DTO
 */
export const updateWidgetSchema = widgetConfigSchema.partial();

/**
 * Bulk Create Widgets DTO
 */
export const bulkCreateWidgetsSchema = z.object({
  widgets: z.array(createWidgetSchema),
});

/**
 * Sync Widgets from Sochiot DTO
 */
export const syncWidgetsSchema = z.object({
  widgets: z.array(z.object({
    widgetId: z.string().optional(),
    displayName: z.string(),
    moduleId: z.number().int(),
    eventId: z.number().int(),
    eventKey: z.string(),
  })),
});

/**
 * Widget Response Schema
 */
export const widgetResponseSchema = z.object({
  id: z.number(),
  deviceId: z.number(),
  widgetId: z.string(),
  displayName: z.string(),
  bmsName: z.string().nullable(),
  moduleId: z.number().nullable(),
  eventId: z.number().nullable(),
  eventKey: z.string().nullable(),
  isActive: z.boolean(),
  telemetryType: z.nativeEnum(TelemetryType),
  deviationRequired: z.boolean(),
  lowerValue: z.number().nullable(),
  upperValue: z.number().nullable(),
  alarmRequired: z.boolean(),
  reportType: z.nativeEnum(ReportWidgetType),
  samplingInterval: z.nativeEnum(SamplingInterval),
  downloadable: z.boolean(),
  firmware: z.string().nullable(),
  dashboardView: z.string().nullable(),
  parentWidgetId: z.string().nullable(),
  parentSochiotId: z.string().nullable(),
  deviceSochiotId: z.number().nullable(),
  moduleSochiotId: z.number().nullable(),
  locationSochiotId: z.number().nullable(),
  installDate: z.date().nullable(),
  installBy: z.string().nullable(),
  visitDate: z.date().nullable(),
  alarmConfig: z.record(z.string(), z.unknown()).nullable(),
  displayOrder: z.number(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export type CreateWidgetInput = z.infer<typeof createWidgetSchema>;
export type UpdateWidgetInput = z.infer<typeof updateWidgetSchema>;
export type BulkCreateWidgetsInput = z.infer<typeof bulkCreateWidgetsSchema>;
export type SyncWidgetsInput = z.infer<typeof syncWidgetsSchema>;
export type WidgetResponse = z.infer<typeof widgetResponseSchema>;