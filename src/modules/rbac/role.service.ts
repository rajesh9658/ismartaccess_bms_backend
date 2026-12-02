import {
  NotFoundError,
  ConflictError,
  BadRequestError,
  ForbiddenError,
} from '../../common/errors/HttpErrors';
import { BMSUser, isSuperAdminUser, hasPermission } from '../../common/utils/api-client';
import {
  PERMISSION_DEFINITIONS,
  isValidPermissionCode,
} from './permissions.registry';
import { entitlementService } from './entitlement.service';
import { permissionResolver } from './permission-resolver';
import { roleRepository } from './role.repository';
import { permissionRepository } from './permission.repository';
import { CreateRoleInput, UpdateRoleInput, CloneRoleInput } from './role.dto';
import { tenantRepository } from '../tenant/tenant.repository';
import { companyRepository } from '../company/company.repository';
import logger from '../../common/utils/logger';

export class RoleService {
  /**
   * Get catalog permissions filtered by tenant entitlement
   */
  async getPermissions(caller: BMSUser, tenantIdQuery?: string) {
    const effectiveTenantId = isSuperAdminUser(caller)
      ? tenantIdQuery || null
      : caller.tenantId || null;

    const entitledCategories = await entitlementService.getEntitledCategories(effectiveTenantId);
    const filtered = entitlementService.filterPermissions(
      PERMISSION_DEFINITIONS,
      entitledCategories
    );

    return filtered.filter((p: any) => (p.code || p) !== '*');
  }

