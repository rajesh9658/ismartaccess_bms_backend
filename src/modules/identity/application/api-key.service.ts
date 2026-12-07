import crypto from 'node:crypto';
import { ServiceIdentity } from '../../../generated/prisma/client';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../../common/errors/HttpErrors';
import { BMSUser, hasPermission, isSuperAdminUser } from '../../../common/utils/api-client';
import logger from '../../../common/utils/logger';
import {
  CreateApiKeyInput,
  ListApiKeysQuery,
  RevokeApiKeyInput,
  RotateApiKeyInput,
} from '../identity.dto';
import { apiKeyRepository } from '../infrastructure/repositories/api-key.repository';
import { isValidPermissionCode } from '../../rbac/permissions.registry';
import { permissionResolver } from '../../rbac/permission-resolver';
import { accessScopeResolver } from '../../rbac/access-scope-resolver';
import { locationService } from '../../location/location.service';
import {
  isServiceScopeAllowedForIdentity,
  type ServiceIdentityName,
} from '../../service-auth/service-access.policy';

export interface AuthenticatedApiKeyContext {
  id: string;
  keyPrefix: string;
  name: string;
  serviceIdentity: ServiceIdentity | null;
  tenantId: string | null;
  siteIds: number[];
  allTenantSites: boolean;
  permissions: string[];
  expiresAt: Date | null;
}

const SERVICE_KEY_PREFIX: Record<ServiceIdentity, string> = {
  CONFIG_ENGINE: 'bms_cfg',
  SCHEDULER_ENGINE: 'bms_sch',
  EVENT_ENGINE: 'bms_evt',
};

function hashSecret(rawSecret: string): string {
  return crypto.createHash('sha256').update(rawSecret).digest('hex');
}

function constantTimeEqualsHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function generateSecret(serviceIdentity: ServiceIdentity | null): {
  rawSecret: string;
  keyPrefix: string;
  hash: string;
} {
  const prefix = serviceIdentity ? SERVICE_KEY_PREFIX[serviceIdentity] : 'bms_key';
  const token = crypto.randomBytes(32).toString('base64url');
  const rawSecret = `${prefix}_${token}`;
  return {
    rawSecret,
    keyPrefix: rawSecret.slice(0, 16),
    hash: hashSecret(rawSecret),
  };
}

function sanitizeApiKeyRecord<T extends { key: string; hash?: unknown }>(record: T) {
  const { key, hash: _hash, ...rest } = record;
  return { ...rest, keyPrefix: key };
}

function parseStoredPermissions(value: unknown, stripWildcard: boolean): string[] {
  if (!Array.isArray(value)) return [];
  const normalized = value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
  if (!stripWildcard) return normalized;
  return normalized.filter((perm) => perm !== '*' && !perm.endsWith(':*'));
}

function resolveExpiry(expiresAtStr?: string, expiresInSeconds?: number): Date | null {
  if (expiresAtStr && expiresInSeconds !== undefined) {
    throw new BadRequestError('Provide either expiresAt or expiresInSeconds, not both', 'AMBIGUOUS_EXPIRATION');
  }
  if (expiresAtStr) {
    const parsed = new Date(expiresAtStr);
    if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
      throw new BadRequestError('expiresAt must be a valid future ISO datetime', 'INVALID_EXPIRATION');
    }
    return parsed;
  }
  if (expiresInSeconds !== undefined) {
    return new Date(Date.now() + expiresInSeconds * 1000);
  }
  return null;
}

