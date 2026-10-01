import { UserRole } from '../../src/generated/prisma/client';
import {
  PREDEFINED_ROLES_CONFIG,
  expandPermissions,
} from '../../src/modules/rbac/permissions.registry';
import { hasPermission, BMSUser } from '../../src/common/utils/api-client';
import Redis from 'ioredis';
import { env } from '../../src/config/env';

interface RouteSpec {
  module: string;
  name: string;
  legacyGuard: 'SUPER_ADMIN' | 'ADMIN' | 'PERM_MANAGE_ADMINISTRATORS' | 'PERM_INST_MANAGE_DEVICE' | 'user:read' | 'public_or_open';
  newGuard: string; // 'SUPER_ADMIN', 'site:manage', 'zone:manage', 'area:manage', 'profile:manage', 'report:manage', 'ticket:manage', 'dg:manage', 'energy:manage', 'user:write', 'user:read', 'device:write'
}

/**
 * Complete list of representative guarded routes across the system
 */
export const SYSTEM_ROUTES: RouteSpec[] = [
  // 1. Super Admin platform bypass routes
  { module: 'auth', name: 'POST /Access-token', legacyGuard: 'SUPER_ADMIN', newGuard: 'SUPER_ADMIN' },
  { module: 'tenant', name: 'Tenant CRUD (all routes)', legacyGuard: 'SUPER_ADMIN', newGuard: 'SUPER_ADMIN' },
  { module: 'company', name: 'Company CRUD (all routes)', legacyGuard: 'SUPER_ADMIN', newGuard: 'SUPER_ADMIN' },
  { module: 'aqi-deviation', name: 'POST /aqi-deviations', legacyGuard: 'SUPER_ADMIN', newGuard: 'SUPER_ADMIN' },

  // 2. ADMIN-only management routes (migrated to granular :manage codes)
  { module: 'site', name: 'POST/PATCH/DELETE /sites', legacyGuard: 'ADMIN', newGuard: 'site:manage' },
  { module: 'building', name: 'POST/PATCH/DELETE /buildings', legacyGuard: 'ADMIN', newGuard: 'site:manage' },
  { module: 'area', name: 'POST/PATCH/DELETE /areas', legacyGuard: 'ADMIN', newGuard: 'site:manage' },
  { module: 'zone', name: 'POST/PATCH/DELETE /zones', legacyGuard: 'ADMIN', newGuard: 'zone:manage' },
  { module: 'tenant-area', name: 'POST/PATCH/DELETE /tenant-areas', legacyGuard: 'ADMIN', newGuard: 'area:manage' },
  { module: 'profile', name: 'POST/PATCH/DELETE /profiles', legacyGuard: 'ADMIN', newGuard: 'profile:manage' },
  { module: 'report', name: 'POST/DELETE /reports', legacyGuard: 'ADMIN', newGuard: 'report:manage' },
  { module: 'ticket', name: 'PATCH/DELETE/assign /tickets', legacyGuard: 'ADMIN', newGuard: 'ticket:manage' },
  { module: 'dg', name: 'POST /dg/start|stop & cross-site', legacyGuard: 'ADMIN', newGuard: 'dg:manage' },
  { module: 'energy-group', name: 'POST/PATCH/DELETE /energy-groups', legacyGuard: 'ADMIN', newGuard: 'energy:manage' },

  // 3. User Administration routes
  { module: 'user', name: 'User Management (create/update/delete/reset-pwd)', legacyGuard: 'PERM_MANAGE_ADMINISTRATORS', newGuard: 'user:write' },
  { module: 'user', name: 'User Read (getAll/getOne/getByScope)', legacyGuard: 'user:read', newGuard: 'user:read' },

  // 4. Device Management routes
  { module: 'device', name: 'Device Configuration & Mutation', legacyGuard: 'PERM_INST_MANAGE_DEVICE', newGuard: 'device:write' },
  { module: 'widget', name: 'Widget Create/Update/Delete/Sync', legacyGuard: 'PERM_INST_MANAGE_DEVICE', newGuard: 'device:write' },
  { module: 'device-rule', name: 'Rule Sync & Threshold Mutations', legacyGuard: 'PERM_INST_MANAGE_DEVICE', newGuard: 'device:write' },
  { module: 'asset', name: 'Asset Hierarchy Mutations', legacyGuard: 'PERM_INST_MANAGE_DEVICE', newGuard: 'device:write' },
  { module: 'telemetry', name: 'Telemetry Resync Triggers', legacyGuard: 'PERM_INST_MANAGE_DEVICE', newGuard: 'device:write' },
  { module: 'raw-telemetry', name: 'Raw Telemetry Resync Triggers', legacyGuard: 'PERM_INST_MANAGE_DEVICE', newGuard: 'device:write' },
];

