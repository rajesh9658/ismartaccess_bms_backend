import { UserRole } from '../../generated/prisma';
import {
  PERMISSION_DEFINITIONS,
  PREDEFINED_ROLES_CONFIG,
  expandPermissions,
} from './permissions.registry';
import { permissionRepository } from './permission.repository';
import { roleRepository } from './role.repository';
import logger from '../../common/utils/logger';

export async function seedRbac() {
  logger.info('🌱 Starting RBAC Catalog & Predefined Roles Seed...');

  // 1. Upsert all feature permissions via permissionRepository
  const codeToIdMap = new Map<string, string>();

  for (const perm of PERMISSION_DEFINITIONS) {
    const record = await permissionRepository.upsertPermission({
      code: perm.code,
      name: perm.name,
      category: perm.category,
      description: perm.description,
      implies: perm.implies,
    });
    codeToIdMap.set(perm.code, record.id);
  }

  logger.info(`✅ Seeded ${codeToIdMap.size} feature permissions`);

  // 2. Upsert the 15 Predefined Roles via roleRepository (tenantId = null, isPredefined = true)
  const roleEntries = Object.entries(PREDEFINED_ROLES_CONFIG) as [
    UserRole,
    (typeof PREDEFINED_ROLES_CONFIG)[UserRole]
  ][];

  for (const [_roleEnum, config] of roleEntries) {
    const role = await roleRepository.upsertPredefinedRole(config.name, config.description);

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
        await roleRepository.upsertRolePermission(role.id, permId);
      }
    }

    logger.debug(`Synced permissions for role ${config.name} (${expandedCodes.length} codes)`);
  }

  logger.info('🎉 RBAC Catalog & Predefined Roles Seed completed successfully!');
}

// Allow standalone execution
if (require.main === module) {
  seedRbac()
    .then(() => {
      process.exit(0);
    })
    .catch((e) => {
      logger.error('Failed to seed RBAC:', e);
      process.exit(1);
    });
}
