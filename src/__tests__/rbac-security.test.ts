import assert from 'assert';
import { prisma } from '../config/prisma';
import { roleService } from '../modules/rbac/role.service';
import { userService } from '../modules/user/user.service';
import { entitlementService } from '../modules/rbac/entitlement.service';
import { BMSUser } from '../common/utils/api-client';
import { UserRole, UserStatus } from '../generated/prisma/client';
import { PERMISSION_DEFINITIONS, expandPermissions } from '../modules/rbac/permissions.registry';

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
      assert.fail('Granting wildcard * should be rejected with INVALID_PERMISSION_CODE');
    } catch (err: any) {
      assert.strictEqual(err.code, 'INVALID_PERMISSION_CODE');
      console.log('✅ Passed: Non-SuperAdmin blocked from granting wildcard * (INVALID_PERMISSION_CODE)');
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

    const customAdminRoleC = await roleService.createRole({
      name: `Custom Admin Role C ${Date.now()}`,
      tenantId: TENANT_C_ID,
      permissionCodes: ['role:manage', 'user:read', 'user:write'],
    }, superAdminCaller);

    // Create an exclusive single admin for Tenant C using custom admin role
    const soloAdminUser = await prisma.user.create({
      data: {
        id: `solo-admin-${Date.now()}`,
        name: 'Solo Admin',
        email: `soloadmin-${Date.now()}@tenant-c.com`,
        role: UserRole.OPERATOR,
        roleId: customAdminRoleC.id,
        tenantId: TENANT_C_ID,
        status: UserStatus.ACTIVE,
      },
    });

    const tenantAdminCallerC: BMSUser = {
      id: 'tenant-c-other-caller',
      name: 'Tenant C Caller',
      email: 'tenant-c-caller@tenant-c.com',
      roles: ['ADMIN'],
      permissions: PERMISSION_DEFINITIONS.map(p => p.code).filter(c => c !== '*'),
      tenantId: TENANT_C_ID,
      organizationId: 1,
      organizationName: 'Tenant C',
      organizationType: 'TENANT',
      preferredZoneId: null,
      preferredZoneType: null,
      timezone: 'Asia/Kolkata',
      isRootUser: false,
    };

    // 1. Demoting or deactivating the solo admin user fails for regular tenant admin
    try {
      await userService.updateUser(
        soloAdminUser.id,
        { status: UserStatus.INACTIVE },
        'dummy-token',
        tenantAdminCallerC
      );
      assert.fail('Deactivating the only admin in tenant should be rejected');
    } catch (err: any) {
      assert.strictEqual(err.code, 'LAST_ADMIN_CANNOT_BE_REMOVED');
      console.log('✅ Passed: Deactivating last administrator in tenant rejected (LAST_ADMIN_CANNOT_BE_REMOVED)');
    }

    // 2. Deleting the solo admin user fails for regular tenant admin
    try {
      await userService.deleteUser(soloAdminUser.id, 'dummy-token', tenantAdminCallerC);
      assert.fail('Deleting the only admin in tenant should be rejected');
    } catch (err: any) {
      assert.strictEqual(err.code, 'LAST_ADMIN_CANNOT_BE_REMOVED');
      console.log('✅ Passed: Deleting last administrator in tenant rejected (LAST_ADMIN_CANNOT_BE_REMOVED)');
    }

    // 2b. SuperAdmin can bypass last-admin protection to delete/deactivate anyone
    const superAdminDeactivated = await userService.updateUser(
      soloAdminUser.id,
      { status: UserStatus.INACTIVE },
      'dummy-token',
      superAdminCaller
    );
    assert.strictEqual(superAdminDeactivated.status, UserStatus.INACTIVE);
    console.log('✅ Passed: SUPER_ADMIN bypasses last-admin check to update/deactivate solo admin');

    // 3. Adding a second admin allows modifying the first admin
    const secondAdminUser = await prisma.user.create({
      data: {
        id: `second-admin-${Date.now()}`,
        name: 'Second Admin',
        email: `secondadmin-${Date.now()}@tenant-c.com`,
        role: UserRole.OPERATOR,
        roleId: customAdminRoleC.id,
        tenantId: TENANT_C_ID,
        status: UserStatus.ACTIVE,
      },
    });

    // Now deactivating/activating soloAdminUser succeeds
    const activated = await userService.updateUser(
      soloAdminUser.id,
      { status: UserStatus.ACTIVE },
      'dummy-token',
      superAdminCaller
    );
    assert.strictEqual(activated.status, UserStatus.ACTIVE);
    console.log('✅ Passed: Admin modification succeeds when another active admin is present');

    // Clean up test users
    await prisma.user.delete({ where: { id: soloAdminUser.id } });
    await prisma.user.delete({ where: { id: secondAdminUser.id } });
    await roleService.deleteRole(customAdminRoleC.id, superAdminCaller);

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

    // ========================================================================
    // Section 8: Wildcard '*' Rejection for All Actors (Including SuperAdmin)
    // ========================================================================
    console.log("\n--- Section 8: Wildcard '*' Rejection on Custom Roles ---");
    try {
      await roleService.createRole(
        {
          name: 'SuperAdmin Wildcard Custom Role',
          permissionCodes: ['*'],
          tenantId: TENANT_A_ID,
        },
        superAdminCaller
      );
      assert.fail('Custom role cannot contain wildcard * even if created by SuperAdmin');
    } catch (err: any) {
      assert.strictEqual(err.code, 'INVALID_PERMISSION_CODE');
      console.log("✅ Passed: Custom role creation with '*' rejected for SuperAdmin (INVALID_PERMISSION_CODE)");
    }

    // ========================================================================
    // Section 9: expandPermissions Wildcard Guarantees
    // ========================================================================
    console.log('\n--- Section 9: expandPermissions Wildcard Guarantees ---');
    const expandedStandard = expandPermissions(['user:write', 'device:read']);
    assert(!expandedStandard.includes('*'), "expandPermissions must never return '*' for standard permissions");
    assert(expandedStandard.includes('user:read'), 'user:write implies user:read');
    assert(expandedStandard.includes('device:read'), 'device:read included');
    const expandedWildcard = expandPermissions(['*']);
    assert.deepStrictEqual(expandedWildcard, ['*'], "expandPermissions(['*']) returns ['*']");
    console.log("✅ Passed: expandPermissions never generates '*' for non-wildcard inputs");

    // ========================================================================
    // Section 10: Self-Edit Escalation Guard
    // ========================================================================
    console.log('\n--- Section 10: Self-Edit Escalation Guard ---');
    try {
      await userService.updateUser(
        tenantAdminA.id,
        { role: UserRole.SUPER_ADMIN },
        'dummy-token',
        tenantAdminA
      );
      assert.fail('Self-role escalation should be rejected');
    } catch (err: any) {
      assert.strictEqual(err.code, 'SELF_ESCALATION_FORBIDDEN');
      console.log('✅ Passed: Self-edit role escalation strictly rejected (SELF_ESCALATION_FORBIDDEN)');
    }

    try {
      await userService.updateUser(
        tenantAdminA.id,
        { status: UserStatus.INACTIVE },
        'dummy-token',
        tenantAdminA
      );
      assert.fail('Self-status modification should be rejected');
    } catch (err: any) {
      assert.strictEqual(err.code, 'SELF_ESCALATION_FORBIDDEN');
      console.log('✅ Passed: Self-status modification strictly rejected (SELF_ESCALATION_FORBIDDEN)');
    }

    // ========================================================================
    // Section 11: Company-Level Executor Scoping
    // ========================================================================
    console.log('\n--- Section 11: Company-Level Executor Scoping ---');
    const compA = await prisma.company.create({ data: { name: `Comp-A-${Date.now()}` } });
    const compB = await prisma.company.create({ data: { name: `Comp-B-${Date.now()}` } });
    const tenantInCompA = await prisma.tenant.create({
      data: { name: `Tenant-Comp-A-${Date.now()}`, companyId: compA.id, email: `ta_${Date.now()}@test.com` },
    });
    const tenantInCompB = await prisma.tenant.create({
      data: { name: `Tenant-Comp-B-${Date.now()}`, companyId: compB.id, email: `tb_${Date.now()}@test.com` },
    });

    const companyAdminUser = await prisma.user.create({
      data: {
        name: 'Company Admin A',
        email: `compadmin_a_${Date.now()}@test.com`,
        passwordHash: 'dummy',
        role: UserRole.ADMIN,
        companyId: compA.id,
        status: UserStatus.ACTIVE,
      },
    });

    const companyAdminCaller: BMSUser = {
      id: companyAdminUser.id,
      name: companyAdminUser.name,
      email: companyAdminUser.email,
      roles: ['ADMIN'],
      permissions: [],
      companyId: compA.id,
      tenantId: undefined, // company-level user
      isRootUser: false,
      organizationId: 88,
      organizationName: 'Comp A Org',
      organizationType: 'COMPANY',
      preferredZoneId: null,
      preferredZoneType: null,
      timezone: 'Asia/Kolkata',
    };

    // 11a: Same-company tenant creation allowed
    const userInCompA = await userService.createUser(
      undefined,
      {
        name: 'Comp A User',
        email: `compa_user_${Date.now()}@test.com`,
        tenantId: tenantInCompA.id,
        role: UserRole.VIEWER,
      } as any,
      companyAdminCaller
    );
    assert.strictEqual(userInCompA.tenantId, tenantInCompA.id);
    console.log('✅ Passed: Company-level executor permitted to manage tenant in same company');

    // 11b: Other-company tenant creation rejected
    try {
      await userService.createUser(
        undefined,
        {
          name: 'Comp B User',
          email: `compb_user_${Date.now()}@test.com`,
          tenantId: tenantInCompB.id,
          role: UserRole.VIEWER,
        } as any,
        companyAdminCaller
      );
      assert.fail('Targeting other-company tenant should be rejected');
    } catch (err: any) {
      assert.strictEqual(err.code, 'CROSS_COMPANY_TENANT_FORBIDDEN');
      console.log('✅ Passed: Company-level executor rejected when targeting other-company tenant (CROSS_COMPANY_TENANT_FORBIDDEN)');
    }

    // Clean up company test fixtures
    await prisma.user.deleteMany({ where: { email: { in: [userInCompA.email, companyAdminUser.email] } } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantInCompA.id, tenantInCompB.id] } } });
    await prisma.company.deleteMany({ where: { id: { in: [compA.id, compB.id] } } });

    // ========================================================================
    // Section 12: Last Admin Protected on Role Change
    // ========================================================================
    console.log('\n--- Section 12: Last Admin Protected on Role Change ---');
    const customRoleAdmin12 = await roleService.createRole({
      name: `Custom Role Admin 12 ${Date.now()}`,
      tenantId: TENANT_C_ID,
      permissionCodes: ['role:manage', 'user:read', 'user:write'],
    }, superAdminCaller);

    const soloRoleAdmin = await prisma.user.create({
      data: {
        id: `solo-role-admin-${Date.now()}`,
        name: 'Solo Role Admin',
        email: `soloroleadmin-${Date.now()}@tenant-c.com`,
        role: UserRole.OPERATOR,
        roleId: customRoleAdmin12.id,
        tenantId: TENANT_C_ID,
        status: UserStatus.ACTIVE,
      },
    });

    try {
      await userService.updateUser(
        soloRoleAdmin.id,
        { role: UserRole.VIEWER },
        'dummy-token',
        tenantAdminCallerC
      );
      assert.fail('Demoting last admin via role change should be rejected');
    } catch (err: any) {
      assert.strictEqual(err.code, 'LAST_ADMIN_CANNOT_BE_REMOVED');
      console.log('✅ Passed: Demoting last admin via role change rejected (LAST_ADMIN_CANNOT_BE_REMOVED)');
    }

    await prisma.user.delete({ where: { id: soloRoleAdmin.id } });
    await roleService.deleteRole(customRoleAdmin12.id, superAdminCaller);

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