  /**
   * List predefined system roles + custom roles belonging to caller's tenant or company
   */
  async getRoles(caller: BMSUser, tenantIdQuery?: string, companyIdQuery?: string) {
    const isSuper = isSuperAdminUser(caller);

    // 1. SuperAdmin with no explicit filters sees ALL roles (predefined + all company + all tenant roles)
    if (isSuper && !tenantIdQuery && !companyIdQuery) {
      const roles = await roleRepository.findRoles({
        isDeleted: false,
        name: { not: 'SUPER_ADMIN' },
      });

      return roles
        .filter((r) => r.name !== 'SUPER_ADMIN' && r.name.toUpperCase() !== 'SUPER_ADMIN')
        .map((r) => ({
          id: r.id,
          name: r.name,
          description: r.description,
          isPredefined: r.isPredefined,
          tenantId: r.tenantId,
          companyId: r.companyId,
          companyName: (r as any).company?.name || null,
          tenantName: (r as any).tenant?.name || null,
          permissions: r.rolePermissions.map((rp) => rp.permission.code),
          userCount: r._count.users,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        }));
    }

    if (!isSuper && (
      (tenantIdQuery && (caller.tenantId ? tenantIdQuery !== caller.tenantId : !caller.companyId)) ||
      (companyIdQuery && !caller.tenantId && companyIdQuery !== caller.companyId)
    )) {
      throw new ForbiddenError('Role filters are outside your organization', 'FORBIDDEN_ROLE_SCOPE');
    }

    const targetTenantId = tenantIdQuery || (isSuper ? undefined : caller.tenantId);
    let targetCompanyId = companyIdQuery || (isSuper ? undefined : caller.companyId);

    if (targetTenantId) {
      const tenant = await tenantRepository.findById(targetTenantId, false);
      if (!tenant) {
        throw new NotFoundError('Role filter tenant not found', 'TENANT_NOT_FOUND');
      }
      if (!isSuper && caller.companyId && caller.companyId !== tenant.companyId) {
        throw new ForbiddenError('Role filters are outside your organization', 'FORBIDDEN_ROLE_SCOPE');
      }
      if (companyIdQuery && companyIdQuery !== tenant.companyId) {
        throw new ForbiddenError('Role filters are outside the selected organization', 'FORBIDDEN_ROLE_SCOPE');
      }
      targetCompanyId = tenant.companyId ?? undefined;
    }

    const orConditions: any[] = [
      { tenantId: null, companyId: null }, // System predefined roles
    ];

    if (targetCompanyId) {
      orConditions.push({ companyId: targetCompanyId, tenantId: null });
      // If querying by company without a specific tenant, also include all roles belonging to that company's tenants
      if (!targetTenantId) {
        orConditions.push({ tenant: { companyId: targetCompanyId } });
      }
    }

    if (targetTenantId) {
      orConditions.push({
        tenantId: targetTenantId,
        ...(targetCompanyId ? { tenant: { companyId: targetCompanyId } } : {}),
      });
    }

    const where: any = {
      isDeleted: false,
      name: { not: 'SUPER_ADMIN' },
      OR: orConditions,
    };

    const roles = await roleRepository.findRoles(where);

    return roles
      .filter((r) => r.name !== 'SUPER_ADMIN' && r.name.toUpperCase() !== 'SUPER_ADMIN')
      .map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        isPredefined: r.isPredefined,
        tenantId: r.tenantId,
        companyId: r.companyId,
        companyName: (r as any).company?.name || null,
        tenantName: (r as any).tenant?.name || null,
        permissions: r.rolePermissions.map((rp) => rp.permission.code),
        userCount: r._count.users,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      }));
  }

  /**
   * Get role by ID with tenant and company boundary enforcement
   */
  async getRoleById(roleId: string, caller: BMSUser) {
    const role = await roleRepository.findById(roleId);

    if (!role || role.name === 'SUPER_ADMIN' || role.name.toUpperCase() === 'SUPER_ADMIN') {
      throw new NotFoundError(`Role ${roleId} not found`, 'ROLE_NOT_FOUND');
    }

    // Boundary check: system predefined roles are visible to all; company/tenant scoped roles require caller matching
    if (!isSuperAdminUser(caller)) {
      if (role.companyId !== null && role.tenantId === null) {
        let hasCompanyAccess = caller.companyId === role.companyId;
        if (!hasCompanyAccess && caller.tenantId) {
          const tenant = await tenantRepository.findById(caller.tenantId, false);
          if (tenant?.companyId === role.companyId) {
            hasCompanyAccess = true;
          }
        }
        if (!hasCompanyAccess) {
          throw new NotFoundError(`Role ${roleId} not found`, 'ROLE_NOT_FOUND');
        }
      } else if (role.tenantId !== null) {
        if (caller.tenantId !== role.tenantId) {
          throw new NotFoundError(`Role ${roleId} not found`, 'ROLE_NOT_FOUND');
        }
      }
    }

    return {
      id: role.id,
      name: role.name,
      description: role.description,
      isPredefined: role.isPredefined,
      tenantId: role.tenantId,
      companyId: role.companyId,
      companyName: (role as any).company?.name || null,
      tenantName: (role as any).tenant?.name || null,
      permissions: role.rolePermissions.map((rp) => rp.permission.code),
      userCount: role._count.users,
      createdAt: role.createdAt,
      updatedAt: role.updatedAt,
    };
  }

  /**
   * Create custom tenant or company role
   */
  async createRole(data: CreateRoleInput, caller: BMSUser) {
    const isSuper = isSuperAdminUser(caller);
    let targetTenantId: string | null = null;
    let targetCompanyId: string | null = null;

    if (data.companyId) {
      // Explicit company role requested
      const company = await companyRepository.findById(data.companyId);
      if (!company) {
        throw new NotFoundError(`Company with ID '${data.companyId}' not found`, 'COMPANY_NOT_FOUND');
      }
      if (!isSuper && caller.companyId !== data.companyId) {
        throw new ForbiddenError(
          'Access denied: Cannot create role for another company organization',
          'CROSS_COMPANY_ROLE_FORBIDDEN'
        );
      }
      targetCompanyId = data.companyId;
    } else if (data.tenantId) {
      // Caller passed tenantId. Check if it's a tenant or actually a company ID
      const tenant = await tenantRepository.findById(data.tenantId, false);
      if (tenant) {
        if (!isSuper && caller.tenantId && caller.tenantId !== tenant.id) {
          throw new ForbiddenError(
            'Access denied: Cannot create role for another tenant organization',
            'CROSS_TENANT_ROLE_FORBIDDEN'
          );
        }
        if (!isSuper && caller.companyId && !caller.tenantId && tenant.companyId !== caller.companyId) {
          throw new ForbiddenError(
            'Access denied: Target tenant does not belong to your company organization',
            'CROSS_COMPANY_TENANT_FORBIDDEN'
          );
        }
        targetTenantId = tenant.id;
      } else {
        // Fallback: check if tenantId provided is actually a company ID
        const company = await companyRepository.findById(data.tenantId);
        if (company) {
          if (!isSuper && caller.companyId && caller.companyId !== company.id) {
            throw new ForbiddenError(
              'Access denied: Cannot create role for another company organization',
              'CROSS_COMPANY_ROLE_FORBIDDEN'
            );
          }
          targetCompanyId = company.id;
        } else {
          throw new NotFoundError(
            `Tenant or Company with ID '${data.tenantId}' not found. Please provide a valid tenantId or companyId.`,
            'ENTITY_NOT_FOUND'
          );
        }
      }
    } else {
      // Neither companyId nor tenantId provided in body
      if (isSuper) {
        targetTenantId = caller.tenantId || null;
        targetCompanyId = caller.companyId || null;
      } else if (caller.tenantId) {
        targetTenantId = caller.tenantId;
      } else if (caller.companyId) {
        targetCompanyId = caller.companyId;
      } else {
        throw new BadRequestError('Tenant or Company context required to create a role', 'CONTEXT_REQUIRED');
      }
    }

    // Validate permission codes against catalog & reject wildcard '*'
    if (data.permissionCodes.includes('*')) {
      throw new BadRequestError(
        "Wildcard '*' permission cannot be assigned to custom roles",
        'INVALID_PERMISSION_CODE'
      );
    }
    for (const code of data.permissionCodes) {
      if (!isValidPermissionCode(code)) {
        throw new BadRequestError(
          `Invalid permission code '${code}'`,
          'INVALID_PERMISSION_CODE'
        );
      }
    }

    // Privilege escalation barrier: only SuperAdmin can create roles granting role:manage or *
    const isPrivileged =
      data.name.toUpperCase() === 'SUPER_ADMIN' ||
      data.name.toUpperCase() === 'ADMIN' ||
      data.permissionCodes.includes('role:manage') ||
      data.permissionCodes.includes('*');

    if (isPrivileged && !isSuper) {
      throw new ForbiddenError(
        'Access denied: Only Super Administrators can create roles granting role:manage or administrator access',
        'ROLE_ESCALATION_FORBIDDEN'
      );
    }

    // Subset check: non-superadmin caller must possess every permission they are granting
    if (!isSuper) {
      const callerPerms =
        caller.permissions && caller.permissions.length > 0
          ? caller.permissions
          : await permissionResolver.resolve(caller.id);
      const simulatedCaller: BMSUser = {
        ...caller,
        permissions: callerPerms,
      };

      for (const code of data.permissionCodes) {
        if (!hasPermission(simulatedCaller, code)) {
          throw new ForbiddenError(
            `Access denied: You cannot grant permission '${code}' which you do not possess`,
            'PERMISSION_SUBSET_VIOLATION'
          );
        }
      }
    }

    // Check unique name in scope
    const existing = await roleRepository.findByNameAndScope(data.name, {
      tenantId: targetTenantId,
      companyId: targetCompanyId,
    });

    if (existing) {
      const scopeLabel = targetTenantId ? 'tenant' : targetCompanyId ? 'company' : 'system';
      throw new ConflictError(
        `A role with name '${data.name}' already exists in this ${scopeLabel}`,
        'ROLE_ALREADY_EXISTS'
      );
    }

    // Find feature permission IDs
    const permissions = await permissionRepository.findByCodes(data.permissionCodes);

    const newRole = await roleRepository.createWithPermissions(
      {
        name: data.name,
        description: data.description,
        tenantId: targetTenantId,
        companyId: targetCompanyId,
        isPredefined: false,
        createdById: caller.id,
      },
      permissions.map((p) => p.id)
    );

    logger.info('RBAC_ROLE_MUTATION', {
      action: 'ROLE_CREATED',
      actorId: caller.id,
      tenantId: targetTenantId,
      companyId: targetCompanyId,
      targetId: newRole.id,
      roleId: newRole.id,
      roleName: newRole.name,
      addedPermissions: data.permissionCodes,
      removedPermissions: [],
    });

    return this.getRoleById(newRole.id, caller);
  }

  /**
   * Update custom tenant role
   */
  async updateRole(roleId: string, data: UpdateRoleInput, caller: BMSUser) {
    const isSuper = isSuperAdminUser(caller);

    const role = await roleRepository.findById(roleId);

    if (!role) {
      throw new NotFoundError(`Role ${roleId} not found`, 'ROLE_NOT_FOUND');
    }

    // Predefined roles are immutable
    if (role.isPredefined || role.name === 'SUPER_ADMIN' || role.name.toUpperCase() === 'SUPER_ADMIN') {
      throw new BadRequestError(
        'Predefined system roles cannot be modified',
        'PREDEFINED_ROLE_IMMUTABLE'
      );
    }

    // Scope boundary check
    if (!isSuper) {
      if (role.companyId !== null && role.tenantId === null) {
        if (caller.companyId !== role.companyId) {
          throw new NotFoundError(`Role ${roleId} not found`, 'ROLE_NOT_FOUND');
        }
      } else if (role.tenantId !== null) {
        if (caller.tenantId !== role.tenantId) {
          throw new NotFoundError(`Role ${roleId} not found`, 'ROLE_NOT_FOUND');
        }
      }
    }

    // Unique name check if name is changed
    if (data.name && data.name.toLowerCase() !== role.name.toLowerCase()) {
      const existing = await roleRepository.findByNameAndScope(
        data.name,
        { tenantId: role.tenantId, companyId: role.companyId },
        roleId
      );

      if (existing) {
        const scopeLabel = role.tenantId ? 'tenant' : role.companyId ? 'company' : 'system';
        throw new ConflictError(
          `A role with name '${data.name}' already exists in this ${scopeLabel}`,
          'ROLE_ALREADY_EXISTS'
        );
      }
    }

    // Permission validations and escalation checks if permissionCodes provided
    let permissionIds: string[] | undefined;
    let checkLastAdminTenantId: string | null = null;
    let checkLastAdminCompanyId: string | null = null;

    if (data.permissionCodes) {
      if (data.permissionCodes.includes('*')) {
        throw new BadRequestError(
          "Wildcard '*' permission cannot be assigned to custom roles",
          'INVALID_PERMISSION_CODE'
        );
      }
      for (const code of data.permissionCodes) {
        if (!isValidPermissionCode(code)) {
          throw new BadRequestError(
            `Invalid permission code '${code}'`,
            'INVALID_PERMISSION_CODE'
          );
        }
      }

      const isGrantingPrivileged =
        data.permissionCodes.includes('role:manage') ||
        data.permissionCodes.includes('*');

      if (isGrantingPrivileged && !isSuper) {
        throw new ForbiddenError(
          'Access denied: Only Super Administrators can grant role:manage or wildcard permissions',
          'ROLE_ESCALATION_FORBIDDEN'
        );
      }

      // Subset check: caller cannot grant what they do not possess
      if (!isSuper) {
        const callerPerms =
          caller.permissions && caller.permissions.length > 0
            ? caller.permissions
            : await permissionResolver.resolve(caller.id);
        const simulatedCaller: BMSUser = { ...caller, permissions: callerPerms };

        for (const code of data.permissionCodes) {
          if (!hasPermission(simulatedCaller, code)) {
            throw new ForbiddenError(
              `Access denied: You cannot grant permission '${code}' which you do not possess`,
              'PERMISSION_SUBSET_VIOLATION'
            );
          }
        }
      }

      const perms = await permissionRepository.findByCodes(data.permissionCodes);
      permissionIds = perms.map((p) => p.id);

      // Last-admin guard: check if role:manage is being removed from a role currently in use
      const currentCodes = role.rolePermissions.map((rp) => rp.permission.code);
      if (currentCodes.includes('role:manage') && !data.permissionCodes.includes('role:manage')) {
        checkLastAdminTenantId = role.tenantId;
        checkLastAdminCompanyId = role.companyId;
      }
    }

    await roleRepository.updateWithPermissions(
      roleId,
      {
        ...(data.name && { name: data.name }),
        ...(data.description !== undefined && { description: data.description }),
      },
      permissionIds,
      checkLastAdminTenantId,
      checkLastAdminCompanyId
    );

    // Invalidate cached permissions for all users assigned to this role
    await permissionResolver.invalidateRole(roleId);

    const oldPermissions = role.rolePermissions.map((rp: any) => rp.permission.code);
    const newPermissions = data.permissionCodes !== undefined ? data.permissionCodes : oldPermissions;
    const addedPermissions = newPermissions.filter((p: string) => !oldPermissions.includes(p));
    const removedPermissions = oldPermissions.filter((p: string) => !newPermissions.includes(p));

    logger.info('RBAC_ROLE_MUTATION', {
      action: 'ROLE_UPDATED',
      actorId: caller.id,
      tenantId: role.tenantId,
      companyId: role.companyId,
      targetId: role.id,
      roleId: role.id,
      roleName: data.name || role.name,
      addedPermissions,
      removedPermissions,
    });

    return this.getRoleById(roleId, caller);
  }

  /**
   * Delete custom tenant or company role (409 Conflict if assigned to active users)
   */
  async deleteRole(roleId: string, caller: BMSUser) {
    const isSuper = isSuperAdminUser(caller);

    const role = await roleRepository.findById(roleId);

    if (!role) {
      throw new NotFoundError(`Role ${roleId} not found`, 'ROLE_NOT_FOUND');
    }

    if (role.isPredefined || role.name === 'SUPER_ADMIN' || role.name.toUpperCase() === 'SUPER_ADMIN') {
      throw new BadRequestError(
        'Predefined system roles cannot be deleted',
        'PREDEFINED_ROLE_IMMUTABLE'
      );
    }

    if (!isSuper) {
      if (role.companyId !== null && role.tenantId === null) {
        if (caller.companyId !== role.companyId) {
          throw new NotFoundError(`Role ${roleId} not found`, 'ROLE_NOT_FOUND');
        }
      } else if (role.tenantId !== null) {
        if (caller.tenantId !== role.tenantId) {
          throw new NotFoundError(`Role ${roleId} not found`, 'ROLE_NOT_FOUND');
        }
      }
    }

    // Atomic 409 Conflict check + soft-delete in ONE transaction via roleRepository
    await roleRepository.deleteRoleAtomic(roleId);

    await permissionResolver.invalidateRole(roleId);

    const oldRolePermissions = role.rolePermissions.map((rp: any) => rp.permission.code);

    logger.info('RBAC_ROLE_MUTATION', {
      action: 'ROLE_DELETED',
      actorId: caller.id,
      tenantId: role.tenantId,
      companyId: role.companyId,
      targetId: role.id,
      roleId: role.id,
      roleName: role.name,
      addedPermissions: [],
      removedPermissions: oldRolePermissions,
    });

    return { message: 'Role deleted successfully' };
  }

  /**
   * Clone role (Requires explicit name in request body)
   */
  async cloneRole(roleId: string, data: CloneRoleInput, caller: BMSUser) {
    if (!data.name || data.name.trim() === '') {
      throw new BadRequestError('Explicit role name is required for cloning', 'NAME_REQUIRED');
    }

    const isSuper = isSuperAdminUser(caller);

    const sourceRole = await roleRepository.findById(roleId);

    if (!sourceRole) {
      throw new NotFoundError(`Source role ${roleId} not found`, 'ROLE_NOT_FOUND');
    }

    if (sourceRole.name === 'SUPER_ADMIN' || sourceRole.name.toUpperCase() === 'SUPER_ADMIN') {
      throw new ForbiddenError(
        'Access denied: The SUPER_ADMIN role cannot be cloned',
        'SUPER_ADMIN_NOT_CLONABLE'
      );
    }

    // Scope boundary check on source role
    if (!isSuper) {
      if (sourceRole.companyId !== null && sourceRole.tenantId === null) {
        if (caller.companyId !== sourceRole.companyId) {
          throw new NotFoundError(`Source role ${roleId} not found`, 'ROLE_NOT_FOUND');
        }
      } else if (sourceRole.tenantId !== null) {
        if (caller.tenantId !== sourceRole.tenantId) {
          throw new NotFoundError(`Source role ${roleId} not found`, 'ROLE_NOT_FOUND');
        }
      }
    }

    const targetTenantId = caller.tenantId || null;
    const targetCompanyId = (!targetTenantId && caller.companyId) ? caller.companyId : null;
    const sourceCodes = sourceRole.rolePermissions.map((rp) => rp.permission.code);

    // Privilege escalation barrier: only SuperAdmin can clone role with role:manage or *
    const isPrivileged =
      sourceCodes.includes('role:manage') || sourceCodes.includes('*');

    if (isPrivileged && !isSuper) {
      throw new ForbiddenError(
        'Access denied: Only Super Administrators can clone roles granting role:manage',
        'ROLE_ESCALATION_FORBIDDEN'
      );
    }

    // Subset check: caller must possess all permissions of cloned role
    if (!isSuper) {
      const callerPerms = await permissionResolver.resolve(caller.id);
      const simulatedCaller: BMSUser = { ...caller, permissions: callerPerms };

      for (const code of sourceCodes) {
        if (!hasPermission(simulatedCaller, code)) {
          throw new ForbiddenError(
            `Access denied: You cannot clone a role with permission '${code}' which you do not possess`,
            'PERMISSION_SUBSET_VIOLATION'
          );
        }
      }
    }

    // Check unique name in scope
    const existing = await roleRepository.findByNameAndScope(data.name, {
      tenantId: targetTenantId,
      companyId: targetCompanyId,
    });

    if (existing) {
      const scopeLabel = targetTenantId ? 'tenant' : targetCompanyId ? 'company' : 'system';
      throw new ConflictError(
        `A role with name '${data.name}' already exists in this ${scopeLabel}`,
        'ROLE_ALREADY_EXISTS'
      );
    }

    const cloned = await roleRepository.createWithPermissions(
      {
        name: data.name,
        description: data.description ?? sourceRole.description,
        tenantId: targetTenantId,
        companyId: targetCompanyId,
        isPredefined: false,
        createdById: caller.id,
      },
      sourceRole.rolePermissions.map((rp) => rp.permissionId)
    );

    logger.info('RBAC_ROLE_MUTATION', {
      action: 'ROLE_CLONED',
      actorId: caller.id,
      tenantId: targetTenantId,
      companyId: targetCompanyId,
      sourceRoleId: sourceRole.id,
      newRoleId: cloned.id,
      newRoleName: cloned.name,
    });

    return this.getRoleById(cloned.id, caller);
  }
}

export const roleService = new RoleService();