export class ApiKeyService {
  async authenticateRawKey(rawKey: string): Promise<{ user: BMSUser; apiKey: AuthenticatedApiKeyContext }> {
    const secret = rawKey.trim();
    if (!secret) {
      throw new UnauthorizedError('Invalid API key', 'API_KEY_INVALID');
    }

    const secretHash = hashSecret(secret);
    let record = await apiKeyRepository.findForAuthByHash(secretHash);

    if (!record) {
      const legacy = await apiKeyRepository.findLegacyForAuthByKey(secret);
      if (legacy && constantTimeEqualsHex(hashSecret(legacy.key), secretHash)) {
        record = legacy;
      }
    } else if (!constantTimeEqualsHex(record.hash, secretHash)) {
      record = null;
    }

    if (!record) {
      throw new UnauthorizedError('Invalid API key', 'API_KEY_INVALID');
    }

    if (!record.isActive || record.revokedAt !== null) {
      throw new UnauthorizedError('API key has been revoked', 'API_KEY_REVOKED');
    }

    if (record.expiresAt && record.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedError('API key has expired', 'API_KEY_EXPIRED');
    }

    void apiKeyRepository.touchLastUsed(record.id).catch(() => {});

    if (record.serviceIdentity) {
      if (!record.tenantId || !record.tenant || record.tenant.deletedAt !== null || record.tenant.status !== 'ACTIVE') {
        throw new UnauthorizedError('Service key tenant is inactive or missing', 'TENANT_INACTIVE');
      }

      const permissions = parseStoredPermissions(record.permissions, true);
      const apiKeyCtx: AuthenticatedApiKeyContext = {
        id: record.id,
        keyPrefix: record.key,
        name: record.name,
        serviceIdentity: record.serviceIdentity,
        tenantId: record.tenantId,
        siteIds: Array.isArray(record.siteIds) ? record.siteIds : [],
        allTenantSites: Boolean(record.allTenantSites),
        permissions,
        expiresAt: record.expiresAt,
      };

      const serviceUser: BMSUser = {
        id: `svc:${record.id}`,
        name: `${record.serviceIdentity} (${record.name})`,
        email: `${record.serviceIdentity.toLowerCase()}@service.internal`,
        roles: ['SERVICE_ACCOUNT'],
        permissions,
        isRootUser: false,
        tenantId: record.tenantId,
        companyId: record.tenant.companyId || undefined,
        organizationId: 0,
        organizationName: record.tenant.name,
        organizationType: 'SAAS',
        preferredZoneId: null,
        preferredZoneType: null,
        timezone: 'Asia/Kolkata',
        locationRestricted: !record.allTenantSites,
      };

      return { user: serviceUser, apiKey: apiKeyCtx };
    }

    // Legacy / user API key path
    if (!record.user || record.user.deletedAt !== null || record.user.status !== 'ACTIVE') {
      throw new UnauthorizedError('User account is inactive or disabled', 'ACCOUNT_INACTIVE');
    }

    const legacyPerms = parseStoredPermissions(record.permissions, false);
    const legacyApiKeyCtx: AuthenticatedApiKeyContext = {
      id: record.id,
      keyPrefix: record.key,
      name: record.name,
      serviceIdentity: null,
      tenantId: record.tenantId || record.user.tenantId || null,
      siteIds: Array.isArray(record.siteIds) ? record.siteIds : [],
      allTenantSites: Boolean(record.allTenantSites),
      permissions: legacyPerms,
      expiresAt: record.expiresAt,
    };

    const user: BMSUser = {
      id: record.user.id,
      name: record.user.name,
      email: record.user.email,
      roles: [record.user.role],
      permissions: legacyPerms,
      isRootUser: record.user.role === 'SUPER_ADMIN',
      tenantId: record.tenantId || record.user.tenantId || undefined,
      companyId: record.user.companyId || undefined,
      locationRestricted: record.user.locationRestricted,
      organizationId: record.user.sochiotUserId || 0,
      organizationName: 'BMS',
      organizationType: 'SAAS',
      preferredZoneId: null,
      preferredZoneType: null,
      timezone: 'Asia/Kolkata',
    };

    return { user, apiKey: legacyApiKeyCtx };
  }

