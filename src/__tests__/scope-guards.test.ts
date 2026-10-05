import assert from 'assert';
import { requireSiteAccess, requireDeviceAccess, requireAssetAccess } from '../common/middleware/requireScopeAccess';
import { accessScopeResolver } from '../modules/rbac/access-scope-resolver';
import { prisma } from '../config/prisma';
import { BMSUser } from '../common/utils/api-client';

async function runScopeGuardTests() {
  console.log('🧪 Starting Scope Guard Middleware Integration Tests...\n');

  const TIMESTAMP = Date.now();
  const TENANT_A_ID = `tenant_sg_a_${TIMESTAMP}`;
  const TENANT_B_ID = `tenant_sg_b_${TIMESTAMP}`;

  // 1. Create Tenant A and Tenant B
  const tenantA = await prisma.tenant.create({
    data: { id: TENANT_A_ID, name: 'Tenant SG A', email: `sg_a_${TIMESTAMP}@test.com` },
  });
  const tenantB = await prisma.tenant.create({
    data: { id: TENANT_B_ID, name: 'Tenant SG B', email: `sg_b_${TIMESTAMP}@test.com` },
  });

  // 2. Create Sites
  const siteA1 = await prisma.site.create({
    data: { name: 'Site A1', tenantId: tenantA.id, isActive: true },
  });
  const siteA2 = await prisma.site.create({
    data: { name: 'Site A2', tenantId: tenantA.id, isActive: true },
  });
  const siteB1 = await prisma.site.create({
    data: { name: 'Site B1', tenantId: tenantB.id, isActive: true },
  });

  // 3. Create Devices
  const deviceA1 = await prisma.device.create({
    data: { name: 'Device A1', siteId: siteA1.id, category: 'ENERGY_METER', isActive: true },
  });
  const deviceA2 = await prisma.device.create({
    data: { name: 'Device A2', siteId: siteA1.id, category: 'ENERGY_METER', isActive: true },
  });
  const deviceB1 = await prisma.device.create({
    data: { name: 'Device B1', siteId: siteB1.id, category: 'ENERGY_METER', isActive: true },
  });

  // 4. Create Asset for Tenant B (linked via siteB1)
  const assetB1 = await prisma.asset.create({
    data: { name: 'Asset B1', siteId: siteB1.id, assetType: 'EQUIPMENT' },
  });

  // 5. Create Test Users in Tenant A
  // User 1: Scoped to siteA1 only
  const siteScopedUserRecord = await prisma.user.create({
    data: {
      name: 'SiteScoped User',
      email: `site_scoped_${TIMESTAMP}@test.com`,
      tenant: { connect: { id: tenantA.id } },
      locationRestricted: true,
      role: 'VIEWER',
      status: 'ACTIVE',
    },
  });
  await prisma.userLocationMapping.create({
    data: { userId: siteScopedUserRecord.id, siteId: siteA1.id },
  });

  // User 2: Device-only user (restricted to deviceA1 on siteA1)
  const deviceOnlyUserRecord = await prisma.user.create({
    data: {
      name: 'DeviceOnly User',
      email: `device_only_${TIMESTAMP}@test.com`,
      tenant: { connect: { id: tenantA.id } },
      locationRestricted: true,
      role: 'VIEWER',
      status: 'ACTIVE',
    },
  });
  await prisma.userLocationMapping.create({
    data: { userId: deviceOnlyUserRecord.id, deviceId: deviceA1.id },
  });

  // Evict cache to ensure clean state
  await accessScopeResolver.invalidateUser(siteScopedUserRecord.id);
  await accessScopeResolver.invalidateUser(deviceOnlyUserRecord.id);

  const siteScopedUser: BMSUser = {
    id: siteScopedUserRecord.id,
    name: 'Site Scoped User',
    email: siteScopedUserRecord.email,
    tenantId: tenantA.id,
    roles: ['VIEWER'],
    permissions: [],
    isRootUser: false,
    locationRestricted: true,
    organizationId: 1,
    organizationName: 'Org A',
    organizationType: 'TENANT',
    timezone: 'UTC',
    preferredZoneId: null,
    preferredZoneType: null,
  };

  const deviceOnlyUser: BMSUser = {
    id: deviceOnlyUserRecord.id,
    name: 'Device Only User',
    email: deviceOnlyUserRecord.email,
    tenantId: tenantA.id,
    roles: ['VIEWER'],
    permissions: [],
    isRootUser: false,
    locationRestricted: true,
    organizationId: 1,
    organizationName: 'Org A',
    organizationType: 'TENANT',
    timezone: 'UTC',
    preferredZoneId: null,
    preferredZoneType: null,
  };

  const siteGuard = requireSiteAccess();
  const deviceGuard = requireDeviceAccess();
  const assetGuard = requireAssetAccess();

  // Helper to execute middleware
  async function execMiddleware(middleware: any, req: any): Promise<{ err?: any; nextCalled: boolean }> {
    let nextCalled = false;
    let errResult: any = undefined;
    await middleware(req, {} as any, (err?: any) => {
      nextCalled = true;
      errResult = err;
    });
    return { err: errResult, nextCalled };
  }

  // --- Test 1: Other-site denied ---
  console.log('--- Test 1: Other-site denied for site-scoped user ---');
  {
    // Allowed site
    const allowedRes = await execMiddleware(siteGuard, {
      user: siteScopedUser,
      params: { siteId: String(siteA1.id) },
    });
    assert.strictEqual(allowedRes.nextCalled, true);
    assert.strictEqual(allowedRes.err, undefined, 'Access to assigned siteA1 should be allowed');

    // Denied other site (same tenant)
    const deniedRes = await execMiddleware(siteGuard, {
      user: siteScopedUser,
      params: { siteId: String(siteA2.id) },
    });
    assert.strictEqual(deniedRes.nextCalled, true);
    assert.ok(deniedRes.err, 'Access to siteA2 should be denied');
    assert.strictEqual(deniedRes.err.statusCode, 403);
    assert.strictEqual(deniedRes.err.code, 'FORBIDDEN_SITE_ACCESS');
    console.log('✅ Passed: other-site denied with FORBIDDEN_SITE_ACCESS');
  }

  // --- Test 2: Device-only user denied parent site but allowed their device ---
  console.log('--- Test 2: Device-only user denied parent site but allowed their device ---');
  {
    // Denied parent site via requireSiteAccess
    const siteRes = await execMiddleware(siteGuard, {
      user: deviceOnlyUser,
      params: { siteId: String(siteA1.id) },
    });
    assert.strictEqual(siteRes.nextCalled, true);
    assert.ok(siteRes.err, 'Device-only user must be denied parent site operational access');
    assert.strictEqual(siteRes.err.statusCode, 403);
    assert.strictEqual(siteRes.err.code, 'FORBIDDEN_SITE_ACCESS');

    // Allowed their assigned device via requireDeviceAccess
    const devRes = await execMiddleware(deviceGuard, {
      user: deviceOnlyUser,
      params: { siteId: String(siteA1.id), deviceId: String(deviceA1.id) },
    });
    assert.strictEqual(devRes.nextCalled, true);
    assert.strictEqual(devRes.err, undefined, 'Device-only user must be allowed their assigned device');

    // Denied other device on the same site
    const otherDevRes = await execMiddleware(deviceGuard, {
      user: deviceOnlyUser,
      params: { siteId: String(siteA1.id), deviceId: String(deviceA2.id) },
    });
    assert.strictEqual(otherDevRes.nextCalled, true);
    assert.ok(otherDevRes.err, 'Device-only user must be denied other devices on the same site');
    assert.strictEqual(otherDevRes.err.statusCode, 403);
    assert.strictEqual(otherDevRes.err.code, 'FORBIDDEN_DEVICE_ACCESS');
    console.log('✅ Passed: device-only user denied parent site, allowed assigned device, denied sibling device');
  }

  // --- Test 3: Mismatched :siteId/:deviceId denied ---
  console.log('--- Test 3: Mismatched :siteId/:deviceId denied with SITE_DEVICE_MISMATCH ---');
  {
    // deviceA1 belongs to siteA1, but request specifies :siteId = siteA2.id
    const mismatchRes = await execMiddleware(deviceGuard, {
      user: siteScopedUser,
      params: { siteId: String(siteA2.id), deviceId: String(deviceA1.id) },
    });
    assert.strictEqual(mismatchRes.nextCalled, true);
    assert.ok(mismatchRes.err, 'Mismatched siteId and deviceId must be rejected');
    assert.strictEqual(mismatchRes.err.statusCode, 403);
    assert.strictEqual(mismatchRes.err.code, 'SITE_DEVICE_MISMATCH');
    console.log('✅ Passed: mismatched :siteId/:deviceId denied with SITE_DEVICE_MISMATCH');
  }

  // --- Test 4: Cross-tenant denied ---
  console.log('--- Test 4: Cross-tenant access denied ---');
  {
    // Tenant A user accessing Tenant B site
    const crossSiteRes = await execMiddleware(siteGuard, {
      user: siteScopedUser,
      params: { siteId: String(siteB1.id) },
    });
    assert.strictEqual(crossSiteRes.nextCalled, true);
    assert.ok(crossSiteRes.err, 'Cross-tenant site access must be rejected');
    assert.strictEqual(crossSiteRes.err.statusCode, 403);
    assert.strictEqual(crossSiteRes.err.code, 'FORBIDDEN_SITE_ACCESS');

    // Tenant A user accessing Tenant B device
    const crossDevRes = await execMiddleware(deviceGuard, {
      user: siteScopedUser,
      params: { siteId: String(siteB1.id), deviceId: String(deviceB1.id) },
    });
    assert.strictEqual(crossDevRes.nextCalled, true);
    assert.ok(crossDevRes.err, 'Cross-tenant device access must be rejected');
    assert.strictEqual(crossDevRes.err.statusCode, 403);
    assert.strictEqual(crossDevRes.err.code, 'FORBIDDEN_DEVICE_ACCESS');

    // Tenant A user accessing Tenant B asset
    const crossAssetRes = await execMiddleware(assetGuard, {
      user: siteScopedUser,
      params: { assetId: String(assetB1.id) },
    });
    assert.strictEqual(crossAssetRes.nextCalled, true);
    assert.ok(crossAssetRes.err, 'Cross-tenant asset access must be rejected');
    assert.strictEqual(crossAssetRes.err.statusCode, 403);
    assert.strictEqual(crossAssetRes.err.code, 'FORBIDDEN_ASSET_ACCESS');

    console.log('✅ Passed: cross-tenant access denied across site, device, and asset');
  }

  // Clean up created test data
  try {
    await prisma.userLocationMapping.deleteMany({
      where: { userId: { in: [siteScopedUserRecord.id, deviceOnlyUserRecord.id] } },
    });
    await prisma.device.deleteMany({
      where: { id: { in: [deviceA1.id, deviceA2.id, deviceB1.id] } },
    });
    await prisma.asset.deleteMany({
      where: { id: assetB1.id },
    });
    await prisma.site.deleteMany({
      where: { id: { in: [siteA1.id, siteA2.id, siteB1.id] } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [siteScopedUserRecord.id, deviceOnlyUserRecord.id] } },
    });
    await prisma.tenant.deleteMany({
      where: { id: { in: [tenantA.id, tenantB.id] } },
    });
  } catch (cleanErr) {
    console.warn('Cleanup warning:', cleanErr);
  }

  console.log('\n🎉 All scope guard integration tests passed successfully!');
  process.exit(0);
}

runScopeGuardTests().catch((err) => {
  console.error('❌ Scope guard test execution failed:', err);
  process.exit(1);
});
