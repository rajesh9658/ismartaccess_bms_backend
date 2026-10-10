import logger from '../../common/utils/logger';
import { BMSUser, isSuperAdminUser } from '../../common/utils/api-client';
import { ForbiddenError, NotFoundError, BadRequestError } from '../../common/errors/HttpErrors';
import { userLocationMappingRepository } from './user-location-mapping.repository';
import { accessScopeResolver, ScopedResource } from '../rbac/access-scope-resolver';

export interface LocationMappingInput {
  companyId?: string | null;
  tenantId?: string | null;
  zoneId?: string | null;
  tenantAreaId?: string | null;
  siteId?: number | null;
  areaId?: number | null;
  assetId?: string | null;
  deviceId?: number | null;
}

export class UserLocationMappingService {
  /**
   * Save user location mappings by diff inside one atomic transaction with audit logging
   */
  async saveUserLocationMappings(
    targetUserId: string,
    mappings: LocationMappingInput[],
    executor: BMSUser
  ): Promise<{ added: LocationMappingInput[]; removed: LocationMappingInput[] }> {
    const targetUser = await userLocationMappingRepository.getUserLocationContext(targetUserId);

    if (!targetUser || targetUser.role === 'SUPER_ADMIN') {
      throw new NotFoundError(`User ${targetUserId} not found`, 'USER_NOT_FOUND');
    }

    const targetTenantId = targetUser.tenantId;
    const targetCompanyId = targetUser.companyId;

    // User must belong to at least one org level
    if (!targetTenantId && !targetCompanyId) {
      throw new BadRequestError(
        'User does not belong to any organization (no tenantId or companyId)',
        'TENANT_REQUIRED'
      );
    }

    // 1. Validate each target node: must belong to target user's org AND executor must have access
    await this.validateLocationMappings(mappings, targetTenantId, targetCompanyId, executor);

    // 2. Save diff in one transaction (sets locationRestricted = true)
    const diff = await userLocationMappingRepository.saveLocationMappingsDiff(
      targetUserId,
      mappings,
      executor.id
    );

    // 3. Invalidate target user scope cache
    await accessScopeResolver.invalidateUser(targetUserId);

    // 4. Structured audit log line
    logger.info('RBAC_LOCATION_MUTATION', {
      action: 'LOCATION_MAPPINGS_UPDATED',
      actorId: executor.id,
      tenantId: targetTenantId,
      companyId: targetCompanyId,
      targetId: targetUserId,
      addedMappings: diff.added,
      removedMappings: diff.removed,
      locationRestricted: true,
    });

    return diff;
  }

