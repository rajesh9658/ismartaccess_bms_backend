import assert from 'assert';
import { accessScopeResolver } from '../modules/rbac/access-scope-resolver';
import { prisma } from '../config/prisma';
import { redis, redisKey } from '../config/redis';
import { BMSUser } from '../common/utils/api-client';

async function runAccessScopeResolverTests() {
  console.log('🧪 Starting AccessScopeResolver & Reverse Eviction Tests...');

  const TEST_TENANT = `tenant_asr_${Date.now()}`;

  // Create controlled test tenant, site, and device
  const tenant = await prisma.tenant.create({
    data: {
      id: TEST_TENANT,
      name: 'Scope Test Tenant',
      email: `tenant_${Date.now()}@test.com`,
    },
  });

  const site = await prisma.site.create({
    data: {
      name: 'Scope Test Site',
      tenantId: tenant.id,
      isActive: true,
    },
  });

  const device = await prisma.device.create({
    data: {
      name: 'Scope Test Device',
      siteId: site.id,
      category: 'ENERGY_METER',
      isActive: true,
    },
  });

  try {
    // 1. SuperAdmin test
    const superAdminUser = await prisma.user.create({
      data: {
        name: 'SuperAdmin Test User',
        email: `sa_${Date.now()}@test.com`,
        role: 'SUPER_ADMIN',
        status: 'ACTIVE',
      },
    });

    const saScope = await accessScopeResolver.resolve(superAdminUser.id);
    assert.strictEqual(saScope.all, true, 'SuperAdmin scope.all must be true');
    assert.strictEqual(saScope.operationalSiteIds, null, 'SuperAdmin operationalSiteIds must be null');

    // 2. Unrestricted user in tenant
    const unrestrictedUser = await prisma.user.create({
      data: {
        name: 'Unrestricted User',
        email: `unrestricted_${Date.now()}@test.com`,
        role: 'VIEWER',
        status: 'ACTIVE',
        tenantId: tenant.id,
        locationRestricted: false,
      },
    });

    const unScope = await accessScopeResolver.resolve(unrestrictedUser.id);
    assert.strictEqual(unScope.all, false);
    assert.strictEqual(unScope.operationalSiteIds, null, 'Unrestricted operationalSiteIds must be null');
    assert(unScope.navSiteIds.includes(site.id), 'Unrestricted navSiteIds includes tenant active sites');

    // 3. Restricted user with 0 mappings -> empty access lockout
    const restrictedEmptyUser = await prisma.user.create({
      data: {
        name: 'Restricted Empty User',
        email: `restricted_empty_${Date.now()}@test.com`,
        role: 'VIEWER',
        status: 'ACTIVE',
        tenantId: tenant.id,
        locationRestricted: true,
      },
    });

    const emptyScope = await accessScopeResolver.resolve(restrictedEmptyUser.id);
    assert.strictEqual(emptyScope.all, false);
    assert.deepStrictEqual(emptyScope.operationalSiteIds, [], 'Restricted user with 0 mappings has operationalSiteIds = []');
    assert.deepStrictEqual(emptyScope.navSiteIds, [], 'Restricted user with 0 mappings has navSiteIds = []');
    assert.deepStrictEqual(emptyScope.deviceIds, [], 'Restricted user with 0 mappings has deviceIds = []');

    // 4. Device-only restricted user
    const deviceUser = await prisma.user.create({
      data: {
        name: 'Device-Only Maintainer',
        email: `maintainer_${Date.now()}@test.com`,
        role: 'VIEWER',
        status: 'ACTIVE',
        tenantId: tenant.id,
        locationRestricted: true,
        locationMappings: {
          create: {
            deviceId: device.id,
          },
        },
      },
    });

    const devScope = await accessScopeResolver.resolve(deviceUser.id);
    assert.strictEqual(devScope.all, false);
    assert.deepStrictEqual(devScope.operationalSiteIds, [], 'Device-only user operationalSiteIds is []');
    assert(devScope.navSiteIds.includes(site.id), 'Device-only user navSiteIds includes parent siteId');
    assert(devScope.deviceIds?.includes(device.id), 'Device-only user deviceIds contains granted device');

    // 5. assertAccess verification
    const simulatedDeviceUser: BMSUser = {
      id: deviceUser.id,
      email: deviceUser.email,
      name: deviceUser.name,
      tenantId: tenant.id,
      locationRestricted: true,
    } as any;

    // Allowed on the device
    await accessScopeResolver.assertAccess(simulatedDeviceUser, { type: 'device', id: device.id });
    console.log('✅ Passed: assertAccess permits granted device');

    // Denied operational access on the parent site (403 SITE_ACCESS_DENIED)
    let siteDenied = false;
    try {
      await accessScopeResolver.assertAccess(simulatedDeviceUser, { type: 'site', id: site.id });
    } catch (err: any) {
      siteDenied = err.code === 'SITE_ACCESS_DENIED' || err.statusCode === 403;
    }
    assert(siteDenied, 'Device-only user must be denied operational access to parent site');
    console.log('✅ Passed: Device-only user denied operational access to parent site');

    // 6. Redis caching & Reverse Eviction
    const cacheKey = redisKey('user', 'sites', deviceUser.id);
    const cachedBefore = await redis.get(cacheKey);
    assert(cachedBefore !== null, 'Scope is cached in Redis at bms:user:sites:<userId>');

    // Trigger reverse eviction on the device
    await accessScopeResolver.evictAffectedUsers('device', device.id);

    const cachedAfter = await redis.get(cacheKey);
    assert.strictEqual(cachedAfter, null, 'Reverse eviction clears Redis cache for affected users');
    console.log('✅ Passed: Reverse eviction successfully invalidates affected user Redis cache');

    // 7. Cross-tenant grant resolves to nothing
    const otherTenant = await prisma.tenant.create({
      data: {
        id: `other_tenant_${Date.now()}`,
        name: 'Other Tenant',
        email: `other_${Date.now()}@test.com`,
      },
    });
    const otherSite = await prisma.site.create({
      data: {
        name: 'Other Site',
        tenantId: otherTenant.id,
        isActive: true,
      },
    });
    const crossTenantUser = await prisma.user.create({
      data: {
        name: 'Cross Tenant User',
        email: `cross_${Date.now()}@test.com`,
        role: 'VIEWER',
        status: 'ACTIVE',
        tenantId: tenant.id, // belongs to tenant A
        locationRestricted: true,
        locationMappings: {
          create: {
            siteId: otherSite.id, // mapping points to other tenant's site
          },
        },
      },
    });

    const crossScope = await accessScopeResolver.resolve(crossTenantUser.id);
    assert.deepStrictEqual(crossScope.operationalSiteIds, [], 'Cross-tenant site grant resolves to empty operationalSiteIds');
    assert.deepStrictEqual(crossScope.navSiteIds, [], 'Cross-tenant site grant resolves to empty navSiteIds');
    console.log('✅ Passed: Cross-tenant grant resolves to nothing');

    // 8. Inactive nodes excluded
    const inactiveSite = await prisma.site.create({
      data: {
        name: 'Inactive Site',
        tenantId: tenant.id,
        isActive: false, // inactive
      },
    });
    const inactiveDevice = await prisma.device.create({
      data: {
        name: 'Inactive Device',
        siteId: site.id,
        category: 'ENERGY_METER',
        isActive: false, // inactive
      },
    });
    const inactiveTestUser = await prisma.user.create({
      data: {
        name: 'Inactive Test User',
        email: `inactive_${Date.now()}@test.com`,
        role: 'VIEWER',
        status: 'ACTIVE',
        tenantId: tenant.id,
        locationRestricted: true,
        locationMappings: {
          create: [
            { siteId: inactiveSite.id },
            { deviceId: inactiveDevice.id },
          ],
        },
      },
    });

    const inactiveScope = await accessScopeResolver.resolve(inactiveTestUser.id);
    assert(!inactiveScope.navSiteIds.includes(inactiveSite.id), 'Inactive site excluded from navSiteIds');
    assert(!inactiveScope.deviceIds?.includes(inactiveDevice.id), 'Inactive device excluded from deviceIds');
    console.log('✅ Passed: Inactive nodes strictly excluded from scope');

    // 9. Asset grant reaches only descendants' devices
    const parentAsset = await prisma.asset.create({
      data: {
        name: 'Parent Asset',
        assetType: 'BUILDING',
        siteId: site.id,
      },
    });
    const childAsset = await prisma.asset.create({
      data: {
        name: 'Child Asset',
        assetType: 'FLOOR',
        siteId: site.id,
        parentId: parentAsset.id,
      },
    });
    const siblingAsset = await prisma.asset.create({
      data: {
        name: 'Sibling Asset',
        assetType: 'ROOM',
        siteId: site.id,
      },
    });

    const childDev = await prisma.device.create({
      data: {
        name: 'Child Asset Device',
        siteId: site.id,
        assetId: childAsset.id,
        category: 'HVAC_CHILLER',
        isActive: true,
      },
    });
    const siblingDev = await prisma.device.create({
      data: {
        name: 'Sibling Asset Device',
        siteId: site.id,
        assetId: siblingAsset.id,
        category: 'OTHER',
        isActive: true,
      },
    });

    const assetUser = await prisma.user.create({
      data: {
        name: 'Asset User',
        email: `asset_user_${Date.now()}@test.com`,
        role: 'VIEWER',
        status: 'ACTIVE',
        tenantId: tenant.id,
        locationRestricted: true,
        locationMappings: {
          create: {
            assetId: parentAsset.id, // Granted parent asset
          },
        },
      },
    });

    const assetScope = await accessScopeResolver.resolve(assetUser.id);
    assert(assetScope.deviceIds?.includes(childDev.id), 'Parent asset grant includes descendant child asset device');
    assert(!assetScope.deviceIds?.includes(siblingDev.id), 'Parent asset grant excludes sibling asset device');
    console.log('✅ Passed: Asset grant reaches only descendants devices');

    // 10. Area grant reaches only that area's devices
    const areaA = await prisma.area.create({
      data: {
        name: 'Area A',
        siteId: site.id,
        scope: 'BUILDING',
      },
    });
    const areaB = await prisma.area.create({
      data: {
        name: 'Area B',
        siteId: site.id,
        scope: 'BUILDING',
      },
    });
    const areaDevA = await prisma.device.create({
      data: {
        name: 'Area A Device',
        siteId: site.id,
        areaId: areaA.id,
        category: 'ENERGY_METER',
        isActive: true,
      },
    });
    const areaDevB = await prisma.device.create({
      data: {
        name: 'Area B Device',
        siteId: site.id,
        areaId: areaB.id,
        category: 'ENERGY_METER',
        isActive: true,
      },
    });

    const areaUser = await prisma.user.create({
      data: {
        name: 'Area User',
        email: `area_user_${Date.now()}@test.com`,
        role: 'VIEWER',
        status: 'ACTIVE',
        tenantId: tenant.id,
        locationRestricted: true,
        locationMappings: {
          create: {
            areaId: areaA.id, // Granted Area A
          },
        },
      },
    });

    const areaScope = await accessScopeResolver.resolve(areaUser.id);
    assert(areaScope.deviceIds?.includes(areaDevA.id), 'Area grant includes Area A device');
    assert(!areaScope.deviceIds?.includes(areaDevB.id), 'Area grant excludes Area B device');
    console.log('✅ Passed: Area grant reaches only that areas devices');

    // Clean up extra fixtures
    await prisma.userLocationMapping.deleteMany({
      where: { userId: { in: [crossTenantUser.id, inactiveTestUser.id, assetUser.id, areaUser.id] } },
    });
    await prisma.device.deleteMany({
      where: { id: { in: [inactiveDevice.id, childDev.id, siblingDev.id, areaDevA.id, areaDevB.id] } },
    });
    await prisma.asset.deleteMany({
      where: { id: { in: [childAsset.id, parentAsset.id, siblingAsset.id] } },
    });
    await prisma.area.deleteMany({
      where: { id: { in: [areaA.id, areaB.id] } },
    });
    await prisma.site.deleteMany({
      where: { id: { in: [otherSite.id, inactiveSite.id] } },
    });
    await prisma.tenant.delete({
      where: { id: otherTenant.id },
    });

    console.log('🎉 ALL AccessScopeResolver & Reverse Eviction tests passed successfully!');
  } finally {
    // Teardown
    await prisma.userLocationMapping.deleteMany({
      where: { user: { tenantId: TEST_TENANT } },
    });
    await prisma.device.deleteMany({
      where: { siteId: site.id },
    });
    await prisma.site.deleteMany({
      where: { tenantId: TEST_TENANT },
    });
    await prisma.user.deleteMany({
      where: {
        OR: [
          { tenantId: TEST_TENANT },
          { email: { startsWith: 'sa_' } },
        ],
      },
    });
    await prisma.tenant.delete({
      where: { id: TEST_TENANT },
    });
  }
}

if (require.main === module) {
  runAccessScopeResolverTests()
    .then(() => process.exit(0))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
