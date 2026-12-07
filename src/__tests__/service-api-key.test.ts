import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { ServiceIdentity, TenantStatus, UserRole, UserStatus } from '../generated/prisma/client';
import { createApp } from '../app';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import { extractAllRoutes } from '../modules/rbac/matrix-generator';
import { ALL_SERVICE_ENDPOINT_POLICIES } from '../modules/service-auth/service-access.policy';
import { JwtService } from '../modules/identity/application/jwt.service';
import { userRepository } from '../modules/user/user.repository';
import { permissionResolver } from '../modules/rbac/permission-resolver';
import { accessScopeResolver } from '../modules/rbac/access-scope-resolver';
import { userLocationMappingRepository } from '../modules/location/user-location-mapping.repository';
import { LocationRepository } from '../modules/location/location.repository';
import { SiteRepository } from '../modules/site/site.repository';
import { AqiDeviationService } from '../modules/aqi-deviation/aqi-deviation.service';
import { CommandService } from '../modules/command/command.service';
import { redactLogValue } from '../common/utils/log-redaction';

interface StoredKeyRow {
  id: string;
  userId: string;
  name: string;
  key: string;
  hash: string;
  serviceIdentity: ServiceIdentity | null;
  tenantId: string | null;
  siteIds: number[];
  allTenantSites: boolean;
  permissions: string[];
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  rotatedFromId: string | null;
  revokedAt: Date | null;
  revokedById: string | null;
  revokeReason: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

async function invokeApp(
  app: ReturnType<typeof createApp>,
  method: string,
  url: string,
  headers: Record<string, string> = {},
  body?: Record<string, unknown>
): Promise<{ statusCode: number; body: any }> {
  return new Promise((resolve, reject) => {
    const reqHeaders: Record<string, string> = { host: 'localhost', ...headers };
    if (body !== undefined) {
      reqHeaders['content-type'] = 'application/json';
    }

    const req = Object.assign(new EventEmitter(), {
      method,
      url,
      originalUrl: url,
      headers: reqHeaders,
      body: body ?? {},
      socket: { remoteAddress: '127.0.0.1' },
      readableEnded: true,
    });

    let statusCode = 200;
    const resHeaders: Record<string, string> = {};
    const chunks: Buffer[] = [];

    const res = Object.assign(new EventEmitter(), {
      statusCode: 200,
      status(code: number) {
        statusCode = code;
        this.statusCode = code;
        return this;
      },
      setHeader(name: string, value: string) {
        resHeaders[name.toLowerCase()] = String(value);
        return this;
      },
      getHeader(name: string) {
        return resHeaders[name.toLowerCase()];
      },
      removeHeader(name: string) {
        delete resHeaders[name.toLowerCase()];
      },
      json(payload: unknown) {
        resolve({ statusCode: this.statusCode ?? statusCode, body: payload });
        return this;
      },
      send(payload: unknown) {
        if (typeof payload === 'string') {
          try {
            resolve({ statusCode: this.statusCode ?? statusCode, body: JSON.parse(payload) });
          } catch {
            resolve({ statusCode: this.statusCode ?? statusCode, body: payload });
          }
        } else {
          resolve({ statusCode: this.statusCode ?? statusCode, body: payload });
        }
        return this;
      },
      write(chunk: Buffer | string) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        return true;
      },
      end(chunk?: Buffer | string) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        const raw = Buffer.concat(chunks).toString('utf8');
        try {
          resolve({ statusCode: this.statusCode ?? statusCode, body: raw ? JSON.parse(raw) : {} });
        } catch {
          resolve({ statusCode: this.statusCode ?? statusCode, body: { raw } });
        }
        return this;
      },
    });

    app(req as any, res as any, (err?: unknown) => {
      if (err) reject(err);
    });
  });
}