  private async validateKeyGrants(
    caller: BMSUser,
    params: {
      serviceIdentity: ServiceIdentity | null;
      tenantId?: string | null;
      siteIds: number[];
      allTenantSites: boolean;
      permissions: string[];
    }
  ): Promise<{ tenantId: string | null; siteIds: number[]; permissions: string[] }> {
    const isSuper = isSuperAdminUser(caller);
    const dedupedPermissions = [...new Set(params.permissions)];
    const dedupedSites = [...new Set(params.siteIds)];

    let targetTenantId = params.tenantId ?? null;
    if (!isSuper) {
      if (!caller.tenantId) {
        throw new ForbiddenError('Tenant context required to manage API keys', 'TENANT_REQUIRED');
      }
      if (targetTenantId && targetTenantId !== caller.tenantId) {
        throw new ForbiddenError('Cannot manage API keys for another tenant', 'FORBIDDEN_TENANT_ACCESS');
      }
      targetTenantId = caller.tenantId;
    }

    if (params.serviceIdentity) {
      if (!targetTenantId) {
        throw new BadRequestError('tenantId is required for service API keys', 'TENANT_REQUIRED');
      }
      if (dedupedPermissions.length === 0) {
        throw new BadRequestError('At least one explicit scope is required for service API keys', 'SCOPES_REQUIRED');
      }
    }

    if (params.allTenantSites && dedupedSites.length > 0) {
      throw new BadRequestError('Specify either allTenantSites or explicit siteIds, not both', 'INVALID_SITE_GRANT');
    }

    for (const perm of dedupedPermissions) {
      if (perm === '*' || perm.endsWith(':*') || !isValidPermissionCode(perm)) {
        throw new BadRequestError(`Invalid or overly broad API key scope '${perm}'`, 'INVALID_SCOPE');
      }
      if (
        params.serviceIdentity &&
        !isServiceScopeAllowedForIdentity(params.serviceIdentity as ServiceIdentityName, perm)
      ) {
        throw new BadRequestError(
          `Scope '${perm}' is not permitted for service identity '${params.serviceIdentity}'`,
          'INVALID_SERVICE_SCOPE'
        );
      }
    }

    if (!isSuper) {
      const callerPerms = await permissionResolver.resolve(caller.id);
      const callerWithPerms: BMSUser = { ...caller, permissions: callerPerms };
      for (const perm of dedupedPermissions) {
        if (!hasPermission(callerWithPerms, perm)) {
          throw new ForbiddenError(
            `Cannot grant scope '${perm}' that you do not hold`,
            'INSUFFICIENT_PERMISSIONS'
          );
        }
      }

      const callerScope = await accessScopeResolver.resolve(caller.id);
      if (callerScope.operationalSiteIds !== null) {
        if (params.allTenantSites) {
          throw new ForbiddenError(
            'Location-restricted managers cannot grant tenant-wide site access',
            'FORBIDDEN_SITE_ACCESS'
          );
        }
        for (const siteId of dedupedSites) {
          if (!callerScope.operationalSiteIds.includes(siteId)) {
            throw new ForbiddenError(
              `Cannot grant access to site ${siteId} outside your scope`,
              'FORBIDDEN_SITE_ACCESS'
            );
          }
        }
      }
    }

    if (targetTenantId) {
      const tenant = await apiKeyRepository.findTenantStatus(targetTenantId);
      if (!tenant || tenant.deletedAt !== null || tenant.status !== 'ACTIVE') {
        throw new NotFoundError(`Active tenant ${targetTenantId} not found`, 'TENANT_NOT_FOUND');
      }
      if (dedupedSites.length > 0) {
        await locationService.assertTenantSiteOwnership(targetTenantId, dedupedSites);
      }
    }

    return { tenantId: targetTenantId, siteIds: dedupedSites, permissions: dedupedPermissions };
  }

