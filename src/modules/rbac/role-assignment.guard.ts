import { NotFoundError, ForbiddenError } from '../../common/errors/HttpErrors';
import { BMSUser, isSuperAdminUser } from '../../common/utils/api-client';
import { UserRole } from '../../generated/prisma/client';
import { roleRepository } from './role.repository';
import { tenantRepository } from '../tenant/tenant.repository';
import { permissionResolver } from './permission-resolver';
import { expandPermissions } from './permissions.registry';

export interface RoleAssignmentResolution {
  resolvedRole: UserRole;
  resolvedRoleId?: string;
}

export class RoleAssignmentGuard {
  /**
   * Validate role assignment and enforce all escalation, tenant, and company boundaries.
   * Resolves role enum and roleId in lockstep.
   */
  async validateAndResolveRoleAssignment(
    executor?: BMSUser,
    targetRole?: UserRole | string,
    targetRoleId?: string,
    targetTenantId?: string | null,
    targetCompanyId?: string | null
  ): Promise<RoleAssignmentResolution> {
    // SUPER_ADMIN assignment barrier: No API caller may assign the SUPER_ADMIN role (including a SUPER_ADMIN)
    if (
      targetRole === 'SUPER_ADMIN' ||
      targetRole === UserRole.SUPER_ADMIN ||
      (typeof targetRole === 'string' && targetRole.toUpperCase() === 'SUPER_ADMIN')
    ) {
      throw new ForbiddenError(
        'Access denied: The SUPER_ADMIN role cannot be assigned through the API',
        'SUPER_ADMIN_NOT_ASSIGNABLE'
      );
    }

    let resolvedRole = (targetRole as UserRole) || UserRole.VIEWER;
    let resolvedRoleId = targetRoleId;

    const isSuper = executor ? isSuperAdminUser(executor) : false;

    // 1. Role ID Branch
    if (targetRoleId) {
      const roleRecord = await roleRepository.findById(targetRoleId);

      if (!roleRecord) {
        throw new NotFoundError(`Role ${targetRoleId} not found`, 'ROLE_NOT_FOUND');
      }

      if (roleRecord.name === 'SUPER_ADMIN' || roleRecord.name.toUpperCase() === 'SUPER_ADMIN') {
        throw new ForbiddenError(
          'Access denied: The SUPER_ADMIN role cannot be assigned through the API',
          'SUPER_ADMIN_NOT_ASSIGNABLE'
        );
      }

      const roleCodes = roleRecord.rolePermissions.map((rp: any) => rp.permission.code);
      const isPrivileged =
        (roleRecord.isPredefined
          ? (roleRecord.name === 'SUPER_ADMIN' || roleRecord.name === 'ADMIN')
          : (roleRecord.name.toUpperCase() === 'ADMIN' || roleRecord.name.toUpperCase() === 'SUPER_ADMIN')) ||
        roleCodes.includes('role:manage') ||
        roleCodes.includes('*');

      if (isPrivileged && executor && !isSuper) {
        throw new ForbiddenError(
          'Access denied: Only Super Administrators can assign Administrator or Role-Management roles',
          'ROLE_ESCALATION_FORBIDDEN'
        );
      }

      // Company Scope Check: Custom company-scoped role must match target user's company
      if (roleRecord.companyId && !roleRecord.tenantId) {
        let matchesCompany = false;
        if (targetCompanyId && targetCompanyId === roleRecord.companyId) {
          matchesCompany = true;
        } else if (targetTenantId) {
          const targetTenant = await tenantRepository.findById(targetTenantId);
          if (targetTenant && targetTenant.companyId === roleRecord.companyId) {
            matchesCompany = true;
          }
        }

        if (!matchesCompany && !isSuper) {
          throw new ForbiddenError(
            'Access denied: Cannot assign a company-scoped role to a user outside that company organization',
            'CROSS_COMPANY_ROLE_FORBIDDEN'
          );
        }

        if (executor && !isSuper && executor.companyId && executor.companyId !== roleRecord.companyId) {
          throw new ForbiddenError(
            'Access denied: Cannot assign a role belonging to another company organization',
            'CROSS_COMPANY_ROLE_FORBIDDEN'
          );
        }
      }

      // Tenant Scope Check: Custom role must match target user's tenant organization
      if (roleRecord.tenantId) {
        if (!targetTenantId || roleRecord.tenantId !== targetTenantId) {
          throw new ForbiddenError(
            'Access denied: Cannot assign a tenant-scoped role to a user without matching tenant organization',
            'CROSS_TENANT_ROLE_FORBIDDEN'
          );
        }
      }

      // Executor Tenant Check: Applies only to tenant-scoped callers (not company-level users with null tenantId)
      if (roleRecord.tenantId && executor?.tenantId && roleRecord.tenantId !== executor.tenantId) {
        throw new ForbiddenError(
          'Access denied: Cannot assign a role belonging to another tenant organization',
          'CROSS_TENANT_ROLE_FORBIDDEN'
        );
      }

      // Company-level Executor Boundary Check
      if (executor && !isSuper && executor.companyId && !executor.tenantId && targetTenantId) {
        const targetTenant = await tenantRepository.findById(targetTenantId);
        if (!targetTenant || targetTenant.companyId !== executor.companyId) {
          throw new ForbiddenError(
            'Access denied: Target tenant does not belong to your company organization',
            'CROSS_COMPANY_TENANT_FORBIDDEN'
          );
        }
      }

      // Implies-expanded subset check for roleId branch
      if (executor && !isSuper) {
        const executorPermissions =
          executor.permissions && (executor.permissions as string[]).length > 0
            ? (executor.permissions as string[])
            : await permissionResolver.resolve(executor.id);
        const expandedTargetCodes = expandPermissions(roleCodes);
        const hasAllPermissions = expandedTargetCodes.every(
          (code: string) => executorPermissions.includes(code) || executorPermissions.includes('*')
        );
        if (!hasAllPermissions) {
          throw new ForbiddenError(
            'Access denied: You cannot assign a role with permissions exceeding your own',
            'ROLE_ESCALATION_FORBIDDEN'
          );
        }
      }

      if (roleRecord.isPredefined && Object.values(UserRole).includes(roleRecord.name as UserRole)) {
        resolvedRole = roleRecord.name as UserRole;
      } else {
        resolvedRole = UserRole.VIEWER;
      }
      resolvedRoleId = roleRecord.id;
    } else if (targetRole) {
      // 2. Enum Role Branch
      if ((targetRole === 'SUPER_ADMIN' || targetRole === 'ADMIN' || targetRole === UserRole.SUPER_ADMIN || targetRole === UserRole.ADMIN) && executor && !isSuper) {
        throw new ForbiddenError(
          'Access denied: Only Super Administrators can assign Administrator accounts',
          'ROLE_ESCALATION_FORBIDDEN'
        );
      }

      resolvedRole = targetRole as UserRole;
      const predefined = await roleRepository.findPredefinedByName(targetRole);

      if (predefined) {
        resolvedRoleId = predefined.id;
        if (Object.values(UserRole).includes(predefined.name as UserRole)) {
          resolvedRole = predefined.name as UserRole;
        }

        // Implies-expanded subset check for enum role branch
        if (executor && !isSuper) {
          const executorPermissions =
            executor.permissions && (executor.permissions as string[]).length > 0
              ? (executor.permissions as string[])
              : await permissionResolver.resolve(executor.id);
          const enumRoleCodes = predefined.rolePermissions.map((rp: any) => rp.permission.code);
          const expandedEnumCodes = expandPermissions(enumRoleCodes);
          const hasAllPermissions = expandedEnumCodes.every(
            (code: string) => executorPermissions.includes(code) || executorPermissions.includes('*')
          );
          if (!hasAllPermissions) {
            throw new ForbiddenError(
              'Access denied: You cannot assign a role with permissions exceeding your own',
              'ROLE_ESCALATION_FORBIDDEN'
            );
          }
        }
      } else {
        // Look up custom role by name in target tenant or company scope
        const customRole = await roleRepository.findByNameAndScope(targetRole, {
          tenantId: targetTenantId,
          companyId: targetCompanyId,
        });

        if (customRole) {
          return this.validateAndResolveRoleAssignment(
            executor,
            undefined,
            customRole.id,
            targetTenantId,
            targetCompanyId
          );
        } else if (Object.values(UserRole).includes(targetRole as UserRole)) {
          resolvedRole = targetRole as UserRole;
        } else {
          throw new NotFoundError(`Role '${targetRole}' not found`, 'ROLE_NOT_FOUND');
        }
      }
    }

    return { resolvedRole, resolvedRoleId };
  }
}

export const roleAssignmentGuard = new RoleAssignmentGuard();
