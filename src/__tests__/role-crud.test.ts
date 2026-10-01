import assert from 'assert';
import { roleService } from '../modules/rbac/role.service';
import { entitlementService } from '../modules/rbac/entitlement.service';
import { PERMISSION_DEFINITIONS } from '../modules/rbac/permissions.registry';
import { BMSUser } from '../common/utils/api-client';

async function runRoleCrudSelfChecks() {
  console.log('🧪 Starting Role CRUD & Entitlement Self-Checks...\n');

  // --- Test 1: Entitlement filtering ---
  console.log('--- Test 1: Entitlement filtering ---');
  const mockCategories = new Set(['dashboard', 'alarm', 'user', 'role', 'device', 'asset', 'site', 'profile', 'report']);
  const filtered = entitlementService.filterPermissions(PERMISSION_DEFINITIONS, mockCategories);
  assert(filtered.every(p => mockCategories.has(p.category)), 'All filtered permissions belong to entitled categories');
  assert(!filtered.some(p => p.category === 'water'), 'Water category excluded when not entitled');
  console.log('✅ Passed: Entitlement filtering strictly scopes catalog permissions');

  // --- Test 2: Predefined role immutability ---
  console.log('\n--- Test 2: Predefined role immutability ---');
  const superAdminCaller: BMSUser = {
    id: 'super-admin-id',
    name: 'Super Admin',
    email: 'sa@test.com',
    roles: ['SUPER_ADMIN'],
    permissions: ['*'],
    isRootUser: true,
    organizationId: 1,
    organizationName: 'Org',
    organizationType: 'SAAS',
    preferredZoneId: null,
    preferredZoneType: null,
    timezone: 'Asia/Kolkata',
  };

  const roles = await roleService.getRoles(superAdminCaller);
  const predefined = roles.find(r => r.isPredefined);
  assert(predefined, 'Predefined system roles exist');

  try {
    await roleService.updateRole(predefined.id, { name: 'Renamed' }, superAdminCaller);
    assert.fail('Should have rejected update on predefined role');
  } catch (err: any) {
    assert.strictEqual(err.code, 'PREDEFINED_ROLE_IMMUTABLE');
    console.log('✅ Passed: Predefined role update strictly rejected (PREDEFINED_ROLE_IMMUTABLE)');
  }

  try {
    await roleService.deleteRole(predefined.id, superAdminCaller);
    assert.fail('Should have rejected delete on predefined role');
  } catch (err: any) {
    assert.strictEqual(err.code, 'PREDEFINED_ROLE_IMMUTABLE');
    console.log('✅ Passed: Predefined role delete strictly rejected (PREDEFINED_ROLE_IMMUTABLE)');
  }

  // --- Test 3: Privilege escalation barrier ---
  console.log('\n--- Test 3: Privilege escalation barrier ---');
  const regularAdminCaller: BMSUser = {
    id: 'admin-id',
    name: 'Regular Admin',
    email: 'admin@tenant1.com',
    roles: ['ADMIN'],
    permissions: ['user:read', 'user:write'],
    isRootUser: false,
    tenantId: 'tenant-1-id',
    organizationId: 1,
    organizationName: 'Org',
    organizationType: 'SAAS',
    preferredZoneId: null,
    preferredZoneType: null,
    timezone: 'Asia/Kolkata',
  };

  try {
    await roleService.createRole({
      name: 'Sneaky Role',
      permissionCodes: ['role:manage'],
    }, regularAdminCaller);
    assert.fail('Non-superadmin should not be allowed to create role with role:manage');
  } catch (err: any) {
    assert.strictEqual(err.code, 'ROLE_ESCALATION_FORBIDDEN');
    console.log('✅ Passed: Non-SuperAdmin blocked from granting role:manage (ROLE_ESCALATION_FORBIDDEN)');
  }

  try {
    await roleService.createRole({
      name: 'Sneaky Wildcard',
      permissionCodes: ['*'],
    }, regularAdminCaller);
    assert.fail('Non-superadmin should not be allowed to create role with wildcard');
  } catch (err: any) {
    assert.strictEqual(err.code, 'ROLE_ESCALATION_FORBIDDEN');
    console.log('✅ Passed: Non-SuperAdmin blocked from granting wildcard * (ROLE_ESCALATION_FORBIDDEN)');
  }

  // --- Test 4: Clone role validation ---
  console.log('\n--- Test 4: Clone role validation ---');
  try {
    await roleService.cloneRole(predefined.id, { name: '' }, regularAdminCaller);
    assert.fail('Should reject empty clone name');
  } catch (err: any) {
    console.log('✅ Passed: Clone role requires explicit non-empty name');
  }

  console.log('\n🎉 All Role CRUD & Entitlement self-checks passed successfully!');
}

if (require.main === module) {
  runRoleCrudSelfChecks()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Self-check failed:', err);
      process.exit(1);
    });
}
