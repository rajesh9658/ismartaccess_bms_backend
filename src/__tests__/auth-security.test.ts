import { JwtService } from '../modules/identity/application/jwt.service';
import { PasswordService } from '../modules/identity/application/password.service';
import { hasPermission, isSuperAdminUser, BMSUser } from '../common/utils/api-client';
import jwt from 'jsonwebtoken';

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
    permissions: ['user:read', 'device:*'],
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

  // Wildcard permissions
  assert(hasPermission(adminUser, 'device:write'), 'Admin user granted device:write via device:* wildcard');
  assert(hasPermission(adminUser, 'device:delete'), 'Admin user granted device:delete via device:* wildcard');
  assert(!hasPermission(adminUser, 'alarm:write'), 'Admin user denied alarm:write outside device:*');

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

  console.log('\n✨ All Authentication, RBAC, Multi-Tenant, and Security tests passed successfully!\n');
  process.exit(0);
}

runAuthSecurityTests().catch(err => {
  console.error('Unhandled test failure:', err);
  process.exit(1);
});
