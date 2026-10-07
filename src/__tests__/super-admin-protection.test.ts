import assert from 'assert';
import { prisma } from '../config/prisma';
import { roleAssignmentGuard } from '../modules/rbac/role-assignment.guard';
import { userService } from '../modules/user/user.service';
import { userRepository } from '../modules/user/user.repository';
import { invitationRepository } from '../modules/invitation/invitation.repository';
import { InvitationService } from '../modules/invitation/invitation.service';
import { roleService } from '../modules/rbac/role.service';
import { roleRepository } from '../modules/rbac/role.repository';
import { userLocationMappingService } from '../modules/location/user-location-mapping.service';
import { UserRole, UserStatus, ScopeType } from '../generated/prisma/client';
import { BMSUser } from '../common/utils/api-client';

const invitationService = new InvitationService();

async function runSuperAdminProtectionTests() {
  console.log('\n======================================================');
  console.log('🧪 Starting SUPER_ADMIN Protection & Invisibility Verification');
  console.log('======================================================\n');

  const testSuffix = Date.now().toString();

  // Setup test tenant
  const tenant = await prisma.tenant.create({
    data: {
      name: `Test Protection Tenant ${testSuffix}`,
      email: `tenant-${testSuffix}@test.com`,
      status: 'ACTIVE',
    },
  });

  // Fetch predefined SUPER_ADMIN role
  const superAdminRole = await prisma.role.findFirst({
    where: { name: 'SUPER_ADMIN', tenantId: null, isDeleted: false },
  });
  assert(superAdminRole, 'Predefined SUPER_ADMIN role must exist in database');

  // Create real test SUPER_ADMIN user directly in DB
  const superAdminUser = await prisma.user.create({
    data: {
      name: `Super Admin ${testSuffix}`,
      email: `super-${testSuffix}@test.com`,
      role: UserRole.SUPER_ADMIN,
      roleId: superAdminRole.id,
      status: UserStatus.ACTIVE,
      passwordHash: 'dummyhash',
    },
  });

  // Create normal tenant admin user
  const tenantAdminUser = await prisma.user.create({
    data: {
      name: `Tenant Admin ${testSuffix}`,
      email: `admin-${testSuffix}@test.com`,
      role: UserRole.ADMIN,
      tenantId: tenant.id,
      status: UserStatus.ACTIVE,
      passwordHash: 'dummyhash',
    },
  });

  // Callers
  const callerTenantAdmin: BMSUser = {
    id: tenantAdminUser.id,
    email: tenantAdminUser.email,
    name: tenantAdminUser.name,
    roles: [UserRole.ADMIN],
    permissions: ['user:write', 'user:read', 'role:manage'],
    isRootUser: false,
    tenantId: tenant.id,
  } as unknown as BMSUser;

  const callerSuperAdmin: BMSUser = {
    id: superAdminUser.id,
    email: superAdminUser.email,
    name: superAdminUser.name,
    roles: [UserRole.SUPER_ADMIN],
    permissions: ['*'],
    isRootUser: true,
  } as unknown as BMSUser;

  try {
    // ------------------------------------------------------------------------
    // SECTION 1: No API may assign SUPER_ADMIN (error code: SUPER_ADMIN_NOT_ASSIGNABLE)
    // ------------------------------------------------------------------------
    console.log('--- Section 1: RoleAssignmentGuard rejects SUPER_ADMIN assignment ---');

    // 1.1 Tenant Admin assigning SUPER_ADMIN enum
    await assert.rejects(
      async () => {
        await roleAssignmentGuard.validateAndResolveRoleAssignment(
          callerTenantAdmin,
          UserRole.SUPER_ADMIN,
          undefined,
          tenant.id
        );
      },
      (err: any) => {
        assert.strictEqual(err.statusCode, 403);
        assert.strictEqual(err.code, 'SUPER_ADMIN_NOT_ASSIGNABLE');
        return true;
      },
      'Tenant Admin cannot assign SUPER_ADMIN enum'
    );

    // 1.2 SUPER_ADMIN assigning SUPER_ADMIN enum
    await assert.rejects(
      async () => {
        await roleAssignmentGuard.validateAndResolveRoleAssignment(
          callerSuperAdmin,
          UserRole.SUPER_ADMIN,
          undefined,
          tenant.id
        );
      },
      (err: any) => {
        assert.strictEqual(err.statusCode, 403);
        assert.strictEqual(err.code, 'SUPER_ADMIN_NOT_ASSIGNABLE');
        return true;
      },
      'SUPER_ADMIN cannot assign SUPER_ADMIN enum'
    );

    // 1.3 Tenant Admin assigning SUPER_ADMIN roleId
    await assert.rejects(
      async () => {
        await roleAssignmentGuard.validateAndResolveRoleAssignment(
          callerTenantAdmin,
          undefined,
          superAdminRole.id,
          tenant.id
        );
      },
      (err: any) => {
        assert.strictEqual(err.statusCode, 403);
        assert.strictEqual(err.code, 'SUPER_ADMIN_NOT_ASSIGNABLE');
        return true;
      },
      'Tenant Admin cannot assign SUPER_ADMIN roleId'
    );

    // 1.4 SUPER_ADMIN assigning SUPER_ADMIN roleId
    await assert.rejects(
      async () => {
        await roleAssignmentGuard.validateAndResolveRoleAssignment(
          callerSuperAdmin,
          undefined,
          superAdminRole.id,
          tenant.id
        );
      },
      (err: any) => {
        assert.strictEqual(err.statusCode, 403);
        assert.strictEqual(err.code, 'SUPER_ADMIN_NOT_ASSIGNABLE');
        return true;
      },
      'SUPER_ADMIN cannot assign SUPER_ADMIN roleId'
    );

    // 1.5 userService.createUser with SUPER_ADMIN
    await assert.rejects(
      async () => {
        await userService.createUser(
          undefined,
          {
            name: 'Malicious Super',
            email: `malicious-${testSuffix}@test.com`,
            role: UserRole.SUPER_ADMIN,
            tenantId: tenant.id,
          } as any,
          callerTenantAdmin
        );
      },
      (err: any) => {
        assert.strictEqual(err.code, 'SUPER_ADMIN_NOT_ASSIGNABLE');
        return true;
      },
      'createUser with SUPER_ADMIN must throw SUPER_ADMIN_NOT_ASSIGNABLE'
    );

    // 1.6 userService.updateUser with SUPER_ADMIN
    await assert.rejects(
      async () => {
        await userService.updateUser(
          tenantAdminUser.id,
          { role: UserRole.SUPER_ADMIN },
          callerSuperAdmin
        );
      },
      (err: any) => {
        assert.strictEqual(err.code, 'SUPER_ADMIN_NOT_ASSIGNABLE');
        return true;
      },
      'updateUser to SUPER_ADMIN must throw SUPER_ADMIN_NOT_ASSIGNABLE'
    );

    // 1.7 invitationService.createInvitation with SUPER_ADMIN
    await assert.rejects(
      async () => {
        await invitationService.createInvitation(callerTenantAdmin, {
          email: `invite-super-${testSuffix}@test.com`,
          name: 'Invited Super',
          role: UserRole.SUPER_ADMIN,
          expirationDays: 7,
        } as any);
      },
      (err: any) => {
        assert.strictEqual(err.code, 'SUPER_ADMIN_NOT_ASSIGNABLE');
        return true;
      },
      'createInvitation with SUPER_ADMIN must throw SUPER_ADMIN_NOT_ASSIGNABLE'
    );

    // 1.8 bulkImportUsers with SUPER_ADMIN row
    const bulkResult = await userService.bulkImportUsers(
      undefined,
      [
        {
          name: 'Bulk Super',
          email: `bulk-super-${testSuffix}@test.com`,
          role: UserRole.SUPER_ADMIN,
          tenantId: tenant.id,
        },
      ] as any,
      callerSuperAdmin
    );
    assert.strictEqual(bulkResult.created, 0, 'No users should be created');
    assert.strictEqual(bulkResult.failed, 1, 'Bulk import row should fail');
    assert(
      bulkResult.errors[0].error.includes('SUPER_ADMIN') ||
        bulkResult.errors[0].error.includes('Access denied'),
      'Bulk import error must mention assignment barrier'
    );

    console.log('✅ Section 1 passed: SUPER_ADMIN cannot be assigned by anyone via any API');

    // ------------------------------------------------------------------------
    // SECTION 2: Nobody can PATCH/DELETE/alter existing SUPER_ADMIN (return 404)
    // ------------------------------------------------------------------------
    console.log('\n--- Section 2: Immutability / 404 on mutating existing SUPER_ADMIN ---');

    // 2.1 PATCH /users/:superId
    await assert.rejects(
      async () => {
        await userService.updateUser(
          superAdminUser.id,
          { name: 'Hacked SuperAdmin', status: UserStatus.INACTIVE },
          callerTenantAdmin
        );
      },
      (err: any) => {
        assert.strictEqual(err.statusCode, 404);
        return true;
      },
      'PATCH existing SUPER_ADMIN must return 404'
    );

    // 2.2 DELETE /users/:superId
    await assert.rejects(
      async () => {
        await userService.deleteUser(superAdminUser.id, callerTenantAdmin);
      },
      (err: any) => {
        assert.strictEqual(err.statusCode, 404);
        return true;
      },
      'DELETE existing SUPER_ADMIN must return 404'
    );

    // 2.3 changePassword on SUPER_ADMIN via admin API
    await assert.rejects(
      async () => {
        await userService.adminChangePassword(
          superAdminUser.id,
          'NewPassword123!',
          callerTenantAdmin
        );
      },
      (err: any) => {
        assert.strictEqual(err.statusCode, 404);
        return true;
      },
      'adminChangePassword on SUPER_ADMIN must return 404'
    );

    // 2.4 unlockUser on SUPER_ADMIN
    await assert.rejects(
      async () => {
        await userService.unlockUser(superAdminUser.id, callerTenantAdmin);
      },
      (err: any) => {
        assert.strictEqual(err.statusCode, 404);
        return true;
      },
      'unlockUser on SUPER_ADMIN must return 404'
    );

    // 2.5 saveUserLocationMappings on SUPER_ADMIN
    await assert.rejects(
      async () => {
        await userLocationMappingService.saveUserLocationMappings(
          superAdminUser.id,
          [{ tenantId: tenant.id }],
          callerSuperAdmin
        );
      },
      (err: any) => {
        assert.strictEqual(err.statusCode, 404);
        return true;
      },
      'saveUserLocationMappings on SUPER_ADMIN must return 404'
    );

    console.log('✅ Section 2 passed: All mutations against existing SUPER_ADMIN return 404');

    // ------------------------------------------------------------------------
    // SECTION 3: Hide SUPER_ADMIN from user queries at REPOSITORY level
    // ------------------------------------------------------------------------
    console.log('\n--- Section 3: Repository-level invisibility of SUPER_ADMIN ---');

    // 3.1 userRepository.findById
    const hiddenById = await userRepository.findById(superAdminUser.id);
    assert.strictEqual(hiddenById, null, 'userRepository.findById must hide SUPER_ADMIN by default');

    // 3.2 userService.getUserById (GET /users/:id -> 404)
    await assert.rejects(
      async () => {
        await userService.getUserById(superAdminUser.id, callerSuperAdmin);
      },
      (err: any) => {
        assert.strictEqual(err.statusCode, 404);
        return true;
      },
      'getUserById on SUPER_ADMIN must return 404'
    );

    // 3.3 userRepository.findAll without filters
    const allUsersResult = await userRepository.findAll(0, 100);
    const hasSuperInAll = allUsersResult.data.some((u) => u.id === superAdminUser.id);
    assert.strictEqual(hasSuperInAll, false, 'userRepository.findAll must exclude SUPER_ADMIN');

    // 3.4 userRepository.findAll with role: SUPER_ADMIN filter
    const explicitSuperQuery = await userRepository.findAll(0, 100, {
      role: UserRole.SUPER_ADMIN,
    });
    assert.strictEqual(explicitSuperQuery.data.length, 0, 'Explicit SUPER_ADMIN query returns 0');
    assert.strictEqual(explicitSuperQuery.total, 0, 'Explicit SUPER_ADMIN query total is 0');

    // 3.5 userService.getUsers (list endpoint)
    const listResult = await userService.getUsers(undefined, 1, 50, undefined, callerSuperAdmin);
    assert(
      !listResult.data.some((u) => u.id === superAdminUser.id),
      'GET /users must never return SUPER_ADMIN'
    );

    // 3.6 userRepository.findByScope and countByScope
    const scopeUsers = await userRepository.findByScope(ScopeType.TENANT, tenant.id);
    assert(!scopeUsers.some((u) => u.role === UserRole.SUPER_ADMIN), 'findByScope hides SUPER_ADMIN');
    const scopeCount = await userRepository.countByScope(ScopeType.TENANT, tenant.id);
    assert.strictEqual(scopeUsers.length, scopeCount, 'countByScope matches excluded scope');

    // 3.7 userRepository.findByRole
    const byRole = await userRepository.findByRole(UserRole.SUPER_ADMIN);
    assert.strictEqual(byRole.length, 0, 'findByRole(SUPER_ADMIN) returns empty array');

    // 3.8 invitationRepository.findPendingUsers
    const pendingUsers = await invitationRepository.findPendingUsers({});
    assert(
      !pendingUsers.some((u) => u.role === UserRole.SUPER_ADMIN),
      'findPendingUsers excludes SUPER_ADMIN'
    );

    // 3.9 GET /users/me profile lookup still works
    const profile = await userService.getProfile(callerSuperAdmin);
    assert.strictEqual(profile.id, superAdminUser.id, 'GET /users/me works for SUPER_ADMIN');
    assert.strictEqual(profile.role, UserRole.SUPER_ADMIN, 'Profile retains SUPER_ADMIN role');

    console.log('✅ Section 3 passed: Repository-level queries hide SUPER_ADMIN; GET /users/me works');

    // ------------------------------------------------------------------------
    // SECTION 4: Role list, clone blocked, and GET /permissions never returns '*'
    // ------------------------------------------------------------------------
    console.log('\n--- Section 4: Role catalog protections and permissions filter ---');

    // 4.1 Hide predefined SUPER_ADMIN role from GET /roles
    const rolesList = await roleService.getRoles(callerSuperAdmin);
    assert(
      !rolesList.some((r) => r.name === 'SUPER_ADMIN'),
      'roleService.getRoles must never contain SUPER_ADMIN role'
    );

    const repoRoles = await roleRepository.findRoles({});
    assert(
      !repoRoles.some((r) => r.name === 'SUPER_ADMIN'),
      'roleRepository.findRoles must never contain SUPER_ADMIN role'
    );

    // 4.2 GET /roles/:superAdminRoleId returns 404
    await assert.rejects(
      async () => {
        await roleService.getRoleById(superAdminRole.id, callerSuperAdmin);
      },
      (err: any) => {
        assert.strictEqual(err.statusCode, 404);
        return true;
      },
      'getRoleById on SUPER_ADMIN role returns 404'
    );

    // 4.3 Block clone of SUPER_ADMIN role
    await assert.rejects(
      async () => {
        await roleService.cloneRole(
          superAdminRole.id,
          { name: `Cloned Super ${testSuffix}` },
          callerSuperAdmin
        );
      },
      (err: any) => {
        assert.strictEqual(err.statusCode, 403);
        assert.strictEqual(err.code, 'SUPER_ADMIN_NOT_CLONABLE');
        return true;
      },
      'cloneRole on SUPER_ADMIN role must be blocked'
    );

    // 4.4 Block update of SUPER_ADMIN role
    await assert.rejects(
      async () => {
        await roleService.updateRole(
          superAdminRole.id,
          { name: 'Renamed Super' },
          callerSuperAdmin
        );
      },
      (err: any) => {
        assert.strictEqual(err.statusCode, 400);
        assert.strictEqual(err.code, 'PREDEFINED_ROLE_IMMUTABLE');
        return true;
      },
      'updateRole on SUPER_ADMIN role must be blocked'
    );

    // 4.5 Block delete of SUPER_ADMIN role
    await assert.rejects(
      async () => {
        await roleService.deleteRole(superAdminRole.id, callerSuperAdmin);
      },
      (err: any) => {
        assert.strictEqual(err.statusCode, 400);
        assert.strictEqual(err.code, 'PREDEFINED_ROLE_IMMUTABLE');
        return true;
      },
      'deleteRole on SUPER_ADMIN role must be blocked'
    );

    // 4.6 GET /permissions never returns '*'
    const permissions = await roleService.getPermissions(callerSuperAdmin);
    const hasWildcard = permissions.some((p: any) => (p.code || p) === '*');
    assert.strictEqual(hasWildcard, false, 'GET /permissions must never return wildcard *');

    console.log('✅ Section 4 passed: SUPER_ADMIN role hidden & immutable, permissions never return *');

    console.log('\n🎉 ALL SUPER_ADMIN PROTECTION TESTS PASSED SUCCESSFULLY!\n');
  } finally {
    // Cleanup
    await prisma.user.deleteMany({
      where: { id: { in: [superAdminUser.id, tenantAdminUser.id] } },
    });
    await prisma.tenant.deleteMany({
      where: { id: tenant.id },
    });
  }
}

runSuperAdminProtectionTests()
  .then(() => {
    setTimeout(() => process.exit(0), 100).unref();
  })
  .catch((err) => {
    console.error('❌ SUPER_ADMIN protection test failure:', err);
    process.exit(1);
  });
