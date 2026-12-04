import { prisma } from '../../config/prisma';
import { Prisma, type Role } from '../../generated/prisma/client';
import { UserStatus } from '../../generated/prisma/client';
import { ConflictError, BadRequestError, NotFoundError } from '../../common/errors/HttpErrors';

export class RoleRepository {
  async lockAssignableRole(roleId: string, tx: Prisma.TransactionClient): Promise<void> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM roles WHERE id = ${roleId} AND "isDeleted" = false FOR SHARE
    `;
    if (!rows.length) throw new NotFoundError(`Role ${roleId} not found`, 'ROLE_NOT_FOUND');
  }

  /**
   * Find roles with permissions and user count
   */
  async findRoles(where: Prisma.RoleWhereInput) {
    return prisma.role.findMany({
      where: {
        ...where,
        isDeleted: false,
        name: { not: 'SUPER_ADMIN' },
      },
      include: {
        company: {
          select: { id: true, name: true, code: true },
        },
        tenant: {
          select: { id: true, name: true },
        },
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
  }

  /**
   * Find role by ID with permissions and user count
   */
  async findById(roleId: string, tx?: Prisma.TransactionClient) {
    const client = tx || prisma;
    return client.role.findFirst({
      where: { id: roleId, isDeleted: false },
      include: {
        company: {
          select: { id: true, name: true, code: true },
        },
        tenant: {
          select: { id: true, name: true },
        },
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
  }

  /**
   * Find role by name and scope (tenantId or companyId)
   */
  async findByNameAndScope(
    name: string,
    scope: { tenantId?: string | null; companyId?: string | null },
    excludeId?: string,
    tx?: Prisma.TransactionClient
  ) {
    const client = tx || prisma;
    return client.role.findFirst({
      where: {
        name: { equals: name, mode: 'insensitive' },
        tenantId: scope.tenantId ?? null,
        companyId: scope.companyId ?? null,
        isDeleted: false,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      include: {
        rolePermissions: {
          include: { permission: true },
        },
      },
    });
  }

  /**
   * Find role by name and tenant
   */
  async findByNameAndTenant(
    name: string,
    tenantId: string | null,
    excludeId?: string,
    tx?: Prisma.TransactionClient
  ) {
    return this.findByNameAndScope(name, { tenantId }, excludeId, tx);
  }

  /**
   * Find predefined role by exact name
   */
  async findPredefinedByName(name: string, tx?: Prisma.TransactionClient) {
    const client = tx || prisma;
    return client.role.findFirst({
      where: { name, tenantId: null, companyId: null, isDeleted: false },
      include: {
        rolePermissions: {
          include: { permission: true },
        },
      },
    });
  }

  /**
   * Atomic create role with permission mappings
   */
  async createWithPermissions(
    data: {
      name: string;
      description?: string | null;
      tenantId?: string | null;
      companyId?: string | null;
      isPredefined: boolean;
      createdById?: string | null;
    },
    permissionIds: string[],
    tx?: Prisma.TransactionClient
  ) {
    const run = async (client: Prisma.TransactionClient) => {
      const role = await client.role.create({
        data: {
          name: data.name,
          description: data.description,
          tenantId: data.tenantId ?? null,
          companyId: data.companyId ?? null,
          isPredefined: data.isPredefined,
          createdById: data.createdById,
        },
      });

      if (permissionIds.length > 0) {
        await client.rolePermission.createMany({
          data: permissionIds.map((pId) => ({
            roleId: role.id,
            permissionId: pId,
          })),
        });
      }

      return client.role.findUniqueOrThrow({
        where: { id: role.id },
        include: {
          rolePermissions: {
            include: { permission: true },
          },
        },
      });
    };

    return tx ? run(tx) : prisma.$transaction(run);
  }

  /**
   * Atomic update role with optional permission mappings and last-admin check
   */
  async updateWithPermissions(
    roleId: string,
    data: { name?: string; description?: string | null },
    permissionIds?: string[],
    checkLastAdminTenantId?: string | null,
    checkLastAdminCompanyId?: string | null,
    tx?: Prisma.TransactionClient
  ): Promise<Role> {
    const run = async (client: Prisma.TransactionClient) => {
      if (checkLastAdminTenantId) {
        const assignedUsersCount = await client.user.count({
          where: {
            roleId,
            status: UserStatus.ACTIVE,
            deletedAt: null,
          },
        });

        if (assignedUsersCount > 0) {
          const otherAdminRows = await client.$queryRaw<{ id: string }[]>`
            SELECT id FROM users
            WHERE "tenantId" = ${checkLastAdminTenantId}
              AND status = 'ACTIVE'
              AND "deletedAt" IS NULL
              AND ("roleId" IS NULL OR "roleId" != ${roleId})
              AND (
                role IN ('ADMIN', 'SUPER_ADMIN')
                OR "roleId" IN (
                  SELECT rp."roleId"
                  FROM role_permissions rp
                  JOIN feature_permissions p ON rp."permissionId" = p.id
                  WHERE p.code IN ('role:manage', '*')
                )
              )
            FOR UPDATE
          `;

          if (otherAdminRows.length === 0) {
            throw new BadRequestError(
              'Cannot remove role:manage from role in use by the last active administrator in tenant',
              'LAST_ADMIN_CANNOT_BE_REMOVED'
            );
          }
        }
      }

      if (checkLastAdminCompanyId) {
        const assignedUsersCount = await client.user.count({
          where: {
            roleId,
            status: UserStatus.ACTIVE,
            deletedAt: null,
          },
        });

        if (assignedUsersCount > 0) {
          const otherAdminRows = await client.$queryRaw<{ id: string }[]>`
            SELECT id FROM users
            WHERE "companyId" = ${checkLastAdminCompanyId}
              AND status = 'ACTIVE'
              AND "deletedAt" IS NULL
              AND ("roleId" IS NULL OR "roleId" != ${roleId})
              AND (
                role IN ('ADMIN', 'SUPER_ADMIN')
                OR "roleId" IN (
                  SELECT rp."roleId"
                  FROM role_permissions rp
                  JOIN feature_permissions p ON rp."permissionId" = p.id
                  WHERE p.code IN ('role:manage', '*')
                )
              )
            FOR UPDATE
          `;

          if (otherAdminRows.length === 0) {
            throw new BadRequestError(
              'Cannot remove role:manage from role in use by the last active administrator in company',
              'LAST_ADMIN_CANNOT_BE_REMOVED'
            );
          }
        }
      }

      const role = await client.role.update({
        where: { id: roleId },
        data: {
          ...(data.name && { name: data.name }),
          ...(data.description !== undefined && { description: data.description }),
        },
      });

      if (permissionIds !== undefined) {
        await client.rolePermission.deleteMany({ where: { roleId } });
        if (permissionIds.length > 0) {
          await client.rolePermission.createMany({
            data: permissionIds.map((pId) => ({
              roleId,
              permissionId: pId,
            })),
          });
        }
      }

      return role;
    };

    return tx ? run(tx) : prisma.$transaction(run);
  }

  /**
   * Replace role permissions atomically
   */
  async replaceRolePermissions(roleId: string, permissionIds: string[], tx?: Prisma.TransactionClient): Promise<void> {
    const run = async (client: Prisma.TransactionClient) => {
      await client.rolePermission.deleteMany({ where: { roleId } });
      if (permissionIds.length > 0) {
        await client.rolePermission.createMany({
          data: permissionIds.map((pId) => ({
            roleId,
            permissionId: pId,
          })),
        });
      }
    };

    return tx ? run(tx) : prisma.$transaction(run);
  }

  /**
   * Atomic role delete with in-use count check in one transaction
   */
  async deleteRoleAtomic(roleId: string, tx?: Prisma.TransactionClient): Promise<void> {
    const run = async (client: Prisma.TransactionClient) => {
      const rows = await client.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM roles WHERE id = ${roleId} AND "isDeleted" = false FOR UPDATE
      `;
      if (!rows.length) throw new NotFoundError(`Role ${roleId} not found`, 'ROLE_NOT_FOUND');