  /**
   * Validate location mappings against target organization and executor authorization
   */
  async validateLocationMappings(
    mappings: LocationMappingInput[],
    targetTenantId: string | null,
    targetCompanyId: string | null,
    executor: BMSUser
  ): Promise<void> {
    const isSuper = isSuperAdminUser(executor);

    for (const m of mappings) {
      const nonNullFields = Object.entries(m).filter(([_, v]) => v !== null && v !== undefined);
      if (nonNullFields.length !== 1) {
        throw new BadRequestError(
          'Each mapping must target exactly one entity level',
          'INVALID_MAPPING_TARGET'
        );
      }

      let resource: ScopedResource | null = null;
      let ownerTenant: string | null = null;
      let ownerCompany: string | null = null;

      if (m.tenantId) {
        const ownership = await userLocationMappingRepository.getNodeOwnership('tenant', m.tenantId);
        ownerTenant = ownership.tenantId;
        ownerCompany = ownership.companyId;
      } else if (m.companyId) {
        ownerCompany = m.companyId;
        if (targetTenantId) {
          // For tenant-scoped users: verify this company owns their tenant
          const companyTenantIds = await userLocationMappingRepository.getCompanyTenantIds(m.companyId);
          if (!companyTenantIds.includes(targetTenantId)) ownerCompany = null;
        }
      } else if (m.siteId) {
        const ownership = await userLocationMappingRepository.getNodeOwnership('site', m.siteId);
        ownerTenant = ownership.tenantId;
        ownerCompany = ownership.companyId;
        resource = { type: 'site', id: m.siteId };
      } else if (m.deviceId) {
        const ownership = await userLocationMappingRepository.getNodeOwnership('device', m.deviceId);
        ownerTenant = ownership.tenantId;
        ownerCompany = ownership.companyId;
        resource = { type: 'device', id: m.deviceId };
      } else if (m.assetId) {
        const ownership = await userLocationMappingRepository.getNodeOwnership('asset', m.assetId);
        ownerTenant = ownership.tenantId;
        ownerCompany = ownership.companyId;
        resource = { type: 'asset', id: m.assetId };
      } else if (m.areaId) {
        const ownership = await userLocationMappingRepository.getNodeOwnership('area', m.areaId);
        ownerTenant = ownership.tenantId;
        ownerCompany = ownership.companyId;
        resource = { type: 'area', id: m.areaId };
      } else if (m.zoneId) {
        const ownership = await userLocationMappingRepository.getNodeOwnership('zone', m.zoneId);
        ownerTenant = ownership.tenantId;
        ownerCompany = ownership.companyId;
        resource = { type: 'zone', id: m.zoneId };
      } else if (m.tenantAreaId) {
        const ownership = await userLocationMappingRepository.getNodeOwnership('tenantArea', m.tenantAreaId);
        ownerTenant = ownership.tenantId;
        ownerCompany = ownership.companyId;
        resource = { type: 'tenantArea', id: m.tenantAreaId };
      }

      // Check org ownership: entity must belong to target user's tenant OR company
      const tenantMatch = Boolean(ownerTenant && targetTenantId && ownerTenant === targetTenantId);
      const companyMatch = Boolean(ownerCompany && targetCompanyId && ownerCompany === targetCompanyId);
      if (!tenantMatch && !companyMatch) {
        throw new ForbiddenError(
          'Access denied: Target location entity does not belong to user organization',
          'CROSS_TENANT_LOCATION_FORBIDDEN'
        );
      }

      // Check executor escalation barrier
      if (!isSuper) {
        if (m.tenantId) {
          if (executor.tenantId !== m.tenantId || executor.locationRestricted) {
            throw new ForbiddenError(
              'Access denied: You cannot grant tenant-wide access',
              'LOCATION_ESCALATION_FORBIDDEN'
            );
          }
        } else if (m.companyId) {
          throw new ForbiddenError(
            'Access denied: Only system administrators can grant company-wide access',
            'LOCATION_ESCALATION_FORBIDDEN'
          );
        } else if (resource) {
          try {
            await accessScopeResolver.assertAccess(executor, resource);
          } catch (err: any) {
            throw new ForbiddenError(
              'Access denied: You cannot grant access to locations outside your authorized scope',
              'LOCATION_ESCALATION_FORBIDDEN'
            );
          }
        }
      }
    }
  }

  /**
   * Explicit administrative clear of user location restrictions
   */
  async clearLocationRestrictions(targetUserId: string, executor: BMSUser): Promise<void> {
    const targetUser = await userLocationMappingRepository.getUserLocationContext(targetUserId);

    if (!targetUser) {
      throw new NotFoundError(`User ${targetUserId} not found`, 'USER_NOT_FOUND');
    }

    const isSuper = isSuperAdminUser(executor);
    if (!isSuper && executor.tenantId !== targetUser.tenantId) {
      throw new ForbiddenError(
        'Access denied: Cannot clear location restrictions for another organization',
        'CROSS_TENANT_ACCESS_DENIED'
      );
    }

    await userLocationMappingRepository.clearLocationRestrictions(targetUserId);
    await accessScopeResolver.invalidateUser(targetUserId);

    logger.info('RBAC_LOCATION_MUTATION', {
      action: 'LOCATION_RESTRICTIONS_CLEARED',
      actorId: executor.id,
      tenantId: targetUser.tenantId,
      targetId: targetUserId,
      locationRestricted: false,
    });
  }
}

export const userLocationMappingService = new UserLocationMappingService();
