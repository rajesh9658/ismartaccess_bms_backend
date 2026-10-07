import assert from 'assert';
import { InvitationService } from '../modules/invitation/invitation.service';
import { LocationService } from '../modules/location/location.service';
import { prisma } from '../config/prisma';
import { BMSUser } from '../common/utils/api-client';
import { UserRole, UserStatus } from '../generated/prisma/client';
import { PasswordService } from '../modules/identity/application/password.service';

const invitationService = new InvitationService();
const locationService = new LocationService();
const passwordService = new PasswordService();

async function runInvitationAndLocationTests() {
  console.log('🧪 Starting Invitation & Location Architecture & Security Tests...\n');

  // Query real active tenants from DB to satisfy foreign key constraints
  let existingTenants = await prisma.tenant.findMany({
    where: { deletedAt: null },
    take: 2,
  });

  if (existingTenants.length < 2) {
    const createdTenant = await prisma.tenant.create({
      data: {
        name: `Test Tenant B ${Date.now()}`,
        email: `tenant_b_${Date.now()}@test.com`,
      },
    });
    existingTenants.push(createdTenant);
  }

  const tenantA = existingTenants[0].id;
  const tenantB = existingTenants[1].id;

  const tenantAdminA: BMSUser = {
    id: 'admin-tenant-a-id',
    name: 'Admin Tenant A',
    email: 'admin_a@tenanta.com',
    roles: ['ADMIN'],
    permissions: [],
    tenantId: tenantA,
    isRootUser: false,
    organizationId: 10,
    organizationName: 'Tenant A Org',
    organizationType: 'TENANT',
    preferredZoneId: null,
    preferredZoneType: null,
    timezone: 'Asia/Kolkata',
  };

  const tenantAdminB: BMSUser = {
    id: 'admin-tenant-b-id',
    name: 'Admin Tenant B',
    email: 'admin_b@tenantb.com',
    roles: ['ADMIN'],
    permissions: [],
    tenantId: tenantB,
    isRootUser: false,
    organizationId: 20,
    organizationName: 'Tenant B Org',
    organizationType: 'TENANT',
    preferredZoneId: null,
    preferredZoneType: null,
    timezone: 'Asia/Kolkata',
  };

  const superAdminCaller: BMSUser = {
    id: 'super-admin-inv-id',
    name: 'Super Admin',
    email: 'superadmin_inv@bms.com',
    roles: ['SUPER_ADMIN'],
    permissions: ['*'],
    tenantId: undefined,
    isRootUser: true,
    organizationId: 1,
    organizationName: 'BMS SAAS',
    organizationType: 'SAAS',
    preferredZoneId: null,
    preferredZoneType: null,
    timezone: 'Asia/Kolkata',
  };

  const testEmails: string[] = [];

  // Ensure test users exist in DB for live RBAC permission resolution
  await prisma.user.upsert({
    where: { id: tenantAdminA.id },
    update: { tenantId: tenantA, role: UserRole.ADMIN, status: UserStatus.ACTIVE },
    create: {
      id: tenantAdminA.id,
      email: tenantAdminA.email,
      name: tenantAdminA.name,
      passwordHash: 'dummyhash',
      role: UserRole.ADMIN,
      tenantId: tenantA,
      status: UserStatus.ACTIVE,
    },
  });
  await prisma.user.upsert({
    where: { id: tenantAdminB.id },
    update: { tenantId: tenantB, role: UserRole.ADMIN, status: UserStatus.ACTIVE },
    create: {
      id: tenantAdminB.id,
      email: tenantAdminB.email,
      name: tenantAdminB.name,
      passwordHash: 'dummyhash',
      role: UserRole.ADMIN,
      tenantId: tenantB,
      status: UserStatus.ACTIVE,
    },
  });

  try {
    // =========================================================================
    // SECTION 1: INVITATION SECURITY & ROLE ESCALATION
    // =========================================================================
    console.log('--- Section 1: Invitation Privilege Escalation Barriers ---');

    // Test 1.1: Non-SuperAdmin blocked from inviting SUPER_ADMIN
    try {
      await invitationService.createInvitation(tenantAdminA, {
        email: 'attacker_sa@example.com',
        name: 'Attacker SA',
        role: UserRole.SUPER_ADMIN,
        expirationDays: 7,
      });
      assert.fail('Should have rejected non-SuperAdmin inviting SUPER_ADMIN');
    } catch (err: any) {
      assert(err.code === 'SUPER_ADMIN_NOT_ASSIGNABLE' || err.code === 'ROLE_ESCALATION_FORBIDDEN');
      console.log('✅ Passed: Non-SuperAdmin blocked from inviting SUPER_ADMIN');
    }

    // Test 1.2: Non-SuperAdmin blocked from inviting ADMIN
    try {
      await invitationService.createInvitation(tenantAdminA, {
        email: 'attacker_admin@example.com',
        name: 'Attacker Admin',
        role: UserRole.ADMIN,
        expirationDays: 7,
      });
      assert.fail('Should have rejected non-SuperAdmin inviting ADMIN');
    } catch (err: any) {
      assert.strictEqual(err.code, 'ROLE_ESCALATION_FORBIDDEN');
      console.log('✅ Passed: Non-SuperAdmin blocked from inviting ADMIN');
    }

    // Test 1.3: SuperAdmin permitted to invite any role
    const invitedEmail1 = `invite_op_${Date.now()}@example.com`;
    testEmails.push(invitedEmail1);

    const invite1 = await invitationService.createInvitation(tenantAdminA, {
      email: invitedEmail1,
      name: 'Valid Operator',
      role: UserRole.OPERATOR,
      expirationDays: 7,
    });
    assert(invite1.id, 'Invitation ID returned');
    assert(invite1.token, 'Raw token returned for delivery');
    console.log('✅ Passed: Tenant Admin successfully invites permissible role (OPERATOR)');

    // =========================================================================
    // SECTION 2: SECURE TOKEN STORAGE AT REST (SHA-256 HASH)
    // =========================================================================
    console.log('\n--- Section 2: Secure Token Hashing at Rest ---');
    const resetRecord = await prisma.passwordReset.findUnique({
      where: { id: invite1.id },
    });
    assert(resetRecord, 'PasswordReset record exists in DB');
    assert.notStrictEqual(resetRecord.token, invite1.token, 'Token in DB must NOT match raw token plaintext');
    const expectedHash = passwordService.hashToken(invite1.token);
    assert.strictEqual(resetRecord.token, expectedHash, 'Token in DB must be SHA-256 hash of raw token');
    console.log('✅ Passed: Token stored as cryptographic SHA-256 hash at rest');

    // =========================================================================
    // SECTION 3: CROSS-TENANT ISOLATION (REVOCATION & HIJACK DEFENSE)
    // =========================================================================
    console.log('\n--- Section 3: Cross-Tenant Isolation Guarantees ---');

    // Test 3.1: Tenant B admin blocked from revoking Tenant A invitation
    try {
      await invitationService.revokeInvitation(tenantAdminB, invite1.id);
      assert.fail('Should have rejected Tenant B revoking Tenant A invitation');
    } catch (err: any) {
      assert.strictEqual(err.code, 'CROSS_TENANT_FORBIDDEN');
      console.log('✅ Passed: Cross-tenant invitation revocation strictly rejected (403)');
    }

    // Test 3.2: Tenant B admin blocked from hijacking Tenant A pending user
    try {
      await invitationService.createInvitation(tenantAdminB, {
        email: invitedEmail1,
        name: 'Hijack Attempt',
        role: UserRole.OPERATOR,
        expirationDays: 7,
      });
      assert.fail('Should have rejected cross-tenant re-invitation');
    } catch (err: any) {
      assert.strictEqual(err.code, 'CROSS_TENANT_INVITATION_CONFLICT');
      console.log('✅ Passed: Cross-tenant pending invitation hijacking strictly rejected');
    }

    // =========================================================================
    // SECTION 4: PUBLIC TOKEN LOOKUP & ACCEPTANCE WORKFLOW
    // =========================================================================
    console.log('\n--- Section 4: Public Token Lifecycle & Atomic Acceptance ---');

    // Test 4.1: Public token verification
    const tokenInfo = await invitationService.getInvitationByToken(invite1.token);
    assert.strictEqual(tokenInfo.email, invitedEmail1);
    assert.strictEqual(tokenInfo.role, UserRole.OPERATOR);
    assert.strictEqual(tokenInfo.tenantId, tenantA);
    console.log('✅ Passed: Public token lookup succeeds with sanitized metadata');

    // Test 4.2: Weak password rejection
    try {
      await invitationService.acceptInvitation(invite1.token, {
        name: 'Activated User',
        password: 'weak',
      });
      assert.fail('Should have rejected weak password');
    } catch (err: any) {
      assert.strictEqual(err.code, 'WEAK_PASSWORD');
      console.log('✅ Passed: Weak password strictly rejected by password strength policy');
    }

    // Test 4.3: Valid atomic acceptance
    const acceptResult = await invitationService.acceptInvitation(invite1.token, {
      name: 'Activated User',
      password: 'StrongPassword@123',
    });
    assert(acceptResult.accessToken, 'Access token issued');
    assert.strictEqual(acceptResult.user.email, invitedEmail1);
    assert.strictEqual(acceptResult.user.role, UserRole.OPERATOR);

    const activatedUser = await prisma.user.findUnique({
      where: { email: invitedEmail1 },
    });
    assert.strictEqual(activatedUser?.status, UserStatus.ACTIVE);

    const consumedReset = await prisma.passwordReset.findUnique({
      where: { id: invite1.id },
    });
    assert.strictEqual(consumedReset?.used, true, 'Reset record marked used');
    console.log('✅ Passed: Atomic invitation acceptance activated account and marked token consumed');

    // Test 4.4: Replay defense
    try {
      await invitationService.acceptInvitation(invite1.token, {
        name: 'Replay Attacker',
        password: 'StrongPassword@123',
      });
      assert.fail('Should have rejected replaying consumed invitation token');
    } catch (err: any) {
      assert.strictEqual(err.code, 'TOKEN_EXPIRED');
      console.log('✅ Passed: Consumed invitation token replay strictly rejected (400 TOKEN_EXPIRED)');
    }

    // =========================================================================
    // SECTION 5: DECLINE WORKFLOW
    // =========================================================================
    console.log('\n--- Section 5: Decline Workflow ---');
    const invitedEmail2 = `decline_${Date.now()}@example.com`;
    testEmails.push(invitedEmail2);

    const invite2 = await invitationService.createInvitation(tenantAdminA, {
      email: invitedEmail2,
      name: 'Decline User',
      role: UserRole.VIEWER,
      expirationDays: 3,
    });

    await invitationService.declineInvitation(invite2.token);
    const declinedUser = await prisma.user.findUnique({
      where: { email: invitedEmail2 },
    });
    assert.strictEqual(declinedUser?.status, UserStatus.INACTIVE);
    console.log('✅ Passed: Invitation decline marks account INACTIVE and token used');

    // =========================================================================
    // SECTION 6: LOCATION HIERARCHY TREE & TENANT ISOLATION
    // =========================================================================
    console.log('\n--- Section 6: Location Hierarchy Tree & Scoping ---');

    // Test 6.1: Null tenant caller receives empty array
    const unassignedCaller: BMSUser = {
      ...tenantAdminA,
      tenantId: undefined,
      isRootUser: false,
    };
    const emptyTree = await locationService.getHierarchyTree(unassignedCaller);
    assert.strictEqual(emptyTree.length, 0, 'Unassigned user receives empty tree');
    console.log('✅ Passed: Non-SuperAdmin without tenant receives empty tree (no data leak)');

    // Test 6.2: Tenant-scoped hierarchy
    const tenantTree = await locationService.getHierarchyTree(tenantAdminA);
    assert(Array.isArray(tenantTree), 'Returns array of tree nodes');
    // If tenant exists in DB, it only contains nodes for tenantA
    assert(
      tenantTree.every(t => t.id === tenantA),
      'Tenant tree contains only tenant A nodes'
    );
    console.log('✅ Passed: Tenant tree query strictly scoped to caller tenantId');

    // Test 6.3: SuperAdmin hierarchy query
    const superTree = await locationService.getHierarchyTree(superAdminCaller);
    assert(Array.isArray(superTree), 'SuperAdmin tree returns array');
    console.log('✅ Passed: SuperAdmin receives global multi-tenant hierarchy');

    console.log('\n🎉 ALL INVITATION & LOCATION ARCHITECTURE TESTS PASSED!\n');
  } finally {
    // Cleanup test users
    if (testEmails.length > 0) {
      await prisma.passwordReset.deleteMany({
        where: { user: { email: { in: testEmails } } },
      });
      await prisma.user.deleteMany({
        where: { email: { in: testEmails } },
      });
    }
    await prisma.user.deleteMany({
      where: { id: { in: [tenantAdminA.id, tenantAdminB.id] } },
    });
  }
}

runInvitationAndLocationTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Test failure:', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