  private async assertCanAdministerExistingKey(
    caller: BMSUser,
    existing: NonNullable<Awaited<ReturnType<typeof apiKeyRepository.findById>>>
  ) {
    if (isSuperAdminUser(caller)) return;
    if (!caller.tenantId || existing.tenantId !== caller.tenantId) {
      throw new ForbiddenError('Cannot access API key outside your tenant', 'FORBIDDEN_TENANT_ACCESS');
    }

    const perms = parseStoredPermissions(existing.permissions, false);
    const callerPerms = await permissionResolver.resolve(caller.id);
    const callerWithPerms: BMSUser = { ...caller, permissions: callerPerms };
    for (const perm of perms) {
      if (!hasPermission(callerWithPerms, perm)) {
        throw new ForbiddenError(
          `Cannot administer API key holding scope '${perm}' outside your permissions`,
          'INSUFFICIENT_PERMISSIONS'
        );
      }
    }

    const callerScope = await accessScopeResolver.resolve(caller.id);
    if (callerScope.operationalSiteIds !== null) {
      if (
        existing.allTenantSites ||
        !existing.siteIds.every((s) => callerScope.operationalSiteIds!.includes(s))
      ) {
        throw new ForbiddenError(
          'Cannot administer API key with site grants outside your scope',
          'FORBIDDEN_SITE_ACCESS'
        );
      }
    }
  }

  async issueKey(caller: BMSUser, input: CreateApiKeyInput) {
    const serviceIdentity = input.serviceIdentity ?? null;
    const grants = await this.validateKeyGrants(caller, {
      serviceIdentity,
      tenantId: input.tenantId,
      siteIds: input.siteIds ?? [],
      allTenantSites: Boolean(input.allTenantSites),
      permissions: input.permissions ?? [],
    });

    const expiresAt = resolveExpiry(input.expiresAt, input.expiresInSeconds);
    const { rawSecret, keyPrefix, hash } = generateSecret(serviceIdentity);

    const created = await apiKeyRepository.create({
      userId: caller.id,
      name: input.name,
      keyPrefix,
      hash,
      serviceIdentity,
      tenantId: grants.tenantId,
      siteIds: grants.siteIds,
      allTenantSites: Boolean(input.allTenantSites),
      permissions: grants.permissions,
      expiresAt,
    });

    logger.info('Issued API key', {
      keyId: created.id,
      keyPrefix: created.key,
      serviceIdentity: created.serviceIdentity,
      tenantId: created.tenantId,
      siteCount: created.siteIds.length,
      allTenantSites: created.allTenantSites,
      issuedBy: caller.id,
    });

    return {
      ...sanitizeApiKeyRecord(created),
      secret: rawSecret,
    };
  }

  async listKeys(caller: BMSUser, query: ListApiKeysQuery) {
    const isSuper = isSuperAdminUser(caller);
    let tenantFilter = query.tenantId;

    if (!isSuper) {
      if (!caller.tenantId) {
        throw new ForbiddenError('Tenant context required to list API keys', 'TENANT_REQUIRED');
      }
      if (query.tenantId && query.tenantId !== caller.tenantId) {
        throw new ForbiddenError('Cannot list API keys for another tenant', 'FORBIDDEN_TENANT_ACCESS');
      }
      tenantFilter = caller.tenantId;
    }

    const keys = await apiKeyRepository.listKeys({
      tenantId: tenantFilter,
      serviceIdentity: query.serviceIdentity,
      includeRevoked: query.includeRevoked,
    });

    if (isSuper) {
      return keys.map(sanitizeApiKeyRecord);
    }

    const callerScope = await accessScopeResolver.resolve(caller.id);
    if (callerScope.operationalSiteIds === null) {
      return keys.map(sanitizeApiKeyRecord);
    }

    const allowedSites = new Set(callerScope.operationalSiteIds);
    return keys
      .filter((k) => !k.allTenantSites && k.siteIds.every((id) => allowedSites.has(id)))
      .map(sanitizeApiKeyRecord);
  }

