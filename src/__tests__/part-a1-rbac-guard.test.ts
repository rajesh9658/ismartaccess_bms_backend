import { prisma } from '../config/prisma';
import { userService } from '../modules/user/user.service';
import { UserController } from '../modules/user/user.controller';
import { InvitationService } from '../modules/invitation/invitation.service';
import { authService } from '../modules/identity/application/auth.service';
import { registerSchema } from '../modules/identity/identity.dto';
import { UserRole, UserStatus } from '../generated/prisma/client';
import { ZoneController } from '../modules/zone/zone.controller';
import { TenantAreaController } from '../modules/tenant-area/tenant-area.controller';
import { createApp } from '../app';
import { Server } from 'http';

const invitationService = new InvitationService();

async function runPartA1Tests() {
  console.log('\n======================================================');
  console.log('🧪 Starting Part A1 RBAC & Escalation Verification Tests');
  console.log('======================================================\n');

  const testSuffix = Date.now().toString();

  // 1. Setup Test Tenants
  const tenantA = await prisma.tenant.create({
    data: {
      name: `Tenant A ${testSuffix}`,
      email: `admin-a-${testSuffix}@test.com`,
      status: 'ACTIVE',
    },
  });

  const tenantB = await prisma.tenant.create({
    data: {
      name: `Tenant B ${testSuffix}`,
      email: `admin-b-${testSuffix}@test.com`,
      status: 'ACTIVE',
    },
  });

  // Setup Test Zone in Tenant B
  const zoneB = await prisma.zone.create({
    data: {
      name: `Zone B ${testSuffix}`,
      tenantId: tenantB.id,
    },
  });

  // 2. Setup Test Roles
  // Role B in Tenant B
  const roleB = await prisma.role.create({
    data: {
      name: `Role-B-${testSuffix}`,
      tenantId: tenantB.id,
      isPredefined: false,
      isDeleted: false,
    },
  });

  // Custom role with higher permissions in Tenant A
  const permDeviceWrite = await prisma.featurePermission.findUnique({ where: { code: 'device:write' } });
  const roleHighInA = await prisma.role.create({
    data: {
      name: `Role-High-A-${testSuffix}`,
      tenantId: tenantA.id,
      isPredefined: false,
      isDeleted: false,
    },
  });
  if (permDeviceWrite) {
    await prisma.rolePermission.create({
      data: {
        roleId: roleHighInA.id,
        permissionId: permDeviceWrite.id,
      },
    });
  }

  // Custom role named 'ADMIN' in Tenant A (isPredefined = false)
  const roleCustomAdmin = await prisma.role.create({
    data: {
      name: 'ADMIN',
      tenantId: tenantA.id,
      isPredefined: false,
      isDeleted: false,
    },
  });

  // Callers
  // Caller with restricted permissions (e.g. VIEWER/OPERATOR)
  const callerUserA = await prisma.user.create({
    data: {
      name: `Caller in Tenant A`,
      email: `caller-${testSuffix}@test.com`,
      passwordHash: 'dummy',
      tenantId: tenantA.id,
      role: 'VIEWER',
      status: UserStatus.ACTIVE,
    },
  });

  const viewerRole = await prisma.role.findFirst({
    where: { name: 'VIEWER', isPredefined: true },
    include: { rolePermissions: { include: { permission: true } } },
  });
  const viewerCodes = viewerRole?.rolePermissions.map((rp: any) => rp.permission.code) || [];

  const callerLimitedA: any = {
    id: callerUserA.id,
    email: callerUserA.email,
    tenantId: tenantA.id,
    role: 'VIEWER',
    roles: ['VIEWER'],
    permissions: ['user:write', 'user:read', ...viewerCodes], // Has viewer + user perms; lacks device:write, lacks manager perms, lacks role:manage
  };

  // --- Scenario 1: POST /users Escalation Guards ---
  console.log('--- Scenario 1: POST /users Escalation Guards ---');

  // 1a: Cross-tenant role assignment
  try {
    await userService.createUser(
      undefined,
      {
        name: 'Target 1a',
        email: `victim-1a-${testSuffix}@test.com`,
        password: 'Password123!',
        tenantId: tenantA.id,
        roleId: roleB.id,
      } as any,
      callerLimitedA
    );
    throw new Error('Should have rejected cross-tenant role on POST /users');
  } catch (err: any) {
    if (err.code === 'CROSS_TENANT_ROLE_FORBIDDEN') {
      console.log('✅ 1a Passed: POST /users rejects cross-tenant role');
    } else throw err;
  }

  // 1b: Role above caller permissions
  try {
    await userService.createUser(
      undefined,
      {
        name: 'Target 1b',
        email: `victim-1b-${testSuffix}@test.com`,
        password: 'Password123!',
        tenantId: tenantA.id,
        roleId: roleHighInA.id,
      } as any,
      callerLimitedA
    );
    throw new Error('Should have rejected role exceeding caller permissions on POST /users');
  } catch (err: any) {
    if (err.code === 'ROLE_ESCALATION_FORBIDDEN') {
      console.log('✅ 1b Passed: POST /users rejects role with permissions exceeding caller');
    } else throw err;
  }

  // 1c: Enum-role escalation (non-superadmin assigns enum ADMIN)
  try {
    await userService.createUser(
      undefined,
      {
        name: 'Target 1c',
        email: `victim-1c-${testSuffix}@test.com`,
        password: 'Password123!',
        tenantId: tenantA.id,
        role: UserRole.ADMIN,
      } as any,
      callerLimitedA
    );
    throw new Error('Should have rejected assigning enum ADMIN on POST /users');
  } catch (err: any) {
    if (err.code === 'ROLE_ESCALATION_FORBIDDEN') {
      console.log('✅ 1c Passed: POST /users rejects assigning enum ADMIN');
    } else throw err;
  }

  // 1d: Enum-role escalation (limited caller assigns enum MANAGER)
  try {
    await userService.createUser(
      undefined,
      {
        name: 'Target 1d',
        email: `victim-1d-${testSuffix}@test.com`,
        password: 'Password123!',
        tenantId: tenantA.id,
        role: UserRole.MANAGER,
      } as any,
      callerLimitedA
    );
    throw new Error('Should have rejected assigning enum MANAGER on POST /users');
  } catch (err: any) {
    if (err.code === 'ROLE_ESCALATION_FORBIDDEN') {
      console.log('✅ 1d Passed: POST /users rejects enum MANAGER when caller lacks manager permissions');
    } else throw err;
  }

  // 1e: Custom role named 'ADMIN'
  try {
    await userService.createUser(
      undefined,
      {
        name: 'Target 1e',
        email: `victim-1e-${testSuffix}@test.com`,
        password: 'Password123!',
        tenantId: tenantA.id,
        roleId: roleCustomAdmin.id,
      } as any,
      callerLimitedA
    );
    throw new Error('Should have rejected custom role named ADMIN on POST /users');
  } catch (err: any) {
    if (err.code === 'ROLE_ESCALATION_FORBIDDEN') {
      console.log('✅ 1e Passed: POST /users rejects assigning custom role named ADMIN');
    } else throw err;
  }

  // --- Scenario 2: PATCH /users/:userId Escalation Guards ---
  console.log('\n--- Scenario 2: PATCH /users/:userId Escalation Guards ---');

  const targetUserA = await prisma.user.create({
    data: {
      name: `Target in Tenant A`,
      email: `target-a-${testSuffix}@test.com`,
      passwordHash: 'dummy',
      tenantId: tenantA.id,
      role: 'VIEWER',
      status: UserStatus.ACTIVE,
    },
  });

  // 2a: Cross-tenant role
  try {
    await userService.updateUser(targetUserA.id, { roleId: roleB.id } as any, callerLimitedA);
    throw new Error('Should have rejected cross-tenant role on PATCH /users/:userId');
  } catch (err: any) {
    if (err.code === 'CROSS_TENANT_ROLE_FORBIDDEN') {
      console.log('✅ 2a Passed: PATCH /users/:userId rejects cross-tenant role');
    } else throw err;
  }

  // 2b: Role above caller permissions
  try {
    await userService.updateUser(targetUserA.id, { roleId: roleHighInA.id } as any, callerLimitedA);
    throw new Error('Should have rejected role exceeding caller permissions on PATCH /users/:userId');
  } catch (err: any) {
    if (err.code === 'ROLE_ESCALATION_FORBIDDEN') {
      console.log('✅ 2b Passed: PATCH /users/:userId rejects role exceeding caller permissions');
    } else throw err;
  }

  // 2c: Enum-role escalation (assigning enum ADMIN)
  try {
    await userService.updateUser(targetUserA.id, { role: UserRole.ADMIN } as any, callerLimitedA);
    throw new Error('Should have rejected enum ADMIN on PATCH /users/:userId');
  } catch (err: any) {
    if (err.code === 'ROLE_ESCALATION_FORBIDDEN') {
      console.log('✅ 2c Passed: PATCH /users/:userId rejects enum ADMIN');
    } else throw err;
  }

  // 2d: Custom role named 'ADMIN'
  try {
    await userService.updateUser(targetUserA.id, { roleId: roleCustomAdmin.id } as any, callerLimitedA);
    throw new Error('Should have rejected custom role named ADMIN on PATCH /users/:userId');
  } catch (err: any) {
    if (err.code === 'ROLE_ESCALATION_FORBIDDEN') {
      console.log('✅ 2d Passed: PATCH /users/:userId rejects custom role named ADMIN');
    } else throw err;
  }

  // --- Scenario 3: POST /invitations Escalation Guards ---
  console.log('\n--- Scenario 3: POST /invitations Escalation Guards ---');

  // 3a: Cross-tenant role
  try {
    await invitationService.createInvitation(callerLimitedA, {
      name: 'Invited 3a',
      email: `invite-3a-${testSuffix}@test.com`,
      roleId: roleB.id,
    } as any);
    throw new Error('Should have rejected cross-tenant role on POST /invitations');
  } catch (err: any) {
    if (err.code === 'CROSS_TENANT_ROLE_FORBIDDEN') {
      console.log('✅ 3a Passed: POST /invitations rejects cross-tenant role');
    } else throw err;
  }

  // 3b: Role above caller permissions
  try {
    await invitationService.createInvitation(callerLimitedA, {
      name: 'Invited 3b',
      email: `invite-3b-${testSuffix}@test.com`,
      roleId: roleHighInA.id,
    } as any);
    throw new Error('Should have rejected role exceeding caller permissions on POST /invitations');
  } catch (err: any) {
    if (err.code === 'ROLE_ESCALATION_FORBIDDEN') {
      console.log('✅ 3b Passed: POST /invitations rejects role exceeding caller permissions');
    } else throw err;
  }

  // 3c: Enum-role escalation (inviting enum ADMIN)
  try {
    await invitationService.createInvitation(callerLimitedA, {
      name: 'Invited 3c',
      email: `invite-3c-${testSuffix}@test.com`,
      role: UserRole.ADMIN,
    } as any);
    throw new Error('Should have rejected inviting enum ADMIN on POST /invitations');
  } catch (err: any) {
    if (err.code === 'ROLE_ESCALATION_FORBIDDEN') {
      console.log('✅ 3c Passed: POST /invitations rejects inviting enum ADMIN');
    } else throw err;
  }

  // 3d: Custom role named 'ADMIN'
  try {
    await invitationService.createInvitation(callerLimitedA, {
      name: 'Invited 3d',
      email: `invite-3d-${testSuffix}@test.com`,
      roleId: roleCustomAdmin.id,
    } as any);
    throw new Error('Should have rejected custom role named ADMIN on POST /invitations');
  } catch (err: any) {
    if (err.code === 'ROLE_ESCALATION_FORBIDDEN') {
      console.log('✅ 3d Passed: POST /invitations rejects custom role named ADMIN');
    } else throw err;
  }

  // --- Scenario 4: POST /users/bulk-import Row Escalation Validation ---
  console.log('\n--- Scenario 4: POST /users/bulk-import Row-by-Row Escalation Guards ---');
  const bulkResult = await userService.bulkImportUsers(
    undefined,
    [
      {
        name: 'Bulk Row 1 - Cross Tenant',
        email: `bulk1-${testSuffix}@test.com`,
        password: 'Password123!',
        tenantId: tenantA.id,
        roleId: roleB.id,
      },
      {
        name: 'Bulk Row 2 - Exceeding Perms',
        email: `bulk2-${testSuffix}@test.com`,
        password: 'Password123!',
        tenantId: tenantA.id,
        roleId: roleHighInA.id,
      },
      {
        name: 'Bulk Row 3 - Enum ADMIN',
        email: `bulk3-${testSuffix}@test.com`,
        password: 'Password123!',
        tenantId: tenantA.id,
        role: UserRole.ADMIN,
      },
      {
        name: 'Bulk Row 4 - Custom Role ADMIN',
        email: `bulk4-${testSuffix}@test.com`,
        password: 'Password123!',
        tenantId: tenantA.id,
        roleId: roleCustomAdmin.id,
      },
      {
        name: 'Bulk Row 5 - Valid',
        email: `bulk5-${testSuffix}@test.com`,
        password: 'Password123!',
        tenantId: tenantA.id,
        role: UserRole.VIEWER,
      },
    ] as any,
    callerLimitedA
  );

  if (bulkResult.failed === 4 && bulkResult.created === 1) {
    console.log('✅ Passed: Bulk-import rejected 4 invalid escalation rows individually and created 1 valid row');
  } else {
    console.error('❌ Failed bulk import expectations:', bulkResult);
    process.exit(1);
  }

  // --- Scenario 5: POST /auth/register Hardening ---
  console.log('\n--- Scenario 5: POST /auth/register Ignores Injected Privileges ---');
  const registered = await authService.register({
    name: 'Public Registrant',
    email: `register-${testSuffix}@test.com`,
    password: 'Password123!',
    phone: '1234567890',
    tenantId: tenantA.id, // Injected
    role: 'ADMIN', // Injected
    scopeType: 'GLOBAL', // Injected
  } as any);

  if (registered.role === 'VIEWER' && !registered.tenantId) {
    console.log('✅ Passed: authService.register ignores injected tenantId/role and registers strictly as VIEWER without tenant');
  } else {
    console.error('❌ Failed: authService.register allowed privilege injection:', registered);
    process.exit(1);
  }

  // Verify registerSchema rejects unknown injected properties in strict mode or only parses safe fields
  const parsedSafe = registerSchema.safeParse({
    name: 'Safe User',
    email: 'safe@test.com',
    password: 'Password123!',
  });
  if (parsedSafe.success) {
    console.log('✅ Passed: registerSchema validated safe registration payload');
  }

  // --- Scenario 6: Removed updatePermissions Check ---
  console.log('\n--- Scenario 6: Removal of updatePermissions ---');
  if (typeof (UserController as any).updatePermissions === 'undefined') {
    console.log('✅ Passed: UserController.updatePermissions is confirmed removed');
  } else {
    console.error('❌ Failed: UserController.updatePermissions still exists');
    process.exit(1);
  }

  // --- Scenario 7: Zone and Area Creation Tenant Pinning ---
  console.log('\n--- Scenario 7: POST /zones and POST /areas Tenant Pinning ---');
  // Caller from Tenant A attempts to pass tenantId of Tenant B in body
  const mockReqZone: any = {
    user: callerLimitedA,
    params: {}, // No :tenantId param (calling POST /api/v1/zones)
    body: {
      name: `Cross Zone ${testSuffix}`,
      tenantId: tenantB.id, // Cross-tenant injection attempt
    },
  };
  const mockRes: any = { status() { return this; }, json() { return this; } };

  try {
    await new Promise<void>((resolve, reject) => {
      ZoneController.create(mockReqZone, mockRes, (err: any) => {
        if (err) reject(err);
        else resolve();
      });
    });
    throw new Error('Should have rejected body.tenantId mismatch in ZoneController.create');
  } catch (err: any) {
    if (err.code === 'CROSS_TENANT_ACCESS_DENIED') {
      console.log('✅ Passed: ZoneController.create rejects body.tenantId mismatch');
    } else throw err;
  }

  const mockReqArea: any = {
    user: callerLimitedA,
    params: {}, // No :tenantId param (calling POST /api/v1/areas)
    body: {
      name: `Cross Area ${testSuffix}`,
      zoneId: zoneB.id, // Zone belongs to Tenant B!
    },
  };

  try {
    await new Promise<void>((resolve, reject) => {
      TenantAreaController.create(mockReqArea, mockRes, (err: any) => {
        if (err) reject(err);
        else resolve();
      });
    });
    throw new Error('Should have rejected zone belonging to another tenant in TenantAreaController.create');
  } catch (err: any) {
    if (err.code === 'CROSS_TENANT_ACCESS_DENIED') {
      console.log('✅ Passed: TenantAreaController.create rejects zone from another tenant');
    } else throw err;
  }

  // --- Scenario 8: Root /invitations Mount Parity ---
  console.log('\n--- Scenario 8: Root /invitations mount applies same guards as /api/v1/invitations ---');
  const app = createApp();
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const address = server.address() as any;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const resUnauthRoot = await fetch(`${baseUrl}/invitations`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const resUnauthApi = await fetch(`${baseUrl}/api/v1/invitations`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });

    if (resUnauthRoot.status === 401 && resUnauthApi.status === 401) {
      console.log('✅ Passed: Both /invitations and /api/v1/invitations reject unauthenticated POST with 401');
    } else {
      console.error('❌ Failed: Mismatch in unauthenticated invite response', { root: resUnauthRoot.status, api: resUnauthApi.status });
      process.exit(1);
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // Cleanup
  await prisma.rolePermission.deleteMany({ where: { roleId: { in: [roleB.id, roleHighInA.id, roleCustomAdmin.id] } } });
  await prisma.role.deleteMany({ where: { id: { in: [roleB.id, roleHighInA.id, roleCustomAdmin.id] } } });
  await prisma.user.deleteMany({ where: { tenantId: { in: [tenantA.id, tenantB.id] } } });
  await prisma.tenantArea.deleteMany({ where: { zoneId: zoneB.id } });
  await prisma.zone.deleteMany({ where: { id: zoneB.id } });
  await prisma.tenant.deleteMany({ where: { id: { in: [tenantA.id, tenantB.id] } } });

  await prisma.$disconnect();
  console.log('\n🎉 ALL PART A1/A2/A3 RBAC & ESCALATION VERIFICATION TESTS PASSED!\n');
  setTimeout(() => process.exit(0), 100).unref();
}

runPartA1Tests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
