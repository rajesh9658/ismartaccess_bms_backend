import { UserRole } from '../../generated/prisma';
import { prisma as defaultPrisma } from '../../config/prisma';
import {
  PERMISSION_DEFINITIONS,
  PREDEFINED_ROLES_CONFIG,
  expandPermissions,
} from './permissions.registry';
import logger from '../../common/utils/logger';
import { permissionResolver } from './permission-resolver';

export async function seedRbac(prisma = defaultPrisma) {
  logger.info('🌱 Starting RBAC Catalog & Predefined Roles Seed...');

  // 1. Upsert all feature permissions
  const codeToIdMap = new Map<string, string>();

  for (const perm of PERMISSION_DEFINITIONS) {
    const record = await prisma.featurePermission.upsert({
      where: { code: perm.code },
      create: {
        code: perm.code,
        name: perm.name,
        category: perm.category,
        description: perm.description,
        implies: perm.implies,
        isActive: true,
      },
      update: {
        name: perm.name,
        category: perm.category,
        description: perm.description,
        implies: perm.implies,
        isActive: true,
      },
    });
    codeToIdMap.set(perm.code, record.id);
  }

  logger.info(`✅ Seeded ${codeToIdMap.size} feature permissions`);

  // 2. Upsert the 15 Predefined Roles (tenantId = null, isPredefined = true)
  const roleEntries = Object.entries(PREDEFINED_ROLES_CONFIG) as [
    UserRole,
    (typeof PREDEFINED_ROLES_CONFIG)[UserRole]
  ][];

  for (const [_roleEnum, config] of roleEntries) {
    // Check if role exists where tenantId is null and name matches
    let role = await prisma.role.findFirst({
      where: {
        tenantId: null,
        name: config.name,
        isDeleted: false,
      },
    });

    if (!role) {
      role = await prisma.role.create({
        data: {
          tenantId: null,
          name: config.name,
          description: config.description,
          isPredefined: true,
          isDeleted: false,
        },
      });
      logger.info(`✨ Created predefined role: ${config.name}`);
    } else {
      role = await prisma.role.update({
        where: { id: role.id },
        data: {
          description: config.description,
          isPredefined: true,
          isDeleted: false,
        },
      });
    }

    // 3. Sync permissions for this predefined role
    if (config.permissions.includes('*')) {
      // SUPER_ADMIN has global bypass; no explicit role_permissions needed
      continue;
    }

    // Expand implies codes so database mappings are comprehensive
    const expandedCodes = expandPermissions(config.permissions);

    for (const code of expandedCodes) {
      const permId = codeToIdMap.get(code);
      if (permId) {
        await prisma.rolePermission.upsert({
          where: {
            roleId_permissionId: {
              roleId: role.id,
              permissionId: permId,
            },
          },
          create: {
            roleId: role.id,
            permissionId: permId,
          },
          update: {},
        });
      }
    }

    logger.debug(`Synced permissions for role ${config.name} (${expandedCodes.length} codes)`);
  }

  // Flush bms:auth:* and bms:rbac:* via SCAN after seeding at deploy
  const authFlushed = await permissionResolver.scanDelete('bms:auth:*');
  const rbacFlushed = await permissionResolver.scanDelete('bms:rbac:*');
  logger.info(`🧹 Flushed caches via SCAN: ${authFlushed} auth keys, ${rbacFlushed} rbac keys`);

  logger.info('🎉 RBAC Catalog & Predefined Roles Seed completed successfully!');
}

// Allow standalone execution
if (require.main === module) {
  seedRbac(defaultPrisma)
    .then(async () => {
      await defaultPrisma.$disconnect();
      process.exit(0);
    })
    .catch(async (e) => {
      logger.error('Failed to seed RBAC:', e);
      await defaultPrisma.$disconnect();
      process.exit(1);
    });
}
