import assert from 'assert';
import {
  extractPermissionsFromFeatures,
  resolveOrCreateRoleForFeatures,
} from '../modules/rbac/feature-role-converter';
import { authService } from '../modules/identity/application/auth.service';
import { UserRole } from '../generated/prisma/client';
import { prisma } from '../config/prisma';

async function runUserAssignmentSelfChecks() {
  console.log('🧪 Starting User Assignment & Feature Conversion Self-Checks...\n');

  // --- Test 1: Feature permission extraction shapes ---
  console.log('--- Test 1: Feature permission extraction shapes ---');

  // Shape A: boolean flags (showModule)
  const shapeA = {
    showAlarm: true,
    showReport: true,
  };
  const extractedA = extractPermissionsFromFeatures(shapeA);
  assert(extractedA.includes('alarm:read'), 'Shape A extracts alarm:read');
  assert(extractedA.includes('report:read'), 'Shape A extracts report:read');

  // Shape B: action flags (showModule_read, showModule_write)
  const shapeB = {
    showDevice_read: true,
    showDevice_write: true,
  };
  const extractedB = extractPermissionsFromFeatures(shapeB);
  assert(extractedB.includes('device:read'), 'Shape B extracts device:read');
  assert(extractedB.includes('device:write'), 'Shape B extracts device:write');

  // Shape C: legacy feature objects ({ read: true, write: true })
  const shapeC = {
    water: { read: true, write: true },
    ticket: { read: true, write: false },
  };
  const extractedC = extractPermissionsFromFeatures(shapeC);
  assert(extractedC.includes('water:read'), 'Shape C extracts water:read');
  assert(extractedC.includes('water:write'), 'Shape C extracts water:write');
  assert(extractedC.includes('ticket:read'), 'Shape C extracts ticket:read');
  assert(!extractedC.includes('ticket:write'), 'Shape C excludes ticket:write when false');

  // Critical security check: Never produce :manage codes
  const attackPayload = {
    showUser_manage: true,
    showRole_manage: true,
    showSite_manage: true,
    role: { manage: true },
    ticket: { manage: true },
  };
  const extractedAttack = extractPermissionsFromFeatures(attackPayload);
  assert(!extractedAttack.some(c => c.endsWith(':manage')), 'Strict barrier: NO :manage codes ever produced from features');
  console.log('✅ Passed: Feature extraction handles Shapes A-D and guarantees NO :manage codes leak');

  // --- Test 2: resolveOrCreateRoleForFeatures with empty features ---
  console.log('\n--- Test 2: resolveOrCreateRoleForFeatures with empty features ---');
  const emptyResult = await resolveOrCreateRoleForFeatures('Test Operator', UserRole.OPERATOR, null, {});
  assert.strictEqual(emptyResult.role, UserRole.OPERATOR, 'Preserves original UserRole on empty features');
  assert(emptyResult.roleId, 'Resolves predefined roleId for OPERATOR');

  const predefinedOp = await prisma.role.findFirst({
    where: { name: 'OPERATOR', tenantId: null, isDeleted: false },
  });
  assert.strictEqual(emptyResult.roleId, predefinedOp?.id, 'Matches predefined OPERATOR role ID');
  console.log('✅ Passed: Empty features falls back to predefined role in lockstep');

  // --- Test 3: resolveOrCreateRoleForFeatures with non-empty features ---
  console.log('\n--- Test 3: resolveOrCreateRoleForFeatures with non-empty features ---');
  const customResult = await resolveOrCreateRoleForFeatures(
    'Special Operator',
    UserRole.OPERATOR,
    null,
    { showEnergy_read: true, showEnergy_write: true }
  );

  assert.strictEqual(customResult.role, UserRole.VIEWER, 'Custom role sets legacy role to VIEWER per cutover spec');
  assert(customResult.roleId, 'Creates or resolves custom roleId');

  const createdRole = await prisma.role.findUnique({
    where: { id: customResult.roleId },
    include: {
      rolePermissions: {
        include: { permission: true },
      },
    },
  });
  assert(createdRole, 'Custom role persisted in DB');
  assert(createdRole.name.includes('Special Operator'), 'Custom role named after user');
  const codes = createdRole.rolePermissions.map(rp => rp.permission.code);
  assert(codes.includes('energy:read'), 'Custom role includes energy:read');
  assert(codes.includes('energy:write'), 'Custom role includes energy:write');
  console.log('✅ Passed: Non-empty features auto-converted to custom role with VIEWER column');

  // Clean up test custom role
  await prisma.rolePermission.deleteMany({ where: { roleId: createdRole.id } });
  await prisma.role.delete({ where: { id: createdRole.id } });

  // --- Test 4: AuthService.getUserPermissions compatibility ---
  console.log('\n--- Test 4: AuthService.getUserPermissions compatibility ---');
  const legacySuper = authService.getUserPermissions({ role: 'SUPER_ADMIN', features: {} });
  assert(legacySuper.includes('*'), 'Super admin has * in legacy permissions');

  const legacyAdmin = authService.getUserPermissions({ role: 'ADMIN', features: {} });
  assert(legacyAdmin.includes('user:read') && legacyAdmin.includes('user:write'), 'Admin has user CRUD in legacy');

  const legacyViewer = authService.getUserPermissions({ role: 'VIEWER', features: { showAlarm: true } });
  assert(legacyViewer.includes('device:read') && legacyViewer.includes('alarm:read'), 'Viewer has device:read + feature flags');
  console.log('✅ Passed: AuthService.getUserPermissions retains rollback compatibility');

  console.log('\n🎉 All User Assignment & Feature Conversion self-checks passed successfully!');
}

runUserAssignmentSelfChecks()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ User assignment test failed:', err);
    process.exit(1);
  });
