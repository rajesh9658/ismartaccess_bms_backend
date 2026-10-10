import assert from 'assert';
import { prisma } from '../config/prisma';
import { userService } from '../modules/user/user.service';
import { UserRole, UserStatus } from '../generated/prisma/client';

async function runAuthMeProfileTests() {
  console.log('🧪 Starting /api/v1/auth/me & /users/me Profile Verification...');

  const timestamp = Date.now();
  const testCompanyId = `cmp_me_${timestamp}`;
  const testTenantId = `tnt_me_${timestamp}`;

  // 1. Create Company
  const company = await prisma.company.create({
    data: {
      id: testCompanyId,
      name: 'Me Test Company',
      code: `ME${timestamp.toString().slice(-4)}`,
      status: 'ACTIVE',
    },
  });

  // 2. Create Tenant
  const tenant = await prisma.tenant.create({
    data: {
      id: testTenantId,
      name: 'Me Test Tenant',
      email: `tnt_${timestamp}@test.com`,
      companyId: company.id,
      status: 'ACTIVE',
    },
  });

  // 3. Create Site
  const site = await prisma.site.create({
    data: {
      name: 'Me Test Site',
      tenantId: tenant.id,
      isActive: true,
    },
  });

  try {
    // ----------------------------------------------------
    // Scenario A: Super Admin Profile
    // ----------------------------------------------------
    const sa = await prisma.user.create({
      data: {
        name: 'Super Admin User',
        email: `sa_me_${timestamp}@test.com`,
        role: UserRole.SUPER_ADMIN,
        status: UserStatus.ACTIVE,
      },
    });

    const saProfile = await userService.getProfile({
      id: sa.id,
      name: sa.name,
      email: sa.email,
      roles: [UserRole.SUPER_ADMIN],
      permissions: [],
      isRootUser: true,
      organizationId: 0,
      organizationName: 'BMS',
      organizationType: 'SAAS',
      preferredZoneId: null,
      preferredZoneType: null,
      timezone: 'Asia/Kolkata',
    });

    assert.strictEqual(saProfile.id, sa.id, 'SuperAdmin profile ID matches');
    assert.strictEqual(saProfile.role, UserRole.SUPER_ADMIN, 'SuperAdmin role is enum string');
    assert.strictEqual(saProfile.isRootUser, true, 'isRootUser must be true for SUPER_ADMIN');
    assert.strictEqual(saProfile.scope.all, true, 'SuperAdmin scope.all must be true');
    assert.ok(Array.isArray(saProfile.permissions), 'Permissions must be array');
    assert.ok(saProfile.roleMetadata?.name === 'SUPER_ADMIN', 'Role metadata resolved');
    console.log('✅ Scenario A passed: Super Admin profile resolved completely');

    // ----------------------------------------------------
    // Scenario B: Company User with Location Mappings
    // ----------------------------------------------------
    const companyUser = await prisma.user.create({
      data: {
        name: 'Company Restricted User',
        email: `comp_user_${timestamp}@test.com`,
        phone: '+919999999999',
        employeeId: 'EMP-ME-01',
        role: UserRole.ADMIN,
        companyId: company.id,
        status: UserStatus.ACTIVE,
        locationRestricted: true,
        access: 'BOTH',
        features: { alarm: true, reports: true },
      },
    });

    await prisma.userLocationMapping.create({
      data: {
        userId: companyUser.id,
        siteId: site.id,
      },
    });

    const compProfile = await userService.getProfile({
      id: companyUser.id,
      name: companyUser.name,
      email: companyUser.email,
      roles: [UserRole.ADMIN],
      permissions: [],
      isRootUser: false,
      companyId: company.id,
      organizationId: 0,
      organizationName: 'BMS',
      organizationType: 'SAAS',
      preferredZoneId: null,
      preferredZoneType: null,
      timezone: 'Asia/Kolkata',
    });

    assert.strictEqual(compProfile.id, companyUser.id, 'Company user ID matches');
    assert.strictEqual(compProfile.companyId, company.id, 'Company ID matches');
    assert.strictEqual(compProfile.company?.name, company.name, 'Company relation populated');
    assert.strictEqual(compProfile.phone, '+919999999999', 'Phone populated');
    assert.strictEqual(compProfile.employeeId, 'EMP-ME-01', 'Employee ID populated');
    assert.strictEqual(compProfile.locationRestricted, true, 'locationRestricted is true');
    assert.strictEqual(compProfile.accessibleSites.length, 1, 'Accessible sites populated');
    assert.strictEqual(compProfile.accessibleSites[0].id, site.id, 'Accessible site ID matches');
    assert.strictEqual(compProfile.accessibleSites[0].name, 'Me Test Site', 'Accessible site name matches');
    assert.strictEqual(compProfile.accessibleSites[0].type, 'SITE', 'Accessible site has type: SITE');
    assert.strictEqual(compProfile.accessibleSites[0].companyName, company.name, 'Accessible site company matches');
    assert.strictEqual(compProfile.userZoneLocationVO.companyList.length, 1, 'userZoneLocationVO companyList populated');
    assert.strictEqual(compProfile.userZoneLocationVO.companyList[0].type, 'COMPANY', 'Company node has type: COMPANY');
    assert.strictEqual(compProfile.userZoneLocationVO.companyList[0].consumers.length, 1, 'userZoneLocationVO consumers populated');
    assert.strictEqual(compProfile.userZoneLocationVO.companyList[0].consumers[0].type, 'TENANT', 'Consumer node has type: TENANT');
    assert.strictEqual(compProfile.userZoneLocationVO.companyList[0].consumers[0].locations.length, 1, 'Direct permitted site attached directly under tenant');
    assert.strictEqual(compProfile.userZoneLocationVO.companyList[0].consumers[0].locations[0].type, 'SITE', 'Site node has type: SITE');
    assert.strictEqual(compProfile.userZoneLocationVO.companyList[0].consumers[0].zoneVOS, undefined, 'No fake zone middle layer created');
    assert.deepStrictEqual(compProfile.scope.operationalSiteIds, [site.id], 'Operational sites resolved to mapped site');
    assert.strictEqual(compProfile.isRootUser, false, 'isRootUser is false');
    console.log('✅ Scenario B passed: Company user with location mappings resolved completely');

    // ----------------------------------------------------
    // Scenario C: Tenant User with Roles & Features
    // ----------------------------------------------------
    const tenantUser = await prisma.user.create({
      data: {
        name: 'Tenant Operator',
        email: `tenant_user_${timestamp}@test.com`,
        role: UserRole.OPERATOR,
        tenantId: tenant.id,
        status: UserStatus.ACTIVE,
      },
    });

    const tenantProfile = await userService.getProfile({
      id: tenantUser.id,
      name: tenantUser.name,
      email: tenantUser.email,
      roles: [UserRole.OPERATOR],
      permissions: [],
      isRootUser: false,
      tenantId: tenant.id,
      organizationId: 0,
      organizationName: 'BMS',
      organizationType: 'SAAS',
      preferredZoneId: null,
      preferredZoneType: null,
      timezone: 'Asia/Kolkata',
    });

    assert.strictEqual(tenantProfile.id, tenantUser.id, 'Tenant user ID matches');
    assert.strictEqual(tenantProfile.tenantId, tenant.id, 'Tenant ID matches');
    assert.strictEqual(tenantProfile.tenant?.name, tenant.name, 'Tenant relation populated');
    assert.strictEqual(tenantProfile.role, UserRole.OPERATOR, 'Role matches');
    assert.strictEqual(tenantProfile.roleMetadata?.name, 'OPERATOR', 'Role metadata resolved');
    console.log('✅ Scenario C passed: Tenant user resolved completely');

    console.log('🎉 ALL /auth/me & /users/me PROFILE TESTS PASSED SUCCESSFULLY!');
  } finally {
    // Cleanup test data
    await prisma.userLocationMapping.deleteMany({
      where: {
        siteId: site.id,
      },
    }).catch(() => {});

    await prisma.user.deleteMany({
      where: {
        email: {
          contains: timestamp.toString(),
        },
      },
    }).catch(() => {});

    await prisma.site.deleteMany({
      where: { id: site.id },
    }).catch(() => {});

    await prisma.tenant.deleteMany({
      where: { id: tenant.id },
    }).catch(() => {});

    await prisma.company.deleteMany({
      where: { id: company.id },
    }).catch(() => {});
  }
}

runAuthMeProfileTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Profile test failed:', err);
    process.exit(1);
  });
