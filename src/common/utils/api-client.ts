import axios, { AxiosRequestConfig, Method } from 'axios';
import logger from './logger';
import { env } from '../../config/env';
import { redis, redisKey } from '../../config/redis';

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
  organizationId: number;
  organizationName: string;
  organizationType: string;
  preferredZoneId: number | null;
  preferredZoneType: string | null;
  timezone: string;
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
      logger.error(`API Gateway request failed: ${method} ${path}`, {
        status: error.response?.status,
        errorDetails: error.response?.data?.message || error.response?.data || error.message,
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

    // Extract zone list from userZoneLocationVO
    let zoneList: BMSUser['zoneList'] = [];
    
    // Check if user has zoneList directly
    if (response.userZoneLocationVO?.zoneList) {
      zoneList = response.userZoneLocationVO.zoneList;
    } else {
      // Or extract from companyList -> consumers -> zoneVOS
      const companyList = response.userZoneLocationVO?.companyList || [];
      for (const company of companyList) {
        const consumers = company.consumers || [];
        for (const consumer of consumers) {
          const zones = consumer.zoneVOS || [];
          for (const zone of zones) {
            zoneList.push({
              id: zone.id,
              name: zone.name,
              subZones: zone.subZones || [],
              parentId: zone.parentId || null,
              locations: zone.locations || [],
            });
          }
        }
      }
    }

    // Transform to BMS user format
    const bmsUser: BMSUser = {
      id: String(response.id),
      name: response.name,
      email: response.email,
      roles: [response.role?.name || 'USER'],
      permissions: response.authorities || [],
      isRootUser: response.userZoneLocationVO?.rootUser || false,
      organizationId: response.organizationId,
      organizationName: response.organizationName,
      organizationType: response.userZoneLocationVO?.organizationType || 'SAAS',
      preferredZoneId: response.preferredZoneNodeId,
      preferredZoneType: response.preferredZoneNodeType,
      timezone: response.timeZoneIdVO?.name || 'Asia/Kolkata',
      zoneList: zoneList,
    };

    logger.debug(`User authenticated: ${bmsUser.email}`, {
      userId: bmsUser.id,
      role: bmsUser.roles[0],
      permissionCount: bmsUser.permissions.length,
      isRootUser: bmsUser.isRootUser,
      zoneCount: zoneList.length,
    });

    return bmsUser;
  } catch (error: any) {
    if (axios.isAxiosError(error)) {
      logger.error('Failed to get user details from auth engine (Axios Error)', { 
        status: error.response?.status,
        data: error.response?.data,
        errorDetails: error.message
      });
    } else {
      logger.error('Failed to get user details from auth engine (Unknown Error)', { errorDetails: error?.message || String(error) });
    }
    return null;
  }
}

/**
 * Get all users from auth engine
 * Endpoint: /api/auth-engine/user/all
 * Returns list of all users in the organization
 */
export async function getAllUsers(token: string): Promise<{ list: SochiotUser[]; count: number }> {
  try {
    const response = await apiRequest<{
      list: SochiotUser[];
      count: number;
      max?: number;
      offset?: number;
      totalPages?: number;
      pageNumber?: number;
    }>('GET', '/api/auth-engine/user/all', null, { token });
    
    return {
      list: response.list || [],
      count: response.count || 0,
    };
  } catch (error) {
    logger.error('Failed to get all users from auth engine', { error });
    throw error;
  }
}

/**
 * Get all roles from auth engine
 * Endpoint: /api/auth-engine/role/all
 * Returns list of all roles in the organization
 */
export async function getAllRoles(token: string): Promise<{ list: SochiotRole[]; count: number }> {
  try {
    const response = await apiRequest<{
      list: SochiotRole[];
      count: number;
      max?: number;
      offset?: number;
      totalPages?: number;
      pageNumber?: number;
    }>('GET', '/api/auth-engine/role/all', null, { token });
    
    return {
      list: response.list || [],
      count: response.count || 0,
    };
  } catch (error) {
    logger.error('Failed to get all roles from auth engine', { error });
    throw error;
  }
}

/**
 * Get role by ID from auth engine
 * Endpoint: /api/auth-engine/role/{roleId}
 */
export async function getRoleById(roleId: number, token: string): Promise<SochiotRole | null> {
  try {
    const { list } = await getAllRoles(token);
    const role = list.find((r) => r.id === roleId);
    return role || null;
  } catch (error) {
    logger.error('Failed to get role from auth engine', { roleId, error });
    return null;
  }
}

/**
 * Create user in auth engine
 * Endpoint: /api/auth-engine/user/{roleType}
 * roleType can be: SYSTEM, ORGANIZATION, INSTALLATION
 */
export async function createUserInSochiot(
  data: {
    name: string;
    email: string;
    organizationId: number;
    user_type: string;
    roleId: number;
    enabled: boolean;
    zoneLocations: Array<{ zoneNodeType: string; zoneNodeId: string }>;
  },
  token: string,
  roleType: string = 'SYSTEM'
): Promise<number> {
  try {
    const response = await apiRequest<number>(
      'POST',
      `/api/auth-engine/user/${roleType}`,
      data,
      { token }
    );
    return response;
  } catch (error) {
    logger.error('Failed to create user in auth engine', { error, email: data.email, roleType });
    throw error;
  }
}

