import assert from 'assert';
import http from 'http';
import { io as Client, Socket as ClientSocket } from 'socket.io-client';
import jwt from 'jsonwebtoken';
import { SocketGateway } from '../gateway/socket.gateway';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { UserRole } from '../generated/prisma/client';

async function runSocketScopeTests() {
  console.log('🧪 Starting Socket Scope & Tenant Isolation Tests...');

  const ts = Date.now();

  // 1. Setup Test Tenants, Sites, Devices
  const tenant1 = await prisma.tenant.create({
    data: { id: `sock_tenant_1_${ts}`, name: `Sock Tenant 1`, email: `sock1_${ts}@test.com` },
  });
  const tenant2 = await prisma.tenant.create({
    data: { id: `sock_tenant_2_${ts}`, name: `Sock Tenant 2`, email: `sock2_${ts}@test.com` },
  });

  const site1 = await prisma.site.create({
    data: { name: `Sock Site 1 ${ts}`, tenantId: tenant1.id, isActive: true },
  });
  const site2 = await prisma.site.create({
    data: { name: `Sock Site 2 (Foreign) ${ts}`, tenantId: tenant2.id, isActive: true },
  });

  const dev1 = await prisma.device.create({
    data: { name: `Sock Dev 1`, bmsDeviceId: `DEV-SO-1-${ts}`, siteId: site1.id, category: 'ENERGY_METER', isActive: true },
  });
  const dev2 = await prisma.device.create({
    data: { name: `Sock Dev 2 (Unassigned)`, bmsDeviceId: `DEV-SO-2-${ts}`, siteId: site1.id, category: 'ENERGY_METER', isActive: true },
  });
  const devForeign = await prisma.device.create({
    data: { name: `Sock Dev Foreign`, bmsDeviceId: `DEV-SO-F-${ts}`, siteId: site2.id, category: 'ENERGY_METER', isActive: true },
  });

  // 2. Setup Test Users
  // Tenant 1 Admin (locationRestricted = false)
  const userAdmin = await prisma.user.create({
    data: {
      email: `sock_admin_${ts}@test.com`,
      name: 'Sock Admin',
      role: UserRole.ADMIN,
      tenantId: tenant1.id,
      locationRestricted: false,
    },
  });

  // Tenant 1 Device Maintainer (locationRestricted = true, mapped ONLY to dev1)
  const userMaintainer = await prisma.user.create({
    data: {
      email: `sock_maint_${ts}@test.com`,
      name: 'Sock Maintainer',
      role: UserRole.OPERATOR,
      tenantId: tenant1.id,
      locationRestricted: true,
    },
  });
  await prisma.userLocationMapping.create({
    data: { userId: userMaintainer.id, deviceId: dev1.id },
  });

  // Generate tokens
  const adminToken = jwt.sign(
    { sub: userAdmin.id, username: userAdmin.email, roles: ['ROLE_ADMIN'] },
    env.JWT_SECRET,
    { expiresIn: '1h' }
  );

  const maintainerToken = jwt.sign(
    { sub: userMaintainer.id, username: userMaintainer.email, roles: ['ROLE_OPERATOR'] },
    env.JWT_SECRET,
    { expiresIn: '1h' }
  );

  // 3. Instantiate SocketGateway
  const server = http.createServer();
  const socketGateway = new SocketGateway(server);

  // Helper to create mock socket and capture emissions
  function createMockSocket(user: any, roles: string[]) {
    const emitted: { event: string; data: any }[] = [];
    const joinedRooms: string[] = [];

    const mockSocket: any = {
      id: `sock_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      data: {
        userId: user.id,
        userEmail: user.email,
        roles,
        tenantId: user.tenantId,
        user,
      },
      join: (room: string) => {
        joinedRooms.push(room);
      },
      emit: (event: string, data: any) => {
        emitted.push({ event, data });
      },
    };

    (socketGateway as any).socketRooms.set(mockSocket.id, new Set());

    return {
      socket: mockSocket,
      joinedRooms,
      emitted,
      subscribe: async (room: string) => {
        emitted.length = 0;
        await (socketGateway as any).handleSubscribe(mockSocket, { room });
        const error = emitted.find((e) => e.event === 'error')?.data;
        const subscribed = emitted.find((e) => e.event === 'subscribed')?.data;
        return {
          success: !error && Boolean(subscribed),
          error,
          subscribed,
          joined: joinedRooms.includes(room),
        };
      },
    };
  }

  const adminClient = createMockSocket(userAdmin, ['ADMIN']);
  const maintainerClient = createMockSocket(userMaintainer, ['OPERATOR']);

  console.log('--- Test 1: Site rooms reject device-restricted users ---');
  // Device-restricted maintainer subscribing to site room must be REJECTED
  const resMaintainerSite = await maintainerClient.subscribe(`site:${site1.id}`);
  assert.strictEqual(resMaintainerSite.success, false, 'Device-restricted user subscribing to site room must fail');
  assert.strictEqual(resMaintainerSite.error?.message, 'Access denied');
  assert.strictEqual(resMaintainerSite.joined, false, 'Device-restricted user must not join site room');

  // Tenant Admin subscribing to own site room must SUCCEED
  const resAdminSite = await adminClient.subscribe(`site:${site1.id}`);
  assert.strictEqual(resAdminSite.success, true, 'Tenant admin subscribing to own site room must succeed');
  assert.strictEqual(resAdminSite.joined, true, 'Tenant admin must join site room');

  console.log('--- Test 2: Device rooms use the resolver ---');
  // Maintainer subscribing to assigned device must SUCCEED
  const resMaintainerDev1 = await maintainerClient.subscribe(`device:${dev1.id}`);
  assert.strictEqual(resMaintainerDev1.success, true, 'Maintainer subscribing to assigned dev1 must succeed');
  assert.strictEqual(resMaintainerDev1.joined, true, 'Maintainer must join dev1 room');

  // Maintainer subscribing to unassigned device must be REJECTED by resolver
  const resMaintainerDev2 = await maintainerClient.subscribe(`device:${dev2.id}`);
  assert.strictEqual(resMaintainerDev2.success, false, 'Maintainer subscribing to unassigned dev2 must fail');
  assert.strictEqual(resMaintainerDev2.error?.message, 'Access denied');
  assert.strictEqual(resMaintainerDev2.joined, false, 'Maintainer must not join dev2 room');

  console.log('--- Test 3: Cross-tenant denied ---');
  // Tenant admin subscribing to foreign site room (Tenant 2) must be REJECTED
  const resAdminForeignSite = await adminClient.subscribe(`site:${site2.id}`);
  assert.strictEqual(resAdminForeignSite.success, false, 'Cross-tenant site room subscription must be rejected');
  assert.strictEqual(resAdminForeignSite.joined, false, 'Cross-tenant site room must not be joined');

  // Tenant admin subscribing to foreign device room (Tenant 2) must be REJECTED
  const resAdminForeignDev = await adminClient.subscribe(`device:${devForeign.id}`);
  assert.strictEqual(resAdminForeignDev.success, false, 'Cross-tenant device room subscription must be rejected');
  assert.strictEqual(resAdminForeignDev.joined, false, 'Cross-tenant device room must not be joined');

  console.log('✅ All Socket Scope & Tenant Isolation Tests PASSED!');
}

runSocketScopeTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Socket tests failed:', err);
    process.exit(1);
  });
