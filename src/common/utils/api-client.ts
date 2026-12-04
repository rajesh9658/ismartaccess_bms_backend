import axios, { AxiosRequestConfig, Method } from 'axios';
import { requestPathForLog } from './log-redaction';
import logger from './logger';
import { env } from '../../config/env';
import { redisKey, safeRedisGet, safeRedisSet } from '../../config/redis';

/**
 * API Client for making requests through the API Gateway
 * Handles both user tokens (Bearer) and service-to-service (X-API-Key)
 */

interface ApiClientOptions {
  useHardwareKey?: boolean;
  token?: string;
  timeout?: number;
  headers?: Record<string, string>;
}

export class GatewayRequestError extends Error {
  readonly status?: number;
  readonly code?: string;
  readonly hasResponse: boolean;

  constructor(message: string, opts: { status?: number; code?: string; hasResponse: boolean }) {
    super(message);
    this.name = 'GatewayRequestError';
    this.status = opts.status;
    this.code = opts.code;
    this.hasResponse = opts.hasResponse;
  }
}

/**
 * Auth Engine User Response Structure
 */
export interface AuthUserResponse {
  id: number;
  version: number;
  name: string;
  email: string;
  enabled: boolean;
  role: {
    id: number;
    name: string;
    roleType: string;
    organizationId: number;
    organizationType?: string;
    description?: string;
    predefined?: boolean;
  };
  authorities: string[];
  userZoneLocationVO: {
    companyList: Array<{
      id: number;
      name: string;
      consumers?: Array<{
        id: number;
        name: string;
        zoneVOS?: Array<{
          id: number;
          name: string;
          subZones?: any[];
          parentId?: number | null;
          locations?: Array<{
            id: number;
            name: string;
            locationType: { name: string; displayName: string };
          }>;
        }>;
      }>;
    }>;
    clientList?: any[];
    zoneList?: Array<{
      id: number;
      name: string;
      subZones: any[];
      parentId: number | null;
      locations: Array<{
        id: number;
        name: string;
        locationType: { name: string; displayName: string };
      }>;
    }>;
    locationList?: any[];
    organizationName: string;
    organizationType: string;
    rootUser: boolean;
  };
  preferredZoneNodeId: number | null;
  preferredZoneNodeType: string | null;
  organizationId: number;
  organizationName: string;
  timeZoneIdVO: {
    name: string;
    displayName: string;
  } | null;
  preferredLocationParentHierarchy?: any;
}

/**
 * Flattened user info for BMS internal use
 */
export interface BMSUser {
  id: string;
  name: string;
  email: string;
  roles: string[];
  permissions: string[];
  isRootUser: boolean;
  tenantId?: string;
  companyId?: string;
  organizationId: number;
  organizationName: string;
  organizationType: string;
  preferredZoneId: number | null;
  preferredZoneType: string | null;
  timezone: string;
  locationRestricted?: boolean;
  zoneList?: Array<{
    id: number;
    name: string;
    subZones: any[];
    parentId: number | null;
    locations: Array<{
      id: number;
      name: string;
      locationType: { name: string; displayName: string };
    }>;
  }>;
}

/**
 * Sochiot Role Response Structure
 */
export interface SochiotRole {
  id: number;
  version: number;
  name: string;
  description: string | null;
  roleType: string;
  organizationId: number;
  organizationType: string;
  predefined: boolean;
}

/**
 * Sochiot User Response Structure
 */
export interface SochiotUser {
  id: number;
  version: number;
  name: string;
  email: string;
  enabled: boolean;
  role: {
    id: number;
    name: string;
    roleType: string;
    organizationId: number;
    organizationType?: string;
  };
  authorities: string[];
  organizationId: number;
  organizationName: string;
  organizationType: string;
  userZoneLocationVO?: any;
}

/**
 * Make API request through gateway
 */
