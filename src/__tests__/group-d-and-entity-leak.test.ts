import assert from 'assert';
import { prisma } from '../config/prisma';
import { accessScopeResolver } from '../modules/rbac/access-scope-resolver';
import { SiteService } from '../modules/site/site.service';
import { LocationService } from '../modules/location/location.service';
import { DeviceService } from '../modules/device/device.service';
import { AssetService } from '../modules/asset/asset.service';
import { EnergyGroupService } from '../modules/energy-group/energy-group.service';
import { TicketService } from '../modules/ticket/ticket.service';
import { ReportService } from '../modules/report/report.service';
import { UserRole, TicketStatus } from '../generated/prisma/client';
import { BMSUser } from '../common/utils/api-client';
import { requireSiteAccess, requireWidgetAccess } from '../common/middleware/requireScopeAccess';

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
  await prisma.asset.create({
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
  await prisma.energyGroup.create({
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

  // Widgets
  const widget1 = await prisma.deviceWidget.create({
    data: {
      widgetId: `WID-1-${ts}`,
      deviceId: dev1.id,
      displayName: 'Widget 1',
    },
  });
  const widgetForeign = await prisma.deviceWidget.create({
    data: {
      widgetId: `WID-F-${ts}`,
      deviceId: devForeign.id,
      displayName: 'Widget Foreign',
    },
  });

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

  try {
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
  const assetList = await assetService.findAll(site1.id, 1, 10, { includeChildren: false }, [site1.id], [asset1.id]);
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

  console.log('--- 4. Unscoped endpoints: /devices, batch latest events, /widgets ---');
  // (a) /devices cross-site list scoping
  const maintainerCrossDevs = await deviceService.findAllCrossSite(1, 10, {}, bmsMaintainer);
  assert.strictEqual(maintainerCrossDevs.total, 1, 'Maintainer must only see 1 device across sites');
  assert.strictEqual(maintainerCrossDevs.data[0].id, dev1.id, 'Maintainer device must be dev1');

  const foreignCrossDevs = await deviceService.findAllCrossSite(1, 10, {}, bmsForeign);
  assert.strictEqual(foreignCrossDevs.total, 1, 'Foreign admin must only see Tenant 2 devices');
  assert.strictEqual(foreignCrossDevs.data[0].id, devForeign.id, 'Foreign admin device must be devForeign');

  // (b) Batch latest events scoping
  let dev1EventsOk = false;
  try {
    await deviceService.getLatestDeviceEvents(dev1.id, undefined, bmsMaintainer);
    dev1EventsOk = true;
  } catch (err) {
    dev1EventsOk = false;
  }
  assert.strictEqual(dev1EventsOk, true, 'Maintainer can fetch latest events for mapped dev1');

  let dev2EventsBlocked = false;
  try {
    await deviceService.getLatestDeviceEvents(dev2.id, undefined, bmsMaintainer);
  } catch (err: any) {
    dev2EventsBlocked = true;
  }
  assert.strictEqual(dev2EventsBlocked, true, 'Maintainer blocked from latest events on unmapped dev2');

  let foreignDevEventsBlocked = false;
  try {
    await deviceService.getLatestDeviceEvents(devForeign.id, undefined, bmsMaintainer);
  } catch (err: any) {
    foreignDevEventsBlocked = true;
  }
  assert.strictEqual(foreignDevEventsBlocked, true, 'Maintainer blocked from latest events on foreign dev');

  let foreignDevOk = false;
  try {
    await deviceService.getLatestDeviceEvents(devForeign.id, undefined, bmsForeign);
    foreignDevOk = true;
  } catch (err) {
    foreignDevOk = false;
  }
  assert.strictEqual(foreignDevOk, true, 'Foreign admin can fetch foreign device events');

  let crossTenantEventsBlocked = false;
  try {
    await deviceService.getLatestDeviceEvents(dev1.id, undefined, bmsForeign);
  } catch (err: any) {
    crossTenantEventsBlocked = true;
  }
  assert.strictEqual(crossTenantEventsBlocked, true, 'Foreign admin blocked from Tenant 1 device events');

  // (c) Standalone /widgets scoping via requireWidgetAccess
  const widgetGuard = requireWidgetAccess();
  let w1MaintainerAllowed = false;
  await widgetGuard(
    { params: { widgetId: String(widget1.id) }, user: bmsMaintainer } as any,
    {} as any,
    (err?: any) => { if (!err) w1MaintainerAllowed = true; }
  );
  assert.strictEqual(w1MaintainerAllowed, true, 'Maintainer allowed on widget for mapped dev1');

  let wForeignMaintainerBlocked = false;
  await widgetGuard(
    { params: { widgetId: String(widgetForeign.id) }, user: bmsMaintainer } as any,
    {} as any,
    (err?: any) => { if (err) wForeignMaintainerBlocked = true; }
  );
  assert.strictEqual(wForeignMaintainerBlocked, true, 'Maintainer blocked on foreign tenant widget');

  let w1ForeignBlocked = false;
  await widgetGuard(
    { params: { widgetId: String(widget1.id) }, user: bmsForeign } as any,
    {} as any,
    (err?: any) => { if (err) w1ForeignBlocked = true; }
  );
  assert.strictEqual(w1ForeignBlocked, true, 'Foreign admin blocked on Tenant 1 widget');

  console.log('--- 5. ?siteId= override on routes without a path siteId ---');
  // Tenant 1 admin tries to override siteId to Tenant 2 site on /devices
  const overrideAttempt = await deviceService.findAllCrossSite(1, 10, { siteId: site2.id }, bmsAdmin);
  assert.strictEqual(overrideAttempt.total, 0, 'Admin cannot override ?siteId= to access foreign tenant devices');

  console.log('--- 6. Header x-site-id never overrides path param ---');
  const siteGuard = requireSiteAccess();
  let resolvedSiteId: any = null;
  const mockReq: any = {
    params: { siteId: String(site1.id) },
    headers: { 'x-site-id': String(site2.id) },
    user: bmsAdmin,
  };
  await siteGuard(mockReq, {} as any, () => {
    resolvedSiteId = mockReq.siteId;
  });
  assert.strictEqual(resolvedSiteId, site1.id, 'Path param siteId must take absolute precedence over x-site-id header');

  console.log('--- 7. Body IDs validated for tenant/scope ownership on create/update ---');
  // Tickets: cross-site device rejection
  let ticketForeignDevBlocked = false;
  try {
    await ticketService.createTicket(
      site1.id,
      { title: 'T-Foreign', description: 'desc', priority: 'LOW', deviceId: devForeign.id } as any,
      userAdmin.id,
      bmsAdmin
    );
  } catch (err) {
    ticketForeignDevBlocked = true;
  }
  assert.strictEqual(ticketForeignDevBlocked, true, 'Ticket creation with foreign device must be rejected');

  // Tickets: restricted maintainer cannot create ticket on unassigned dev2
  let ticketUnassignedDevBlocked = false;
  try {
    await ticketService.createTicket(
      site1.id,
      { title: 'T-Unassigned', description: 'desc', priority: 'LOW', deviceId: dev2.id } as any,
      userDevMaintainer.id,
      bmsMaintainer
    );
  } catch (err) {
    ticketUnassignedDevBlocked = true;
  }
  assert.strictEqual(ticketUnassignedDevBlocked, true, 'Restricted maintainer creating ticket on unassigned dev2 must be rejected');

  // Assets: cross-site parentId rejected on create
  let assetForeignParentCreateBlocked = false;
  try {
    await assetService.create(
      site1.id,
      { name: 'Asset Cross Parent', assetType: 'EQUIPMENT', status: 'ACTIVE', sochiotDeviceIds: [], parentId: assetForeign.id },
      userAdmin.id
    );
  } catch (err) {
    assetForeignParentCreateBlocked = true;
  }
  assert.strictEqual(assetForeignParentCreateBlocked, true, 'Asset create with cross-site parentId must be rejected');

  // Assets: cross-site parentId rejected on update
  let assetForeignParentUpdateBlocked = false;
  try {
    await assetService.update(asset1.id, { parentId: assetForeign.id });
  } catch (err) {
    assetForeignParentUpdateBlocked = true;
  }
  assert.strictEqual(assetForeignParentUpdateBlocked, true, 'Asset update with cross-site parentId must be rejected');

  // Devices: cross-site assetId rejected on create
  let deviceForeignAssetBlocked = false;
  try {
    await deviceService.create(
      site1.id,
      { name: 'Dev Cross Asset', bmsDeviceId: `DEV-CA-${ts}`, category: 'ENERGY_METER', assetId: assetForeign.id } as any,
      userAdmin.id
    );
  } catch (err) {
    deviceForeignAssetBlocked = true;
  }
  assert.strictEqual(deviceForeignAssetBlocked, true, 'Device create with foreign assetId must be rejected');

  // Reports: cross-site device scopeEntityId rejected on create
  let reportForeignDevBlocked = false;
  try {
    await reportService.createReport(site1.id, {
      title: 'Report Foreign Dev',
      reportType: 'DAILY',
      scope: 'DEVICE',
      scopeEntityId: String(devForeign.id),
      periodStart: new Date().toISOString(),
      periodEnd: new Date().toISOString(),
    });
  } catch (err) {
    reportForeignDevBlocked = true;
  }
  assert.strictEqual(reportForeignDevBlocked, true, 'Report create with foreign device scopeEntityId must be rejected');

  console.log('✅ All Group (d) & Entity Leak Tests PASSED successfully!');
  } finally {
    // Cleanup all created records
    await prisma.deviceWidget.deleteMany({ where: { deviceId: { in: [dev1.id, dev2.id, devForeign.id] } } });
    await prisma.reportDevice.deleteMany({ where: { deviceId: { in: [dev1.id, dev2.id, devForeign.id] } } });
    await prisma.report.deleteMany({ where: { siteId: { in: [site1.id, site2.id] } } });
    await prisma.ticket.deleteMany({ where: { siteId: { in: [site1.id, site2.id] } } });
    await prisma.energyGroup.deleteMany({ where: { siteId: { in: [site1.id, site2.id] } } });
    await prisma.device.deleteMany({ where: { siteId: { in: [site1.id, site2.id] } } });
    await prisma.asset.deleteMany({ where: { siteId: { in: [site1.id, site2.id] } } });
    await prisma.userLocationMapping.deleteMany({ where: { userId: { in: [userAdmin.id, userDevMaintainer.id, userForeign.id] } } });
    await prisma.user.deleteMany({ where: { id: { in: [userAdmin.id, userDevMaintainer.id, userForeign.id] } } });
    await prisma.site.deleteMany({ where: { id: { in: [site1.id, site2.id] } } });
    await prisma.tenantArea.deleteMany({ where: { id: { in: [area1.id, area2.id] } } });
    await prisma.zone.deleteMany({ where: { id: { in: [zone1.id, zone2.id] } } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenant1.id, tenant2.id] } } });
    console.log('✅ Group (d) & entity leak test fixtures cleaned up cleanly');
  }
}

runGroupDAndEntityLeakTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Leak tests failed:', err);
    process.exit(1);
  });