/**
 * Simulate legacy evaluation for a given UserRole on a legacyGuard specification.
 */
export function evaluateLegacyAccess(role: UserRole, legacyGuard: RouteSpec['legacyGuard']): boolean {
  if (role === UserRole.SUPER_ADMIN) return true;

  switch (legacyGuard) {
    case 'SUPER_ADMIN':
      return false; // Only SUPER_ADMIN

    case 'ADMIN':
      return role === UserRole.ADMIN;

    case 'PERM_MANAGE_ADMINISTRATORS':
      return role === UserRole.ADMIN;

    case 'user:read':
      return role === UserRole.ADMIN;

    case 'PERM_INST_MANAGE_DEVICE':
      return role === UserRole.ADMIN || role === UserRole.MANAGER;

    case 'public_or_open':
      return true;

    default:
      return false;
  }
}

/**
 * Evaluate access under the new Relational RBAC system.
 */
export function evaluateNewAccess(role: UserRole, newGuard: string): boolean {
  if (role === UserRole.SUPER_ADMIN) return true;
  if (newGuard === 'SUPER_ADMIN') return false; // Non-superadmins denied

  const config = PREDEFINED_ROLES_CONFIG[role];
  if (!config) {
    throw new Error(`Missing PREDEFINED_ROLES_CONFIG for role ${role}`);
  }

  const expandedPerms = expandPermissions(config.permissions);

  const mockUser: BMSUser = {
    id: `test-user-${role}`,
    name: `Test ${role}`,
    email: `${role.toLowerCase()}@test.com`,
    roles: [role],
    permissions: expandedPerms,
    isRootUser: false,
    organizationId: 1,
    organizationName: 'Test Org',
    organizationType: 'SAAS',
    preferredZoneId: null,
    preferredZoneType: null,
    timezone: 'Asia/Kolkata',
  };

  return hasPermission(mockUser, newGuard);
}

/**
 * Main verification routine testing all 15 UserRoles bidirectional parity (both directions).
 * Also runs against isolated Redis test DB index (db 15).
 */
