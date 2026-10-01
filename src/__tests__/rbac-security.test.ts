import assert from 'assert';
import { prisma } from '../config/prisma';
import { roleService } from '../modules/rbac/role.service';
import { userService } from '../modules/user/user.service';
import { entitlementService } from '../modules/rbac/entitlement.service';
import { BMSUser } from '../common/utils/api-client';
import { UserRole, UserStatus } from '../generated/prisma/client';
import { PERMISSION_DEFINITIONS } from '../modules/rbac/permissions.registry';

async function runRbacSecurityTests() {
  console.log('========================================================================');
  console.log('🔒 STARTING RBAC SECURITY & MULTI-TENANT ISOLATION TEST SUITE');
  console.log('========================================================================\n');

  // --- Fixtures ---
  const TENANT_A_ID = 'test-tenant-sec-a';
  const TENANT_B_ID = 'test-tenant-sec-b';

  // Ensure test tenants exist in DB
  await prisma.tenant.upsert({
    where: { id: TENANT_A_ID },
    create: { id: TENANT_A_ID, name: 'Security Test Tenant A', email: 'sec-a@test.com' },
    update: {},
  });
  await prisma.tenant.upsert({
    where: { id: TENANT_B_ID },
    create: { id: TENANT_B_ID, name: 'Security Test Tenant B', email: 'sec-b@test.com' },
    update: {},
  });

  // Ensure test callers exist in DB for PermissionResolver
  const superAdminDbUser = await prisma.user.upsert({
    where: { email: 'sec-root@test.com' },
    create: {
      id: 'super-admin-sec-id',
      name: 'Global Root Admin',
      email: 'sec-root@test.com',
      role: UserRole.SUPER_ADMIN,
      status: UserStatus.ACTIVE,
    },
    update: {},
  });

  const tenantAdminDbUserA = await prisma.user.upsert({
    where: { email: 'sec-admin-a@test.com' },
    create: {
      id: 'tenant-a-sec-admin-id',
      name: 'Tenant A Administrator',
      email: 'sec-admin-a@test.com',
      role: UserRole.ADMIN,
      tenantId: TENANT_A_ID,
      status: UserStatus.ACTIVE,
    },
    update: {},
  });

  const tenantAdminDbUserB = await prisma.user.upsert({
    where: { email: 'sec-admin-b@test.com' },
    create: {
      id: 'tenant-b-sec-admin-id',
      name: 'Tenant B Administrator',
      email: 'sec-admin-b@test.com',
      role: UserRole.ADMIN,
      tenantId: TENANT_B_ID,
      status: UserStatus.ACTIVE,
    },
    update: {},
  });

  const superAdminCaller: BMSUser = {
    id: superAdminDbUser.id,
    name: 'Global Root Admin',
    email: 'sec-root@test.com',
    roles: ['SUPER_ADMIN'],
    permissions: ['*'],
    isRootUser: true,
    organizationId: 1,
    organizationName: 'Root',
    organizationType: 'SAAS',
    preferredZoneId: null,
    preferredZoneType: null,
    timezone: 'Asia/Kolkata',
  };

  const tenantAdminA: BMSUser = {
    id: tenantAdminDbUserA.id,
    name: 'Tenant A Administrator',
    email: 'sec-admin-a@test.com',
    roles: ['ADMIN'],
    permissions: [
      'user:read',
      'user:write',
      'device:read',
      'device:write',
      'report:read',
      'ticket:read',
      'ticket:write',
      'role:manage',
    ],
    isRootUser: false,
    tenantId: TENANT_A_ID,
    organizationId: 1,
    organizationName: 'Tenant A',
    organizationType: 'SAAS',
    preferredZoneId: null,
    preferredZoneType: null,
    timezone: 'Asia/Kolkata',
  };

  const tenantAdminB: BMSUser = {
    id: tenantAdminDbUserB.id,
    name: 'Tenant B Administrator',
    email: 'sec-admin-b@test.com',
    roles: ['ADMIN'],
    permissions: [
      'user:read',
      'user:write',
      'device:read',
      'device:write',
      'report:read',
      'ticket:read',
      'ticket:write',
      'role:manage',
    ],
    isRootUser: false,
    tenantId: TENANT_B_ID,
    organizationId: 2,
    organizationName: 'Tenant B',
    organizationType: 'SAAS',
    preferredZoneId: null,
    preferredZoneType: null,
    timezone: 'Asia/Kolkata',
  };

  try {
    // ========================================================================
    // Section 1: Predefined Role Immutability
    // ========================================================================
    console.log('--- Section 1: Predefined Role Immutability ---');
    const predefinedRole = await prisma.role.findFirst({
      where: { isPredefined: true, tenantId: null, isDeleted: false },
    });
    assert(predefinedRole, 'Predefined roles exist in database');

    try {
      await roleService.updateRole(predefinedRole.id, { name: 'Attempted Renaming' }, superAdminCaller);
      assert.fail('Predefined role update should have been rejected');
    } catch (err: any) {
      assert.strictEqual(err.code, 'PREDEFINED_ROLE_IMMUTABLE');
      console.log('✅ Passed: Updating predefined role blocked (PREDEFINED_ROLE_IMMUTABLE)');
    }

    try {
      await roleService.deleteRole(predefinedRole.id, superAdminCaller);
      assert.fail('Predefined role deletion should have been rejected');
    } catch (err: any) {
      assert.strictEqual(err.code, 'PREDEFINED_ROLE_IMMUTABLE');
      console.log('✅ Passed: Deleting predefined role blocked (PREDEFINED_ROLE_IMMUTABLE)');
    }

    // ========================================================================
    // Section 2: Cross-Tenant Isolation
    // ========================================================================
    console.log('\n--- Section 2: Cross-Tenant Isolation ---');
    const roleA = await roleService.createRole(
      {
        name: 'Tenant A Custom Role',
        description: 'Private to Tenant A',
        permissionCodes: ['device:read', 'ticket:read'],
      },
      tenantAdminA
    );
    assert(roleA.id, 'Created custom role for Tenant A');

    // Tenant B attempts to read Tenant A's role
    try {
      await roleService.getRoleById(roleA.id, tenantAdminB);
      assert.fail('Cross-tenant read should return 404');
    } catch (err: any) {
      assert.strictEqual(err.code, 'ROLE_NOT_FOUND');
      console.log('✅ Passed: Cross-tenant role read blocked (ROLE_NOT_FOUND)');
    }

    // Tenant B attempts to update Tenant A's role
    try {
      await roleService.updateRole(roleA.id, { name: 'Tenant B Injected Edit' }, tenantAdminB);
      assert.fail('Cross-tenant update should return 404');
    } catch (err: any) {
      assert.strictEqual(err.code, 'ROLE_NOT_FOUND');
      console.log('✅ Passed: Cross-tenant role update blocked (ROLE_NOT_FOUND)');
    }

    // Tenant B attempts to clone Tenant A's role
    try {
      await roleService.cloneRole(roleA.id, { name: 'Cloned from A' }, tenantAdminB);
      assert.fail('Cross-tenant clone should return 404');
    } catch (err: any) {
      assert.strictEqual(err.code, 'ROLE_NOT_FOUND');
      console.log('✅ Passed: Cross-tenant role clone blocked (ROLE_NOT_FOUND)');
    }

    // Tenant B attempts to delete Tenant A's role
    try {
      await roleService.deleteRole(roleA.id, tenantAdminB);
      assert.fail('Cross-tenant delete should return 404');
    } catch (err: any) {
      assert.strictEqual(err.code, 'ROLE_NOT_FOUND');
      console.log('✅ Passed: Cross-tenant role delete blocked (ROLE_NOT_FOUND)');
    }

    // ========================================================================
    // Section 3: Delete Role in Use Guard (HTTP 409 Conflict)
    // ========================================================================
    console.log('\n--- Section 3: Delete Role in Use Guard (HTTP 409 Conflict) ---');
    // Create an active user in Tenant A assigned to roleA
    const testUserA = await prisma.user.create({
      data: {
        id: `test-user-sec-${Date.now()}`,
        name: 'Assigned User A',
        email: `assigned-a-${Date.now()}@test.com`,
        role: UserRole.VIEWER,
        roleId: roleA.id,
        tenantId: TENANT_A_ID,
        status: UserStatus.ACTIVE,
      },
    });

    try {
      await roleService.deleteRole(roleA.id, tenantAdminA);
      assert.fail('Deleting assigned role should return 409 Conflict');
    } catch (err: any) {
      assert.strictEqual(err.statusCode, 409);
      assert.strictEqual(err.code, 'ROLE_IN_USE');
      console.log('✅ Passed: Deleting role assigned to user rejected with 409 Conflict (ROLE_IN_USE)');
    }

    // Reassign user away from roleA
    await prisma.user.update({
      where: { id: testUserA.id },
      data: { roleId: null },
    });

    // Now deletion of roleA succeeds
    const deleteResult = await roleService.deleteRole(roleA.id, tenantAdminA);
    assert(deleteResult.message, 'Role deleted successfully message returned');
    console.log('✅ Passed: Unassigned role successfully soft-deleted');

    // Clean up test user
    await prisma.user.delete({ where: { id: testUserA.id } });

    // ========================================================================
    // Section 4: Privilege Escalation Barriers
    // ========================================================================
    console.log('\n--- Section 4: Privilege Escalation Barriers ---');
    // Tenant Admin cannot create a role with 'role:manage'
    try {
      await roleService.createRole(
        {
          name: 'Escalation Attempt 1',
          permissionCodes: ['role:manage', 'device:read'],
        },
        tenantAdminA
      );
      assert.fail('Granting role:manage should be forbidden for non-superadmin');
    } catch (err: any) {
      assert.strictEqual(err.code, 'ROLE_ESCALATION_FORBIDDEN');
      console.log('✅ Passed: Non-SuperAdmin blocked from granting role:manage (ROLE_ESCALATION_FORBIDDEN)');
    }

    // Tenant Admin cannot create a role with wildcard '*'
    try {
      await roleService.createRole(
        {
          name: 'Escalation Attempt 2',
          permissionCodes: ['*', 'device:read'],
        },
        tenantAdminA
      );
      assert.fail('Granting wildcard * should be forbidden for non-superadmin');
    } catch (err: any) {
      assert.strictEqual(err.code, 'ROLE_ESCALATION_FORBIDDEN');
      console.log('✅ Passed: Non-SuperAdmin blocked from granting wildcard * (ROLE_ESCALATION_FORBIDDEN)');
    }

    // Tenant Admin cannot grant permissions outside their own permission set
    try {
      await roleService.createRole(
        {
          name: 'Subset Violation Attempt',
          permissionCodes: ['fire:write'], // tenantAdminA does not have fire:write
        },
        tenantAdminA
      );
      assert.fail('Granting permissions outside caller set should be rejected');
    } catch (err: any) {
      assert.strictEqual(err.code, 'PERMISSION_SUBSET_VIOLATION');
      console.log('✅ Passed: Granting permissions outside caller scope blocked (PERMISSION_SUBSET_VIOLATION)');
    }

    // ========================================================================
    // Section 5: Role Cloning Guarantees
    // ========================================================================
    console.log('\n--- Section 5: Role Cloning Guarantees ---');
    const sourceRole = await roleService.createRole(
      {
        name: 'Cloneable Base Role',
        description: 'Base role for cloning',
        permissionCodes: ['device:read', 'ticket:read'],
      },
      tenantAdminA
    );

    // Cloning requires an explicit non-empty name
    try {
      await roleService.cloneRole(sourceRole.id, { name: '' }, tenantAdminA);
      assert.fail('Cloning with empty name should fail');
    } catch (err: any) {
      assert.strictEqual(err.code, 'NAME_REQUIRED');
      console.log('✅ Passed: Clone role requires explicit non-empty name (NAME_REQUIRED)');
    }

    // Cloning with valid name copies all permissions cleanly
    const clonedRole = await roleService.cloneRole(
      sourceRole.id,
      { name: 'Cloned Custom Role' },
      tenantAdminA
    );
    assert.strictEqual(clonedRole.name, 'Cloned Custom Role');
    assert.strictEqual(clonedRole.tenantId, TENANT_A_ID);
    assert.strictEqual(clonedRole.permissions.length, sourceRole.permissions.length);
    console.log('✅ Passed: Custom role cloned with identical permission set and explicit name');

    // Clean up roles
    await roleService.deleteRole(clonedRole.id, tenantAdminA);
    await roleService.deleteRole(sourceRole.id, tenantAdminA);

    // ========================================================================
    // Section 6: Last-Admin Protection
    // ========================================================================
    console.log('\n--- Section 6: Last-Admin Protection ---');
    const TENANT_C_ID = 'test-tenant-sec-c';
    await prisma.tenant.upsert({
      where: { id: TENANT_C_ID },
      create: { id: TENANT_C_ID, name: 'Security Test Tenant C', email: 'sec-c@test.com' },
      update: {},
    });

    // Create an exclusive single admin for Tenant C
    const soloAdminUser = await prisma.user.create({
      data: {
        id: `solo-admin-${Date.now()}`,
        name: 'Solo Admin',
        email: `soloadmin-${Date.now()}@tenant-c.com`,
        role: UserRole.ADMIN,
        tenantId: TENANT_C_ID,
        status: UserStatus.ACTIVE,
      },
    });

    // 1. Demoting or deactivating the solo admin user fails
    try {
      await userService.updateUser(
        soloAdminUser.id,
        { status: UserStatus.INACTIVE },
        'dummy-token',
        superAdminCaller
      );
      assert.fail('Deactivating the only admin in tenant should be rejected');
    } catch (err: any) {
      assert.strictEqual(err.code, 'LAST_ADMIN_CANNOT_BE_REMOVED');
      console.log('✅ Passed: Deactivating last administrator in tenant rejected (LAST_ADMIN_CANNOT_BE_REMOVED)');
    }

    // 2. Deleting the solo admin user fails
    try {
      await userService.deleteUser(soloAdminUser.id, 'dummy-token', superAdminCaller);
      assert.fail('Deleting the only admin in tenant should be rejected');
    } catch (err: any) {
      assert.strictEqual(err.code, 'LAST_ADMIN_CANNOT_BE_REMOVED');
      console.log('✅ Passed: Deleting last administrator in tenant rejected (LAST_ADMIN_CANNOT_BE_REMOVED)');
    }

    // 3. Adding a second admin allows modifying the first admin
    const secondAdminUser = await prisma.user.create({
      data: {
        id: `second-admin-${Date.now()}`,
        name: 'Second Admin',
        email: `secondadmin-${Date.now()}@tenant-c.com`,
        role: UserRole.ADMIN,
        tenantId: TENANT_C_ID,
        status: UserStatus.ACTIVE,
      },
    });

    // Now deactivating soloAdminUser succeeds because secondAdminUser exists
    const deactivated = await userService.updateUser(
      soloAdminUser.id,
      { status: UserStatus.INACTIVE },
      'dummy-token',
      superAdminCaller
    );
    assert.strictEqual(deactivated.status, UserStatus.INACTIVE);
    console.log('✅ Passed: Deactivating admin succeeds when another active admin is present');

    // Clean up test users
    await prisma.user.delete({ where: { id: soloAdminUser.id } });
    await prisma.user.delete({ where: { id: secondAdminUser.id } });

    // ========================================================================
    // Section 7: Entitlement Layer Filtering
    // ========================================================================
    console.log('\n--- Section 7: Entitlement Layer Filtering ---');
    const entitledModules = new Set(['dashboard', 'alarm', 'user', 'role', 'device', 'asset']);
    const filteredPerms = entitlementService.filterPermissions(PERMISSION_DEFINITIONS, entitledModules);
    assert(filteredPerms.every((p) => entitledModules.has(p.category)), 'Filtered permissions match entitled categories');
    assert(!filteredPerms.some((p) => p.category === 'water'), 'Water category excluded');
    assert(!filteredPerms.some((p) => p.category === 'transformer'), 'Transformer category excluded');
    console.log('✅ Passed: Entitlement layer strictly enforces site/tenant module boundaries');

    console.log('\n========================================================================');
    console.log('🎉 ALL RBAC SECURITY & MULTI-TENANT ISOLATION TESTS PASSED!');
    console.log('========================================================================\n');
  } finally {
    // Clean up test tenants if empty
    const testTenants = [TENANT_A_ID, TENANT_B_ID, 'test-tenant-sec-c'];
    await prisma.rolePermission.deleteMany({
      where: { role: { tenantId: { in: testTenants } } },
    });
    await prisma.role.deleteMany({
      where: { tenantId: { in: testTenants } },
    });
    await prisma.user.deleteMany({
      where: { tenantId: { in: testTenants } },
    });
    await prisma.tenant.deleteMany({
      where: { id: { in: testTenants } },
    });
  }
}

runRbacSecurityTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ RBAC Security tests failed:', err);
    process.exit(1);
  });
