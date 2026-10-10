import assert from 'assert';
import { resolveOrCreateRoleForFeatures } from '../modules/rbac/feature-role-converter';
import { UserRole } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { bulkImportSchema } from '../modules/user/user.dto';
import { AccountLockoutService } from '../modules/identity/infrastructure/account-lockout.service';
import { userRepository } from '../modules/user/user.repository';
import { userService } from '../modules/user/user.service';
import { accessScopeResolver } from '../modules/rbac/access-scope-resolver';
import { redis, redisKey } from '../config/redis';

async function runConcurrencyGuardTests() {
  console.log('🧪 Starting Concurrency Guard & Role Isolation Tests...\n');

  // Test 1: Two users with the same name get distinct custom roles when userIdentifier is passed
  console.log('--- Test 1: Custom role name disambiguation by userIdentifier ---');
  const role1 = await resolveOrCreateRoleForFeatures(
    'Alex Smith',
    UserRole.OPERATOR,
    null,
    { showEnergy_write: true },
    'alex.smith1@company.com'
  );

  const role2 = await resolveOrCreateRoleForFeatures(
    'Alex Smith',
    UserRole.OPERATOR,
    null,
    { showAlarm_read: true, showAlarm_write: true },
    'alex.smith2@company.com'
  );

  assert.notStrictEqual(role1.roleId, role2.roleId, 'Two users with identical names receive separate custom roles');

  const dbRole1 = await prisma.role.findUnique({
    where: { id: role1.roleId },
    include: { rolePermissions: { include: { permission: true } } },
  });
  const dbRole2 = await prisma.role.findUnique({
    where: { id: role2.roleId },
    include: { rolePermissions: { include: { permission: true } } },
  });

  assert(dbRole1?.name.includes('alex.smith1@company.com'), 'Role 1 name includes user 1 identifier');
  assert(dbRole2?.name.includes('alex.smith2@company.com'), 'Role 2 name includes user 2 identifier');

  const perms1 = dbRole1?.rolePermissions.map(rp => rp.permission.code) || [];
  const perms2 = dbRole2?.rolePermissions.map(rp => rp.permission.code) || [];

  assert(perms1.includes('energy:write'), 'Role 1 has energy:write');
  assert(!perms1.includes('alarm:write'), 'Role 1 does not leak permissions from Role 2');
  assert(perms2.includes('alarm:write'), 'Role 2 has alarm:write');
  assert(!perms2.includes('energy:write'), 'Role 2 does not leak permissions from Role 1');

  console.log('✅ Passed: Custom roles are properly isolated and protected from permission hijacking');

  // Test 2: Concurrent role resolution for same user/features (handles race without crashing)
  console.log('--- Test 2: Concurrent role creation race condition handling ---');
  const [conc1, conc2] = await Promise.all([
    resolveOrCreateRoleForFeatures(
      'Concurrent User',
      UserRole.OPERATOR,
      null,
      { showDevice_read: true },
      'concurrent@test.com'
    ),
    resolveOrCreateRoleForFeatures(
      'Concurrent User',
      UserRole.OPERATOR,
      null,
      { showDevice_read: true },
      'concurrent@test.com'
    ),
  ]);

  assert.strictEqual(conc1.roleId, conc2.roleId, 'Concurrent creations resolve to the same unique role');
  console.log('✅ Passed: Concurrent role creation race condition handled gracefully');

  // Clean up roles created in tests
  const cleanupIds = [role1.roleId, role2.roleId, conc1.roleId].filter(Boolean) as string[];
  await prisma.rolePermission.deleteMany({ where: { roleId: { in: cleanupIds } } });
  await prisma.role.deleteMany({ where: { id: { in: cleanupIds } } });

  // Test 3: Bulk import schema enforces 250 batch cap
  console.log('--- Test 3: Bulk import memory limit validation ---');
  const oversizedPayload = {
    users: Array.from({ length: 251 }, (_, i) => ({
      name: `User ${i}`,
      email: `user${i}@test.com`,
      role: UserRole.VIEWER,
    })),
  };
  const parseResult = bulkImportSchema.safeParse(oversizedPayload);
  assert(!parseResult.success, 'Schema correctly rejects batch > 250 users');
  console.log('✅ Passed: Bulk import schema caps batch size at 250 users to prevent heap exhaustion');

  // Test 4: AccountLockoutService atomically sets counter and TTL via Redis multi
  console.log('--- Test 4: Atomic Redis lockout counter and TTL ---');
  const lockoutService = new AccountLockoutService();
  const testEmail = `lockout_mem_${Date.now()}@test.com`;
  const lockoutRes = await lockoutService.recordFailedAttempt(testEmail);
  assert.strictEqual(lockoutRes.attempts, 1, 'First failed attempt recorded');

  const redisTestKey = redisKey('lockout', testEmail);
  const ttl = await redis.ttl(redisTestKey);
  assert(ttl > 0 && ttl <= 86400, 'Redis key has active 24h TTL set atomically');
  await redis.del(redisTestKey);
  console.log('✅ Passed: Redis lockout increment and TTL are atomic with no key leak');

  // Test 5: createPasswordReset prunes prior records for the user
  console.log('--- Test 5: createPasswordReset table bloat prevention ---');
  const testUser = await prisma.user.create({
    data: {
      name: 'Bloat Test User',
      email: `bloat_${Date.now()}@test.com`,
      role: UserRole.VIEWER,
      status: 'ACTIVE',
    },
  });

  const expires = new Date(Date.now() + 3600000);
  await userRepository.createPasswordReset(testUser.id, 'tok1', 'COD1', expires);
  await userRepository.createPasswordReset(testUser.id, 'tok2', 'COD2', expires);

  const resetCount = await prisma.passwordReset.count({ where: { userId: testUser.id } });
  assert.strictEqual(resetCount, 1, 'Prior password resets pruned; only latest remains');

  await prisma.passwordReset.deleteMany({ where: { userId: testUser.id } });
  await prisma.user.delete({ where: { id: testUser.id } });
  console.log('✅ Passed: Prior password reset tokens pruned, preventing table growth');

  // Test 6: Singleflight in-flight scope memoization prevents thundering herd
  console.log('--- Test 6: Singleflight in-flight scope resolution deduplication ---');
  const scopeUser = await prisma.user.create({
    data: {
      name: 'Scope Singleflight User',
      email: `singleflight_${Date.now()}@test.com`,
      role: UserRole.VIEWER,
      status: 'ACTIVE',
    },
  });

  await accessScopeResolver.invalidateUser(scopeUser.id);
  const p1 = accessScopeResolver.resolve(scopeUser.id);
  const p2 = accessScopeResolver.resolve(scopeUser.id);
  assert.strictEqual(p1, p2, 'Concurrent resolve calls share the exact same in-flight Promise');
  const [res1, res2] = await Promise.all([p1, p2]);
  assert.deepStrictEqual(res1, res2, 'Both resolve calls return consistent access scope data');
  console.log('✅ Passed: Singleflight promise memoization collapses parallel queries to 1 task');

  // Test 7: Unified transaction atomic rollback on user update with location mappings
  console.log('--- Test 7: Unified transaction atomic rollback on failure ---');
  const initialName = scopeUser.name;
  let txErrorCaught = false;
  try {
    await userService.updateUser(
      scopeUser.id,
      {
        name: 'Should Not Persist Name',
        locationMappings: [
          { companyId: 'non-existent-company-cuid' },
        ] as any,
      },
      { id: 'admin', role: UserRole.SUPER_ADMIN, roles: [UserRole.SUPER_ADMIN] } as any
    );
  } catch (err) {
    txErrorCaught = true;
  }

  assert(txErrorCaught, 'Invalid location mapping threw expected error');
  const userAfterFailedTx = await prisma.user.findUnique({ where: { id: scopeUser.id } });
  assert.strictEqual(userAfterFailedTx?.name, initialName, 'User name update rolled back atomically when mapping failed');
  console.log('✅ Passed: User update and location mapping commits atomically inside single transaction');

  await prisma.user.delete({ where: { id: scopeUser.id } });

  console.log('🎉 ALL CONCURRENCY & MEMORY GUARD TESTS PASSED SUCCESSFULLY!\n');
}

runConcurrencyGuardTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Test failed:', err);
    process.exit(1);
  });