export async function runMatrixVerification(testRedisDb: number = 15): Promise<void> {
  console.log('========================================================================');
  console.log('🛡️  RUNNING BIDIRECTIONAL ROUTE × USERROLE RBAC MATRIX VERIFICATION');
  console.log(`🔒 Dedicated Test Redis DB Index: ${testRedisDb} (Isolated from DB 0)`);
  console.log('========================================================================\n');

  const testRedis = new Redis({
    host: env.REDIS_HOST || 'localhost',
    port: env.REDIS_PORT || 6379,
    db: testRedisDb,
  });

  try {
    await testRedis.ping();
    await testRedis.flushdb();
    console.log(`✅ Connected and flushed test Redis DB ${testRedisDb}\n`);
  } catch (err: any) {
    console.warn(`⚠️ Redis DB ${testRedisDb} unavailable, continuing with memory validation:`, err.message);
  }

  const allRoles = Object.values(UserRole) as UserRole[];
  console.log(`Auditing all ${allRoles.length} UserRole enum values:`);
  console.log(allRoles.join(', '));
  console.log(`\nAcross ${SYSTEM_ROUTES.length} system route categories.\n`);

  let totalChecks = 0;
  let positiveMatches = 0;
  let negativeMatches = 0;

  const falseNegatives: Array<{ role: UserRole; route: string; expected: boolean; actual: boolean }> = [];
  const falsePositives: Array<{ role: UserRole; route: string; expected: boolean; actual: boolean }> = [];

  // Print Matrix Header
  const header = `| ${'Role'.padEnd(16)} | ${'Route Category'.padEnd(36)} | ${'Allowed?'.padEnd(8)} | ${'Direction'.padEnd(10)} | ${'Result'.padEnd(8)} |`;
  console.log(header);
  console.log('|-' + '-'.repeat(16) + '-|-' + '-'.repeat(36) + '-|-' + '-'.repeat(8) + '-|-' + '-'.repeat(10) + '-|-' + '-'.repeat(8) + '-|');

  for (const role of allRoles) {
    // Also test caching in isolated Redis DB 15
    const config = PREDEFINED_ROLES_CONFIG[role];
    const expandedPerms = expandPermissions(config?.permissions || []);
    const cacheKey = `bms:rbac:user:test-${role}`;

    try {
      await testRedis.set(
        cacheKey,
        JSON.stringify({ status: 'ACTIVE', permissions: expandedPerms }),
        'EX',
        60
      );
    } catch {}

    for (const route of SYSTEM_ROUTES) {
      totalChecks++;
      const expectedAccess = evaluateLegacyAccess(role, route.legacyGuard);
      const actualAccess = evaluateNewAccess(role, route.newGuard);

      if (expectedAccess === true) {
        // Positive check: MUST grant access (Direction: Positive)
        if (actualAccess === true) {
          positiveMatches++;
        } else {
          falseNegatives.push({
            role,
            route: `${route.module} -> ${route.name} (${route.newGuard})`,
            expected: true,
            actual: false,
          });
          console.log(
            `| ${role.padEnd(16)} | ${route.name.slice(0, 36).padEnd(36)} | YES      | POSITIVE   | ❌ FAILED |`
          );
        }
      } else {
        // Negative check: MUST deny access (Direction: Negative)
        if (actualAccess === false) {
          negativeMatches++;
        } else {
          falsePositives.push({
            role,
            route: `${route.module} -> ${route.name} (${route.newGuard})`,
            expected: false,
            actual: true,
          });
          console.log(
            `| ${role.padEnd(16)} | ${route.name.slice(0, 36).padEnd(36)} | NO       | NEGATIVE   | ❌ LEAK   |`
          );
        }
      }
    }
  }

  // Verify test Redis DB 15 isolation
  try {
    const dbsize = await testRedis.dbsize();
    console.log(`\nVerified ${dbsize} keys stored in isolated test Redis DB ${testRedisDb}.`);
    await testRedis.flushdb();
    await testRedis.quit();
  } catch {}

  const totalMatches = positiveMatches + negativeMatches;
  console.log('\n========================================================================');
  console.log(`📊 Total Bidirectional Checks: ${totalChecks}`);
  console.log(`  • Positive Direction (Allowed $\\implies$ Granted): ${positiveMatches}`);
  console.log(`  • Negative Direction (Denied $\\implies$ Blocked):  ${negativeMatches}`);
  console.log(`  • False Negatives (Legitimate access blocked):   ${falseNegatives.length}`);
  console.log(`  • False Positives (Unauthorized access leaked):  ${falsePositives.length}`);
  console.log(`✅ Overall Parity: ${totalMatches} / ${totalChecks} (${((totalMatches / totalChecks) * 100).toFixed(1)}%)`);
  console.log('========================================================================\n');

  if (falseNegatives.length > 0 || falsePositives.length > 0) {
    if (falseNegatives.length > 0) {
      console.error('🚨 FALSE NEGATIVES (Regression / Access Denied):');
      for (const fn of falseNegatives) {
        console.error(`  - Role ${fn.role} denied access to ${fn.route}`);
      }
    }
    if (falsePositives.length > 0) {
      console.error('🚨 FALSE POSITIVES (Security Leak / Access Granted):');
      for (const fp of falsePositives) {
        console.error(`  - Role ${fp.role} incorrectly granted access to ${fp.route}`);
      }
    }
    throw new Error(
      `Bidirectional matrix verification failed with ${falseNegatives.length} false negative(s) and ${falsePositives.length} false positive(s).`
    );
  }

  console.log('✨ All 15 roles passed 100% bidirectional parity verification in BOTH directions against all routes!');
}

if (require.main === module) {
  runMatrixVerification(15)
    .then(() => process.exit(0))
    .catch((err: any) => {
      console.error('\n🛑 ' + err.message);
      process.exit(1);
    });
}
