import assert from 'assert';
import { prisma } from '../config/prisma';
import { accessScopeResolver } from '../modules/rbac/access-scope-resolver';
import { userLocationMappingRepository } from '../modules/location/user-location-mapping.repository';
import { SiteService } from '../modules/site/site.service';
import { LocationService } from '../modules/location/location.service';
import { DeviceService } from '../modules/device/device.service';
import { AssetService } from '../modules/asset/asset.service';
import { EnergyGroupService } from '../modules/energy-group/energy-group.service';
import { TicketService } from '../modules/ticket/ticket.service';
import { ReportService } from '../modules/report/report.service';
import { UserRole, TicketStatus, ReportStatus } from '../generated/prisma/client';
import { BMSUser } from '../common/utils/api-client';

const siteService = new SiteService();
const locationService = new LocationService();
const deviceService = new DeviceService();
const assetService = new AssetService();
const energyGroupService = new EnergyGroupService();
const ticketService = new TicketService();
const reportService = new ReportService();

async function runGroupDAndEntityLeakTests() {
  console.log('🧪 Running Group (d) & Entity Leak Tests...');

  const ts = Date.now();

  // Setup: 2 Tenants
  const tenant1 = await prisma.tenant.create({
    data: { id: `tenant_leak_1_${ts}`, name: `Leak Tenant 1`, email: `leak1_${ts}@test.com` },
  });
  const tenant2 = await prisma.tenant.create({
    data: { id: `tenant_leak_2_${ts}`, name: `Leak Tenant 2`, email: `leak2_${ts}@test.com` },
  });

  // Zones & Areas
  const zone1 = await prisma.zone.create({
    data: { name: `Zone 1 ${ts}`, tenantId: tenant1.id },
  });
  const zone2 = await prisma.zone.create({
    data: { name: `Zone 2 (Foreign)`, tenantId: tenant2.id },
  });

  const area1 = await prisma.tenantArea.create({
    data: { name: `Area 1 ${ts}`, zoneId: zone1.id, tenantId: tenant1.id },
  });
  const area2 = await prisma.tenantArea.create({
    data: { name: `Area 2 (Foreign)`, zoneId: zone2.id, tenantId: tenant2.id },
  });

  // Sites
  const site1 = await prisma.site.create({
    data: { name: `Site 1 ${ts}`, tenantId: tenant1.id, zoneId: zone1.id, areaId: area1.id, isActive: true },
  });
  const site2 = await prisma.site.create({
    data: { name: `Site 2 (Foreign)`, tenantId: tenant2.id, zoneId: zone2.id, areaId: area2.id, isActive: true },
  });

  // Assets
  const asset1 = await prisma.asset.create({
    data: { name: `Asset 1`, siteId: site1.id, serialNumber: `AST-LK-1-${ts}`, assetType: 'EQUIPMENT' },
  });
  const asset2 = await prisma.asset.create({
    data: { name: `Asset 2 (Unassigned)`, siteId: site1.id, serialNumber: `AST-LK-2-${ts}`, assetType: 'EQUIPMENT' },
  });
  const assetForeign = await prisma.asset.create({
    data: { name: `Asset Foreign`, siteId: site2.id, serialNumber: `AST-LK-F-${ts}`, assetType: 'EQUIPMENT' },
  });

  // Devices
  const dev1 = await prisma.device.create({
    data: { name: `Dev 1`, bmsDeviceId: `DEV-LK-1-${ts}`, siteId: site1.id, assetId: asset1.id, category: 'ENERGY_METER', isActive: true },
  });
  const dev2 = await prisma.device.create({
    data: { name: `Dev 2 (Unassigned)`, bmsDeviceId: `DEV-LK-2-${ts}`, siteId: site1.id, category: 'ENERGY_METER', isActive: true },
  });
  const devForeign = await prisma.device.create({
    data: { name: `Dev Foreign`, bmsDeviceId: `DEV-LK-F-${ts}`, siteId: site2.id, category: 'ENERGY_METER', isActive: true },
  });

  // Energy Groups
  const eg1 = await prisma.energyGroup.create({
    data: { name: `EG 1 ${ts}`, siteId: site1.id, devices: { connect: [{ id: dev1.id }] } },
  });
  const eg2 = await prisma.energyGroup.create({
    data: { name: `EG 2 ${ts}`, siteId: site1.id, devices: { connect: [{ id: dev2.id }] } },
  });

  // Users:
  // User 1: Tenant Admin (Tenant 1)
  const userAdmin = await prisma.user.create({
    data: { email: `admin_lk_${ts}@test.com`, name: 'Admin', role: UserRole.ADMIN, tenantId: tenant1.id, locationRestricted: false },
  });
  // User 2: Device-Restricted Maintainer (Tenant 1, assigned ONLY to dev1)
  const userDevMaintainer = await prisma.user.create({
    data: { email: `maint_lk_${ts}@test.com`, name: 'Maintainer', role: UserRole.OPERATOR, tenantId: tenant1.id, locationRestricted: true },
  });
  await prisma.userLocationMapping.create({ data: { userId: userDevMaintainer.id, deviceId: dev1.id } });

  // User 3: Foreign User (Tenant 2)
  const userForeign = await prisma.user.create({
    data: { email: `foreign_lk_${ts}@test.com`, name: 'Foreign', role: UserRole.ADMIN, tenantId: tenant2.id, locationRestricted: false },
  });

  const bmsAdmin: BMSUser = { id: userAdmin.id, tenantId: tenant1.id, role: UserRole.ADMIN, roles: [UserRole.ADMIN] } as any;
  const bmsMaintainer: BMSUser = { id: userDevMaintainer.id, tenantId: tenant1.id, role: UserRole.OPERATOR, roles: [UserRole.OPERATOR] } as any;
  const bmsForeign: BMSUser = { id: userForeign.id, tenantId: tenant2.id, role: UserRole.ADMIN, roles: [UserRole.ADMIN] } as any;

  // Tickets
  const ticket1 = await prisma.ticket.create({
    data: { title: `Ticket 1`, siteId: site1.id, deviceId: dev1.id, reportedByUserId: userAdmin.id, status: TicketStatus.OPEN, priority: 'HIGH', description: 'desc' },
  });
  const ticket2 = await prisma.ticket.create({
    data: { title: `Ticket 2`, siteId: site1.id, deviceId: dev2.id, reportedByUserId: userAdmin.id, status: TicketStatus.OPEN, priority: 'LOW', description: 'desc' },
  });
  const ticketUnbound = await prisma.ticket.create({
    data: { title: `Unbound Ticket`, siteId: site1.id, deviceId: null, reportedByUserId: userAdmin.id, status: TicketStatus.OPEN, priority: 'MEDIUM', description: 'desc' },
  });

  // Reports
  const report1 = await prisma.report.create({
    data: {
      title: `Report 1`,
      siteId: site1.id,
      reportType: 'DAILY',
      scope: 'DEVICE',
      scopeEntityId: String(dev1.id),
      status: 'READY',
      periodStart: new Date(Date.now() - 3600000),
      periodEnd: new Date(),
      devices: { create: [{ deviceId: dev1.id }] },
    },
  });
  const report2 = await prisma.report.create({
    data: {
      title: `Report 2`,
      siteId: site1.id,
      reportType: 'DAILY',
      scope: 'DEVICE',
      scopeEntityId: String(dev2.id),
      status: 'READY',
      periodStart: new Date(Date.now() - 3600000),
      periodEnd: new Date(),
      devices: { create: [{ deviceId: dev2.id }] },
    },
  });

  console.log('--- 1. Group (d) Scoping & Leak Tests ---');
  // (a) Site queries by tenant/zone/area cannot leak cross-tenant
  const adminSites = await siteService.findByTenant(tenant1.id, bmsAdmin);
  assert.strictEqual(adminSites.some(s => s.id === site2.id), false, 'Site 2 must not leak to Tenant 1 admin');

  let foreignTenantLeakBlocked = false;
  try {
    await siteService.findByTenant(tenant2.id, bmsAdmin);
  } catch (err: any) {
    foreignTenantLeakBlocked = true;
  }
  assert.strictEqual(foreignTenantLeakBlocked, true, 'Tenant 1 admin must be blocked from querying Tenant 2 sites');

  // (b) Maintainer with zero operationalSiteIds cannot see sites in siteService.findAll
  const maintainerSitesResult = await siteService.findAll(1, 20, {}, bmsMaintainer);
  assert.strictEqual(maintainerSitesResult.data.length, 0, 'Device-restricted user has 0 operationalSiteIds, cannot see site list');

  // (c) /locations/tree uses navSiteIds for tree navigation
  const maintainerTree = await locationService.getHierarchyTree(bmsMaintainer);
  const maintainerSiteNodes: any[] = [];
  function collectSites(nodes: any[]) {
    for (const n of nodes) {
      if (n.type === 'SITE') maintainerSiteNodes.push(n);
      if (n.children) collectSites(n.children);
    }
  }
  collectSites(maintainerTree);
  assert.strictEqual(maintainerSiteNodes.some(s => s.siteId === site2.id || s.id === String(site2.id)), false, 'Cross-tenant site must not leak in tree');
  assert.strictEqual(maintainerSiteNodes.some(s => s.siteId === site1.id || s.id === String(site1.id)), true, 'Assigned device site must appear in nav tree');

  console.log('--- 2. List Filtering by deviceIds/assetIds ---');
  const scope = await accessScopeResolver.resolve(userDevMaintainer.id);
  assert.deepStrictEqual(scope.deviceIds, [dev1.id], 'Maintainer must only have dev1 in scope');

  // Devices filtering
  const devList = await deviceService.findAll(site1.id, 1, 10, {}, [dev1.id]);
  assert.strictEqual(devList.total, 1, 'Maintainer must only see 1 device');
  assert.strictEqual(devList.data[0].id, dev1.id, 'Maintainer device must be dev1');

  // Assets filtering
  const assetList = await assetService.findAll(site1.id, 1, 10, {}, [site1.id], [asset1.id]);
  assert.strictEqual(assetList.total, 1, 'Maintainer must only see assigned asset1');
  assert.strictEqual(assetList.data[0].id, asset1.id, 'Maintainer asset must be asset1');

  // Energy Groups filtering: only groups containing dev1 are returned
  const egList = await energyGroupService.findAll(site1.id, 1, 10, [dev1.id]);
  assert.strictEqual(egList.total, 1, 'Maintainer must only see energy group 1 containing dev1');
  assert.strictEqual(egList.data[0].id, eg1.id, 'Maintainer energy group must be eg1');
  assert.strictEqual(egList.data[0].devices.some((d: any) => d.id === dev2.id), false, 'dev2 must be hidden from eg devices');

  // Tickets list filtering: unbound tickets and dev2 tickets must be hidden
  const ticketList = await ticketService.getTickets(site1.id, 1, 10, {}, ['OPERATOR'], [dev1.id]);
  assert.strictEqual(ticketList.total, 1, 'Maintainer must only see ticket 1');
  assert.strictEqual(ticketList.data[0].id, ticket1.id, 'Maintainer ticket must be ticket 1');
  assert.strictEqual(ticketList.data.some((t: any) => t.id === ticketUnbound.id), false, 'Unbound ticket must be hidden');
  assert.strictEqual(ticketList.data.some((t: any) => t.id === ticket2.id), false, 'dev2 ticket must be hidden');

  // Reports list filtering: only reports with dev1 returned
  const reportList = await reportService.getReports(site1.id, 1, 10, {}, [dev1.id]);
  assert.strictEqual(reportList.total, 1, 'Maintainer must only see report 1');
  assert.strictEqual(reportList.data[0].id, report1.id, 'Maintainer report must be report 1');
  assert.strictEqual(reportList.data.some((r: any) => r.id === report2.id), false, 'dev2 report must be hidden');

  console.log('--- 3. Direct Leak Tests for Tickets, Reports, Assets ---');
  // Cross-tenant asset access denied
  let foreignAssetBlocked = false;
  try {
    await accessScopeResolver.assertAccess(bmsAdmin, { type: 'asset', id: assetForeign.id });
  } catch (err: any) {
    foreignAssetBlocked = true;
  }
  assert.strictEqual(foreignAssetBlocked, true, 'Cross-tenant asset assertAccess must fail');

  // Device-restricted user accessing unassigned device denied
  let unassignedDevBlocked = false;
  try {
    await accessScopeResolver.assertAccess(bmsMaintainer, { type: 'device', id: dev2.id });
  } catch (err: any) {
    unassignedDevBlocked = true;
  }
  assert.strictEqual(unassignedDevBlocked, true, 'Device-restricted user accessing dev2 must be rejected by resolver');

  // Device-restricted user accessing assigned device succeeds
  let assignedDevSucceeded = false;
  try {
    await accessScopeResolver.assertAccess(bmsMaintainer, { type: 'device', id: dev1.id });
    assignedDevSucceeded = true;
  } catch (err: any) {
    assignedDevSucceeded = false;
  }
  assert.strictEqual(assignedDevSucceeded, true, 'Device-restricted user accessing dev1 must succeed');

  console.log('✅ All Group (d) & Entity Leak Tests PASSED successfully!');
}

runGroupDAndEntityLeakTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Leak tests failed:', err);
    process.exit(1);
  });
