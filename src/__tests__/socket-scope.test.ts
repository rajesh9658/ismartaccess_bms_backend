import assert from 'assert';
import http from 'http';
import { io as Client, Socket as ClientSocket } from 'socket.io-client';
import { SocketGateway } from '../gateway/socket.gateway';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import { env } from '../config/env';
import { UserRole } from '../generated/prisma/client';
import { accessTokenRevocationKey, JwtService } from '../modules/identity/application/jwt.service';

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
    data: { name: site1.name, tenantId: tenant2.id, isActive: true },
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

  const jwtService = new JwtService();
  const adminTokens = jwtService.generateTokenPair(userAdmin.id, userAdmin.email, ['ADMIN'], []);
  const maintainerToken = jwtService.generateTokenPair(
    userMaintainer.id, userMaintainer.email, ['OPERATOR'], [],
  ).accessToken;

  // 3. Instantiate SocketGateway on actual listening server
  const server = http.createServer();
  const gateway = new SocketGateway(server, 100);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as any).port;
  const serverUrl = `http://127.0.0.1:${port}`;

  function connectClient(token: string): Promise<ClientSocket> {
    return new Promise((resolve, reject) => {
      const client = Client(serverUrl, {
        auth: { token },
        transports: ['websocket', 'polling'],
        forceNew: true,
        reconnection: false,
        timeout: 3000,
      });
      client.on('connect', () => resolve(client));
      client.on('connect_error', (err) => {
        client.disconnect();
        reject(err);
      });
    });
  }

  function subscribeRoom(client: ClientSocket, room: string): Promise<{ success: boolean; data?: any; error?: any }> {
    return new Promise((resolve) => {
      let resolved = false;
      const onSubscribed = (data: any) => {
        if (!resolved && (!data?.room || data.room === room)) {
          resolved = true;
          cleanup();
          resolve({ success: true, data });
        }
      };
      const onError = (err: any) => {
        if (!resolved) {
          resolved = true;
          cleanup();
          resolve({ success: false, error: err });
        }
      };
      const cleanup = () => {
        client.off('subscribed', onSubscribed);
        client.off('error', onError);
      };
      client.on('subscribed', onSubscribed);
      client.on('error', onError);
      client.emit('subscribe', { room });
    });
  }

  function waitForEvent(client: ClientSocket, event: string): Promise<any> {
    return new Promise((resolve, reject) => {
      const onEvent = (data: unknown) => {
        clearTimeout(timeout);
        resolve(data);
      };
      const timeout = setTimeout(() => {
        client.off(event, onEvent);
        reject(new Error(`Timed out waiting for ${event}`));
      }, 5000);
      client.once(event, onEvent);
    });
  }

  let clientMaintainer: ClientSocket | null = null;
  let clientAdmin: ClientSocket | null = null;

  try {
    clientMaintainer = await connectClient(maintainerToken);
    clientAdmin = await connectClient(adminTokens.accessToken);
    await assert.rejects(connectClient(adminTokens.refreshToken), /UNAUTHORIZED/);

    console.log('--- Test 1: Real Client: Site room rejects device-restricted user ---');
    const resMaintainerSite = await subscribeRoom(clientMaintainer, `site:${site1.id}`);
    assert.strictEqual(resMaintainerSite.success, false, 'Device-restricted user subscribing to site room must fail');
    assert.match(resMaintainerSite.error?.message || '', /Access denied/i);
    console.log('✅ Site room rejected device-restricted user:', resMaintainerSite.error?.message);

    console.log('--- Test 2: Real Client: Device room for mapped device allowed, unmapped rejected ---');
    const resMaintainerDev1 = await subscribeRoom(clientMaintainer, `device:${dev1.id}`);
    assert.strictEqual(resMaintainerDev1.success, true, 'Maintainer subscribing to assigned dev1 must succeed');
    console.log('✅ Device room allowed for assigned device:', resMaintainerDev1.data?.room);

    const resMaintainerDev2 = await subscribeRoom(clientMaintainer, `device:${dev2.id}`);
    assert.strictEqual(resMaintainerDev2.success, false, 'Maintainer subscribing to unassigned dev2 must fail');
    assert.match(resMaintainerDev2.error?.message || '', /Access denied/i);
    console.log('✅ Device room rejected for unassigned device:', resMaintainerDev2.error?.message);

    console.log('--- Test 3: Real Client: Another tenant room denied ---');
    const resAdminForeignSite = await subscribeRoom(clientAdmin, `site:${site2.id}`);
    assert.strictEqual(resAdminForeignSite.success, false, 'Cross-tenant site room subscription must be rejected');
    assert.match(resAdminForeignSite.error?.message || '', /Access denied/i);
    console.log('✅ Cross-tenant room rejected:', resAdminForeignSite.error?.message);

    const ownRoom = `site:${site1.id}`;
    const legacyRoom = `site:${site1.name}`;
    const snapshot = waitForEvent(clientAdmin, 'snapshot');
    assert((await subscribeRoom(clientAdmin, legacyRoom)).success);
    assert.strictEqual((await snapshot).data.siteId, site1.id);
    assert.strictEqual(await gateway.getRoomClients(ownRoom), 1);
    assert.strictEqual(await gateway.getRoomClients(`site:${site2.id}`), 0);

    const event = waitForEvent(clientAdmin, 'device:event');
    gateway.emitToRoom(ownRoom, 'device:event', { siteId: site1.id });
    assert.deepStrictEqual(await event, { siteId: site1.id });
    const unsubscribed = waitForEvent(clientAdmin, 'unsubscribed');
    clientAdmin.emit('unsubscribe', legacyRoom);
    await unsubscribed;
    assert.strictEqual(await gateway.getRoomClients(ownRoom), 0);
    assert((await subscribeRoom(clientAdmin, ownRoom)).success);

    const adminDisconnected = waitForEvent(clientAdmin, 'disconnect');
    await jwtService.revokeToken(adminTokens.accessToken);
    await adminDisconnected;
    await assert.rejects(connectClient(adminTokens.accessToken), /UNAUTHORIZED/);
    assert.strictEqual(await gateway.getRoomClients(ownRoom), 0);

    const maintainerDisconnected = waitForEvent(clientMaintainer, 'disconnect');
    await prisma.user.update({ where: { id: userMaintainer.id }, data: { status: 'INACTIVE' } });
    await maintainerDisconnected;
    assert.strictEqual(await gateway.getRoomClients(`device:${dev1.id}`), 0);

    const originalExpiry = env.JWT_ACCESS_EXPIRY;
    env.JWT_ACCESS_EXPIRY = '3';
    const shortLivedTokens = new JwtService().generateTokenPair(userAdmin.id, userAdmin.email, ['ADMIN'], []);
    env.JWT_ACCESS_EXPIRY = originalExpiry;
    const expiringClient = await connectClient(shortLivedTokens.accessToken);
    try {
      await waitForEvent(expiringClient, 'disconnect');
      await assert.rejects(connectClient(shortLivedTokens.accessToken), /UNAUTHORIZED/);
    } finally {
      expiringClient.disconnect();
    }

    console.log('✅ All Real Socket.IO Client Tests PASSED!');
  } finally {
    if (clientMaintainer) clientMaintainer.disconnect();
    if (clientAdmin) clientAdmin.disconnect();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await redis.del(accessTokenRevocationKey(adminTokens.accessToken));

    // Cleanup fixtures
    await prisma.userLocationMapping.deleteMany({
      where: { userId: { in: [userAdmin.id, userMaintainer.id] } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [userAdmin.id, userMaintainer.id] } },
    });
    await prisma.device.deleteMany({
      where: { id: { in: [dev1.id, dev2.id, devForeign.id] } },
    });
    await prisma.site.deleteMany({
      where: { id: { in: [site1.id, site2.id] } },
    });
    await prisma.tenant.deleteMany({
      where: { id: { in: [tenant1.id, tenant2.id] } },
    });
    console.log('✅ Socket test fixtures cleaned up cleanly');
  }
}

runSocketScopeTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Socket tests failed:', err);
    process.exit(1);
  });
