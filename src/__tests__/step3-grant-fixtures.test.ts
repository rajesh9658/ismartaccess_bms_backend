import assert from 'assert';
import { userLocationMappingService } from '../modules/location/user-location-mapping.service';
import { userLocationMappingRepository } from '../modules/location/user-location-mapping.repository';
import { accessScopeResolver } from '../modules/rbac/access-scope-resolver';
import { prisma } from '../config/prisma';
import { redis, redisKey } from '../config/redis';
import { BMSUser } from '../common/utils/api-client';
import logger from '../common/utils/logger';

async function runStep3GrantFixturesTests() {
  console.log('🧪 Starting Step 3 Grant Validation & Fixtures Tests...');

  const TENANT_A = `tenant_s3_a_${Date.now()}`;
  const TENANT_B = `tenant_s3_b_${Date.now()}`;

  // 1. Setup Test Tenants, Sites, Devices
  const tenantA = await prisma.tenant.create({
    data: {
      id: TENANT_A,
      name: 'Tenant A',
      email: `tenant_a_${Date.now()}@test.com`,
    },
  });

  const tenantB = await prisma.tenant.create({
    data: {
      id: TENANT_B,
      name: 'Tenant B',
      email: `tenant_b_${Date.now()}@test.com`,
    },
  });

  const siteA = await prisma.site.create({
    data: {
      name: 'Site A1',
      tenantId: tenantA.id,
      isActive: true,
    },
  });

  const deviceA1 = await prisma.device.create({
    data: {
      name: 'Device A1',
      siteId: siteA.id,
      category: 'ENERGY_METER',
      isActive: true,
    },
  });

  const deviceA2 = await prisma.device.create({
    data: {
      name: 'Device A2',
      siteId: siteA.id,
      category: 'ENERGY_METER',
      isActive: true,
    },
  });

  const siteB = await prisma.site.create({
    data: {
      name: 'Site B1',
      tenantId: tenantB.id,
      isActive: true,
    },
  });

  // Second site inside tenantA — used for site-scoped escalation test
  const siteA2 = await prisma.site.create({
    data: {
      name: 'Site A2',
      tenantId: tenantA.id,
      isActive: true,
    },
  });

  const deviceA3 = await prisma.device.create({
    data: {
      name: 'Device A3',
      siteId: siteA2.id,
      category: 'ENERGY_METER',
      isActive: true,
    },
  });

  const deviceB1 = await prisma.device.create({
    data: {
      name: 'Device B1',
      siteId: siteB.id,
      category: 'ENERGY_METER',
      isActive: true,
    },
  });

  // Track Winston audit lines
  const auditLogs: any[] = [];
  const origInfo = logger.info.bind(logger);
  logger.info = (msg: any, meta?: any) => {
    if (msg === 'RBAC_LOCATION_MUTATION') {
      auditLogs.push(meta);
    }
    return origInfo(msg, meta);
  };

  try {
    // 2. Fixture Creation: Tenant Admin and Maintainer
    console.log('Testing 2 Fixtures (Tenant Admin and Device-Restricted Maintainer)...');
    const fixtures = await userLocationMappingRepository.createStep3Fixtures(
      tenantA.id,
      deviceA1.id,
      `admin_${Date.now()}@tenantA.com`,
      `maintainer_${Date.now()}@tenantA.com`
    );

    const admin = fixtures.tenantAdmin;
    const maintainer = fixtures.maintainer;

    assert.strictEqual(admin.role, 'ADMIN', 'Tenant admin must have ADMIN role');
    assert.strictEqual(admin.locationRestricted, false, 'Tenant admin must not be location restricted');

    assert.strictEqual(maintainer.role, 'VIEWER', 'Custom role user must have VIEWER base enum');
    assert.strictEqual(maintainer.locationRestricted, true, 'Maintainer must be locationRestricted');

    // Verify maintainer role permissions
    const maintainerRole = await prisma.role.findUnique({
      where: { id: maintainer.roleId! },
      include: { rolePermissions: { include: { permission: true } } },
    });
    const permCodes = maintainerRole?.rolePermissions.map((rp) => rp.permission.code).sort();
    assert.deepStrictEqual(
      permCodes,
      ['device:control', 'device:read', 'site:read', 'ticket:read', 'ticket:write'],
      'Maintainer must hold exactly site:read, device:read, device:control, ticket:read, ticket:write'
    );

    // Verify maintainer single device mapping & scope resolution
    const maintainerScope = await accessScopeResolver.resolve(maintainer.id);
    assert.strictEqual(maintainerScope.all, false, 'Maintainer scope.all must be false');
    assert.deepStrictEqual(maintainerScope.operationalSiteIds, [], 'Maintainer operationalSiteIds must be empty');
    assert.deepStrictEqual(maintainerScope.navSiteIds, [siteA.id], 'Maintainer navSiteIds must include parent site');
    assert.deepStrictEqual(maintainerScope.deviceIds, [deviceA1.id], 'Maintainer deviceIds must include only mapped device');

    const maintainerUserObj: BMSUser = {
      id: maintainer.id,
      name: maintainer.name,
      email: maintainer.email,
      role: maintainer.role,
      roles: [maintainer.role],
      tenantId: tenantA.id,
      locationRestricted: true,
      permissions: permCodes || [],
    } as any;

    // Maintainer can assert access to deviceA1, but is denied operational access to deviceA2 or siteA
    await accessScopeResolver.assertAccess(maintainerUserObj, { type: 'device', id: deviceA1.id });
    await assert.rejects(
      async () => accessScopeResolver.assertAccess(maintainerUserObj, { type: 'device', id: deviceA2.id }),
      (err: any) => err.code === 'DEVICE_ACCESS_DENIED'
    );
    await assert.rejects(
      async () => accessScopeResolver.assertAccess(maintainerUserObj, { type: 'site', id: siteA.id }),
      (err: any) => err.code === 'SITE_ACCESS_DENIED'
    );

    // 3. Test: Target nodes belong to target user's tenant (CROSS_TENANT_LOCATION_FORBIDDEN)
    console.log('Testing Cross-Tenant Node Grant Rejection...');
    const adminUserObj: BMSUser = {
      id: admin.id,
      name: admin.name,
      email: admin.email,
      role: 'ADMIN',
      roles: ['ADMIN'],
      tenantId: tenantA.id,
      locationRestricted: false,
      permissions: ['*'],
    } as any;

    // Target user in Tenant A cannot be granted a site from Tenant B
    const targetUserA = await prisma.user.create({
      data: {
        name: 'Target User A',
        email: `target_a_${Date.now()}@test.com`,
        tenantId: tenantA.id,
        role: 'VIEWER',
        status: 'ACTIVE',
      },
    });

    await assert.rejects(
      async () =>
        userLocationMappingService.saveUserLocationMappings(
          targetUserA.id,
          [{ siteId: siteB.id }],
          adminUserObj
        ),
      (err: any) => err.code === 'CROSS_TENANT_LOCATION_FORBIDDEN'
    );

    // 4. Test: Executor can grant only nodes they can access (LOCATION_ESCALATION_FORBIDDEN)
    console.log('Testing Executor Escalation Prevention...');
    // Maintainer has access only to deviceA1. If maintainer tries to grant deviceA2 to targetUserA -> forbidden
    await assert.rejects(
      async () =>
        userLocationMappingService.saveUserLocationMappings(
          targetUserA.id,
          [{ deviceId: deviceA2.id }],
          maintainerUserObj
        ),
      (err: any) => err.code === 'LOCATION_ESCALATION_FORBIDDEN'
    );

    // Maintainer trying to grant siteA -> forbidden
    await assert.rejects(
      async () =>
        userLocationMappingService.saveUserLocationMappings(
          targetUserA.id,
          [{ siteId: siteA.id }],
          maintainerUserObj
        ),
      (err: any) => err.code === 'LOCATION_ESCALATION_FORBIDDEN'
    );

    // Site-scoped admin (mapped to siteA only) cannot grant siteB (different site) -> LOCATION_ESCALATION_FORBIDDEN
    const siteScopedAdmin = await prisma.user.create({
      data: {
        name: 'Site-Scoped Admin',
        email: `site_admin_${Date.now()}@tenantA.com`,
        tenantId: tenantA.id,
        role: 'ADMIN',
        status: 'ACTIVE',
        locationRestricted: true,
      },
    });
    await prisma.userLocationMapping.create({
      data: { userId: siteScopedAdmin.id, siteId: siteA.id },
    });
    const siteScopedAdminObj: BMSUser = {
      id: siteScopedAdmin.id,
      name: siteScopedAdmin.name,
      email: siteScopedAdmin.email,
      role: 'ADMIN',
      roles: ['ADMIN'],
      tenantId: tenantA.id,
      locationRestricted: true,
      permissions: ['site:manage', 'user:write'],
    } as any;
    // siteB is in tenantB (cross-tenant) -> CROSS_TENANT_LOCATION_FORBIDDEN
    await assert.rejects(
      async () =>
        userLocationMappingService.saveUserLocationMappings(
          targetUserA.id,
          [{ siteId: siteB.id }],
          siteScopedAdminObj
        ),
      (err: any) => err.code === 'CROSS_TENANT_LOCATION_FORBIDDEN',
      'Site-scoped admin granting cross-tenant site must fail with CROSS_TENANT_LOCATION_FORBIDDEN'
    );
    // siteA is in tenantA but site-scoped admin only has operationalSiteIds: [siteA.id]
    // granting deviceA3 (on siteA2, not in their scope) -> LOCATION_ESCALATION_FORBIDDEN
    await assert.rejects(
      async () =>
        userLocationMappingService.saveUserLocationMappings(
          targetUserA.id,
          [{ deviceId: deviceA3.id }],
          siteScopedAdminObj
        ),
      (err: any) => err.code === 'LOCATION_ESCALATION_FORBIDDEN',
      'Site-scoped admin granting device outside their scope must fail with LOCATION_ESCALATION_FORBIDDEN'
    );

    // 5. Test: Mappings saved by diff in one transaction with structured audit log line
    console.log('Testing Diff Saving, Transaction & Audit Logging...');
    auditLogs.length = 0;

    // Admin grants deviceA1 and deviceA2
    const diff1 = await userLocationMappingService.saveUserLocationMappings(
      targetUserA.id,
      [{ deviceId: deviceA1.id }, { deviceId: deviceA2.id }],
      adminUserObj
    );

    assert.strictEqual(diff1.added.length, 2, 'Diff1 must have added 2 mappings');
    assert.strictEqual(diff1.removed.length, 0, 'Diff1 must have 0 removed');

    // Verify DB user.locationRestricted was set to true
    const targetDbUser1 = await prisma.user.findUnique({ where: { id: targetUserA.id } });
    assert.strictEqual(targetDbUser1?.locationRestricted, true, 'Saving mappings must set locationRestricted=true');

    // Verify structured audit log line
    assert.strictEqual(auditLogs.length, 1, 'Must log 1 structured audit entry');
    assert.strictEqual(auditLogs[0].action, 'LOCATION_MAPPINGS_UPDATED');
    assert.strictEqual(auditLogs[0].actorId, admin.id);
    assert.strictEqual(auditLogs[0].targetId, targetUserA.id);
    assert.strictEqual(auditLogs[0].locationRestricted, true);

    // Diff 2: Keep deviceA1, remove deviceA2
    const diff2 = await userLocationMappingService.saveUserLocationMappings(
      targetUserA.id,
      [{ deviceId: deviceA1.id }],
      adminUserObj
    );

    assert.strictEqual(diff2.added.length, 0, 'Diff2 added must be 0');
    assert.strictEqual(diff2.removed.length, 1, 'Diff2 removed must be 1');

    // 6. Test: Removing the last mapping keeps locationRestricted=true until an explicit clear
    console.log('Testing Last Mapping Removal Keeps locationRestricted=true (Lockout)...');
    const diffEmpty = await userLocationMappingService.saveUserLocationMappings(
      targetUserA.id,
      [],
      adminUserObj
    );

    assert.strictEqual(diffEmpty.removed.length, 1, 'DiffEmpty must remove remaining mapping');
    const targetDbUserLocked = await prisma.user.findUnique({ where: { id: targetUserA.id } });
    assert.strictEqual(
      targetDbUserLocked?.locationRestricted,
      true,
      'Removing last mapping MUST keep locationRestricted=true'
    );

    // Resolving scope for locked user yields empty operational and device scopes (no tenant-wide fallback)
    const lockedScope = await accessScopeResolver.resolve(targetUserA.id);
    assert.deepStrictEqual(lockedScope.operationalSiteIds, [], 'Locked user must have operationalSiteIds: []');
    assert.deepStrictEqual(lockedScope.deviceIds, [], 'Locked user must have deviceIds: []');

    // 7. Test: Explicit administrative clear sets locationRestricted=false and logs audit line
    console.log('Testing Explicit Clear of Location Restrictions...');
    auditLogs.length = 0;
    await userLocationMappingService.clearLocationRestrictions(targetUserA.id, adminUserObj);

    const targetDbUserCleared = await prisma.user.findUnique({ where: { id: targetUserA.id } });
    assert.strictEqual(
      targetDbUserCleared?.locationRestricted,
      false,
      'Explicit clear must set locationRestricted=false'
    );

    assert.strictEqual(auditLogs.length, 1, 'Explicit clear must log audit line');
    assert.strictEqual(auditLogs[0].action, 'LOCATION_RESTRICTIONS_CLEARED');
    assert.strictEqual(auditLogs[0].locationRestricted, false);

    // Now user has unrestricted access across tenantA (operationalSiteIds: null)
    const clearedScope = await accessScopeResolver.resolve(targetUserA.id);
    assert.strictEqual(
      clearedScope.operationalSiteIds,
      null,
      'Cleared user must now resolve operationalSiteIds: null (unrestricted in tenant)'
    );

    // 8. Test: Reverse eviction hooks from mutations
    console.log('Testing Reverse Eviction Hooks on Device/Site Cache...');
    // Seed scope cache for maintainer (who has a mapping on deviceA1)
    const maintainerCacheKey = redisKey('user', 'sites', maintainer.id);
    await redis.set(maintainerCacheKey, JSON.stringify(maintainerScope), 'EX', 60);
    assert.notStrictEqual(await redis.get(maintainerCacheKey), null, 'Maintainer cache must exist before eviction');

    // Evict via device mutation
    await accessScopeResolver.evictAffectedUsers('device', deviceA1.id);
    const cachedAfterDeviceEvict = await redis.get(maintainerCacheKey);
    assert.strictEqual(cachedAfterDeviceEvict, null, 'Reverse eviction must clear cache for mapped users on device');

    console.log('✅ All Step 3 Grant Validation & Fixture Tests Passed!');
  } finally {
    logger.info = origInfo;

    // Cleanup test data
    await prisma.userLocationMapping.deleteMany({
      where: {
        OR: [
          { user: { tenantId: { in: [TENANT_A, TENANT_B] } } },
          { siteId: { in: [siteA.id, siteA2.id, siteB.id] } },
          { deviceId: { in: [deviceA1.id, deviceA2.id, deviceA3.id, deviceB1.id] } },
        ],
      },
    });
    await prisma.device.deleteMany({ where: { siteId: { in: [siteA.id, siteA2.id, siteB.id] } } });
    await prisma.site.deleteMany({ where: { id: { in: [siteA.id, siteA2.id, siteB.id] } } });
    await prisma.rolePermission.deleteMany({
      where: { role: { tenantId: { in: [TENANT_A, TENANT_B] } } },
    });
    await prisma.user.deleteMany({ where: { tenantId: { in: [TENANT_A, TENANT_B] } } });
    await prisma.role.deleteMany({ where: { tenantId: { in: [TENANT_A, TENANT_B] } } });
    await prisma.tenant.deleteMany({ where: { id: { in: [TENANT_A, TENANT_B] } } });
  }
}

runStep3GrantFixturesTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Step 3 Grant Fixtures Tests Failed:', err);
    process.exit(1);
  });
