import { prisma } from '../../src/config/prisma';
import { UserRole } from '../../src/generated/prisma/client';
import {
  PREDEFINED_ROLES_CONFIG,
} from '../../src/modules/rbac/permissions.registry';
import { extractPermissionsFromFeatures } from '../../src/modules/rbac/feature-role-converter';
import { permissionResolver } from '../../src/modules/rbac/permission-resolver';
import logger from '../../src/common/utils/logger';

interface BackfillStats {
  totalScanned: number;
  alreadyAssigned: number;
  assignedPredefined: number;
  assignedCustom: number;
  errors: number;
}

export async function runBackfill(isDryRun = false, isForce = false): Promise<BackfillStats> {
  const modeLabel = isDryRun ? '🔍 DRY RUN (NO DB WRITES)' : '⚡ LIVE CUTOVER';
  console.log('========================================================================');
  console.log(`🛡️  RUNNING RBAC USER ROLE BACKFILL MIGRATION`);
  console.log(`Mode: ${modeLabel}`);
  console.log('========================================================================\n');

  const stats: BackfillStats = {
    totalScanned: 0,
    alreadyAssigned: 0,
    assignedPredefined: 0,
    assignedCustom: 0,
    errors: 0,
  };

  // 1. Load predefined roles map (name -> role.id)
  const predefinedRoles = await prisma.role.findMany({
    where: { isPredefined: true, tenantId: null, isDeleted: false },
    select: { id: true, name: true },
  });
  const predefinedMap = new Map<string, string>();
  for (const r of predefinedRoles) {
    predefinedMap.set(r.name, r.id);
  }

  // 2. Load catalog permissions map (code -> permission.id)
  const allPermissions = await prisma.featurePermission.findMany({
    select: { id: true, code: true },
  });
  const permMap = new Map<string, string>();
  for (const p of allPermissions) {
    permMap.set(p.code, p.id);
  }

  // 3. Scan all active, non-deleted users
  const users = await prisma.user.findMany({
    where: { deletedAt: null },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      roleId: true,
      tenantId: true,
      features: true,
      status: true,
    },
    orderBy: { createdAt: 'asc' },
  });

  stats.totalScanned = users.length;
  console.log(`Found ${users.length} active users to evaluate.\n`);

  for (const user of users) {
    try {
      // If already assigned and not force mode, skip
      if (user.roleId && !isForce) {
        stats.alreadyAssigned++;
        console.log(`[SKIP] User ${user.email} (${user.id}) already has roleId: ${user.roleId}`);
        continue;
      }

      const featureCodes = extractPermissionsFromFeatures(user.features);

      // --- Case A: User has NO feature overrides OR is SUPER_ADMIN -> Assign predefined role ---
      if (user.role === UserRole.SUPER_ADMIN || featureCodes.length === 0) {
        const predefinedRoleId = predefinedMap.get(user.role);
        if (!predefinedRoleId) {
          stats.errors++;
          console.error(`❌ [ERROR] Predefined role not found for UserRole: ${user.role} (User: ${user.email})`);
          continue;
        }

        if (isDryRun) {
          stats.assignedPredefined++;
          console.log(`[DRY-RUN] User ${user.email} (${user.role}) -> Would assign predefined roleId ${predefinedRoleId}`);
        } else {
          // Update roleId. Rollback safety: NEVER modify user.role or user.features
          await prisma.user.update({
            where: { id: user.id },
            data: { roleId: predefinedRoleId },
          });
          await permissionResolver.invalidateUser(user.id);
          stats.assignedPredefined++;
          console.log(`✅ [ASSIGNED] User ${user.email} (${user.role}) -> Assigned predefined roleId ${predefinedRoleId}`);
        }
        continue;
      }

      // --- Case B: User HAS feature overrides -> Assign custom feature-derived role ---
      const baseCodes = PREDEFINED_ROLES_CONFIG[user.role]?.permissions || ['device:read'];
      const targetCodes = Array.from(new Set([...baseCodes, ...featureCodes]));
      const customRoleName = `Custom - ${user.name?.trim() || user.email}`;
      const targetPermIds = targetCodes.map((code) => permMap.get(code)).filter(Boolean) as string[];

      if (isDryRun) {
        stats.assignedCustom++;
        console.log(
          `[DRY-RUN] User ${user.email} (${user.role}) -> Would create/assign custom role "${customRoleName}" with ${targetCodes.length} permissions (${featureCodes.length} from features)`
        );
        continue;
      }

      // Live mode: Find or create custom role for user's tenant
      let customRole = await prisma.role.findFirst({
        where: {
          name: { equals: customRoleName, mode: 'insensitive' },
          tenantId: user.tenantId,
          isDeleted: false,
        },
        include: { rolePermissions: true },
      });

      if (!customRole) {
        customRole = await prisma.$transaction(async (tx) => {
          const created = await tx.role.create({
            data: {
              name: customRoleName,
              description: `Migrated custom feature-derived role for ${user.name || user.email}`,
              tenantId: user.tenantId,
              isPredefined: false,
            },
          });

          if (targetPermIds.length > 0) {
            await tx.rolePermission.createMany({
              data: targetPermIds.map((permId) => ({
                roleId: created.id,
                permissionId: permId,
              })),
            });
          }

          return created as any;
        });
      } else {
        // Sync permissions
        await prisma.$transaction(async (tx) => {
          await tx.rolePermission.deleteMany({ where: { roleId: customRole!.id } });
          if (targetPermIds.length > 0) {
            await tx.rolePermission.createMany({
              data: targetPermIds.map((permId) => ({
                roleId: customRole!.id,
                permissionId: permId,
              })),
            });
          }
        });
      }

      // Update roleId. Rollback safety: NEVER modify user.role or user.features in backfill
      await prisma.user.update({
        where: { id: user.id },
        data: { roleId: customRole.id },
      });

      await permissionResolver.invalidateUser(user.id);
      stats.assignedCustom++;
      console.log(
        `✅ [ASSIGNED] User ${user.email} (${user.role}) -> Assigned custom role "${customRoleName}" (${customRole.id}) with ${targetCodes.length} permissions`
      );
    } catch (err: any) {
      stats.errors++;
      console.error(`❌ [ERROR] Failed processing user ${user.email}:`, err.message);
    }
  }

  console.log('\n========================================================================');
  console.log('📊 BACKFILL SUMMARY REPORT');
  console.log('========================================================================');
  console.log(`Total Users Scanned:       ${stats.totalScanned}`);
  console.log(`Already Assigned (Skipped):${stats.alreadyAssigned}`);
  console.log(`Assigned Predefined Roles: ${stats.assignedPredefined}`);
  console.log(`Assigned Custom Roles:     ${stats.assignedCustom}`);
  console.log(`Errors Encountered:        ${stats.errors}`);
  console.log('========================================================================\n');

  if (stats.errors > 0) {
    throw new Error(`Backfill encountered ${stats.errors} errors`);
  }

  return stats;
}

// Direct CLI invocation
if (require.main === module) {
  const isDryRun = process.argv.includes('--dry-run');
  const isForce = process.argv.includes('--force');

  runBackfill(isDryRun, isForce)
    .then(() => {
      console.log('✨ Backfill script execution completed successfully!');
      process.exit(0);
    })
    .catch((err) => {
      console.error('❌ Backfill script failed:', err.message);
      process.exit(1);
    });
}
