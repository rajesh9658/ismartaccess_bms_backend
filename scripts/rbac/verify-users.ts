import { prisma } from '../../src/config/prisma';
import { UserRole } from '../../src/generated/prisma/client';
import { authService } from '../../src/modules/identity/application/auth.service';
import { permissionResolver } from '../../src/modules/rbac/permission-resolver';
import { hasPermission, BMSUser } from '../../src/common/utils/api-client';

interface RouteSpec {
  module: string;
  name: string;
  legacyGuard: 'SUPER_ADMIN' | 'ADMIN' | 'PERM_MANAGE_ADMINISTRATORS' | 'PERM_INST_MANAGE_DEVICE' | 'user:read' | 'public_or_open';
  newGuard: string;
}

const SYSTEM_ROUTES: RouteSpec[] = [
  // 1. Super Admin platform bypass routes
  { module: 'auth', name: 'POST /Access-token', legacyGuard: 'SUPER_ADMIN', newGuard: 'SUPER_ADMIN' },
  { module: 'tenant', name: 'Tenant CRUD (all routes)', legacyGuard: 'SUPER_ADMIN', newGuard: 'SUPER_ADMIN' },
  { module: 'company', name: 'Company CRUD (all routes)', legacyGuard: 'SUPER_ADMIN', newGuard: 'SUPER_ADMIN' },
  { module: 'aqi-deviation', name: 'POST /aqi-deviations', legacyGuard: 'SUPER_ADMIN', newGuard: 'SUPER_ADMIN' },

  // 2. ADMIN-only management routes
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
  { module: 'user', name: 'User Management (create/update/delete/sync/reset-pwd)', legacyGuard: 'PERM_MANAGE_ADMINISTRATORS', newGuard: 'user:write' },
  { module: 'user', name: 'User Read (getAll/getOne/getByScope)', legacyGuard: 'user:read', newGuard: 'user:read' },

  // 4. Device Management routes
  { module: 'device', name: 'Device Configuration & Mutation', legacyGuard: 'PERM_INST_MANAGE_DEVICE', newGuard: 'device:write' },
  { module: 'widget', name: 'Widget Create/Update/Delete/Sync', legacyGuard: 'PERM_INST_MANAGE_DEVICE', newGuard: 'device:write' },
  { module: 'device-rule', name: 'Rule Sync & Threshold Mutations', legacyGuard: 'PERM_INST_MANAGE_DEVICE', newGuard: 'device:write' },
  { module: 'asset', name: 'Asset Hierarchy Mutations', legacyGuard: 'PERM_INST_MANAGE_DEVICE', newGuard: 'device:write' },
  { module: 'telemetry', name: 'Telemetry Resync Triggers', legacyGuard: 'PERM_INST_MANAGE_DEVICE', newGuard: 'device:write' },
  { module: 'raw-telemetry', name: 'Raw Telemetry Resync Triggers', legacyGuard: 'PERM_INST_MANAGE_DEVICE', newGuard: 'device:write' },
];

function evaluateLegacyUserAccess(user: { role: string; features: any }, route: RouteSpec): boolean {
  if (user.role === 'SUPER_ADMIN') return true;

  const legacyPerms = authService.getUserPermissions({ role: user.role, features: user.features });
  const mockBmsUser: BMSUser = {
    id: 'legacy-eval',
    name: 'Legacy Eval',
    email: 'legacy@eval.com',
    roles: [user.role],
    permissions: legacyPerms,
    isRootUser: user.role === 'SUPER_ADMIN',
    organizationId: 1,
    organizationName: 'BMS',
    organizationType: 'SAAS',
    preferredZoneId: null,
    preferredZoneType: null,
    timezone: 'Asia/Kolkata',
  };

  switch (route.legacyGuard) {
    case 'SUPER_ADMIN':
      return false;

    case 'ADMIN':
      return user.role === 'ADMIN';

    case 'PERM_MANAGE_ADMINISTRATORS':
      return hasPermission(mockBmsUser, 'PERM_MANAGE_ADMINISTRATORS') || hasPermission(mockBmsUser, 'user:write');

    case 'user:read':
      return hasPermission(mockBmsUser, 'user:read');

    case 'PERM_INST_MANAGE_DEVICE':
      return hasPermission(mockBmsUser, 'PERM_INST_MANAGE_DEVICE') || hasPermission(mockBmsUser, 'device:write');

    case 'public_or_open':
      return true;

    default:
      return false;
  }
}