export function extractZoneLocations(user: SochiotUser): Array<{ zoneNodeType: string; zoneNodeId: string }> {
  const result: Array<{ zoneNodeType: string; zoneNodeId: string }> = [];
  const vo = user.userZoneLocationVO;
  if (!vo) return result;

  if (Array.isArray(vo.zoneList)) {
    for (const zone of vo.zoneList) {
      if (zone && zone.id) {
        result.push({ zoneNodeType: 'ZONE', zoneNodeId: String(zone.id) });
      }
    }
  }

  if (Array.isArray(vo.locationList)) {
    for (const loc of vo.locationList) {
      if (loc && loc.id) {
        result.push({ zoneNodeType: 'LOCATION', zoneNodeId: String(loc.id) });
      }
    }
  }

  if (Array.isArray(vo.companyList)) {
    for (const company of vo.companyList) {
      const consumers = company.consumers || [];
      for (const consumer of consumers) {
        const zones = consumer.zoneVOS || [];
        for (const zone of zones) {
          if (zone && zone.id) {
            result.push({ zoneNodeType: 'ZONE', zoneNodeId: String(zone.id) });
          }
        }
      }
    }
  }

  return result;
}

/**
 * Update user in auth engine
 * Endpoint: /api/auth-engine/user/{roleType}/{userId}
 * roleType can be: SYSTEM, ORGANIZATION, INSTALLATION
 */
export async function updateUserInSochiot(
  userId: number,
  data: {
    name: string;
    email: string;
    organizationId: number;
    user_type: string;
    roleId: number;
    enabled: boolean;
    version: number;
    zoneLocations: Array<{ zoneNodeType: string; zoneNodeId: string }>;
  },
  token: string,
  roleType: string = 'SYSTEM'
): Promise<SochiotUser> {
  try {
    const response = await apiRequest<SochiotUser>(
      'PUT',
      `/api/auth-engine/user/${roleType}/${userId}`,
      data,
      { token }
    );
    return response;
  } catch (error) {
    logger.error('Failed to update user in auth engine', { error, userId, roleType });
    throw error;
  }
}

/**
 * Delete user from auth engine
 * Endpoint: /api/auth-engine/user/{roleType}/{userId}
 * roleType can be: SYSTEM, ORGANIZATION, INSTALLATION
 */
export async function deleteUserFromSochiot(userId: number, token: string, roleType: string = 'SYSTEM'): Promise<void> {
  try {
    await apiRequest('DELETE', `/api/auth-engine/user/${roleType}/${userId}`, null, { token });
  } catch (error) {
    logger.error('Failed to delete user from auth engine', { error, userId, roleType });
    throw error;
  }
}

/**
 * Get user by ID from auth engine
 * Endpoint: /api/auth-engine/user/{roleType}/{userId}
 * roleType can be: SYSTEM, ORGANIZATION, INSTALLATION
 */
export async function getUserFromSochiot(userId: number, token: string, roleType: string = 'SYSTEM'): Promise<SochiotUser | null> {
  try {
    const response = await apiRequest<SochiotUser>('GET', `/api/auth-engine/user/${roleType}/${userId}`, null, { token });
    return response;
  } catch (error) {
    logger.error('Failed to get user from auth engine', { userId, roleType, error });
    return null;
  }
}

/**
 * Helper to check if user is a Super Admin (via isRootUser, SUPER_ADMIN role, or PERM_SUPER_ADMIN permission)
 */
export function isSuperAdminUser(user: BMSUser): boolean {
  if (!user) return false;
  return (
    user.isRootUser === true ||
    Boolean(user.roles && user.roles.some(r => r === 'SUPER_ADMIN' || r === 'PERM_SUPER_ADMIN')) ||
    Boolean(user.permissions && user.permissions.some(p => p === 'PERM_SUPER_ADMIN' || p === 'SUPER_ADMIN'))
  );
}

/**
 * Check if user has specific permission
 * Handles both direct permission check and super admin override
 */
export function hasPermission(user: BMSUser, requiredPermission: string): boolean {
  if (!user) return false;
  // Super admin has all permissions
  if (isSuperAdminUser(user)) {
    return true;
  }
  
  // Check specific permission
  return Boolean(user.permissions && user.permissions.includes(requiredPermission));
}

/**
 * Check if user has any of the required permissions
 */
export function hasAnyPermission(user: BMSUser, requiredPermissions: string[]): boolean {
  if (!user) return false;
  if (isSuperAdminUser(user)) {
    return true;
  }
  return Boolean(user.permissions && requiredPermissions.some(p => user.permissions.includes(p)));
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
  const cached = await redis.get(SOCHIOT_TOKEN_CACHE_KEY);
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

  logger.info('Requesting fresh Sochiot service token', { email });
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
  await redis.set(SOCHIOT_TOKEN_CACHE_KEY, token, 'EX', SOCHIOT_TOKEN_TTL_SECONDS);
  logger.info('Sochiot service token cached for 14 minutes');

  return token;
}