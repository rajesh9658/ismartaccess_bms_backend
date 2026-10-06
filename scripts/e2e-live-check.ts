import assert from 'assert';
import http from 'http';
import { createApp } from '../src/app';
import { createFixtures, FixtureData, assertSafeEnvironment } from './create-fixtures';
import { prisma } from '../src/config/prisma';
import { redis } from '../src/config/redis';

async function runLiveE2ECheck() {
  assertSafeEnvironment();
  console.log('\n🚀 Starting Live Server End-to-End Check with Fixtures...');

  // 1. Create fixtures
  const fixtures: FixtureData = await createFixtures();

  // 2. Start Live HTTP Server
  const app = createApp();
  const server = http.createServer(app);
  const port = 5055;
  await new Promise<void>((resolve) => server.listen(port, () => resolve()));
  console.log(`🌐 Live test server listening on http://127.0.0.1:${port}`);

  const baseUrl = `http://127.0.0.1:${port}`;

  const request = async (
    method: string,
    path: string,
    token: string,
    body?: any
  ): Promise<{ status: number; data: any }> => {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: res.status, data };
  };

  try {
    // =========================================================================
    // 1. DEVICES LIST & RETRIEVAL
    // =========================================================================
    console.log('\n--- 1. Live Devices E2E ---');
    // Tenant Admin sees all devices in Tenant 1
    const adminDevs = await request('GET', '/api/v1/devices', fixtures.tenantAdminToken);
    assert.strictEqual(adminDevs.status, 200, 'Admin devices query must succeed');
    const adminDevIds = (adminDevs.data.data || adminDevs.data).map((d: any) => d.id);
    assert(adminDevIds.includes(fixtures.device1.id), 'Admin must see Device 1');
    assert(adminDevIds.includes(fixtures.device2.id), 'Admin must see Device 2');
    assert(!adminDevIds.includes(fixtures.deviceForeign.id), 'Admin must NOT see Foreign Device');
    console.log('✅ Admin sees all devices in Tenant 1, foreign device excluded');

    // Maintainer sees ONLY Device 1
    const maintDevs = await request('GET', '/api/v1/devices', fixtures.deviceMaintainerToken);
    assert.strictEqual(maintDevs.status, 200, 'Maintainer devices query must succeed');
    const maintDevIds = (maintDevs.data.data || maintDevs.data).map((d: any) => d.id);
    assert(maintDevIds.includes(fixtures.device1.id), 'Maintainer must see assigned Device 1');
    assert(!maintDevIds.includes(fixtures.device2.id), 'Maintainer must NOT see unassigned Device 2');
    assert(!maintDevIds.includes(fixtures.deviceForeign.id), 'Maintainer must NOT see Foreign Device');
    console.log('✅ Maintainer list strictly filtered to assigned Device 1');

    // Maintainer GET single device
    const maintDev1 = await request('GET', `/api/v1/devices/${fixtures.device1.id}`, fixtures.deviceMaintainerToken);
    assert.strictEqual(maintDev1.status, 200, 'Maintainer can read assigned Device 1');

    const maintDev2 = await request('GET', `/api/v1/devices/${fixtures.device2.id}`, fixtures.deviceMaintainerToken);
    assert(maintDev2.status === 403 || maintDev2.status === 404, 'Maintainer blocked from Device 2');

    const maintDevF = await request('GET', `/api/v1/devices/${fixtures.deviceForeign.id}`, fixtures.deviceMaintainerToken);
    assert(maintDevF.status === 403 || maintDevF.status === 404, 'Maintainer blocked from Foreign Device');
    console.log('✅ Maintainer single device read scoped and blocked foreign/unassigned devices');

    // =========================================================================
    // 2. TICKETS LIST & UNBOUND HIDING
    // =========================================================================
    console.log('\n--- 2. Live Tickets E2E ---');
    // Tenant Admin sees all tickets including unbound
    const adminTickets = await request('GET', `/api/v1/sites/${fixtures.site1.id}/tickets`, fixtures.tenantAdminToken);
    assert.strictEqual(adminTickets.status, 200, 'Admin tickets query must succeed');
    const adminTicketList = adminTickets.data.data || adminTickets.data;
    const adminTicketIds = adminTicketList.map((t: any) => t.id);
    assert(adminTicketIds.includes(fixtures.ticket1.id), 'Admin must see Ticket 1');
    assert(adminTicketIds.includes(fixtures.ticket2.id), 'Admin must see Ticket 2');
    assert(adminTicketIds.includes(fixtures.ticketUnbound.id), 'Admin must see Unbound Ticket');
    console.log('✅ Admin sees all tickets including unbound tickets');

    // Maintainer sees ONLY Ticket 1 (bound to Device 1); unbound and ticket 2 are hidden
    const maintTickets = await request('GET', `/api/v1/sites/${fixtures.site1.id}/tickets`, fixtures.deviceMaintainerToken);
    assert.strictEqual(maintTickets.status, 200, 'Maintainer tickets query must succeed');
    const maintTicketList = maintTickets.data.data || maintTickets.data;
    const maintTicketIds = maintTicketList.map((t: any) => t.id);
    assert(maintTicketIds.includes(fixtures.ticket1.id), 'Maintainer must see Ticket 1 (assigned device)');
    assert(!maintTicketIds.includes(fixtures.ticket2.id), 'Maintainer must NOT see Ticket 2 (unassigned device)');
    assert(!maintTicketIds.includes(fixtures.ticketUnbound.id), 'Maintainer must NOT see Unbound Ticket (hidden)');
    console.log('✅ Maintainer tickets strictly filtered to Device 1; unbound tickets completely hidden');

    // Maintainer GET single ticket
    const maintTicket1 = await request('GET', `/api/v1/sites/${fixtures.site1.id}/tickets/${fixtures.ticket1.id}`, fixtures.deviceMaintainerToken);
    assert.strictEqual(maintTicket1.status, 200, 'Maintainer can access Ticket 1');

    const maintTicket2 = await request('GET', `/api/v1/sites/${fixtures.site1.id}/tickets/${fixtures.ticket2.id}`, fixtures.deviceMaintainerToken);
    assert(maintTicket2.status === 403 || maintTicket2.status === 404, 'Maintainer denied Ticket 2');

    const maintTicketUnbound = await request('GET', `/api/v1/sites/${fixtures.site1.id}/tickets/${fixtures.ticketUnbound.id}`, fixtures.deviceMaintainerToken);
    assert(maintTicketUnbound.status === 403 || maintTicketUnbound.status === 404, 'Maintainer denied unbound Ticket');
    console.log('✅ Maintainer single ticket access verifies assigned device ownership');

    // =========================================================================
    // 3. ASSETS LIST & RETRIEVAL
    // =========================================================================
    console.log('\n--- 3. Live Assets E2E ---');
    const adminAssets = await request('GET', `/api/v1/sites/${fixtures.site1.id}/assets`, fixtures.tenantAdminToken);
    assert.strictEqual(adminAssets.status, 200, 'Admin assets query must succeed');
    const adminAssetIds = (adminAssets.data.data || adminAssets.data).map((a: any) => a.id);
    assert(adminAssetIds.includes(fixtures.asset1.id), 'Admin must see Asset 1');
    assert(adminAssetIds.includes(fixtures.asset2.id), 'Admin must see Asset 2');

    const maintAssets = await request('GET', `/api/v1/sites/${fixtures.site1.id}/assets`, fixtures.deviceMaintainerToken);
    assert.strictEqual(maintAssets.status, 200, 'Maintainer assets query must succeed');
    const maintAssetIds = (maintAssets.data.data || maintAssets.data).map((a: any) => a.id);
    assert(maintAssetIds.includes(fixtures.asset1.id), 'Maintainer must see Asset 1 (bound to assigned device)');
    assert(!maintAssetIds.includes(fixtures.asset2.id), 'Maintainer must NOT see unassigned Asset 2');
    console.log('✅ Assets list strictly filtered to Asset 1');

    const maintAsset1 = await request('GET', `/api/v1/sites/${fixtures.site1.id}/assets/${fixtures.asset1.id}`, fixtures.deviceMaintainerToken);
    assert.strictEqual(maintAsset1.status, 200, 'Maintainer can access Asset 1');

    const maintAsset2 = await request('GET', `/api/v1/sites/${fixtures.site1.id}/assets/${fixtures.asset2.id}`, fixtures.deviceMaintainerToken);
    assert(maintAsset2.status === 403 || maintAsset2.status === 404, 'Maintainer denied Asset 2');
    console.log('✅ Asset direct access blocked for unassigned asset');

    // =========================================================================
    // 4. ENERGY GROUPS LIST & RETRIEVAL
    // =========================================================================
    console.log('\n--- 4. Live Energy Groups E2E ---');
    const adminGroups = await request('GET', `/api/v1/sites/${fixtures.site1.id}/energy-groups`, fixtures.tenantAdminToken);
    assert.strictEqual(adminGroups.status, 200);
    const adminGroupIds = (adminGroups.data.data || adminGroups.data).map((g: any) => g.id);
    assert(adminGroupIds.includes(fixtures.energyGroup1.id), 'Admin must see Group 1');
    assert(adminGroupIds.includes(fixtures.energyGroup2.id), 'Admin must see Group 2');

    const maintGroups = await request('GET', `/api/v1/sites/${fixtures.site1.id}/energy-groups`, fixtures.deviceMaintainerToken);
    assert.strictEqual(maintGroups.status, 200);
    const maintGroupList = maintGroups.data.data || maintGroups.data;
    const maintGroupIds = maintGroupList.map((g: any) => g.id);
    assert(maintGroupIds.includes(fixtures.energyGroup1.id), 'Maintainer must see Group 1 (contains Dev 1)');
    assert(!maintGroupIds.includes(fixtures.energyGroup2.id), 'Maintainer must NOT see Group 2 (Dev 2 only)');
    console.log('✅ Energy groups filtered; unpermitted group hidden');

    // =========================================================================
    // 5. REPORTS LIST & RETRIEVAL
    // =========================================================================
    console.log('\n--- 5. Live Reports E2E ---');
    const adminReports = await request('GET', `/api/v1/sites/${fixtures.site1.id}/reports`, fixtures.tenantAdminToken);
    assert.strictEqual(adminReports.status, 200);
    const adminReportIds = (adminReports.data.data || adminReports.data).map((r: any) => r.id);
    assert(adminReportIds.includes(fixtures.report1.id), 'Admin must see Report 1');
    assert(adminReportIds.includes(fixtures.report2.id), 'Admin must see Report 2');

    const maintReports = await request('GET', `/api/v1/sites/${fixtures.site1.id}/reports`, fixtures.deviceMaintainerToken);
    assert.strictEqual(maintReports.status, 200);
    const maintReportIds = (maintReports.data.data || maintReports.data).map((r: any) => r.id);
    assert(maintReportIds.includes(fixtures.report1.id), 'Maintainer must see Report 1');
    assert(!maintReportIds.includes(fixtures.report2.id), 'Maintainer must NOT see Report 2');
    console.log('✅ Reports list filtered; report with unassigned device hidden');

    // Maintainer GET single report
    const maintRep1 = await request('GET', `/api/v1/sites/${fixtures.site1.id}/reports/${fixtures.report1.id}`, fixtures.deviceMaintainerToken);
    assert.strictEqual(maintRep1.status, 200);

    const maintRep2 = await request('GET', `/api/v1/sites/${fixtures.site1.id}/reports/${fixtures.report2.id}`, fixtures.deviceMaintainerToken);
    assert(maintRep2.status === 403 || maintRep2.status === 404, 'Maintainer denied Report 2');
    console.log('✅ Single report direct access properly scoped');

    // =========================================================================
    // 6. SITES & CROSS-TENANT DENIAL (navSiteIds for tree only)
    // =========================================================================
    console.log('\n--- 6. Live Sites & Cross-Tenant E2E ---');
    // Maintainer is denied direct /sites/:siteId (navSiteIds for tree only)
    const maintSite1 = await request('GET', `/api/v1/sites/${fixtures.site1.id}`, fixtures.deviceMaintainerToken);
    assert.strictEqual(maintSite1.status, 403, 'Maintainer denied direct site endpoint (navSiteIds is for tree only)');

    // Maintainer is denied operational mutations on Site 1
    const maintSiteMutation = await request(
      'POST',
      `/api/v1/sites/${fixtures.site1.id}/buildings`,
      fixtures.deviceMaintainerToken,
      { name: 'Illegal Building' }
    );
    assert.strictEqual(maintSiteMutation.status, 403, 'Maintainer denied operational write on site');

    // Maintainer is denied foreign tenant site
    const maintSiteForeign = await request('GET', `/api/v1/sites/${fixtures.site2.id}`, fixtures.deviceMaintainerToken);
    assert(maintSiteForeign.status === 403 || maintSiteForeign.status === 404, 'Maintainer denied foreign site');

    // Maintainer gets location tree using navSiteIds (shows Site 1, hides Site 2)
    const maintTree = await request('GET', '/api/v1/locations/tree', fixtures.deviceMaintainerToken);
    assert.strictEqual(maintTree.status, 200, 'Maintainer can query locations tree via navSiteIds');
    const treeSerialized = JSON.stringify(maintTree.data);
    assert(treeSerialized.includes(fixtures.site1.name), 'Tree must include Site 1 via navSiteIds');
    assert(!treeSerialized.includes(fixtures.site2.name), 'Tree must NOT leak Site 2');
    console.log('✅ Direct site denied (navSiteIds for tree only), locations tree scoped, cross-tenant denied');

    console.log('\n🎉 ALL LIVE SERVER END-TO-END CHECKS PASSED SUCCESSFULLY!\n');
  } finally {
    // Teardown
    console.log('🧹 Cleaning up live test server and fixtures...');
    await new Promise<void>((resolve) => server.close(() => resolve()));

    try {
      await prisma.reportDevice.deleteMany({
        where: { reportId: { in: [fixtures.report1.id, fixtures.report2.id] } },
      });
      await prisma.report.deleteMany({
        where: { id: { in: [fixtures.report1.id, fixtures.report2.id] } },
      });
      await prisma.ticket.deleteMany({
        where: { id: { in: [fixtures.ticket1.id, fixtures.ticket2.id, fixtures.ticketUnbound.id] } },
      });
      await prisma.energyGroup.deleteMany({
        where: { id: { in: [fixtures.energyGroup1.id, fixtures.energyGroup2.id] } },
      });
      await prisma.userLocationMapping.deleteMany({
        where: { userId: fixtures.deviceMaintainer.id },
      });
      await prisma.user.deleteMany({
        where: { id: { in: [fixtures.tenantAdmin.id, fixtures.deviceMaintainer.id] } },
      });
      await prisma.device.deleteMany({
        where: { id: { in: [fixtures.device1.id, fixtures.device2.id, fixtures.deviceForeign.id] } },
      });
      await prisma.asset.deleteMany({
        where: { id: { in: [fixtures.asset1.id, fixtures.asset2.id] } },
      });
      await prisma.site.deleteMany({
        where: { id: { in: [fixtures.site1.id, fixtures.site2.id] } },
      });
      await prisma.tenant.deleteMany({
        where: { id: { in: [fixtures.tenant1.id, fixtures.tenant2.id] } },
      });
      console.log('✅ Fixtures cleaned up cleanly.');
    } catch (cleanErr) {
      console.warn('Cleanup warning:', cleanErr);
    }
  }
}

runLiveE2ECheck()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Live E2E Check Failed:', err);
    process.exit(1);
  });