async function run() {
  const jwtService = new JwtService();
  const app = createApp();

  // In-memory synthetic multi-tenant fixture state
  const tenants = new Map<string, { id: string; companyId: string; name: string; status: TenantStatus; deletedAt: Date | null }>([
    ['tenant-a', { id: 'tenant-a', companyId: 'comp-1', name: 'Tenant A', status: TenantStatus.ACTIVE, deletedAt: null }],
    ['tenant-b', { id: 'tenant-b', companyId: 'comp-2', name: 'Tenant B', status: TenantStatus.ACTIVE, deletedAt: null }],
  ]);

  const sites = new Map<number, { id: number; name: string; tenantId: string; zoneId: string | null; areaId: string | null; isActive: boolean; sochiotLocationId: number | null }>([
    [10, { id: 10, name: 'Site A-10', tenantId: 'tenant-a', zoneId: 'zone-a1', areaId: null, isActive: true, sochiotLocationId: 1010 }],
    [11, { id: 11, name: 'Site A-11', tenantId: 'tenant-a', zoneId: 'zone-a1', areaId: null, isActive: true, sochiotLocationId: 1011 }],
    [20, { id: 20, name: 'Site B-20', tenantId: 'tenant-b', zoneId: 'zone-b1', areaId: null, isActive: true, sochiotLocationId: 2020 }],
  ]);

  const devices = new Map<number, { id: number; siteId: number; name: string; isActive: boolean }>([
    [100, { id: 100, siteId: 10, name: 'Controller A10', isActive: true }],
    [200, { id: 200, siteId: 20, name: 'Controller B20', isActive: true }],
  ]);

  const users = new Map<string, any>([
    [
      'admin-a',
      {
        id: 'admin-a',
        name: 'Tenant A Admin',
        email: 'admin-a@tenant-a.local',
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
        deletedAt: null,
        tenantId: 'tenant-a',
        companyId: 'comp-1',
        sochiotUserId: null,
        locationRestricted: false,
      },
    ],
    [
      'restricted-admin-a',
      {
        id: 'restricted-admin-a',
        name: 'Restricted Site 10 Manager',
        email: 'mgr-10@tenant-a.local',
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
        deletedAt: null,
        tenantId: 'tenant-a',
        companyId: 'comp-1',
        sochiotUserId: null,
        locationRestricted: true,
      },
    ],
  ]);

  const keyStore = new Map<string, StoredKeyRow>();
  let keySeq = 0;

  // Stub Prisma models used by ApiKeyRepository & transactions
  const apiKeyDelegate = {
    findUnique: async ({ where }: any) => {
      let row: StoredKeyRow | undefined;
      if (where.id) row = keyStore.get(where.id);
      else if (where.hash) row = [...keyStore.values()].find((r) => r.hash === where.hash);
      else if (where.key) row = [...keyStore.values()].find((r) => r.key === where.key);
      if (!row) return null;
      return {
        ...row,
        tenant: row.tenantId ? tenants.get(row.tenantId) ?? null : null,
        user: users.get(row.userId) ?? null,
      };
    },
    findFirst: async ({ where }: any) => {
      const row = [...keyStore.values()].find((r) => r.key === where.key && (where.serviceIdentity === undefined || r.serviceIdentity === where.serviceIdentity));
      if (!row) return null;
      return {
        ...row,
        tenant: row.tenantId ? tenants.get(row.tenantId) ?? null : null,
        user: users.get(row.userId) ?? null,
      };
    },
    findMany: async ({ where }: any) => {
      return [...keyStore.values()]
        .filter((r) => {
          if (where?.tenantId && r.tenantId !== where.tenantId) return false;
          if (where?.serviceIdentity && r.serviceIdentity !== where.serviceIdentity) return false;
          if (where?.isActive !== undefined && r.isActive !== where.isActive) return false;
          if (where?.revokedAt === null && r.revokedAt !== null) return false;
          return true;
        })
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    },
    create: async ({ data }: any) => {
      const id = `key_${++keySeq}`;
      const now = new Date();
      const row: StoredKeyRow = {
        id,
        userId: data.userId,
        name: data.name,
        key: data.key,
        hash: data.hash,
        serviceIdentity: data.serviceIdentity ?? null,
        tenantId: data.tenantId ?? null,
        siteIds: Array.isArray(data.siteIds) ? [...data.siteIds] : [],
        allTenantSites: Boolean(data.allTenantSites),
        permissions: Array.isArray(data.permissions) ? [...data.permissions] : [],
        expiresAt: data.expiresAt ?? null,
        lastUsedAt: null,
        rotatedFromId: data.rotatedFromId ?? null,
        revokedAt: null,
        revokedById: null,
        revokeReason: null,
        isActive: data.isActive ?? true,
        createdAt: now,
        updatedAt: now,
      };
      keyStore.set(id, row);
      return { ...row };
    },
    update: async ({ where, data }: any) => {
      const row = keyStore.get(where.id);
      if (!row) throw new Error('Missing key row');
      Object.assign(row, data, { updatedAt: new Date() });
      return { ...row };
    },
  };

  Object.assign(prisma, {
    apiKey: apiKeyDelegate,
    tenant: {
      findUnique: async ({ where }: any) => tenants.get(where.id) ?? null,
    },
    $transaction: async (fn: (tx: any) => Promise<any>) => fn({ apiKey: apiKeyDelegate }),
  });

  // Stub RBAC, Redis, Location, Site, and downstream stubs cleanly without touching real DB/Redis
  const redisCache = new Map<string, string>();
  Object.assign(redis, {
    get: async (k: string) => redisCache.get(k) ?? null,
    set: async (k: string, v: string) => {
      redisCache.set(k, v);
      return 'OK';
    },
    del: async (k: string) => {
      redisCache.delete(k);
      return 1;
    },
  });

  Object.assign(jwtService, {
    isTokenRevoked: async () => false,
  });
  Object.assign(userRepository, {
    findById: async (id: string) => users.get(id) ?? null,
  });

  // Ensure authenticate uses non-revoked JWTs in offline test without Redis
  const origIsRevoked = JwtService.prototype.isTokenRevoked;
  JwtService.prototype.isTokenRevoked = async () => false;

  const origPermResolve = permissionResolver.resolve.bind(permissionResolver);
  permissionResolver.resolve = async (userId: string) => {
    if (userId.startsWith('svc:')) return origPermResolve(userId);
    if (userId === 'admin-a') return ['role:manage', 'site:read', 'device:read', 'device:write', 'device:control', 'aqi:read'];
    if (userId === 'restricted-admin-a') return ['role:manage', 'site:read', 'device:read'];
    return ['site:read', 'device:read'];
  };

  const origComputeScope = (accessScopeResolver as any).computeScope.bind(accessScopeResolver);
  (accessScopeResolver as any).executeResolve = async (userId: string) => {
    if (userId.startsWith('svc:')) return origComputeScope(userId);
    if (userId === 'restricted-admin-a') {
      return { all: false, operationalSiteIds: [10], navSiteIds: [10], assetIds: null, deviceIds: null };
    }
    return { all: false, operationalSiteIds: null, navSiteIds: [10, 11], assetIds: null, deviceIds: null };
  };

  Object.assign(userLocationMappingRepository, {
    getActiveSiteIdsByTenant: async (tenantId: string) =>
      [...sites.values()].filter((s) => s.tenantId === tenantId && s.isActive).map((s) => s.id),
    getActiveSite: async (siteId: number, tenantId?: string) => {
      const s = sites.get(siteId);
      if (!s || !s.isActive) return null;
      if (tenantId && s.tenantId !== tenantId) return null;
      return { id: s.id, name: s.name, tenantId: s.tenantId, zoneId: s.zoneId, areaId: s.areaId };
    },
    getDeviceContext: async (deviceId: number, tenantId?: string) => {
      const d = devices.get(deviceId);
      if (!d || !d.isActive) return null;
      const s = sites.get(d.siteId);
      if (!s || !s.isActive) return null;
      if (tenantId && s.tenantId !== tenantId) return null;
      return { id: d.id, siteId: s.id, assetId: null, areaId: null, tenantId: s.tenantId };
    },
  });

  Object.assign(LocationRepository.prototype, {
    getHierarchyData: async (tenantId?: string) => {
      const t = tenantId ? tenants.get(tenantId) : null;
      if (!t) return [];
      const tSites = [...sites.values()]
        .filter((s) => s.tenantId === t.id && s.isActive)
        .map((s) => ({ id: s.id, name: s.name, sochiotLocationId: s.sochiotLocationId, address: null, city: null, assets: [] }));
      return [{ id: t.id, name: t.name, companyId: t.companyId, company: { id: t.companyId, name: 'Comp', code: 'C1' }, zones: [], sites: tSites }];
    },
  });

  Object.assign(SiteRepository.prototype, {
    findAccessibleSites: async (scope: { siteIds?: number[]; tenantIds?: string[] }) => {
      return [...sites.values()].filter((s) => {
        if (scope.siteIds && !scope.siteIds.includes(s.id)) return false;
        if (scope.tenantIds && !scope.tenantIds.includes(s.tenantId)) return false;
        return true;
      });
    },
    findById: async (siteId: number) => sites.get(siteId) ?? null,
  });

  Object.assign(AqiDeviationService.prototype, {
    getLatestRange: async (siteId: number) => ({ siteId, minTemp: 4, maxTemp: 6 }),
  });

  Object.assign(CommandService.prototype, {
    sendCommand: async (_siteId: number, deviceId: number, input: any) => ({ id: 1, deviceId, ...input, status: 'SENT' }),
  });

  // Mint human JWT tokens for Tenant A admin & restricted manager
  const adminToken = jwtService.generateAccessToken({ sub: 'admin-a', email: 'admin-a@tenant-a.local', roles: ['ADMIN'], permissions: [] });
  const restrictedMgrToken = jwtService.generateAccessToken({ sub: 'restricted-admin-a', email: 'mgr-10@tenant-a.local', roles: ['ADMIN'], permissions: [] });

  // =========================================================================
  // 1. Admin Key Lifecycle & Manager Scope Restrictions
  // =========================================================================

  // Restricted manager cannot issue key for site 11 or allTenantSites or device:write
  const deniedSiteGrant = await invokeApp(
    app,
    'POST',
    '/api/v1/api-keys',
    { authorization: `Bearer ${restrictedMgrToken}` },
    { name: 'Out of scope', serviceIdentity: 'CONFIG_ENGINE', siteIds: [11], permissions: ['site:read'] }
  );
  assert.equal(deniedSiteGrant.statusCode, 403);

  const deniedTenantWide = await invokeApp(
    app,
    'POST',
    '/api/v1/api-keys',
    { authorization: `Bearer ${restrictedMgrToken}` },
    { name: 'Tenant wide denied', serviceIdentity: 'CONFIG_ENGINE', allTenantSites: true, permissions: ['site:read'] }
  );
  assert.equal(deniedTenantWide.statusCode, 403);

  const deniedPrivEsc = await invokeApp(
    app,
    'POST',
    '/api/v1/api-keys',
    { authorization: `Bearer ${restrictedMgrToken}` },
    { name: 'Write esc denied', serviceIdentity: 'CONFIG_ENGINE', siteIds: [10], permissions: ['device:write'] }
  );
  assert.equal(deniedPrivEsc.statusCode, 403);

  // Tenant A admin cannot issue key for Tenant B or cross-tenant site 20 or disallowed scope for CONFIG_ENGINE
  const deniedCrossTenant = await invokeApp(
    app,
    'POST',
    '/api/v1/api-keys',
    { authorization: `Bearer ${adminToken}` },
    { name: 'Cross tenant', tenantId: 'tenant-b', serviceIdentity: 'CONFIG_ENGINE', siteIds: [20], permissions: ['site:read'] }
  );
  assert.equal(deniedCrossTenant.statusCode, 403);

  const deniedForeignSite = await invokeApp(
    app,
    'POST',
    '/api/v1/api-keys',
    { authorization: `Bearer ${adminToken}` },
    { name: 'Foreign site', serviceIdentity: 'CONFIG_ENGINE', siteIds: [20], permissions: ['site:read'] }
  );
  assert.equal(deniedForeignSite.statusCode, 403);

  const deniedServiceCapability = await invokeApp(
    app,
    'POST',
    '/api/v1/api-keys',
    { authorization: `Bearer ${adminToken}` },
    { name: 'Disallowed control', serviceIdentity: 'CONFIG_ENGINE', siteIds: [10], permissions: ['device:control'] }
  );
  assert.equal(deniedServiceCapability.statusCode, 400);

  // Issue valid read-only CONFIG_ENGINE key for Tenant A, Site 10
  const issuedConfigRead = await invokeApp(
    app,
    'POST',
    '/api/v1/api-keys',
    { authorization: `Bearer ${adminToken}` },
    {
      name: 'Config Engine Site 10 Read',
      serviceIdentity: 'CONFIG_ENGINE',
      siteIds: [10],
      permissions: ['site:read', 'device:read'],
    }
  );
  assert.equal(issuedConfigRead.statusCode, 201);
  const configReadKeyId: string = issuedConfigRead.body.data.id;
  const configReadSecret: string = issuedConfigRead.body.data.secret;
  assert(configReadSecret.startsWith('bms_cfg_'));

  // Secret stored hashed only; list hides secret/hash; log redaction masks secret
  const rawRow = keyStore.get(configReadKeyId)!;
  assert.notEqual(rawRow.hash, configReadSecret);
  assert.equal(rawRow.hash, crypto.createHash('sha256').update(configReadSecret).digest('hex'));
  const redactedObj = redactLogValue({
    message: `failed header=${configReadSecret}`,
    headers: { 'x-api-key': configReadSecret },
    customApiKey: configReadSecret,
  }) as any;
  assert.equal(redactedObj.headers, '[redacted]');
  assert.equal(redactedObj.customApiKey, '[redacted]');
  assert(!redactedObj.message.includes(configReadSecret));
  assert(!(redactLogValue(`secret ${configReadSecret}`) as string).includes(configReadSecret));

  const listed = await invokeApp(app, 'GET', '/api/v1/api-keys', { authorization: `Bearer ${adminToken}` });
  assert.equal(listed.statusCode, 200);
  assert.equal(listed.body.data.length, 1);
  assert.equal(listed.body.data[0].secret, undefined);
  assert.equal(listed.body.data[0].hash, undefined);

  // =========================================================================
  // 2. Real End-to-End Location, Site, Cross-Tenant & Read-vs-Write Enforcement
  // =========================================================================

  // Location tree resolves ONLY assigned Tenant A Site 10 (not unassigned Site 11 or Tenant B Site 20)
  const locRes = await invokeApp(app, 'GET', '/api/v1/locations/tree', { 'x-api-key': configReadSecret });
  assert.equal(locRes.statusCode, 200);
  const tenantNode = locRes.body.data[0];
  assert.equal(tenantNode.id, 'tenant-a');
  assert.deepEqual(tenantNode.children.map((c: any) => c.id), ['10']);

  // Cross-tenant query override rejected with 403
  const crossTenantLoc = await invokeApp(app, 'GET', '/api/v1/locations/tree?tenantId=tenant-b', { 'x-api-key': configReadSecret });
  assert.equal(crossTenantLoc.statusCode, 403);

  // Assigned Site 10 readable -> 200; unassigned Site 11 -> 403; foreign Tenant B Site 20 -> 403
  const readSite10 = await invokeApp(app, 'GET', '/api/v1/sites/10', { 'x-api-key': configReadSecret });
  assert.equal(readSite10.statusCode, 200);
  assert.equal(readSite10.body.data.id, 10);

  const readSite11 = await invokeApp(app, 'GET', '/api/v1/sites/11', { 'x-api-key': configReadSecret });
  assert.equal(readSite11.statusCode, 403);

  const readSite20 = await invokeApp(app, 'GET', '/api/v1/sites/20', { 'x-api-key': configReadSecret });
  assert.equal(readSite20.statusCode, 403);

  // Read-only grant cannot call write endpoint -> 403
  const writeDenied = await invokeApp(
    app,
    'PATCH',
    '/api/v1/sites/10/devices/100',
    { 'x-api-key': configReadSecret },
    { name: 'Attempted Write' }
  );
  assert.equal(writeDenied.statusCode, 403);
  assert.equal(writeDenied.body.error.code, 'INSUFFICIENT_SCOPE');

  // Deny-by-default on unapproved routes (users, api-keys, auth/me, site delete) -> 403
  assert.equal((await invokeApp(app, 'GET', '/api/v1/users', { 'x-api-key': configReadSecret })).statusCode, 403);
  assert.equal((await invokeApp(app, 'GET', '/api/v1/api-keys', { 'x-api-key': configReadSecret })).statusCode, 403);
  assert.equal((await invokeApp(app, 'GET', '/api/v1/auth/me', { 'x-api-key': configReadSecret })).statusCode, 403);
  assert.equal((await invokeApp(app, 'DELETE', '/api/v1/sites/10', { 'x-api-key': configReadSecret })).statusCode, 403);

  // Cross-service identity isolation: SCHEDULER_ENGINE & EVENT_ENGINE
  const issuedScheduler = await invokeApp(
    app,
    'POST',
    '/api/v1/api-keys',
    { authorization: `Bearer ${adminToken}` },
    { name: 'Scheduler Key', serviceIdentity: 'SCHEDULER_ENGINE', siteIds: [10], permissions: ['site:read', 'device:read', 'device:control'] }
  );
  assert.equal(issuedScheduler.statusCode, 201);
  const schedulerSecret: string = issuedScheduler.body.data.secret;

  const issuedEventEngine = await invokeApp(
    app,
    'POST',
    '/api/v1/api-keys',
    { authorization: `Bearer ${adminToken}` },
    { name: 'Event Engine Key', serviceIdentity: 'EVENT_ENGINE', siteIds: [10], permissions: ['site:read', 'device:read', 'aqi:read'] }
  );
  assert.equal(issuedEventEngine.statusCode, 201);
  const eventSecret: string = issuedEventEngine.body.data.secret;

  // CONFIG_ENGINE cannot call Scheduler command endpoint; SCHEDULER_ENGINE can; EVENT_ENGINE cannot
  assert.equal((await invokeApp(app, 'POST', '/api/v1/sites/10/devices/100/commands', { 'x-api-key': configReadSecret }, { fieldKey: 'K1', commandValue: 'ON' })).statusCode, 403);
  assert.equal((await invokeApp(app, 'POST', '/api/v1/sites/10/devices/100/commands', { 'x-api-key': eventSecret }, { fieldKey: 'K1', commandValue: 'ON' })).statusCode, 403);
  assert.equal((await invokeApp(app, 'POST', '/api/v1/sites/10/devices/100/commands', { 'x-api-key': schedulerSecret }, { fieldKey: 'K1', commandValue: 'ON' })).statusCode, 200);

  // EVENT_ENGINE can read AQI deviation range for Site 10; CONFIG_ENGINE cannot
  assert.equal((await invokeApp(app, 'GET', '/api/v1/sites/10/aqi-deviation-range', { 'x-api-key': eventSecret })).statusCode, 200);
  assert.equal((await invokeApp(app, 'GET', '/api/v1/sites/10/aqi-deviation-range', { 'x-api-key': configReadSecret })).statusCode, 403);

  // =========================================================================
  // 3. Invalid, Expired, Bounded Rotation Overlap, Revocation & Legacy Keys
  // =========================================================================

  // Invalid secret -> 401
  assert.equal((await invokeApp(app, 'GET', '/api/v1/sites/10', { 'x-api-key': 'bms_cfg_does_not_exist' })).statusCode, 401);

  // Rotate CONFIG_ENGINE key with 60s overlap -> BOTH old & new work during overlap
  const rotatedRes = await invokeApp(
    app,
    'POST',
    `/api/v1/api-keys/${configReadKeyId}/rotate`,
    { authorization: `Bearer ${adminToken}` },
    { overlapSeconds: 60 }
  );
  assert.equal(rotatedRes.statusCode, 200);
  const rotatedSecret: string = rotatedRes.body.data.secret;
  const rotatedKeyId: string = rotatedRes.body.data.id;
  assert.notEqual(rotatedSecret, configReadSecret);

  assert.equal((await invokeApp(app, 'GET', '/api/v1/sites/10', { 'x-api-key': configReadSecret })).statusCode, 200);
  assert.equal((await invokeApp(app, 'GET', '/api/v1/sites/10', { 'x-api-key': rotatedSecret })).statusCode, 200);

  // Simulate overlap expiry elapsing -> old secret returns 401 API_KEY_EXPIRED; new secret stays 200
  keyStore.get(configReadKeyId)!.expiresAt = new Date(Date.now() - 1000);
  const expiredRes = await invokeApp(app, 'GET', '/api/v1/sites/10', { 'x-api-key': configReadSecret });
  assert.equal(expiredRes.statusCode, 401);
  assert.equal(expiredRes.body.error.code, 'API_KEY_EXPIRED');
  assert.equal((await invokeApp(app, 'GET', '/api/v1/sites/10', { 'x-api-key': rotatedSecret })).statusCode, 200);

  // Rotate with overlapSeconds=0 -> immediate revocation of previous key
  const rotatedImmediate = await invokeApp(
    app,
    'POST',
    `/api/v1/api-keys/${rotatedKeyId}/rotate`,
    { authorization: `Bearer ${adminToken}` },
    { overlapSeconds: 0 }
  );
  assert.equal(rotatedImmediate.statusCode, 200);
  const thirdKeyId: string = rotatedImmediate.body.data.id;
  const thirdSecret: string = rotatedImmediate.body.data.secret;
  assert.equal((await invokeApp(app, 'GET', '/api/v1/sites/10', { 'x-api-key': rotatedSecret })).statusCode, 401);
  assert.equal((await invokeApp(app, 'GET', '/api/v1/sites/10', { 'x-api-key': thirdSecret })).statusCode, 200);

  // Revoke third key explicitly -> returns 401 API_KEY_REVOKED
  const revokeRes = await invokeApp(
    app,
    'POST',
    `/api/v1/api-keys/${thirdKeyId}/revoke`,
    { authorization: `Bearer ${adminToken}` },
    { reason: 'Decommissioned' }
  );
  assert.equal(revokeRes.statusCode, 200);
  const revokedCall = await invokeApp(app, 'GET', '/api/v1/sites/10', { 'x-api-key': thirdSecret });
  assert.equal(revokedCall.statusCode, 401);
  assert.equal(revokedCall.body.error.code, 'API_KEY_REVOKED');

  // Legacy non-service API key continues working seamlessly
  const legacyIssued = await invokeApp(
    app,
    'POST',
    '/api/v1/api-keys',
    { authorization: `Bearer ${adminToken}` },
    { name: 'Legacy Admin Tooling Key', permissions: ['site:read'] }
  );
  assert.equal(legacyIssued.statusCode, 201);
  assert.equal((await invokeApp(app, 'GET', '/api/v1/sites/10', { 'x-api-key': legacyIssued.body.data.secret })).statusCode, 200);

  // Every declared SERVICE_ENDPOINT_POLICY maps to a mounted Express route carrying requireServiceAccess(policy.id)
  const norm = (p: string) => p.replace(/:[^/]+/g, ':p');
  const mounted = extractAllRoutes();
  for (const policy of ALL_SERVICE_ENDPOINT_POLICIES) {
    const match = mounted.find(
      (r) => r.method === policy.method && norm(r.path) === norm(policy.pathPattern)
    );
    assert(match, `Missing mounted Express route for service policy ${policy.id} (${policy.method} ${policy.pathPattern})`);
    assert(
      match.guardMiddlewares.some((g) => (g as any).servicePolicyId === policy.id),
      `Route ${policy.method} ${policy.pathPattern} must mount requireServiceAccess('${policy.id}')`
    );
  }

  JwtService.prototype.isTokenRevoked = origIsRevoked;
  console.log('Service API key lifecycle, Location ownership, scope enforcement, rotation, revocation and parity checks passed');
}

run().then(() => process.exit(0), (err) => {
  console.error(err);
  process.exit(1);
});
