import { prisma } from '../../config/prisma';
import {
  NotFoundError,
  ConflictError,
  BadRequestError,
  ForbiddenError,
} from '../../common/errors/HttpErrors';
import { BMSUser, isSuperAdminUser, hasPermission } from '../../common/utils/api-client';
import { UserStatus } from '../../generated/prisma/client';
import {
  PERMISSION_DEFINITIONS,
  isValidPermissionCode,
} from './permissions.registry';
import { entitlementService } from './entitlement.service';
import { permissionResolver } from './permission-resolver';
import { CreateRoleInput, UpdateRoleInput, CloneRoleInput } from './role.dto';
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

    return filtered;
  }

  /**
   * List predefined system roles + custom roles belonging to caller's tenant
   */
  async getRoles(caller: BMSUser, tenantIdQuery?: string) {
    const isSuper = isSuperAdminUser(caller);
    const effectiveTenantId = isSuper
      ? tenantIdQuery || caller.tenantId
      : caller.tenantId;

    const where: any = {
      isDeleted: false,
      OR: [
        { tenantId: null }, // System predefined roles
        ...(effectiveTenantId ? [{ tenantId: effectiveTenantId }] : []),
      ],
    };

    const roles = await prisma.role.findMany({
      where,
      include: {
        rolePermissions: {
          include: { permission: true },
        },
        _count: {
          select: {
            users: {
              where: { deletedAt: null },
            },
          },
        },
      },
      orderBy: [{ isPredefined: 'desc' }, { name: 'asc' }],
    });

    return roles.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      isPredefined: r.isPredefined,
      tenantId: r.tenantId,
      permissions: r.rolePermissions.map((rp) => rp.permission.code),
      userCount: r._count.users,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));
  }

  /**
   * Get role by ID with tenant boundary enforcement
   */
  async getRoleById(roleId: string, caller: BMSUser) {
    const role = await prisma.role.findFirst({
      where: { id: roleId, isDeleted: false },
      include: {
        rolePermissions: {
          include: { permission: true },
        },
        _count: {
          select: {
            users: {
              where: { deletedAt: null },
            },
          },
        },
      },
    });

    if (!role) {
      throw new NotFoundError(`Role ${roleId} not found`, 'ROLE_NOT_FOUND');
    }

    // Tenant boundary: return 404 if role belongs to another tenant
    if (role.tenantId !== null && !isSuperAdminUser(caller)) {
      if (caller.tenantId !== role.tenantId) {
        throw new NotFoundError(`Role ${roleId} not found`, 'ROLE_NOT_FOUND');
      }
    }

    return {
      id: role.id,
      name: role.name,
      description: role.description,
      isPredefined: role.isPredefined,
      tenantId: role.tenantId,
      permissions: role.rolePermissions.map((rp) => rp.permission.code),
      userCount: role._count.users,
      createdAt: role.createdAt,
      updatedAt: role.updatedAt,
    };
  }

  /**
   * Create custom tenant role
   */
  async createRole(data: CreateRoleInput, caller: BMSUser) {
    const isSuper = isSuperAdminUser(caller);
    let targetTenantId: string | null = null;

    if (isSuper) {
      targetTenantId = data.tenantId || caller.tenantId || null;
    } else {
      if (!caller.tenantId) {
        throw new BadRequestError('Tenant context required to create a role', 'TENANT_REQUIRED');
      }
      targetTenantId = caller.tenantId;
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
    const existing = await prisma.role.findFirst({
      where: {
        name: { equals: data.name, mode: 'insensitive' },
        tenantId: targetTenantId,
        isDeleted: false,
      },
    });

    if (existing) {
      throw new ConflictError(
        `A role with name '${data.name}' already exists in this tenant`,
        'ROLE_ALREADY_EXISTS'
      );
    }

    // Find feature permission IDs
    const permissions = await prisma.featurePermission.findMany({
      where: {
        code: { in: data.permissionCodes },
      },
      select: { id: true, code: true },
    });

    const newRole = await prisma.$transaction(async (tx) => {
      const role = await tx.role.create({
        data: {
          name: data.name,
          description: data.description,
          tenantId: targetTenantId,
          isPredefined: false,
          createdById: caller.id,
        },
      });

      if (permissions.length > 0) {
        await tx.rolePermission.createMany({
          data: permissions.map((p) => ({
            roleId: role.id,
            permissionId: p.id,
          })),
        });
      }

      return role;
    });

    logger.info('RBAC_ROLE_MUTATION', {
      action: 'ROLE_CREATED',
      actorId: caller.id,
      tenantId: targetTenantId,
      roleId: newRole.id,
      roleName: newRole.name,
      permissions: data.permissionCodes,
    });

    return this.getRoleById(newRole.id, caller);
  }

  /**
   * Update custom tenant role
   */
  async updateRole(roleId: string, data: UpdateRoleInput, caller: BMSUser) {
    const isSuper = isSuperAdminUser(caller);

    const role = await prisma.role.findFirst({
      where: { id: roleId, isDeleted: false },
      include: {
        rolePermissions: {
          include: { permission: true },
        },
      },
    });

    if (!role) {
      throw new NotFoundError(`Role ${roleId} not found`, 'ROLE_NOT_FOUND');
    }

    // Predefined roles are immutable
    if (role.isPredefined) {
      throw new BadRequestError(
        'Predefined system roles cannot be modified',
        'PREDEFINED_ROLE_IMMUTABLE'
      );
    }

    // Tenant boundary check
    if (!isSuper && caller.tenantId !== role.tenantId) {
      throw new NotFoundError(`Role ${roleId} not found`, 'ROLE_NOT_FOUND');
    }

    // Unique name check if name is changed
    if (data.name && data.name.toLowerCase() !== role.name.toLowerCase()) {
      const existing = await prisma.role.findFirst({
        where: {
          name: { equals: data.name, mode: 'insensitive' },
          tenantId: role.tenantId,
          isDeleted: false,
          id: { not: roleId },
        },
      });

      if (existing) {
        throw new ConflictError(
          `A role with name '${data.name}' already exists in this tenant`,
          'ROLE_ALREADY_EXISTS'
        );
      }
    }

    // Permission validations and escalation checks if permissionCodes provided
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

      // Last-admin guard: check if role:manage is being removed from a role currently in use
      const currentCodes = role.rolePermissions.map((rp) => rp.permission.code);
      if (currentCodes.includes('role:manage') && !data.permissionCodes.includes('role:manage')) {
        const assignedUsersCount = await prisma.user.count({
          where: {
            roleId,
            status: UserStatus.ACTIVE,
            deletedAt: null,
          },
        });

        if (assignedUsersCount > 0 && role.tenantId) {
          // Count other active administrators in this tenant
          const otherAdminCount = await prisma.user.count({
            where: {
              tenantId: role.tenantId,
              status: UserStatus.ACTIVE,
              deletedAt: null,
              roleId: { not: roleId },
              OR: [
                { role: 'ADMIN' },
                { role: 'SUPER_ADMIN' },
                {
                  assignedRole: {
                    rolePermissions: {
                      some: {
                        permission: { code: 'role:manage' },
                      },
                    },
                  },
                },
              ],
            },
          });

          if (otherAdminCount === 0) {
            throw new BadRequestError(
              'Cannot remove role:manage from role in use by the last active administrator in tenant',
              'LAST_ADMIN_CANNOT_BE_REMOVED'
            );
          }
        }
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.role.update({
        where: { id: roleId },
        data: {
          ...(data.name && { name: data.name }),
          ...(data.description !== undefined && { description: data.description }),
        },
      });

      if (data.permissionCodes) {
        const perms = await tx.featurePermission.findMany({
          where: { code: { in: data.permissionCodes } },
          select: { id: true },
        });

        await tx.rolePermission.deleteMany({ where: { roleId } });

        if (perms.length > 0) {
          await tx.rolePermission.createMany({
            data: perms.map((p) => ({
              roleId,
              permissionId: p.id,
            })),
          });
        }
      }
    });

    // Invalidate cached permissions for all users assigned to this role
    await permissionResolver.invalidateRole(roleId);

    logger.info('RBAC_ROLE_MUTATION', {
      action: 'ROLE_UPDATED',
      actorId: caller.id,
      tenantId: role.tenantId,
      roleId: role.id,
      roleName: data.name || role.name,
      updatedFields: Object.keys(data),
    });

    return this.getRoleById(roleId, caller);
  }

  /**
   * Delete custom tenant role (409 Conflict if assigned to active users)
   */
  async deleteRole(roleId: string, caller: BMSUser) {
    const isSuper = isSuperAdminUser(caller);

    const role = await prisma.role.findFirst({
      where: { id: roleId, isDeleted: false },
    });

    if (!role) {
      throw new NotFoundError(`Role ${roleId} not found`, 'ROLE_NOT_FOUND');
    }

    if (role.isPredefined) {
      throw new BadRequestError(
        'Predefined system roles cannot be deleted',
        'PREDEFINED_ROLE_IMMUTABLE'
      );
    }

    if (!isSuper && caller.tenantId !== role.tenantId) {
      throw new NotFoundError(`Role ${roleId} not found`, 'ROLE_NOT_FOUND');
    }

    // 409 Conflict check: cannot delete role assigned to non-deleted users
    const usersCount = await prisma.user.count({
      where: { roleId, deletedAt: null },
    });

    if (usersCount > 0) {
      throw new ConflictError(
        `Cannot delete role currently assigned to ${usersCount} user(s). Reassign them first.`,
        'ROLE_IN_USE'
      );
    }

    await prisma.role.update({
      where: { id: roleId },
      data: {
        isDeleted: true,
        deletedAt: new Date(),
      },
    });

    await permissionResolver.invalidateRole(roleId);

    logger.info('RBAC_ROLE_MUTATION', {
      action: 'ROLE_DELETED',
      actorId: caller.id,
      tenantId: role.tenantId,
      roleId: role.id,
      roleName: role.name,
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

    const sourceRole = await prisma.role.findFirst({
      where: { id: roleId, isDeleted: false },
      include: {
        rolePermissions: {
          include: { permission: true },
        },
      },
    });

    if (!sourceRole) {
      throw new NotFoundError(`Source role ${roleId} not found`, 'ROLE_NOT_FOUND');
    }

    // Tenant boundary check on source role
    if (sourceRole.tenantId !== null && !isSuper && caller.tenantId !== sourceRole.tenantId) {
      throw new NotFoundError(`Source role ${roleId} not found`, 'ROLE_NOT_FOUND');
    }

    const targetTenantId = caller.tenantId || null;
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
    const existing = await prisma.role.findFirst({
      where: {
        name: { equals: data.name, mode: 'insensitive' },
        tenantId: targetTenantId,
        isDeleted: false,
      },
    });

    if (existing) {
      throw new ConflictError(
        `A role with name '${data.name}' already exists in this tenant`,
        'ROLE_ALREADY_EXISTS'
      );
    }

    const cloned = await prisma.$transaction(async (tx) => {
      const newRole = await tx.role.create({
        data: {
          name: data.name,
          description: data.description ?? sourceRole.description,
          tenantId: targetTenantId,
          isPredefined: false,
          createdById: caller.id,
        },
      });

      if (sourceRole.rolePermissions.length > 0) {
        await tx.rolePermission.createMany({
          data: sourceRole.rolePermissions.map((rp) => ({
            roleId: newRole.id,
            permissionId: rp.permissionId,
          })),
        });
      }

      return newRole;
    });

    logger.info('RBAC_ROLE_MUTATION', {
      action: 'ROLE_CLONED',
      actorId: caller.id,
      tenantId: targetTenantId,
      sourceRoleId: sourceRole.id,
      newRoleId: cloned.id,
      newRoleName: cloned.name,
    });

    return this.getRoleById(cloned.id, caller);
  }
}

export const roleService = new RoleService();
