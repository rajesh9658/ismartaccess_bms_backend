/**
 * E2E Fixtures Script
 *
 * Creates the two test fixtures:
 * 1. Tenant Admin (locationRestricted = false)
 * 2. Device-Restricted Maintainer (locationRestricted = true, mapped to single device)
 *
 * SAFETY: Refuses to run unless NODE_ENV is test/dev/development.
 */

import { prisma } from '../src/config/prisma';
import { PasswordService } from '../src/modules/identity/application/password.service';
import { UserRole, TicketStatus, ReportStatus } from '../src/generated/prisma/client';
import { userLocationMappingRepository } from '../src/modules/location/user-location-mapping.repository';

const passwordService = new PasswordService();

export function assertSafeEnvironment(): void {
  const env = process.env.NODE_ENV;
  if (env !== 'test' && env !== 'dev' && env !== 'development') {
    console.error(`❌ Refusing to run fixture script in NODE_ENV=${env || 'undefined'}. Only allowed in test/dev/development.`);
    process.exit(1);
  }
}

export interface FixtureData {
  tenant1: any;
  tenant2: any;
  site1: any;
  site2: any;
  device1: any;
  device2: any;
  deviceForeign: any;
  asset1: any;
  asset2: any;
  ticket1: any;
  ticket2: any;
  ticketUnbound: any;
  energyGroup1: any;
  energyGroup2: any;
  report1: any;
  report2: any;
  tenantAdmin: any;
  deviceMaintainer: any;
  tenantAdminToken: string;
  deviceMaintainerToken: string;
}