export async function apiRequest<T = any>(
  method: Method,
  path: string,
  data?: any,
  options?: ApiClientOptions
): Promise<T> {
  const apiBaseURL = env.ISA_API_GATEWAY_URL;
  const url = `${apiBaseURL}${path}`;

  // Build headers
  const headers: Record<string, string> = {
    ...(options?.headers || {}),
    'Content-Type': 'application/json',
  };

  if (options?.useHardwareKey) {
    headers['X-API-Key'] = env.HARDWARE_API_KEY;
  } else if (options?.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }

  const config: AxiosRequestConfig = {
    method,
    url,
    headers,
    timeout: options?.timeout || 10000,
    family: 4, // Force IPv4 to prevent ETIMEDOUT on Node 17+ in Docker
  };

  if (data && (method === 'POST' || method === 'PUT' || method === 'PATCH')) {
    config.data = data;
  }

  try {
    const response = await axios(config);
    return response.data;
  } catch (error) {
    if (axios.isAxiosError(error)) {
      logger.error('API Gateway request failed', {
        method,
        path: requestPathForLog(path),
        status: error.response?.status,
        code: error.code,
      });
      
      if (error.response?.status === 401) {
        throw new GatewayRequestError('UNAUTHORIZED', {
          status: 401,
          code: error.code,
          hasResponse: true,
        });
      }
      if (path === '/api/auth-engine/login') {
        throw new GatewayRequestError('Sochiot service login request failed', {
          status: error.response?.status,
          code: error.code,
          hasResponse: Boolean(error.response),
        });
      }
      throw new GatewayRequestError(error.response?.data?.message || error.message, {
        status: error.response?.status,
        code: error.code,
        hasResponse: Boolean(error.response),
      });
    }
    throw error;
  }
}

/**
 * Helper to check if user is a Super Admin (via isRootUser, SUPER_ADMIN role, or wildcard '*' permission)
 */
export function isSuperAdminUser(user: BMSUser): boolean {
  if (!user) return false;
  return (
    user.isRootUser === true ||
    Boolean(user.roles && user.roles.some(r => r === 'SUPER_ADMIN')) ||
    Boolean(user.permissions && user.permissions.some(p => p === '*'))
  );
}

function matchesPermissionPattern(granted: string, required: string): boolean {
  if (granted === '*' || granted === required) return true;
  if (granted.endsWith(':*')) {
    const prefix = granted.slice(0, -2);
    if (required === prefix || required.startsWith(prefix + ':')) {
      return true;
    }
  }
  return false;
}

/**
 * Check if user has specific permission
 * Evaluates strictly against resolved user.permissions pattern matching
 */
export function hasPermission(user: BMSUser, requiredPermission: string): boolean {
  if (!user) return false;
  if (isSuperAdminUser(user)) {
    return true;
  }
  if (user.permissions && Array.isArray(user.permissions)) {
    return user.permissions.some(p => matchesPermissionPattern(p, requiredPermission));
  }
  return false;
}

/**
 * Check if user has any of the required permissions
 */
export function hasAnyPermission(user: BMSUser, requiredPermissions: string[]): boolean {
  if (!user) return false;
  if (isSuperAdminUser(user)) {
    return true;
  }
  return requiredPermissions.some(perm => hasPermission(user, perm));
}

/**
 * Get device from config engine (internal service call)
 */
export async function getDeviceById(deviceId: number): Promise<any> {
  try {
    const response = await apiRequest(
      'GET',
      `${env.CONFIG_ENGINE_DEVICE_PATH}/${deviceId}`,
      null,
      { useHardwareKey: true }
    );
    return response;
  } catch (error) {
    logger.error('Failed to get device from config engine', { deviceId, error });
    throw error;
  }
}

/**
 * Get full device details from config engine
 * This returns the complete device object including modules
 */
export async function getDeviceDetails(deviceId: number): Promise<any> {
  try {
    const response = await apiRequest(
      'GET',
      `/api/config-engine/device/${deviceId}`,
      null,
      { useHardwareKey: true }
    );
    return response;
  } catch (error) {
    logger.error('Failed to get device details from config engine', { deviceId, error });
    throw error;
  }
}

/**
 * Send command to config engine
 */
