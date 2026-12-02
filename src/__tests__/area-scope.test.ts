import assert from 'node:assert/strict';
import { Request, Response, NextFunction } from 'express';
import { requirePhysicalAreaAccess, requireTenantAreaAccess } from '../common/middleware/requireScopeAccess';
import { prisma } from '../config/prisma';
import type { Prisma } from '../generated/prisma/client';
import { userLocationMappingRepository } from '../modules/location/user-location-mapping.repository';
import { accessScopeResolver, AccessScope } from '../modules/rbac/access-scope-resolver';
import { AreaRepository } from '../modules/area/area.repository';
import { TelemetryRepository } from '../modules/telemetry/telemetry.repository';

async function run() {
  const physical = requirePhysicalAreaAccess();
  const tenant = requireTenantAreaAccess();
  const caller = { id: 'synthetic-user', tenantId: 'tenant-a', companyId: 'company-a' };
  const scope: AccessScope = {
    all: false,
    operationalSiteIds: [1],
    navSiteIds: [1],
    assetIds: [],
    deviceIds: [100],
  };
  async function check(
    guard: typeof physical,
    params: Record<string, string>,
    user = caller as typeof caller & { roles?: string[] },
  ) {
    let failure: { code: string } | undefined;
    const next: NextFunction = error => { failure = error; };
    await guard({ params, user } as unknown as Request, {} as Response, next);
    return failure?.code;
  }

  accessScopeResolver.resolve = async () => scope;
  userLocationMappingRepository.getPhysicalAreaContext = async (areaId, tenantId, companyId, options) => {
    assert.deepEqual([tenantId, companyId], [caller.tenantId, caller.companyId]);
    const siteId = areaId === 10 ? 1 : 2;
    if (options?.siteId !== siteId) return null;
    return { siteId, deviceIds: [100, 200] };
  };
  assert.equal(await check(physical, { siteId: '1', areaId: '10' }), undefined);
  assert.equal(await check(physical, { siteId: '2', areaId: '10' }), 'FORBIDDEN_AREA_ACCESS');
  assert.equal(await check(physical, { siteId: '2', areaId: '20' }), 'AREA_ACCESS_DENIED');
  assert.equal(await check(physical, { siteId: '1', areaId: 'tenant-area-a' }), 'INVALID_AREA_ID');

  userLocationMappingRepository.getTenantAreaContext = async id => {
    if (id === 'tenant-area-a') return { tenantId: 'tenant-a', zoneId: 'zone-a', tenant: { companyId: 'company-a' } };
    if (id === 'tenant-area-b') return { tenantId: 'tenant-b', zoneId: 'zone-b', tenant: { companyId: 'company-b' } };
    return null;
  };
  let authorizedTenantArea = '';
  accessScopeResolver.assertAccess = async (_user, resource) => {
    assert.equal(resource.type, 'tenantArea');
    authorizedTenantArea = String(resource.id);
  };
  assert.equal(await check(tenant, { areaId: 'tenant-area-a', tenantId: 'tenant-a', zoneId: 'zone-a' }), undefined);
  assert.equal(authorizedTenantArea, 'tenant-area-a');
  assert.equal(await check(tenant, { areaId: 'tenant-area-b' }), 'FORBIDDEN_TENANT_AREA_ACCESS');
  assert.equal(await check(tenant, { areaId: 'tenant-area-a', tenantId: 'tenant-b' }), 'FORBIDDEN_TENANT_AREA_ACCESS');
  assert.equal(await check(tenant, { areaId: 'tenant-area-a', zoneId: 'zone-b' }, {
    ...caller, roles: ['SUPER_ADMIN'],
  }), 'FORBIDDEN_TENANT_AREA_ACCESS');

  const expectedDevices = { siteId: 1, isActive: true, id: { in: [100] } };
  prisma.area.findUnique = (async ({ where, include }: Prisma.AreaFindUniqueArgs) => {
    assert.deepEqual(where, { id: 10, siteId: 1, isActive: true, site: { isActive: true } });
    assert.deepEqual(include?.devices && typeof include.devices === 'object' ? include.devices.where : null, expectedDevices);
    return null;
  }) as unknown as typeof prisma.area.findUnique;
  prisma.area.findFirst = (async ({ where, include }: Prisma.AreaFindFirstArgs) => {
    assert.deepEqual(where, { id: 10, siteId: 1 });
    assert.deepEqual(include?.devices && typeof include.devices === 'object' ? include.devices.where : null, expectedDevices);
    return null;
  }) as unknown as typeof prisma.area.findFirst;
  await new TelemetryRepository().getAreaSummary(1, 10, scope.deviceIds);
  await new AreaRepository().findById(1, 10, scope.deviceIds);
  console.log('Physical and tenant area guard and scoped query checks passed');
}

run().then(() => process.exit(0), error => {
  console.error(error);
  process.exit(1);
});
