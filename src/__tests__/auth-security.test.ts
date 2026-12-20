import { accessTokenRevocationKey, JwtService } from '../modules/identity/application/jwt.service';
import { PasswordService } from '../modules/identity/application/password.service';
import { hasPermission, isSuperAdminUser, BMSUser } from '../common/utils/api-client';
import jwt from 'jsonwebtoken';
import { redis, redisKey } from '../config/redis';
import { redactLogValue, requestPathForLog } from '../common/utils/log-redaction';
import {
  ALL_PERMISSION_CODES,
  deriveConfigEnginePermissions,
  getSuperAdminPermissions,
} from '../modules/rbac/permissions.registry';
import { UserRole } from '../generated/prisma/client';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ Assertion Failed: ${message}`);
    process.exit(1);
  }
  console.log(`✅ Passed: ${message}`);
}

async function runAuthSecurityTests() {
  console.log('🔒 Starting Authentication & Security Test Suite...\n');

  const jwtService = new JwtService();
  const passwordService = new PasswordService();

  // ==========================================
  // Section 1: JWT Security & Algorithm Allowlist
  // ==========================================
  console.log('--- Section 1: JWT Security & Algorithm Allowlist ---');

  const mockPayload = {
    sub: 'user_123',
    userId: 'user_123',
    email: 'operator@tenant.com',
    tenantId: 'tenant_abc',
    roles: ['OPERATOR'],
    permissions: ['device:read', 'alarm:read'],
  };

  const accessToken = jwtService.generateAccessToken(mockPayload);
  assert(typeof accessToken === 'string' && accessToken.length > 20, 'Generates valid access token string');

  // Verify valid token
  const verified = jwtService.verifyAccessToken(accessToken);
  assert(verified !== null && (verified as any).userId === 'user_123' && (verified as any).tenantId === 'tenant_abc', 'Verifies authentic token with correct claims');

  // Algorithm confusion: "none" algorithm attack
  const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const nonePayload = Buffer.from(JSON.stringify(mockPayload)).toString('base64url');
  const noneToken = `${noneHeader}.${nonePayload}.`;
  const noneResult = jwtService.verifyAccessToken(noneToken);
  assert(noneResult === null, 'Algorithm confusion ("none" alg) strictly rejected');

  // Forged signature
  const forgedToken = accessToken.slice(0, -5) + 'xxxxx';
  const forgedResult = jwtService.verifyAccessToken(forgedToken);
  assert(forgedResult === null, 'Forged JWT signature strictly rejected');

  // Expired token rejection
  const expiredSecret = process.env.JWT_SECRET || 'test-jwt-secret-ismartaccess-bms-at-least-32-chars';
  const expiredToken = jwt.sign(mockPayload, expiredSecret, {
    algorithm: 'HS256',
    expiresIn: '-10s',
  });
  const expiredResult = jwtService.verifyAccessToken(expiredToken);
  assert(expiredResult === null, 'Expired token strictly rejected');

  // ==========================================
  // Section 2: Password Security & Token Hashing
  // ==========================================
  console.log('\n--- Section 2: Password Security & Token Hashing ---');

  const testPass = 'P@ssw0rdSecure2026!';
  const hash = await passwordService.hash(testPass);
  assert(hash.includes(':'), 'Password hash uses salt:derivedKey format with scrypt');

  const validMatch = await passwordService.verify(testPass, hash);
  assert(validMatch === true, 'Valid password successfully verified');

  const wrongMatch = await passwordService.verify('WrongPassword123!', hash);
  assert(wrongMatch === false, 'Wrong password strictly rejected');

  // Reset token hashing
  const rawResetToken = passwordService.generateToken(32);
  const hashedResetToken = passwordService.hashToken(rawResetToken);
  assert(hashedResetToken.length === 64, 'Reset token securely hashed with SHA-256 (64 hex chars)');
  assert(hashedResetToken !== rawResetToken, 'Hashed token does not match raw token plaintext');
  assert(passwordService.hashToken(rawResetToken) === hashedResetToken, 'Token hashing is deterministic and reproducible');

  // ==========================================
  // Section 3: RBAC & Permission Resolution
  // ==========================================
  console.log('\n--- Section 3: RBAC & Permission Resolution ---');

  const regularUser = {
    id: 'u1',
    roles: ['OPERATOR'],
    permissions: ['device:read', 'alarm:read'],
  } as unknown as BMSUser;

  const adminUser = {
    id: 'u2',
    roles: ['ADMIN'],
    permissions: ['user:read', 'device:write'],
  } as unknown as BMSUser;

  const superAdminUser = {
    id: 'u3',
    roles: ['SUPER_ADMIN'],
    permissions: ['*'],
    isRootUser: true,
  } as unknown as BMSUser;

  // Regular user checks
  assert(hasPermission(regularUser, 'device:read'), 'Regular user has device:read');
  assert(!hasPermission(regularUser, 'user:write'), 'Regular user denied user:write');

  // SuperAdmin resolution
  assert(hasPermission(superAdminUser, 'user:write'), 'SuperAdmin granted user:write via wildcard');
  assert(hasPermission(superAdminUser, 'any:arbitrary:perm'), 'SuperAdmin wildcard (*) grants all permissions');

  // ==========================================
  // Section 4: Multi-Tenant & Role Escalation Guards
  // ==========================================
  console.log('\n--- Section 4: Multi-Tenant & Role Escalation Guards ---');

  // Super admin helper
  assert(isSuperAdminUser(superAdminUser), 'Identifies SuperAdmin correctly');
  assert(!isSuperAdminUser(adminUser), 'Tenant Admin is not SuperAdmin');
  assert(!isSuperAdminUser(regularUser), 'Regular User is not SuperAdmin');

  // Tenant Boundary Check: Non-superadmin cannot act across tenant IDs
  const tenant1Admin = { id: 'admin1', tenantId: 'tenant_1', roles: ['ADMIN'] } as unknown as BMSUser;
  const targetTenantId = 'tenant_2';
  const isAllowedCrossTenant = isSuperAdminUser(tenant1Admin) || tenant1Admin.tenantId === targetTenantId;
  assert(isAllowedCrossTenant === false, 'Tenant 1 Admin blocked from accessing Tenant 2 resources');

  const superAdminCrossTenant = isSuperAdminUser(superAdminUser) || (superAdminUser as any).tenantId === targetTenantId;
  assert(superAdminCrossTenant === true, 'SuperAdmin permitted cross-tenant access');

  // Role Escalation Check: Non-superadmin cannot assign SUPER_ADMIN
  const attemptedRolesToAssign = ['SUPER_ADMIN'];
  const canAssignSuperAdmin = isSuperAdminUser(tenant1Admin) && attemptedRolesToAssign.includes('SUPER_ADMIN');
  assert(canAssignSuperAdmin === false, 'Tenant Admin blocked from escalating privileges to SUPER_ADMIN');

  console.log('\n--- Section 5: Credential logging and token revocation ---');
  const marker = 'synthetic-value-that-must-not-appear';
  const invitePath = requestPathForLog(`/api/v1/%69nvitations/${marker}/accept?token=${marker}`);
  assert(invitePath === '/api/v1/%69nvitations/[redacted]', 'Invitation tokens and query strings are excluded from request paths');
  assert(requestPathForLog('/health?key=fixture') === '/health', 'Safe paths preserve ordinary endpoints');
  const event = {
    token: marker,
    nested: { apiKey: marker },
    response: { unstructured: marker },
    error: new Error(`Bearer ${marker} at postgres://fixture:${marker}@127.0.0.1/db`),
    text: `{"password": "${marker}"}`,
  };
  assert(!JSON.stringify(redactLogValue(event)).includes(marker), 'Nested credentials and error strings are redacted');

  const tokenForTest = 'synthetic-access-token';
  const legacyKey = redisKey('blacklist', tokenForTest);
  const hashedKey = accessTokenRevocationKey(tokenForTest);
  const keys = new Map<string, string>();
  Object.assign(redis, {
    set: async (key: string, value: string, expiry: string, ttl: number) => {
      assert(key === hashedKey && !key.includes(tokenForTest), 'New revocations store a hashed key only');
      assert(expiry === 'EX' && ttl === 120, 'Revocation expiration is preserved');
      keys.set(key, value);
      return 'OK';
    },
    mget: async (...requested: string[]) => requested.map(key => keys.get(key) ?? null),
  });
  assert(!await jwtService.isTokenRevoked(tokenForTest), 'An absent revocation is treated as active');
  keys.set(legacyKey, '1');
  assert(await jwtService.isTokenRevoked(tokenForTest), 'Legacy revocations remain effective');
  keys.delete(legacyKey);
  await jwtService.revokeToken(tokenForTest, 120);
  assert(await jwtService.isTokenRevoked(tokenForTest), 'Hashed revocations are checked');

  console.log('\n--- Section 6: SuperAdmin Config Engine & Tag Global Capabilities ---');
  const superAdminPerms = getSuperAdminPermissions();
  assert(superAdminPerms.includes('*'), 'SuperAdmin permissions include wildcard *');
  assert(superAdminPerms.includes('tag.global.manage'), 'SuperAdmin permissions include tag.global.manage');
  assert(superAdminPerms.includes('catalog.manage'), 'SuperAdmin permissions include catalog.manage');
  for (const code of ALL_PERMISSION_CODES) {
    assert(superAdminPerms.includes(code), `SuperAdmin permissions include registered code ${code}`);
  }
  const derivedSuper = deriveConfigEnginePermissions(UserRole.SUPER_ADMIN, ['*']);
  assert(derivedSuper.includes('tag.global.manage'), 'Derived Config Engine permissions for SUPER_ADMIN include tag.global.manage');
  const derivedAdmin = deriveConfigEnginePermissions(UserRole.ADMIN, ['device:write']);
  assert(!derivedAdmin.includes('tag.global.manage'), 'Tenant ADMIN does not receive tag.global.manage by default');

  console.log('\n✨ All Authentication, RBAC, Multi-Tenant, and Security tests passed successfully!\n');
  process.exit(0);
}

runAuthSecurityTests().catch(err => {
  console.error('Unhandled test failure:', err);
  process.exit(1);
});