      const usersCount = await client.user.count({
        where: { roleId, deletedAt: null },
      });

      if (usersCount > 0) {
        throw new ConflictError(
          `Cannot delete role currently assigned to ${usersCount} user(s). Reassign them first.`,
          'ROLE_IN_USE'
        );
      }

      await client.role.update({
        where: { id: roleId },
        data: {
          isDeleted: true,
          deletedAt: new Date(),
        },
      });
    };

    return tx ? run(tx) : prisma.$transaction(run, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  /**
   * Upsert predefined role (used by rbac.seed)
   */
  async upsertPredefinedRole(name: string, description?: string, tx?: Prisma.TransactionClient): Promise<Role> {
    const client = tx || prisma;
    let role = await client.role.findFirst({
      where: {
        tenantId: null,
        name,
        isDeleted: false,
      },
    });

    if (!role) {
      role = await client.role.create({
        data: {
          tenantId: null,
          name,
          description,
          isPredefined: true,
          isDeleted: false,
        },
      });
    } else {
      role = await client.role.update({
        where: { id: role.id },
        data: {
          description,
          isPredefined: true,
          isDeleted: false,
        },
      });
    }

    return role;
  }

  /**
   * Upsert role permission mapping (used by rbac.seed)
   */
  async upsertRolePermission(roleId: string, permissionId: string, tx?: Prisma.TransactionClient): Promise<void> {
    const client = tx || prisma;
    await client.rolePermission.upsert({
      where: {
        roleId_permissionId: {
          roleId,
          permissionId,
        },
      },
      create: {
        roleId,
        permissionId,
      },
      update: {},
    });
  }
}

export const roleRepository = new RoleRepository();
