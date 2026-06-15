import axios, { AxiosRequestConfig, Method } from 'axios';
import logger from './logger';
import { env } from '../../config/env';

/**
 * API Client for making requests through the API Gateway
 * Handles both user tokens (Bearer) and service-to-service (X-API-Key)
 */

interface ApiClientOptions {
  useHardwareKey?: boolean;
  token?: string;
  timeout?: number;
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
  };
  authorities: string[];  // Permissions like "PERM_SUPER_ADMIN", "PERM_INST_MANAGE_DEVICE"
  userZoneLocationVO: {
    companyList: Array<any>;
    organizationName: string;
    organizationType: string;
    rootUser: boolean;
  };
  preferredZoneNodeId: number;
  preferredZoneNodeType: string;
  organizationId: number;
  organizationName: string;
  timeZoneIdVO: {
    name: string;
    displayName: string;
  };
}

/**
 * Flattened user info for BMS internal use
 */
export interface BMSUser {
  id: string;  // Converted from number to string
  name: string;
  email: string;
  roles: string[];  // From role.name
  permissions: string[];  // From authorities
  isRootUser: boolean;
  organizationId: number;
  organizationName: string;
  preferredZoneId: number;
  preferredZoneType: string;
  timezone: string;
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
  };

  if (data && (method === 'POST' || method === 'PUT' || method === 'PATCH')) {
    config.data = data;
  }

  try {
    const response = await axios(config);
    return response.data;
  } catch (error) {
    if (axios.isAxiosError(error)) {
      logger.error(`API Gateway request failed: ${method} ${path}`, {
        status: error.response?.status,
        message: error.response?.data?.message || error.message,
      });
      
      if (error.response?.status === 401) {
        throw new Error('UNAUTHORIZED');
      }
      throw new Error(error.response?.data?.message || error.message);
    }
    throw error;
  }
}

/**
 * Get user details from auth engine
 * Endpoint: /api/auth-engine/user/me
 * Returns full user profile with permissions and location access
 */
export async function getUserMeDetails(token: string): Promise<BMSUser | null> {
  try {
    const response = await apiRequest<AuthUserResponse>('GET', '/api/auth-engine/user/me', null, { token });
    
    if (!response || !response.id) {
      logger.error('Invalid auth response: missing user id');
      return null;
    }

    // Transform to BMS user format
    const bmsUser: BMSUser = {
      id: String(response.id),
      name: response.name,
      email: response.email,
      roles: [response.role?.name || 'USER'],  // Role name like "Super Admin Role"
      permissions: response.authorities || [],
      isRootUser: response.userZoneLocationVO?.rootUser || false,
      organizationId: response.organizationId,
      organizationName: response.organizationName,
      preferredZoneId: response.preferredZoneNodeId,
      preferredZoneType: response.preferredZoneNodeType,
      timezone: response.timeZoneIdVO?.name || 'Asia/Kolkata',
    };

    logger.debug(`User authenticated: ${bmsUser.email}`, {
      userId: bmsUser.id,
      role: bmsUser.roles[0],
      permissionCount: bmsUser.permissions.length,
      isRootUser: bmsUser.isRootUser,
    });

    return bmsUser;
  } catch (error) {
    logger.error('Failed to get user details from auth engine', { error });
    return null;
  }
}

/**
 * Check if user has specific permission
 * Handles both direct permission check and super admin override
 */
export function hasPermission(user: BMSUser, requiredPermission: string): boolean {
  // Super admin has all permissions
  if (user.permissions.includes('PERM_SUPER_ADMIN')) {
    return true;
  }
  
  // Check specific permission
  return user.permissions.includes(requiredPermission);
}

/**
 * Check if user has any of the required permissions
 */
export function hasAnyPermission(user: BMSUser, requiredPermissions: string[]): boolean {
  if (user.permissions.includes('PERM_SUPER_ADMIN')) {
    return true;
  }
  return requiredPermissions.some(p => user.permissions.includes(p));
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
 * Send command to config engine
 */
export async function sendDeviceCommand(
  sochiotDeviceId: number,
  moduleId: number,
  fieldKey: string,
  value: string,
  token?: string
): Promise<any> {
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
      { token }
    );
    return response;
  } catch (error) {
    logger.error('Failed to send device command', { sochiotDeviceId, fieldKey, value, error });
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
  
  // For root users, they have access to all locations
  // In that case, we don't filter by location (return empty array means no filter)
  if (user.isRootUser) {
    return []; // Empty array means all locations accessible
  }
  
  // Parse the userZoneLocationVO to extract location IDs
  // This would require traversing the complex nested structure
  // For now, we'll rely on the siteId from request params and validate via auth engine
  
  return locationIds;
}



/**
 * Get device details from config engine (including modules)
 * Endpoint: GET /api/config-engine/device/{deviceId}
 * Returns full device object with modules and templates
 */
export async function getDeviceDetails(deviceId: number, token?: string): Promise<any> {
  try {
    const response = await apiRequest(
      'GET',
      `/api/config-engine/device/${deviceId}`,
      null,
      token ? { token } : { useHardwareKey: true }
    );
    return response;
  } catch (error) {
    logger.error('Failed to get device details from config engine', { deviceId, error });
    throw error;
  }
}