  async rotateKey(caller: BMSUser, keyId: string, input: RotateApiKeyInput) {
    const existing = await apiKeyRepository.findById(keyId);
    if (!existing) {
      throw new NotFoundError('API key not found', 'API_KEY_NOT_FOUND');
    }

    await this.assertCanAdministerExistingKey(caller, existing);

    if (!existing.isActive || existing.revokedAt !== null) {
      throw new BadRequestError('Cannot rotate a revoked API key', 'API_KEY_REVOKED');
    }
    if (existing.expiresAt && existing.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestError('Cannot rotate an expired API key', 'API_KEY_EXPIRED');
    }

    const newExpiresAt = resolveExpiry(input.expiresAt, input.expiresInSeconds) ?? existing.expiresAt;
    const { rawSecret, keyPrefix, hash } = generateSecret(existing.serviceIdentity);
    const now = new Date();
    const overlapSeconds = input.overlapSeconds ?? 300;

    let oldKeyUpdates: {
      expiresAt: Date | null;
      isActive: boolean;
      revokedAt: Date | null;
      revokedById: string | null;
      revokeReason: string | null;
    };

    if (overlapSeconds === 0) {
      oldKeyUpdates = {
        expiresAt: existing.expiresAt,
        isActive: false,
        revokedAt: now,
        revokedById: caller.id,
        revokeReason: 'Rotated immediately',
      };
    } else {
      const overlapExpiry = new Date(now.getTime() + overlapSeconds * 1000);
      const boundedExpiry =
        existing.expiresAt && existing.expiresAt.getTime() < overlapExpiry.getTime()
          ? existing.expiresAt
          : overlapExpiry;

      oldKeyUpdates = {
        expiresAt: boundedExpiry,
        isActive: true,
        revokedAt: null,
        revokedById: null,
        revokeReason: null,
      };
    }

    const { created, previousKey } = await apiKeyRepository.rotateWithOverlap({
      oldKeyId: existing.id,
      oldKeyUpdates,
      replacement: {
        userId: caller.id,
        name: input.name || existing.name,
        keyPrefix,
        hash,
        serviceIdentity: existing.serviceIdentity,
        tenantId: existing.tenantId,
        siteIds: existing.siteIds,
        allTenantSites: existing.allTenantSites,
        permissions: parseStoredPermissions(existing.permissions, Boolean(existing.serviceIdentity)),
        expiresAt: newExpiresAt,
      },
    });

    if (overlapSeconds === 0 && existing.serviceIdentity) {
      await accessScopeResolver.invalidateUser(`svc:${existing.id}`);
    }

    logger.info('Rotated API key', {
      oldKeyId: existing.id,
      newKeyId: created.id,
      serviceIdentity: created.serviceIdentity,
      tenantId: created.tenantId,
      overlapSeconds,
      rotatedBy: caller.id,
    });

    return {
      ...sanitizeApiKeyRecord(created),
      secret: rawSecret,
      previousKey,
    };
  }

  async revokeKey(caller: BMSUser, keyId: string, input: RevokeApiKeyInput) {
    const existing = await apiKeyRepository.findById(keyId);
    if (!existing) {
      throw new NotFoundError('API key not found', 'API_KEY_NOT_FOUND');
    }

    await this.assertCanAdministerExistingKey(caller, existing);

    if (!existing.isActive || existing.revokedAt !== null) {
      return sanitizeApiKeyRecord(existing);
    }

    const revoked = await apiKeyRepository.revoke(
      existing.id,
      caller.id,
      input.reason || 'Revoked by administrator'
    );

    if (existing.serviceIdentity) {
      await accessScopeResolver.invalidateUser(`svc:${existing.id}`);
    }

    logger.info('Revoked API key', {
      keyId: revoked.id,
      serviceIdentity: revoked.serviceIdentity,
      tenantId: revoked.tenantId,
      revokedBy: caller.id,
    });

    return sanitizeApiKeyRecord(revoked);
  }
}

export const apiKeyService = new ApiKeyService();