async function evaluateNewUserAccess(user: { id: string; role: string }, route: RouteSpec): Promise<boolean> {
  if (user.role === 'SUPER_ADMIN') return true;
  if (route.newGuard === 'SUPER_ADMIN') return false;

  const resolvedPerms = await permissionResolver.resolve(user.id);
  const mockBmsUser: BMSUser = {
    id: user.id,
    name: 'New Eval',
    email: 'new@eval.com',
    roles: [user.role],
    permissions: resolvedPerms,
    isRootUser: user.role === 'SUPER_ADMIN',
    organizationId: 1,
    organizationName: 'BMS',
    organizationType: 'SAAS',
    preferredZoneId: null,
    preferredZoneType: null,
    timezone: 'Asia/Kolkata',
  };

  return hasPermission(mockBmsUser, route.newGuard);
}

interface Discrepancy {
  userEmail: string;
  userId: string;
  role: string;
  route: string;
  legacyAllowed: boolean;
  newAllowed: boolean;
  type: 'REGRESSION' | 'UNINTENDED_ESCALATION';
}

export async function runUsersVerification(): Promise<void> {
  console.log('========================================================================');
  console.log('🛡️  RUNNING REAL USER DATABASE × ROUTE RBAC PARITY VERIFICATION');
  console.log('========================================================================\n');

  const users = await prisma.user.findMany({
    where: { deletedAt: null },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      roleId: true,
      features: true,
      status: true,
    },
    orderBy: { createdAt: 'asc' },
  });

  console.log(`Auditing ${users.length} active users against all ${SYSTEM_ROUTES.length} system route categories.`);
  console.log(`Total checks to perform: ${users.length * SYSTEM_ROUTES.length}\n`);

  const discrepancies: Discrepancy[] = [];
  let totalChecks = 0;
  let matches = 0;

  for (const user of users) {
    for (const route of SYSTEM_ROUTES) {
      totalChecks++;
      const legacyAllowed = evaluateLegacyUserAccess(user, route);
      const newAllowed = await evaluateNewUserAccess(user, route);

      if (legacyAllowed === newAllowed) {
        matches++;
      } else {
        const type = legacyAllowed && !newAllowed ? 'REGRESSION' : 'UNINTENDED_ESCALATION';
        discrepancies.push({
          userEmail: user.email,
          userId: user.id,
          role: user.role,
          route: `${route.module} -> ${route.name}`,
          legacyAllowed,
          newAllowed,
          type,
        });
      }
    }
  }

  console.log('========================================================================');
  console.log(`📊 Total Checks: ${totalChecks}`);
  console.log(`✅ Matches: ${matches} / ${totalChecks} (${((matches / totalChecks) * 100).toFixed(1)}% parity)`);
  console.log(`❌ Discrepancies: ${discrepancies.length}`);
  console.log('========================================================================\n');

  if (discrepancies.length > 0) {
    console.error('❌ DISCREPANCIES DETECTED IN USER RBAC PERMISSIONS:');
    console.table(
      discrepancies.map((d) => ({
        User: d.userEmail,
        Role: d.role,
        Route: d.route,
        Legacy: d.legacyAllowed ? 'ALLOW' : 'DENY',
        New: d.newAllowed ? 'ALLOW' : 'DENY',
        Type: d.type,
      }))
    );
    throw new Error(`User verification failed: ${discrepancies.length} discrepancies found!`);
  }

  console.log('✨ All active database users passed 100% bidirectional parity verification against all routes!');
}

if (require.main === module) {
  runUsersVerification()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}