export async function createFixtures(): Promise<FixtureData> {
  assertSafeEnvironment();

  console.log('🔧 Creating E2E test fixtures...');

  const timestamp = Date.now();
  const passwordHash = await passwordService.hash('P@ssword123!');

  // 1. Tenants
  const tenant1 = await prisma.tenant.create({
    data: {
      id: `fix_tenant_1_${timestamp}`,
      name: `Fixture Tenant 1 ${timestamp}`,
      email: `tenant1_${timestamp}@fixture.test`,
    },
  });

  const tenant2 = await prisma.tenant.create({
    data: {
      id: `fix_tenant_2_${timestamp}`,
      name: `Fixture Tenant 2 ${timestamp}`,
      email: `tenant2_${timestamp}@fixture.test`,
    },
  });

  // 2. Sites
  const site1 = await prisma.site.create({
    data: {
      name: `Fixture Site 1 ${timestamp}`,
      tenantId: tenant1.id,
      isActive: true,
    },
  });

  const site2 = await prisma.site.create({
    data: {
      name: `Fixture Site 2 ${timestamp}`,
      tenantId: tenant2.id,
      isActive: true,
    },
  });

  // 3. Assets
  const asset1 = await prisma.asset.create({
    data: {
      name: `Fixture Asset 1 (Bound)`,
      siteId: site1.id,
      serialNumber: `AST-FIX-1-${timestamp}`,
      assetType: 'EQUIPMENT',
    },
  });

  const asset2 = await prisma.asset.create({
    data: {
      name: `Fixture Asset 2 (Unbound)`,
      siteId: site1.id,
      serialNumber: `AST-FIX-2-${timestamp}`,
      assetType: 'EQUIPMENT',
    },
  });

  // 4. Devices
  const device1 = await prisma.device.create({
    data: {
      name: `Device 1 (Assigned)`,
      bmsDeviceId: `BMS-DEV-1-${timestamp}`,
      siteId: site1.id,
      assetId: asset1.id,
      category: 'ENERGY_METER',
      isActive: true,
    },
  });

  const device2 = await prisma.device.create({
    data: {
      name: `Device 2 (Unassigned)`,
      bmsDeviceId: `BMS-DEV-2-${timestamp}`,
      siteId: site1.id,
      category: 'ENERGY_METER',
      isActive: true,
    },
  });

  const deviceForeign = await prisma.device.create({
    data: {
      name: `Device Foreign (Tenant 2)`,
      bmsDeviceId: `BMS-DEV-F-${timestamp}`,
      siteId: site2.id,
      category: 'ENERGY_METER',
      isActive: true,
    },
  });

  // 5. Energy Groups
  const energyGroup1 = await prisma.energyGroup.create({
    data: {
      name: `Energy Group 1 (Includes Dev 1)`,
      siteId: site1.id,
      devices: { connect: [{ id: device1.id }] },
    },
  });

  const energyGroup2 = await prisma.energyGroup.create({
    data: {
      name: `Energy Group 2 (Dev 2 only)`,
      siteId: site1.id,
      devices: { connect: [{ id: device2.id }] },
    },
  });

  // 6. Users
  // Fixture 1: Tenant Admin (locationRestricted = false)
  const tenantAdmin = await prisma.user.create({
    data: {
      email: `admin_${timestamp}@fixture.test`,
      name: 'Fixture Tenant Admin',
      passwordHash,
      role: UserRole.ADMIN,
      tenantId: tenant1.id,
      locationRestricted: false,
    },
  });

  // Fixture 2: Device-Restricted Maintainer (locationRestricted = true, mapped only to Device 1)
  const deviceMaintainer = await prisma.user.create({
    data: {
      email: `maintainer_${timestamp}@fixture.test`,
      name: 'Fixture Device Maintainer',
      passwordHash,
      role: UserRole.OPERATOR,
      tenantId: tenant1.id,
      locationRestricted: true,
    },
  });

  // Assign location mapping: ONLY device1 (zero site-level grants)
  await prisma.userLocationMapping.create({
    data: {
      userId: deviceMaintainer.id,
      deviceId: device1.id,
    },
  });

  // 7. Tickets
  const ticket1 = await prisma.ticket.create({
    data: {
      title: 'Ticket for Device 1',
      siteId: site1.id,
      deviceId: device1.id,
      reportedByUserId: tenantAdmin.id,
      status: TicketStatus.OPEN,
      priority: 'HIGH',
      description: 'Dev 1 alert',
    },
  });

  const ticket2 = await prisma.ticket.create({
    data: {
      title: 'Ticket for Device 2',
      siteId: site1.id,
      deviceId: device2.id,
      reportedByUserId: tenantAdmin.id,
      status: TicketStatus.OPEN,
      priority: 'LOW',
      description: 'Dev 2 alert',
    },
  });

  const ticketUnbound = await prisma.ticket.create({
    data: {
      title: 'Unbound Site Ticket',
      siteId: site1.id,
      deviceId: null,
      reportedByUserId: tenantAdmin.id,
      status: TicketStatus.OPEN,
      priority: 'MEDIUM',
      description: 'Site level ticket without device',
    },
  });

  // 8. Reports
  const report1 = await prisma.report.create({
    data: {
      title: 'Report for Device 1',
      siteId: site1.id,
      reportType: 'DAILY',
      scope: 'DEVICE',
      scopeEntityId: String(device1.id),
      status: 'READY',
      periodStart: new Date(Date.now() - 86400000),
      periodEnd: new Date(),
      devices: { create: [{ deviceId: device1.id }] },
    },
  });

  const report2 = await prisma.report.create({
    data: {
      title: 'Report for Device 2',
      siteId: site1.id,
      reportType: 'DAILY',
      scope: 'DEVICE',
      scopeEntityId: String(device2.id),
      status: 'READY',
      periodStart: new Date(Date.now() - 86400000),
      periodEnd: new Date(),
      devices: { create: [{ deviceId: device2.id }] },
    },
  });

  // Generate test JWT tokens
  const { JwtService } = await import('../src/modules/identity/application/jwt.service');
  const jwtService = new JwtService();

  const tenantAdminToken = jwtService.generateAccessToken({
    sub: tenantAdmin.id,
    email: tenantAdmin.email,
    roles: [tenantAdmin.role],
    permissions: [],
  });

  const deviceMaintainerToken = jwtService.generateAccessToken({
    sub: deviceMaintainer.id,
    email: deviceMaintainer.email,
    roles: [deviceMaintainer.role],
    permissions: [],
  });

  console.log('✅ Fixtures created successfully:');
  console.log(`   - Tenant: ${tenant1.id}`);
  console.log(`   - Admin: ${tenantAdmin.email} (${tenantAdmin.id})`);
  console.log(`   - Maintainer: ${deviceMaintainer.email} (${deviceMaintainer.id}) [bound to device ${device1.id}]`);

  return {
    tenant1,
    tenant2,
    site1,
    site2,
    device1,
    device2,
    deviceForeign,
    asset1,
    asset2,
    ticket1,
    ticket2,
    ticketUnbound,
    energyGroup1,
    energyGroup2,
    report1,
    report2,
    tenantAdmin,
    deviceMaintainer,
    tenantAdminToken,
    deviceMaintainerToken,
  };
}

if (require.main === module) {
  createFixtures()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Fixture creation failed:', err);
      process.exit(1);
    });
}
