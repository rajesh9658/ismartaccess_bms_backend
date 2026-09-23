import { AlarmState } from '../../generated/prisma/client';

/**
 * Authenticated user from JWT
 */
export interface User {
  id: string;      // From JWT sub claim (Sochiot userId)
  email: string;   // From JWT username claim
  roles: string[]; // Stripped ROLE_ prefix - e.g., ['ADMIN', 'VIEWER']
}

/**
 * Live field entry stored in Device.liveFields JSON
 * One entry per field key
 */
export interface LiveFieldEntry {
  rawValue: string | null;
  numericValue: number | null;
  stringValue: string | null;
  alarmState: AlarmState;
  receivedAt: string; // ISO 8601 datetime
}

/**
 * Complete live fields object for a device
 * Key: field name (e.g., "LEVEL", "STATE")
 * Value: LiveFieldEntry
 */
export type LiveFields = Record<string, LiveFieldEntry>;

/**
 * Paginated API response wrapper
 */
export interface PaginatedResult<T> {
  data: T[];
  meta: {
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  };
}

/**
 * Standard API response wrapper
 */
export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  meta?: Record<string, any>;
  error?: {
    code: string;
    message: string;
    details?: any;
  };
}

/**
 * Sochiot device from RabbitMQ event payload
 */
export interface SochiotDeviceRef {
  cdiId: number;
  fhdId: number;   // This is the sochiotDeviceId - primary join key
  moduleId: number;
}

/**
 * RabbitMQ device event payload
 * Received from rule-engine.events.bms queue
 */
export interface DeviceEventPayload {
  device: SochiotDeviceRef;
  eventFields: Record<string, number | string>;
  eventType: string;
  moduleType: string;
  status: string;   // NORMAL | ALARM | INACTIVE | MAINTAINENCE | DISABLED | ENABLED | ACTIVE
  eventTemplate: {
    id: string;
    name: string;
    module_sub_type: string;
    template_type: string;
    eventTemplateFields: string; // JSON string that needs parsing
  };
  createdAt?: Date;
}

/**
 * Field definition from DeviceProfile.fieldMappings
 */
export interface FieldMapping {
  displayName: string;
  unit: string | null;
  dataType: 'FLOAT' | 'INTEGER' | 'BOOLEAN' | 'STRING' | 'ENUM';
  isCommand: boolean;
  graphable: boolean;
  isTelemetry?: boolean;
  isCumulative?: boolean;
  displayOrder: number;
  enumValues: string[];
}

/**
 * Field mappings object
 * Key: field name (e.g., "LEVEL")
 * Value: FieldMapping
 */


export type FieldMappings = Record<string, FieldMapping>;


