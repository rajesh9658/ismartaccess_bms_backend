import { prisma } from '../config/prisma';
import { userService } from '../modules/user/user.service';
import { InvitationService } from '../modules/invitation/invitation.service';
import { expandPermissions } from '../modules/rbac/permissions.registry';
import { UserRole, UserStatus } from '../generated/prisma/client';
import { createApp } from '../app';
import { Server } from 'http';

const invitationService = new InvitationService();


async function runPartA1Tests() {
  console.log('\n======================================================');
  console.log('🧪 Starting Part A1 RBAC & Escalation Verification Tests');
  console.log('======================================================\n');

  const testSuffix = Date.now().toString();

  // Setup Test Tenants
  const tenantA = await prisma.tenant.create({
    data: {
      name: `Tenant A ${testSuffix}`,
      email: `admin-a-${testSuffix}@test.com`,
      status: 'ACTIVE',
    },
  });

  const tenantB = await prisma.tenant.create({
    data: {
      name: `Tenant B ${testSuffix}`,
      email: `admin-b-${testSuffix}@test.com`,
      status: 'ACTIVE',
    },
  });

  // Create custom roles for Tenant A and Tenant B
  const roleA = await prisma.role.create({
    data: {
      name: `Role-A-${testSuffix}`,
      tenantId: tenantA.id,
      isPredefined: false,
      isDeleted: false,
    },
  });

  const permDeviceWrite = await prisma.featurePermission.findUnique({ where: { code: 'device:write' } });
  if (permDeviceWrite) {
    await prisma.rolePermission.create({
      data: {
        roleId: roleA.id,
        permissionId: permDeviceWrite.id,
      },
    });
  }

  const roleB = await prisma.role.create({
    data: {
      name: `Role-B-${testSuffix}`,
      tenantId: tenantB.id,
      isPredefined: false,
      isDeleted: false,
    },
  });

  // Callers
  const callerAdminA: any = {
    id: `caller-a-${testSuffix}`,
    email: `caller-a-${testSuffix}@test.com`,
    tenantId: tenantA.id,
    role: 'ADMIN',
    roles: ['ADMIN'],
    permissions: ['user:write', 'user:read', 'role:manage', 'site:read', 'device:read', 'device:write'],
  };

  // --- Test 1: checkRoleEscalation verifies target user's tenant ---
  console.log('--- Test 1: Role Escalation enforces target user tenantId ---');
  try {
    // Caller from Tenant A tries to create a user in Tenant A assigning Role B (from Tenant B)
    await userService.createUser(
      undefined,
      {
        name: 'Victim User',
        email: `victim-${testSuffix}@test.com`,
        password: 'Password123!',
        tenantId: tenantA.id,
        roleId: roleB.id,
      } as any,
      callerAdminA
    );
    console.error('❌ Failed: Should have rejected assigning Role B to user in Tenant A');
    process.exit(1);
  } catch (err: any) {
    if (err.code === 'CROSS_TENANT_ROLE_FORBIDDEN') {
      console.log('✅ Passed: POST /users rejects assigning role belonging to another tenant');
    } else {
      console.error('❌ Unexpected error:', err);
      process.exit(1);
    }
  }

  // --- Test 2: PATCH /users/:userId cross-tenant role assignment ---
  console.log('--- Test 2: PATCH /users/:userId enforces target tenant role isolation ---');
  const userA = await prisma.user.create({
    data: {
      name: `User in Tenant A`,
      email: `usera-${testSuffix}@test.com`,
      passwordHash: 'dummy',
      tenantId: tenantA.id,
      role: 'VIEWER',
      status: UserStatus.ACTIVE,
    },
  });

  try {
    await userService.updateUser(
      userA.id,
      {
        roleId: roleB.id, // Role B belongs to Tenant B
      } as any,
      callerAdminA
    );
    console.error('❌ Failed: Should have rejected assigning cross-tenant role in updateUser');
    process.exit(1);
  } catch (err: any) {
    if (err.code === 'CROSS_TENANT_ROLE_FORBIDDEN') {
      console.log('✅ Passed: PATCH /users/:userId rejects assigning role belonging to another tenant');
    } else {
      console.error('❌ Unexpected error:', err);
      process.exit(1);
    }
  }

  // --- Test 3: POST /invitations enforces target tenant role isolation ---
  console.log('--- Test 3: POST /invitations enforces target tenant role isolation ---');
  try {
    await invitationService.createInvitation(callerAdminA, {
      name: 'Invited User',
      email: `invite-${testSuffix}@test.com`,
      roleId: roleB.id,
    } as any);
    console.error('❌ Failed: Should have rejected invitation with cross-tenant role');
    process.exit(1);
  } catch (err: any) {
    if (err.code === 'CROSS_TENANT_ROLE_FORBIDDEN') {
      console.log('✅ Passed: POST /invitations rejects cross-tenant role');
    } else {
      console.error('❌ Unexpected error:', err);
      process.exit(1);
    }
  }

  // --- Test 4: Bulk-import row escalation validation ---
  console.log('--- Test 4: POST /users/bulk-import validates escalation per row ---');
  const bulkResult = await userService.bulkImportUsers(
    undefined,
    [
      {
        name: 'Bulk Row 1',
        email: `bulk1-${testSuffix}@test.com`,
        password: 'Password123!',
        tenantId: tenantA.id,
        roleId: roleB.id, // Invalid cross-tenant role
      },
      {
        name: 'Bulk Row 2',
        email: `bulk2-${testSuffix}@test.com`,
        password: 'Password123!',
        tenantId: tenantA.id,
        role: UserRole.VIEWER, // Valid
      },
    ] as any,
    callerAdminA
  );

  if (bulkResult.failed === 1 && bulkResult.created === 1) {
    console.log('✅ Passed: Bulk-import rejected invalid cross-tenant role row and processed valid row');
  } else {
    console.error('❌ Failed bulk import expectations:', bulkResult);
    process.exit(1);
  }

  // --- Test 5: Implies expansion before subset check ---
  console.log('--- Test 5: Subset check expands implied permissions ---');
  const expandedTestCodes = expandPermissions(['ticket:manage']);
  if (expandedTestCodes.includes('ticket:manage') && expandedTestCodes.includes('ticket:write') && expandedTestCodes.includes('ticket:read')) {
    console.log('✅ Passed: expandPermissions successfully expands implies hierarchy');
  } else {
    console.error('❌ Failed: expandPermissions did not expand implies properly', expandedTestCodes);
    process.exit(1);
  }

  // --- Test 6: Root app.use('/invitations') applies same authentication/permission guards ---
  console.log('--- Test 6: Root /invitations mount applies same guards as /api/v1/invitations ---');
  const app = createApp();
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const address = server.address() as any;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const resUnauthRoot = await fetch(`${baseUrl}/invitations`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const resUnauthApi = await fetch(`${baseUrl}/api/v1/invitations`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });

    if (resUnauthRoot.status === 401 && resUnauthApi.status === 401) {
      console.log('✅ Passed: Both /invitations and /api/v1/invitations reject unauthenticated POST with 401');
    } else {
      console.error('❌ Failed: Mismatch in unauthenticated invite response', { root: resUnauthRoot.status, api: resUnauthApi.status });
      process.exit(1);
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // --- Test 7: TODO Test Placeholder for Part B scopeType/scopeId validation ---
  console.log('--- Test 7 (Placeholder): scopeType/scopeId tenant scoping (Part B) ---');
  // In Part A, validateScope verifies entity existence but does not cross-check tenant boundaries.
  // In Part B, this placeholder will assert that a Tenant A admin CANNOT assign scopeId of a Site in Tenant B.
  console.log('ℹ️  Part B Note: scopeType/scopeId tenant hierarchy validation marked as TODO for Part B.');

  // Cleanup
  await prisma.rolePermission.deleteMany({ where: { roleId: { in: [roleA.id, roleB.id] } } });
  await prisma.role.deleteMany({ where: { id: { in: [roleA.id, roleB.id] } } });
  await prisma.user.deleteMany({ where: { tenantId: { in: [tenantA.id, tenantB.id] } } });
  await prisma.tenant.deleteMany({ where: { id: { in: [tenantA.id, tenantB.id] } } });

  await prisma.$disconnect();
  console.log('\n🎉 ALL PART A1 RBAC VERIFICATION TESTS PASSED!\n');
  setTimeout(() => process.exit(0), 100).unref();
}

runPartA1Tests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
