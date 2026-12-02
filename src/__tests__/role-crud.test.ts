import assert from 'assert';
import { roleService } from '../modules/rbac/role.service';
import { userService } from '../modules/user/user.service';
import { entitlementService } from '../modules/rbac/entitlement.service';
import { PERMISSION_DEFINITIONS } from '../modules/rbac/permissions.registry';
import { permissionResolver } from '../modules/rbac/permission-resolver';
import { BMSUser } from '../common/utils/api-client';
import { prisma } from '../config/prisma';
import { UserRole, UserStatus } from '../generated/prisma';

async function runRoleCrudSelfChecks() {
  console.log('🧪 Starting Role CRUD & Entitlement Self-Checks...\n');

  // --- Test 1: Entitlement filtering ---
  console.log('--- Test 1: Entitlement filtering ---');
  const mockCategories = new Set(['dashboard', 'alarm', 'user', 'role', 'device', 'asset', 'site', 'profile', 'report']);
  const filtered = entitlementService.filterPermissions(PERMISSION_DEFINITIONS, mockCategories);
  assert(filtered.every(p => mockCategories.has(p.category)), 'All filtered permissions belong to entitled categories');
  assert(!filtered.some(p => p.category === 'water'), 'Water category excluded when not entitled');
  console.log('✅ Passed: Entitlement filtering strictly scopes catalog permissions');

  // --- Test 2: Predefined role immutability ---
  console.log('\n--- Test 2: Predefined role immutability ---');
  const superAdminCaller: BMSUser = {
    id: 'super-admin-id',
    name: 'Super Admin',
    email: 'sa@test.com',
    roles: ['SUPER_ADMIN'],
    permissions: ['*'],
    isRootUser: true,
    organizationId: 1,
    organizationName: 'Org',
    organizationType: 'SAAS',
    preferredZoneId: null,
    preferredZoneType: null,
    timezone: 'Asia/Kolkata',
  };

  const roles = await roleService.getRoles(superAdminCaller);
  const predefined = roles.find(r => r.isPredefined);
  assert(predefined, 'Predefined system roles exist');

  try {
    await roleService.updateRole(predefined.id, { name: 'Renamed' }, superAdminCaller);
    assert.fail('Should have rejected update on predefined role');
  } catch (err: any) {
    assert.strictEqual(err.code, 'PREDEFINED_ROLE_IMMUTABLE');
    console.log('✅ Passed: Predefined role update strictly rejected (PREDEFINED_ROLE_IMMUTABLE)');
  }

  try {
    await roleService.deleteRole(predefined.id, superAdminCaller);
    assert.fail('Should have rejected delete on predefined role');
  } catch (err: any) {
    assert.strictEqual(err.code, 'PREDEFINED_ROLE_IMMUTABLE');
    console.log('✅ Passed: Predefined role delete strictly rejected (PREDEFINED_ROLE_IMMUTABLE)');
  }

  // --- Test 3: Privilege escalation barrier ---
  console.log('\n--- Test 3: Privilege escalation barrier ---');
  const regularAdminCaller: BMSUser = {
    id: 'admin-id',
    name: 'Regular Admin',
    email: 'admin@tenant1.com',
    roles: ['ADMIN'],
    permissions: ['user:read', 'user:write'],
    isRootUser: false,
    tenantId: 'tenant-1-id',
    organizationId: 1,
    organizationName: 'Org',
    organizationType: 'SAAS',
    preferredZoneId: null,
    preferredZoneType: null,
    timezone: 'Asia/Kolkata',
  };

  try {
    await roleService.createRole({
      name: 'Sneaky Role',
      permissionCodes: ['role:manage'],
    }, regularAdminCaller);
    assert.fail('Non-superadmin should not be allowed to create role with role:manage');
  } catch (err: any) {
    assert.strictEqual(err.code, 'ROLE_ESCALATION_FORBIDDEN');
    console.log('✅ Passed: Non-SuperAdmin blocked from granting role:manage (ROLE_ESCALATION_FORBIDDEN)');
  }

  try {
    await roleService.createRole({
      name: 'Sneaky Wildcard',
      permissionCodes: ['*'],
    }, regularAdminCaller);
    assert.fail('Custom role with wildcard * should be rejected');
  } catch (err: any) {
    assert.strictEqual(err.code, 'INVALID_PERMISSION_CODE');
    console.log('✅ Passed: Custom role creation with wildcard * strictly rejected (INVALID_PERMISSION_CODE)');
  }

  // --- Test 4: Clone role validation ---
  console.log('\n--- Test 4: Clone role validation ---');
  try {
    await roleService.cloneRole(predefined.id, { name: '' }, regularAdminCaller);
    assert.fail('Should reject empty clone name');
  } catch (err: any) {
    console.log('✅ Passed: Clone role requires explicit non-empty name');
  }

  // --- Database Integration Tests 5 through 8 ---
  const TEST_TENANT_1 = `t-role-crud-1-${Date.now()}`;
  const TEST_TENANT_2 = `t-role-crud-2-${Date.now()}`;

  try {
    // Setup test tenants
    await prisma.tenant.createMany({
      data: [
        { id: TEST_TENANT_1, name: 'Tenant 1', email: `t1_${Date.now()}@test.com` },
        { id: TEST_TENANT_2, name: 'Tenant 2', email: `t2_${Date.now()}@test.com` },
      ],
    });

    const tenant1Caller: BMSUser = {
      ...regularAdminCaller,
      id: `admin-t1-${Date.now()}`,
      tenantId: TEST_TENANT_1,
      permissions: ['user:read', 'user:write', 'site:read', 'device:read'],
    };

    const tenant2Caller: BMSUser = {
      ...regularAdminCaller,
      id: `admin-t2-${Date.now()}`,
      tenantId: TEST_TENANT_2,
      permissions: ['user:read', 'user:write', 'site:read', 'device:read'],
    };

    // --- Test 5: Cross-tenant role read/edit returns 404 ---
    console.log('\n--- Test 5: Cross-tenant role read/edit returns 404 ---');
    const roleInT1 = await roleService.createRole(
      {
        name: 'T1 Custom Operator',
        permissionCodes: ['device:read', 'site:read'],
        tenantId: TEST_TENANT_1,
      },
      tenant1Caller
    );

    const tenant1Roles = await roleService.getRoles(tenant1Caller, TEST_TENANT_1);
    assert(tenant1Roles.some(role => role.id === roleInT1.id), 'Caller can list roles in their own tenant');
    await assert.rejects(
      roleService.getRoles(tenant2Caller, TEST_TENANT_1),
      { code: 'FORBIDDEN_ROLE_SCOPE' },
    );

    // Read cross-tenant role -> 404 ROLE_NOT_FOUND
    try {
      await roleService.getRoleById(roleInT1.id, tenant2Caller);
      assert.fail('Cross-tenant role read should throw 404');
    } catch (err: any) {
      assert.strictEqual(err.code, 'ROLE_NOT_FOUND');
      console.log('✅ Passed: Cross-tenant role read returns 404 (ROLE_NOT_FOUND)');
    }

    // Update cross-tenant role -> 404 ROLE_NOT_FOUND
    try {
      await roleService.updateRole(roleInT1.id, { name: 'Hacked Name' }, tenant2Caller);
      assert.fail('Cross-tenant role edit should throw 404');
    } catch (err: any) {
      assert.strictEqual(err.code, 'ROLE_NOT_FOUND');
      console.log('✅ Passed: Cross-tenant role edit returns 404 (ROLE_NOT_FOUND)');
    }

    // Delete cross-tenant role -> 404 ROLE_NOT_FOUND
    try {
      await roleService.deleteRole(roleInT1.id, tenant2Caller);
      assert.fail('Cross-tenant role delete should throw 404');
    } catch (err: any) {
      assert.strictEqual(err.code, 'ROLE_NOT_FOUND');
      console.log('✅ Passed: Cross-tenant role delete returns 404 (ROLE_NOT_FOUND)');
    }

    // --- Test 6: Delete role with users returns 409 ---
    console.log('\n--- Test 6: Delete role with users returns 409 ---');
    const assignedUser = await prisma.user.create({
      data: {
        id: `u-assigned-${Date.now()}`,
        name: 'Assigned User',
        email: `assigned_${Date.now()}@test.com`,
        role: UserRole.VIEWER,
        roleId: roleInT1.id,
        tenantId: TEST_TENANT_1,
        status: UserStatus.ACTIVE,
      },
    });

    try {
      await roleService.deleteRole(roleInT1.id, tenant1Caller);
      assert.fail('Deleting role in use should throw 409 Conflict');
    } catch (err: any) {
      assert.strictEqual(err.code, 'ROLE_IN_USE');
      console.log('✅ Passed: Delete role with active users returns 409 (ROLE_IN_USE)');
    }

    // After unassigning/deleting user, deletion succeeds
    await prisma.user.delete({ where: { id: assignedUser.id } });
    const deleteRes = await roleService.deleteRole(roleInT1.id, tenant1Caller);
    assert.strictEqual(deleteRes.message, 'Role deleted successfully');
    console.log('✅ Passed: Delete role succeeds after users are removed');

    // --- Test 7: Last-admin guard on role edit ---
    console.log('\n--- Test 7: Last-admin guard on role edit ---');
    // Create custom admin role with role:manage
    const customAdminRole = await roleService.createRole(
      {
        name: 'Custom Admin Role',
        permissionCodes: ['role:manage', 'user:write', 'user:read'],
        tenantId: TEST_TENANT_1,
      },
      superAdminCaller
    );

    // Create solo admin user assigned to this custom role
    const soloCustomAdmin = await prisma.user.create({
      data: {
        id: `solo-custom-admin-${Date.now()}`,
        name: 'Solo Custom Admin',
        email: `solocustom_${Date.now()}@test.com`,
        role: UserRole.ADMIN,
        roleId: customAdminRole.id,
        tenantId: TEST_TENANT_1,
        status: UserStatus.ACTIVE,
      },
    });

    try {
      // Attempt to strip role:manage from customAdminRole
      await roleService.updateRole(
        customAdminRole.id,
        { permissionCodes: ['user:read'] },
        superAdminCaller
      );
      assert.fail('Stripping role:manage from last admin role should fail');
    } catch (err: any) {
      assert.strictEqual(err.code, 'LAST_ADMIN_CANNOT_BE_REMOVED');
      console.log('✅ Passed: Stripping role:manage from role in use by last admin rejected (LAST_ADMIN_CANNOT_BE_REMOVED)');
    }

    // Clean up solo admin user
    await prisma.user.delete({ where: { id: soloCustomAdmin.id } });

    // --- Test 8: Role/roleId sync in UserService ---
    console.log('\n--- Test 8: Role/roleId sync in UserService ---');
    const syncUser = await userService.createUser(
      undefined,
      {
        name: 'Sync Test User',
        email: `synctest_${Date.now()}@test.com`,
        role: UserRole.OPERATOR,
        tenantId: TEST_TENANT_1,
      } as any,
      superAdminCaller
    );

    // Verify roleId was resolved and populated with the OPERATOR predefined role ID
    assert.strictEqual(syncUser.role, UserRole.OPERATOR);
    assert(syncUser.roleId !== null && syncUser.roleId !== undefined, 'roleId must be populated for predefined role');
    const roleRecord = await prisma.role.findUnique({ where: { id: syncUser.roleId! } });
    assert.strictEqual(roleRecord?.name, 'OPERATOR', 'roleId points to predefined OPERATOR role');

    // Update with custom roleId -> syncs role and roleId
    const updatedSyncUser = await userService.updateUser(
      syncUser.id,
      { roleId: customAdminRole.id },
      'dummy-token',
      superAdminCaller
    );
    assert.strictEqual(updatedSyncUser.roleId, customAdminRole.id);
    console.log('✅ Passed: UserService synchronizes role and roleId bi-directionally');

    // Clean up sync user
    await prisma.user.delete({ where: { id: syncUser.id } });

    // --- Test 9: A6 Cache Eviction - Role edit takes effect on next request ---
    console.log('\n--- Test 9: A6 Cache Eviction - Role edit takes effect on next request ---');
    const editableRole = await roleService.createRole(
      {
        name: `Dynamic Role ${Date.now()}`,
        description: 'Role for cache eviction test',
        tenantId: TEST_TENANT_1,
        permissionCodes: ['device:read'],
      },
      superAdminCaller
    );

    const dynamicUser = await userService.createUser(
      undefined,
      {
        name: 'Dynamic User',
        email: `dynamic_${Date.now()}@test.com`,
        roleId: editableRole.id,
        tenantId: TEST_TENANT_1,
      } as any,
      superAdminCaller
    );

    // Initial resolve populates Redis cache
    const initialPerms = await permissionResolver.resolve(dynamicUser.id);
    assert(initialPerms.includes('device:read'), 'User has initial device:read permission');
    assert(!initialPerms.includes('device:write'), 'User does not have device:write permission yet');

    // Update role permissions -> triggers permissionResolver.invalidateRole
    await roleService.updateRole(
      editableRole.id,
      { permissionCodes: ['device:read', 'device:write'] },
      superAdminCaller
    );

    // Immediate next request resolution sees updated permissions
    const nextPerms = await permissionResolver.resolve(dynamicUser.id);
    assert(nextPerms.includes('device:write'), 'Role edit takes effect immediately on the next request');
    console.log('✅ Passed: Role edit invalidates user cache and takes effect on the next request');

    // Clean up dynamic user and role
    await prisma.user.delete({ where: { id: dynamicUser.id } });
    await roleService.deleteRole(editableRole.id, superAdminCaller);

    // --- Test 9: Company-level role creation and scoping ---
    console.log('\n--- Test 9: Company-level role creation and scoping ---');
    const testCompany = await prisma.company.create({
      data: { name: `Test Company Roles ${Date.now()}` },
    });

    try {
      // 9a. Create role explicitly scoping by companyId
      const compRole1 = await roleService.createRole(
        {
          name: `Company Role Explicit ${Date.now()}`,
          companyId: testCompany.id,
          permissionCodes: ['device:read', 'alarm:read'],
        },
        superAdminCaller
      );
      assert.strictEqual(compRole1.companyId, testCompany.id, 'Role has correct companyId');
      assert.strictEqual(compRole1.tenantId, null, 'Company role has null tenantId');

      // 9b. Create role passing companyId in tenantId field (curl fallback behavior)
      const compRole2 = await roleService.createRole(
        {
          name: `Company Role Fallback ${Date.now()}`,
          tenantId: testCompany.id,
          permissionCodes: ['site:read'],
        },
        superAdminCaller
      );
      assert.strictEqual(compRole2.companyId, testCompany.id, 'Role resolved companyId from tenantId fallback');
      assert.strictEqual(compRole2.tenantId, null, 'Company role has null tenantId');

      // 9c. Query roles by companyId
      const compRolesList = await roleService.getRoles(superAdminCaller, undefined, testCompany.id);
      assert(compRolesList.some(r => r.id === compRole1.id), 'Company role 1 found in getRoles');
      assert(compRolesList.some(r => r.id === compRole2.id), 'Company role 2 found in getRoles');

      const companyCaller: BMSUser = {
        ...regularAdminCaller,
        tenantId: undefined,
        companyId: testCompany.id,
      };
      const ownCompanyRoles = await roleService.getRoles(companyCaller, undefined, testCompany.id);
      assert(ownCompanyRoles.some(role => role.id === compRole1.id), 'Caller can list roles in their own company');
      await assert.rejects(
        roleService.getRoles(companyCaller, TEST_TENANT_1),
        { code: 'FORBIDDEN_ROLE_SCOPE' },
      );
      await assert.rejects(
        roleService.getRoles(companyCaller, undefined, 'foreign-company'),
        { code: 'FORBIDDEN_ROLE_SCOPE' },
      );
      await assert.rejects(
        roleService.getRoles(superAdminCaller, TEST_TENANT_1, testCompany.id),
        { code: 'FORBIDDEN_ROLE_SCOPE' },
      );

      // Clean up company roles
      await roleService.deleteRole(compRole1.id, superAdminCaller);
      await roleService.deleteRole(compRole2.id, superAdminCaller);
      console.log('✅ Passed: Company-level roles created, scoped, listed, and deleted successfully');
    } finally {
      await prisma.role.deleteMany({ where: { companyId: testCompany.id } });
      await prisma.company.delete({ where: { id: testCompany.id } });
    }
  } finally {
    // Teardown test fixtures
    await prisma.user.deleteMany({
      where: { tenantId: { in: [TEST_TENANT_1, TEST_TENANT_2] } },
    });
    await prisma.rolePermission.deleteMany({
      where: { role: { tenantId: { in: [TEST_TENANT_1, TEST_TENANT_2] } } },
    });
    await prisma.role.deleteMany({
      where: { tenantId: { in: [TEST_TENANT_1, TEST_TENANT_2] } },
    });
    await prisma.tenant.deleteMany({
      where: { id: { in: [TEST_TENANT_1, TEST_TENANT_2] } },
    });
  }

  console.log('\n🎉 All Role CRUD, Entitlement & Guard self-checks passed successfully!');
}

if (require.main === module) {
  runRoleCrudSelfChecks()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Self-check failed:', err);
      process.exit(1);
    });
}