export async function sendDeviceCommand(
  sochiotDeviceId: number,
  moduleId: number,
  fieldKey: string,
  value: string,
  token?: string,
  options?: { correlationId?: string; idempotencyKey?: string }
): Promise<any> {
  const headers: Record<string, string> = {};
  if (options?.correlationId) {
    headers['X-Correlation-Id'] = options.correlationId;
  }
  if (options?.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }

  try {
    const response = await apiRequest(
      'POST',
      env.CONFIG_ENGINE_COMMAND_PATH,
      {
        sochiotDeviceId,
        moduleId,
        fieldKey,
        value,
      },
      { token, headers }
    );
    return response;
  } catch (error) {
    logger.error('Failed to send device command', {
      sochiotDeviceId,
      fieldKey,
      value,
      correlationId: options?.correlationId,
      error,
    });
    throw error;
  }
}

/**
 * Get location hierarchy from location engine
 */
export async function getLocationHierarchy(locationId: number): Promise<any> {
  try {
    const response = await apiRequest(
      'GET',
      `/api/location-engine/zone/parent/hierarchy/LOCATION/${locationId}`,
      null,
      { useHardwareKey: true }
    );
    return response;
  } catch (error) {
    logger.error('Failed to get location hierarchy', { locationId, error });
    throw error;
  }
}

/**
 * Extract all accessible location IDs from user's zone hierarchy
 * This is used for multi-tenant isolation
 */
export function extractAccessibleLocationIds(user: BMSUser): number[] {
  const locationIds: number[] = [];
  
  // For root / super admin users, they have access to all locations
  if (isSuperAdminUser(user)) {
    return [];
  }
  
  // Extract location IDs from zoneList
  if (user.zoneList) {
    for (const zone of user.zoneList) {
      for (const location of zone.locations) {
        locationIds.push(location.id);
      }
    }
  }
  
  return locationIds;
}

/**
 * Extract the first location ID from user's zone list
 * Used to determine the user's primary site
 */
export function extractPrimarySiteId(user: BMSUser): number | null {
  if (!user.zoneList || user.zoneList.length === 0) {
    return null;
  }

  for (const zone of user.zoneList) {
    if (zone.locations && zone.locations.length > 0) {
      return zone.locations[0].id;
    }
  }

  return null;
}


/**
 * 
https://app.sochiot.com/api/config-engine/module/{moduleId}
 */

export async function getModuleById(moduleId: number): Promise<any> {
  try {
    const response = await apiRequest(
      'GET',
      `/api/config-engine/module/${moduleId}`,
      null,
      { useHardwareKey: true }
    );
    return response;
  } catch (error) {
    logger.error('Failed to get module from config engine', { moduleId, error });
    throw error;
  }
 
}

const SOCHIOT_TOKEN_CACHE_KEY = redisKey('sochiot', 'service_token');
const SOCHIOT_TOKEN_TTL_SECONDS = 840; // 14 minutes

/**
 * Get (or refresh) a service-level Sochiot auth token.
 *
 * Flow:
 *  1. Check Redis for a cached token — return immediately if found.
 *  2. Otherwise POST credentials to Sochiot auth engine.
 *  3. Cache the returned token for 14 minutes.
 *
 * Superadmin credentials come from env.SOCHIOT_EMAIL / env.USER_NAME and env.SOCHIOT_PASSWORD / env.PASSWORD.
 */
export async function getSochiotToken(): Promise<string> {
  // 1. Cache hit
  const cached = await safeRedisGet(SOCHIOT_TOKEN_CACHE_KEY);
  if (cached) {
    logger.debug('Sochiot service token served from cache');
    return cached;
  }

  // 2. Fresh login
  const email = (env.SOCHIOT_EMAIL || env.USER_NAME || '').trim();
  const password = (env.SOCHIOT_PASSWORD || env.PASSWORD || '').trim();

  if (!email || !password) {
    throw new Error('Sochiot superadmin credentials (email and password) are not configured in environment variables');
  }

  logger.info('Requesting fresh Sochiot service token');
  const response = await apiRequest<{ token?: string; accessToken?: string; data?: { token?: string; accessToken?: string } }>(
    'POST',
    '/api/auth-engine/login',
    { email, password }
  );

  const token = response.token || response.accessToken || response.data?.token || response.data?.accessToken;
  if (!token) {
    throw new Error('Sochiot auth login did not return a token');
  }

  // 3. Cache for 14 min
  await safeRedisSet(SOCHIOT_TOKEN_CACHE_KEY, token, SOCHIOT_TOKEN_TTL_SECONDS);
  logger.info('Sochiot service token cached for 14 minutes');

  return token;
}
