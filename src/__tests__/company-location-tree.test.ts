import assert from 'assert';
import { LocationService } from '../modules/location/location.service';
import { SiteService } from '../modules/site/site.service';
import { prisma } from '../config/prisma';
import { BMSUser } from '../common/utils/api-client';
import { AssetType, UserRole } from '../generated/prisma/client';

const locationService = new LocationService();

async function runCompanyLocationTreeTests() {
  console.log('🧪 Starting Company -> Tenant -> Zone -> Area -> Site -> Asset Location Tree Tests...\n');

  const timestamp = Date.now();
  const testCompanyCodeA = `CO_A_${timestamp}`;
  const testCompanyCodeB = `CO_B_${timestamp}`;

  // Track created entities for thorough cleanup
  const createdAssetIds: string[] = [];
  const createdLegacyBuildingIds: number[] = [];
  const createdSiteIds: number[] = [];
  const createdAreaIds: string[] = [];
  const createdZoneIds: string[] = [];
  const createdTenantIds: string[] = [];
  const createdCompanyIds: string[] = [];
  const createdUserIds: string[] = [];

  try {
    // =========================================================================
    // SETUP TEST FIXTURES
    // =========================================================================
    console.log('--- Setting Up Controlled Test Fixtures ---');

    // 1. Create Companies A and B
    const companyA = await prisma.company.create({
      data: {
        name: `Test Enterprise Alpha ${timestamp}`,
        code: testCompanyCodeA,
        status: 'ACTIVE',
      },
    });
    createdCompanyIds.push(companyA.id);

    const companyB = await prisma.company.create({
      data: {
        name: `Test Enterprise Beta ${timestamp}`,
        code: testCompanyCodeB,
        status: 'ACTIVE',
      },
    });
    createdCompanyIds.push(companyB.id);

    // 2. Create Tenants under Companies
    const tenantA = await prisma.tenant.create({
      data: {
        companyId: companyA.id,
        name: `Tenant Alpha 1 ${timestamp}`,
        email: `alpha1_${timestamp}@example.com`,
        status: 'ACTIVE',
      },
    });
    createdTenantIds.push(tenantA.id);

    const tenantB = await prisma.tenant.create({
      data: {
        companyId: companyB.id,
        name: `Tenant Beta 1 ${timestamp}`,
        email: `beta1_${timestamp}@example.com`,
        status: 'ACTIVE',
      },
    });
    createdTenantIds.push(tenantB.id);

    // 3. Create Zone under Tenant A
    const zoneA = await prisma.zone.create({
      data: {
        tenantId: tenantA.id,
        name: `North Zone ${timestamp}`,
        status: 'ACTIVE',
      },
    });
    createdZoneIds.push(zoneA.id);

    // 4. Create TenantArea under Zone A
    const tenantAreaA = await prisma.tenantArea.create({
      data: {
        tenantId: tenantA.id,
        zoneId: zoneA.id,
        name: `Sector 63 Regional Area ${timestamp}`,
        status: 'ACTIVE',
      },
    });
    createdAreaIds.push(tenantAreaA.id);

    // 5. Create Sites
    const siteA = await prisma.site.create({
      data: {
        tenantId: tenantA.id,
        zoneId: zoneA.id,
        areaId: tenantAreaA.id,
        name: `Facility Alpha ${timestamp}`,
        city: 'Noida',
        address: 'Sector 63 Industrial Park',
        isActive: true,
      },
    });
    createdSiteIds.push(siteA.id);

    const siteB = await prisma.site.create({
      data: {
        tenantId: tenantB.id,
        name: `Facility Beta ${timestamp}`,
        city: 'Gurugram',
        isActive: true,
      },
    });
    createdSiteIds.push(siteB.id);

    // 6. Create Legacy Deprecated Building (To prove it is NEVER queried or merged)
    const legacyBuilding = await prisma.building.create({
      data: {
        siteId: siteA.id,
        name: `LEGACY_DEPRECATED_BUILDING_${timestamp}`,
        totalFloors: 10,
        rooms: 100,
        isActive: true,
      },
    });
    createdLegacyBuildingIds.push(legacyBuilding.id);

    // 7. Create Unified Asset Hierarchy under Site A:
    // Building -> Floor -> Room -> Equipment & Panel
    const buildingAsset = await prisma.asset.create({
      data: {
        siteId: siteA.id,
        name: 'Main Tech Tower',
        assetType: AssetType.BUILDING,
        depth: 0,
        status: 'ACTIVE',
      },
    });
    createdAssetIds.push(buildingAsset.id);

    const floorAsset = await prisma.asset.create({
      data: {
        siteId: siteA.id,
        name: 'Floor 2',
        assetType: AssetType.FLOOR,
        parentId: buildingAsset.id,
        depth: 1,
        status: 'ACTIVE',
      },
    });
    createdAssetIds.push(floorAsset.id);

    const roomAsset = await prisma.asset.create({
      data: {
        siteId: siteA.id,
        name: 'Server Room 201',
        assetType: AssetType.ROOM,
        parentId: floorAsset.id,
        depth: 2,
        status: 'ACTIVE',
      },
    });
    createdAssetIds.push(roomAsset.id);

    const equipmentAsset = await prisma.asset.create({
      data: {
        siteId: siteA.id,
        name: 'Precision AC Unit 1',
        assetType: AssetType.EQUIPMENT,
        parentId: roomAsset.id,
        depth: 3,
        status: 'ACTIVE',
      },
    });
    createdAssetIds.push(equipmentAsset.id);

    const panelAsset = await prisma.asset.create({
      data: {
        siteId: siteA.id,
        name: 'Distribution Panel A',
        assetType: AssetType.PANEL,
        parentId: roomAsset.id,
        depth: 3,
        status: 'ACTIVE',
      },
    });
    createdAssetIds.push(panelAsset.id);

    const dgAsset = await prisma.asset.create({
      data: {
        siteId: siteA.id,
        name: 'Backup Generator 500kVA',
        assetType: AssetType.DG,
        parentId: buildingAsset.id,
        depth: 1,
        status: 'ACTIVE',
      },
    });
    createdAssetIds.push(dgAsset.id);

    // 8. Create Orphan Asset (parent exists in DB but is soft-deleted, simulating real-world orphan)
    const orphanParentAsset = await prisma.asset.create({
      data: {
        siteId: siteA.id,
        name: 'Decommissioned Section (Parent)',
        assetType: AssetType.OTHER,
        status: 'INACTIVE',
      },
    });
    createdAssetIds.push(orphanParentAsset.id);

    const orphanAsset = await prisma.asset.create({
      data: {
        siteId: siteA.id,
        name: 'Outdoor Weather Station (Orphan)',
        assetType: AssetType.OTHER,
        parentId: orphanParentAsset.id,
        depth: 1,
        status: 'ACTIVE',
      },
    });
    createdAssetIds.push(orphanAsset.id);

    // Soft-delete parent asset so it is excluded from active query
    await prisma.asset.update({
      where: { id: orphanParentAsset.id },
      data: { deletedAt: new Date() },
    });

    // 9. Create Cyclic Assets (A references B, B references A)
    const cycleAssetA = await prisma.asset.create({
      data: {
        siteId: siteA.id,
        name: 'Cyclic Node A',
        assetType: AssetType.OTHER,
        depth: 0,
        status: 'ACTIVE',
      },
    });
    createdAssetIds.push(cycleAssetA.id);

    const cycleAssetB = await prisma.asset.create({
      data: {
        siteId: siteA.id,
        name: 'Cyclic Node B',
        assetType: AssetType.OTHER,
        parentId: cycleAssetA.id,
        depth: 1,
        status: 'ACTIVE',
      },
    });
    createdAssetIds.push(cycleAssetB.id);

    // Connect Cycle A back to Cycle B
    await prisma.asset.update({
      where: { id: cycleAssetA.id },
      data: { parentId: cycleAssetB.id },
    });

    console.log('✅ Test fixtures initialized successfully\n');

    // Create real database users for callers
    const tenantAdminUser = await prisma.user.create({
      data: {
        email: `admin_alpha_${timestamp}@example.com`,
        name: 'Admin Alpha',
        passwordHash: 'dummy',
        role: UserRole.ADMIN,
        tenantId: tenantA.id,
        locationRestricted: false,
        status: 'ACTIVE',
      },
    });
    createdUserIds.push(tenantAdminUser.id);

    const companyAdminUser = await prisma.user.create({
      data: {
        email: `co_admin_${timestamp}@example.com`,
        name: 'Company Admin Alpha',
        passwordHash: 'dummy',
        role: UserRole.ADMIN,
        tenantId: null,
        companyId: companyA.id,
        locationRestricted: false,
        status: 'ACTIVE',
      },
    });
    createdUserIds.push(companyAdminUser.id);

    // Define callers
    const tenantAdminCallerA: BMSUser = {
      id: tenantAdminUser.id,
      name: 'Admin Alpha',
      email: `admin_alpha_${timestamp}@example.com`,
      roles: ['ADMIN'],
      permissions: ['site:read'],
      tenantId: tenantA.id,
      companyId: companyA.id,
      isRootUser: false,
      organizationId: 10,
      organizationName: 'Alpha Org',
      organizationType: 'TENANT',
      preferredZoneId: null,
      preferredZoneType: null,
      timezone: 'Asia/Kolkata',
    };

    const companyAdminCallerA: BMSUser = {
      id: companyAdminUser.id,
      name: 'Company Admin Alpha',
      email: `co_admin_${timestamp}@example.com`,
      roles: ['ADMIN'],
      permissions: ['site:read'],
      companyId: companyA.id,
      tenantId: undefined, // Pure Company Admin without tenant
      isRootUser: false,
      organizationId: 10,
      organizationName: 'Alpha Corp',
      organizationType: 'COMPANY',
      preferredZoneId: null,
      preferredZoneType: null,
      timezone: 'Asia/Kolkata',
    };

    const superAdminCaller: BMSUser = {
      id: `sa_${timestamp}`,
      name: 'Super Admin',
      email: `sa_${timestamp}@bms.com`,
      roles: ['SUPER_ADMIN'],
      permissions: ['*'],
      isRootUser: true,
      organizationId: 1,
      organizationName: 'BMS Global',
      organizationType: 'SAAS',
      preferredZoneId: null,
      preferredZoneType: null,
      timezone: 'Asia/Kolkata',
    };

    // =========================================================================
    // TEST 1: BACKWARD COMPATIBLE TENANT-ROOTED TREE (DEFAULT)
    // =========================================================================
    console.log('--- Test 1: Backward-Compatible Tenant-Rooted Tree (Default) ---');
    const tenantTree = await locationService.getHierarchyTree(tenantAdminCallerA);
    assert(Array.isArray(tenantTree), 'Should return an array');
    assert.strictEqual(tenantTree.length, 1, 'Should return exactly 1 tenant node for tenantAdminA');
    assert.strictEqual(tenantTree[0].id, tenantA.id, 'Root node must be Tenant A');
    assert.strictEqual(tenantTree[0].type, 'TENANT', 'Root node type must be TENANT');
    console.log('✅ Passed: Default GET /locations/tree remains 100% backward compatible (Tenant root)');

    // =========================================================================
    // TEST 2: COMPANY-ROOTED TREE (includeCompany=true)
    // =========================================================================
    console.log('\n--- Test 2: Company-Rooted Tree (includeCompany=true) ---');
    const companyTree = await locationService.getHierarchyTree(tenantAdminCallerA, { includeCompany: true });
    assert(Array.isArray(companyTree), 'Should return an array');
    const rootCompany = companyTree.find((c) => c.id === companyA.id);
    assert(rootCompany, 'Root array must contain Company A');
    assert.strictEqual(rootCompany.type, 'COMPANY', 'Root node type must be COMPANY');
    assert(rootCompany.children && rootCompany.children.length > 0, 'Company must have tenant children');
    
    const childTenant = rootCompany.children.find((t) => t.id === tenantA.id);
    assert(childTenant, 'Company A must contain Tenant A');
    assert.strictEqual(childTenant.type, 'TENANT', 'Child node type must be TENANT');
    assert.strictEqual(childTenant.parentId, companyA.id, 'Tenant parentId must be Company A');
    console.log('✅ Passed: includeCompany=true returns COMPANY -> TENANT hierarchy');

    // =========================================================================
    // TEST 3: FULL MULTI-LEVEL SPATIAL HIERARCHY
    // =========================================================================
    console.log('\n--- Test 3: Multi-Level Spatial Hierarchy Verification ---');
    // Traverse from Tenant -> Zone -> TenantArea -> Site -> Building -> Floor -> Room -> Equipment
    const zoneNode = childTenant.children?.find((z) => z.id === zoneA.id);
    assert(zoneNode, 'Must contain Zone A');
    assert.strictEqual(zoneNode.type, 'ZONE');
    assert.strictEqual(zoneNode.parentId, tenantA.id);

    const areaNode = zoneNode.children?.find((a) => a.id === tenantAreaA.id);
    assert(areaNode, 'Must contain TenantArea A');
    assert.strictEqual(areaNode.type, 'AREA');
    assert.strictEqual(areaNode.parentId, zoneA.id);

    const siteNode = areaNode.children?.find((s) => s.id === String(siteA.id));
    assert(siteNode, 'Must contain Site A');
    assert.strictEqual(siteNode.type, 'SITE');
    assert.strictEqual(siteNode.siteId, siteA.id);
    assert.strictEqual(siteNode.parentId, tenantAreaA.id);

    // Verify sub-site Asset hierarchy:
    const bldgNode = siteNode.children?.find((a) => a.id === buildingAsset.id);
    assert(bldgNode, 'Site must contain Building asset');
    assert.strictEqual(bldgNode.type, 'BUILDING', 'Building asset mapped to type BUILDING');
    assert.strictEqual(bldgNode.parentId, String(siteA.id));

    const flrNode = bldgNode.children?.find((a) => a.id === floorAsset.id);
    assert(flrNode, 'Building must contain Floor asset');
    assert.strictEqual(flrNode.type, 'FLOOR', 'Floor asset mapped to type FLOOR');
    assert.strictEqual(flrNode.parentId, buildingAsset.id);

    const rmNode = flrNode.children?.find((a) => a.id === roomAsset.id);
    assert(rmNode, 'Floor must contain Room asset');
    assert.strictEqual(rmNode.type, 'ROOM', 'Room asset mapped to type ROOM');
    assert.strictEqual(rmNode.parentId, floorAsset.id);

    const eqNode = rmNode.children?.find((a) => a.id === equipmentAsset.id);
    assert(eqNode, 'Room must contain Equipment asset');
    assert.strictEqual(eqNode.type, 'EQUIPMENT', 'Equipment asset mapped to type EQUIPMENT');
    assert.strictEqual(eqNode.parentId, roomAsset.id);

    const pnlNode = rmNode.children?.find((a) => a.id === panelAsset.id);
    assert(pnlNode, 'Room must contain Panel asset');
    assert.strictEqual(pnlNode.type, 'PANEL', 'Panel asset mapped to type PANEL');

    const dgNode = bldgNode.children?.find((a) => a.id === dgAsset.id);
    assert(dgNode, 'Building must contain DG asset');
    assert.strictEqual(dgNode.type, 'DG', 'DG asset mapped to type DG');
    console.log('✅ Passed: Company -> Tenant -> Zone -> Area -> Site -> Building -> Floor -> Room -> Equipment verified');

    // =========================================================================
    // TEST 4: LEAF NODES HAVE EMPTY CHILDREN ARRAY
    // =========================================================================
    console.log('\n--- Test 4: Leaf Nodes Empty Children Array ---');
    assert(Array.isArray(eqNode.children), 'Equipment node must have children array');
    assert.strictEqual(eqNode.children.length, 0, 'Equipment node children must be empty array');
    assert(Array.isArray(pnlNode.children), 'Panel node must have children array');
    assert.strictEqual(pnlNode.children.length, 0, 'Panel node children must be empty array');
    console.log('✅ Passed: Leaf nodes return children: []');

    // =========================================================================
    // TEST 5: ORPHAN ASSET RECOVERY
    // =========================================================================
    console.log('\n--- Test 5: Orphan Asset Recovery Guard ---');
    const orphanNode = siteNode.children?.find((a) => a.id === orphanAsset.id);
    assert(orphanNode, 'Orphan asset must be safely attached to site root');
    assert.strictEqual(orphanNode.parentId, String(siteA.id), 'Orphan asset parentId must recover to siteId');
    console.log('✅ Passed: Orphan asset with missing parent recovered safely at site root');

    // =========================================================================
    // TEST 6: CIRCULAR REFERENCE PROTECTION
    // =========================================================================
    console.log('\n--- Test 6: Circular Reference Protection ---');
    const cycleNodeA = siteNode.children?.find((a) => a.id === cycleAssetA.id);
    const cycleNodeB = siteNode.children?.find((a) => a.id === cycleAssetB.id);
    assert(cycleNodeA || cycleNodeB, 'Cyclic assets must be preserved without crashing or infinite recursion');
    console.log('✅ Passed: Circular asset hierarchy detected and safely broken without recursion loop');

    // =========================================================================
    // TEST 7: DEPRECATED BUILDING MODEL EXCLUSION
    // =========================================================================
    console.log('\n--- Test 7: Deprecated Building Model Exclusion ---');
    // Ensure that LEGACY_DEPRECATED_BUILDING is NOT in the tree
    const legacyFound = JSON.stringify(companyTree).includes(`LEGACY_DEPRECATED_BUILDING_${timestamp}`);
    assert.strictEqual(legacyFound, false, 'Legacy Building model records must NEVER appear in the location tree');
    console.log('✅ Passed: Legacy Building table records are strictly excluded from location tree');

    // =========================================================================
    // TEST 8: MULTI-TENANT ISOLATION (Tenant A cannot see Tenant B)
    // =========================================================================
    console.log('\n--- Test 8: Multi-Tenant Isolation ---');
    // Tenant A admin querying with queryTenantId = tenantB
    const spoofAttemptTree = await locationService.getHierarchyTree(tenantAdminCallerA, {
      tenantId: tenantB.id,
      includeCompany: true,
    });
    const serializedSpoof = JSON.stringify(spoofAttemptTree);
    assert(!serializedSpoof.includes(tenantB.id), 'Tenant A must NOT see Tenant B ID');
    assert(!serializedSpoof.includes(companyB.id), 'Tenant A must NOT see Company B ID');
    console.log('✅ Passed: Tenant isolation strictly enforced against cross-tenant spoofing');

    // =========================================================================
    // TEST 9: COMPANY ADMIN ISOLATION
    // =========================================================================
    console.log('\n--- Test 9: Company Admin Isolation ---');
    const companyAdminTree = await locationService.getHierarchyTree(companyAdminCallerA);
    assert(companyAdminTree.length > 0, 'Company admin should receive company tree');
    assert.strictEqual(companyAdminTree[0].id, companyA.id, 'Company admin receives their company root');
    const serializedCoTree = JSON.stringify(companyAdminTree);
    assert(!serializedCoTree.includes(companyB.id), 'Company admin A must not see Company B');
    console.log('✅ Passed: Company Admin is strictly scoped to their company');

    // =========================================================================
    // TEST 10: SUPER ADMIN GLOBAL MULTI-COMPANY TREE
    // =========================================================================
    console.log('\n--- Test 10: Super Admin Global Multi-Company View ---');
    const superAdminTree = await locationService.getHierarchyTree(superAdminCaller, { includeCompany: true });
    const superSerialized = JSON.stringify(superAdminTree);
    assert(superSerialized.includes(companyA.id), 'Super Admin tree must include Company A');
    assert(superSerialized.includes(companyB.id), 'Super Admin tree must include Company B');
    console.log('✅ Passed: Super Admin receives global multi-company hierarchy');

    // Regression: SuperAdmin who has a home tenantId attached (e.g. from seed or local DB)
    const superAdminWithHomeTenant: BMSUser = {
      ...superAdminCaller,
      tenantId: tenantA.id,
    };
    const superHomeTree = await locationService.getHierarchyTree(superAdminWithHomeTenant, { includeCompany: true });
    const superHomeSerialized = JSON.stringify(superHomeTree);
    assert(superHomeSerialized.includes(companyA.id), 'Super Admin with home tenantId must include Company A');
    assert(superHomeSerialized.includes(companyB.id), 'Super Admin with home tenantId must include Company B');
    console.log('✅ Passed: Super Admin with home tenantId still receives global multi-company hierarchy');

    // =========================================================================
    // TEST 11: GRANULAR LOCATION SCOPING (zoneLocations)
    // =========================================================================
    console.log('\n--- Test 11: Granular Location Scoping (zoneLocations) ---');
    const restrictedOperatorUser = await prisma.user.create({
      data: {
        email: `op_${timestamp}@example.com`,
        name: 'Operator Site A',
        passwordHash: 'dummy',
        role: UserRole.OPERATOR,
        tenantId: tenantA.id,
        locationRestricted: true,
        status: 'ACTIVE',
      },
    });
    createdUserIds.push(restrictedOperatorUser.id);

    // Create real UserLocationMapping grant for Site A
    await prisma.userLocationMapping.create({
      data: {
        userId: restrictedOperatorUser.id,
        siteId: siteA.id,
      },
    });

    const restrictedOperatorCaller: BMSUser = {
      id: restrictedOperatorUser.id,
      name: 'Operator Site A',
      email: `op_${timestamp}@example.com`,
      roles: ['OPERATOR'],
      permissions: ['site:read'],
      tenantId: tenantA.id,
      companyId: companyA.id,
      isRootUser: false,
      organizationId: 10,
      organizationName: 'Alpha Org',
      organizationType: 'TENANT',
      preferredZoneId: null,
      preferredZoneType: null,
      timezone: 'Asia/Kolkata',
    };

    const restrictedTree = await locationService.getHierarchyTree(restrictedOperatorCaller);
    assert(restrictedTree.length > 0, 'Restricted operator receives permitted tree');
    const restrictedSerialized = JSON.stringify(restrictedTree);
    assert(restrictedSerialized.includes(siteA.name), 'Permitted site A must be included');
    assert(!restrictedSerialized.includes(siteB.name), 'Unpermitted site B must NOT be included');
    console.log('✅ Passed: Granular location scoping strictly limits visible branches');

    const siteService = new SiteService();
    await assert.rejects(
      siteService.update(siteA.id, { tenantId: tenantB.id }, tenantAdminCallerA),
      { code: 'SITE_TRANSFER_FORBIDDEN' },
    );
    await assert.rejects(
      siteService.update(siteA.id, { tenantId: tenantB.id }, superAdminCaller),
      { code: 'INVALID_HIERARCHY' },
    );
    await assert.rejects(
      siteService.update(siteA.id, { zoneId: null }, superAdminCaller),
      { code: 'INVALID_HIERARCHY' },
    );
    await assert.rejects(
      siteService.update(siteB.id, { name: 'Forbidden update' }, tenantAdminCallerA),
      { code: 'SITE_NOT_FOUND' },
    );
    const newName = `Updated facility Alpha ${timestamp}`;
    await siteService.update(siteA.id, { name: newName }, tenantAdminCallerA);
    assert.strictEqual(
      (await prisma.site.findUniqueOrThrow({ where: { id: siteA.id } })).name,
      newName,
      'Same-tenant metadata edits still work',
    );
    const source = { where: { id: siteB.id } };
    await siteService.update(siteB.id, {
      tenantId: tenantA.id,
      zoneId: zoneA.id,
      areaId: tenantAreaA.id,
    }, superAdminCaller);
    const transferred = await prisma.site.findUniqueOrThrow(source);
    assert.deepStrictEqual(
      [transferred.tenantId, transferred.zoneId, transferred.areaId],
      [tenantA.id, zoneA.id, tenantAreaA.id],
      'SuperAdmin can transfer a site with a consistent hierarchy',
    );
    console.log('✅ Passed: Site updates enforce source access and destination hierarchy');

    console.log('\n🎉 All company location tree and site hierarchy tests passed!\n');
  } finally {
    // =========================================================================
    // CLEANUP TEST FIXTURES IN REVERSE ORDER
    // =========================================================================
    console.log('--- Cleaning Up Test Fixtures ---');

    if (createdAssetIds.length > 0) {
      await prisma.asset.deleteMany({
        where: { id: { in: createdAssetIds } },
      });
    }

    if (createdLegacyBuildingIds.length > 0) {
      await prisma.building.deleteMany({
        where: { id: { in: createdLegacyBuildingIds } },
      });
    }

    if (createdSiteIds.length > 0) {
      await prisma.site.deleteMany({
        where: { id: { in: createdSiteIds } },
      });
    }

    if (createdAreaIds.length > 0) {
      await prisma.tenantArea.deleteMany({
        where: { id: { in: createdAreaIds } },
      });
    }

    if (createdZoneIds.length > 0) {
      await prisma.zone.deleteMany({
        where: { id: { in: createdZoneIds } },
      });
    }

    if (createdTenantIds.length > 0) {
      await prisma.tenant.deleteMany({
        where: { id: { in: createdTenantIds } },
      });
    }

    if (createdCompanyIds.length > 0) {
      await prisma.company.deleteMany({
        where: { id: { in: createdCompanyIds } },
      });
    }

    if (createdUserIds.length > 0) {
      await prisma.userLocationMapping.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }

    console.log('✅ Cleanup completed cleanly');
  }
}

runCompanyLocationTreeTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Test execution failed:', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

