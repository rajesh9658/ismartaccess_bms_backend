import assert from 'assert';
import { prisma } from '../config/prisma';
import { deviceTemplateService } from '../modules/device-template/device-template.service';
import { tagService } from '../modules/tag/tag.service';
import { UserRole, FieldDataType, TagCategory } from '../generated/prisma/client';

async function runDeviceTemplateTests() {
  console.log('\n======================================================');
  console.log('🧪 Starting Device Template & Tag Catalog Tests');
  console.log('======================================================\n');

  const timestamp = Date.now();
  const testCompanyCode = `CO_TMPL_${timestamp}`;

  const createdTemplateIds: string[] = [];
  const createdTenantIds: string[] = [];
  const createdCompanyIds: string[] = [];
  const createdTagIds: string[] = [];

  try {
    // -------------------------------------------------------------------------
    // Setup test tenants A and B
    // -------------------------------------------------------------------------
    const company = await prisma.company.create({
      data: {
        name: `Test Template Co ${timestamp}`,
        code: testCompanyCode,
        status: 'ACTIVE',
      },
    });
    createdCompanyIds.push(company.id);

    const tenantA = await prisma.tenant.create({
      data: {
        companyId: company.id,
        name: `Tenant A ${timestamp}`,
        email: `tenantA_${timestamp}@test.com`,
        status: 'ACTIVE',
      },
    });
    createdTenantIds.push(tenantA.id);

    const tenantB = await prisma.tenant.create({
      data: {
        companyId: company.id,
        name: `Tenant B ${timestamp}`,
        email: `tenantB_${timestamp}@test.com`,
        status: 'ACTIVE',
      },
    });
    createdTenantIds.push(tenantB.id);

    const superAdminUser = {
      userId: `user_sa_${timestamp}`,
      role: UserRole.SUPER_ADMIN,
      tenantId: null,
    };

    const tenantAUser = {
      userId: `user_a_${timestamp}`,
      role: UserRole.ADMIN,
      tenantId: tenantA.id,
    };

    const tenantBUser = {
      userId: `user_b_${timestamp}`,
      role: UserRole.ADMIN,
      tenantId: tenantB.id,
    };

    // -------------------------------------------------------------------------
    // Test 1: Tag Dictionary & Super Admin Write Constraint
    // -------------------------------------------------------------------------
    console.log('--- Test 1: Tag catalog read and SUPER_ADMIN write restriction ---');
    const tags = await tagService.listTags();
    assert(tags.length >= 190, `Expected at least 190 seeded tags, found ${tags.length}`);

    // Non-superadmin cannot create tags
    try {
      await tagService.createTag(tenantAUser, {
        key: `custom_tag_${timestamp}`,
        label: 'Custom Tag',
        dataType: FieldDataType.FLOAT,
        category: TagCategory.ELECTRICAL,
      });
      assert.fail('Should have rejected tag creation by non-SUPER_ADMIN');
    } catch (err: any) {
      assert.strictEqual(err.statusCode, 403);
      assert(err.message.includes('SUPER_ADMIN'));
      console.log('✅ Passed: Non-SUPER_ADMIN forbidden from writing to tag catalog (403)');
    }

    // Key format validation
    try {
      await tagService.createTag(superAdminUser, {
        key: 'INVALID-KEY-WITH-DASHES',
        label: 'Invalid Key',
        dataType: FieldDataType.FLOAT,
        category: TagCategory.ELECTRICAL,
      });
      assert.fail('Should have rejected invalid tag key pattern');
    } catch (err: any) {
      assert.strictEqual(err.statusCode, 400);
      console.log('✅ Passed: Tag key pattern validated against ^[a-z][a-z0-9_]*$ (400)');
    }

    // SUPER_ADMIN creates valid tag
    const createdTag = await tagService.createTag(superAdminUser, {
      key: `test_tag_${timestamp}`,
      label: 'Test Tag',
      dataType: FieldDataType.FLOAT,
      category: TagCategory.ELECTRICAL,
    });
    createdTagIds.push(createdTag.id);
    assert.strictEqual(createdTag.key, `test_tag_${timestamp}`);
    console.log('✅ Passed: SUPER_ADMIN successfully created canonical tag definition');

    // -------------------------------------------------------------------------
    // Test 2: System Template Read & Immutability
    // -------------------------------------------------------------------------
    console.log('\n--- Test 2: System template visibility and immutability ---');
    const systemTemplates = await deviceTemplateService.listTemplates(tenantAUser, { isSystem: true });
    assert(systemTemplates.length >= 10, `Expected >= 10 system templates, found ${systemTemplates.length}`);
    const sysDgTemplate = systemTemplates.find((t) => t.code === 'DG_SET');
    assert(sysDgTemplate, 'System DG_SET template must exist');
    assert.strictEqual(sysDgTemplate.isSystem, true);

    // Read by ID succeeds for tenant user
    const fetchedSysTemplate = await deviceTemplateService.getTemplateById(tenantAUser, sysDgTemplate.id);
    assert.strictEqual(fetchedSysTemplate.id, sysDgTemplate.id);
    console.log('✅ Passed: System template accessible to tenant users for reading');

    // Attempt to add tag to system template -> 403
    try {
      await deviceTemplateService.addTag(tenantAUser, sysDgTemplate.id, {
        tagId: createdTag.id,
      });
      assert.fail('Should have rejected tag addition on system template');
    } catch (err: any) {
      assert.strictEqual(err.statusCode, 403);
      assert(err.message.includes('immutable'));
      console.log('✅ Passed: System template modification rejected with 403 (immutable)');
    }

    // Attempt to remove tag from system template -> 403
    try {
      const anyTag = fetchedSysTemplate.templateTags[0];
      await deviceTemplateService.removeTag(tenantAUser, sysDgTemplate.id, anyTag.tagId);
      assert.fail('Should have rejected tag removal on system template');
    } catch (err: any) {
      assert.strictEqual(err.statusCode, 403);
      assert(err.message.includes('immutable'));
      console.log('✅ Passed: System template tag removal rejected with 403 (immutable)');
    }

    // -------------------------------------------------------------------------
    // Test 3: Template Cloning to Tenant
    // -------------------------------------------------------------------------
    console.log('\n--- Test 3: Template cloning into tenant scope ---');
    const clonedTemplate = await deviceTemplateService.cloneTemplate(tenantAUser, sysDgTemplate.id, {
      name: `Tenant A Custom DG ${timestamp}`,
      code: `DG_CUSTOM_${timestamp}`,
      description: 'Cloned DG template for Tenant A',
    });
    createdTemplateIds.push(clonedTemplate.id);

    assert.strictEqual(clonedTemplate.isSystem, false);
    assert.strictEqual(clonedTemplate.tenantId, tenantA.id);
    assert.strictEqual(clonedTemplate.version, 1);
    assert.strictEqual(clonedTemplate.parentId, sysDgTemplate.id);
    assert.strictEqual(clonedTemplate.templateTags.length, sysDgTemplate._count.templateTags);
    console.log(`✅ Passed: Cloned system template to Tenant A with ${clonedTemplate.templateTags.length} inherited tags at version 1`);

    // Duplicate code within same tenant is rejected
    try {
      await deviceTemplateService.cloneTemplate(tenantAUser, sysDgTemplate.id, {
        name: 'Duplicate DG',
        code: `DG_CUSTOM_${timestamp}`,
      });
      assert.fail('Should have rejected duplicate template code for same tenant');
    } catch (err: any) {
      assert.strictEqual(err.statusCode, 409);
      console.log('✅ Passed: Duplicate template code for same tenant rejected (409)');
    }

    // -------------------------------------------------------------------------
    // Test 4: Tenant Isolation (404 on other tenant templates)
    // -------------------------------------------------------------------------
    console.log('\n--- Test 4: Tenant isolation (404 on other tenants templates) ---');
    // Tenant B tries to fetch Tenant A's template
    try {
      await deviceTemplateService.getTemplateById(tenantBUser, clonedTemplate.id);
      assert.fail('Tenant B should receive 404 when querying Tenant A template');
    } catch (err: any) {
      assert.strictEqual(err.statusCode, 404);
      console.log('✅ Passed: Tenant B received 404 (not 403) when attempting to access Tenant A template');
    }

    // Tenant B list query must not include Tenant A's template
    const tenantBTemplates = await deviceTemplateService.listTemplates(tenantBUser);
    assert(!tenantBTemplates.some((t) => t.id === clonedTemplate.id), 'Tenant B list must not contain Tenant A template');
    console.log('✅ Passed: Tenant B list view strictly excludes Tenant A templates');

    // SUPER_ADMIN can view Tenant A's template
    const saFetched = await deviceTemplateService.getTemplateById(superAdminUser, clonedTemplate.id);
    assert.strictEqual(saFetched.id, clonedTemplate.id);
    console.log('✅ Passed: SUPER_ADMIN has global visibility across tenant templates');

    // -------------------------------------------------------------------------
    // Test 5: Add/Remove Tags, LabelOverride Constraint & Version Bump
    // -------------------------------------------------------------------------
    console.log('\n--- Test 5: Tag modification, labelOverride limit & version bump ---');

    // labelOverride > 100 chars rejected
    try {
      await deviceTemplateService.addTag(tenantAUser, clonedTemplate.id, {
        tagId: createdTag.id,
        labelOverride: 'A'.repeat(101),
      });
      assert.fail('Should have rejected labelOverride longer than 100 chars');
    } catch (err: any) {
      assert.strictEqual(err.statusCode, 400);
      console.log('✅ Passed: labelOverride > 100 characters rejected with 400');
    }

    // Valid tag addition bumps version from 1 -> 2
    const addedBinding = await deviceTemplateService.addTag(tenantAUser, clonedTemplate.id, {
      tagId: createdTag.id,
      labelOverride: 'Custom Voltage Sensor',
      required: true,
      sortOrder: 99,
    });
    assert.strictEqual(addedBinding.tagId, createdTag.id);

    const templateAfterAdd = await deviceTemplateService.getTemplateById(tenantAUser, clonedTemplate.id);
    assert.strictEqual(templateAfterAdd.version, 2, 'Template version must increment to 2 after adding tag');
    const boundTag = templateAfterAdd.templateTags.find((tt) => tt.tagId === createdTag.id);
    assert(boundTag, 'Bound tag must exist in templateTags');
    assert.strictEqual(boundTag.labelOverride, 'Custom Voltage Sensor');
    console.log('✅ Passed: Tag added successfully with labelOverride; version bumped to 2');

    // Removing tag bumps version from 2 -> 3
    await deviceTemplateService.removeTag(tenantAUser, clonedTemplate.id, createdTag.id);
    const templateAfterRemove = await deviceTemplateService.getTemplateById(tenantAUser, clonedTemplate.id);
    assert.strictEqual(templateAfterRemove.version, 3, 'Template version must increment to 3 after removing tag');
    assert(!templateAfterRemove.templateTags.some((tt) => tt.tagId === createdTag.id), 'Removed tag must no longer be bound');
    console.log('✅ Passed: Tag removed successfully; version bumped to 3');

  } finally {
    // -------------------------------------------------------------------------
    // Cleanup test fixtures
    // -------------------------------------------------------------------------
    console.log('\n--- Cleaning up test fixtures ---');
    if (createdTemplateIds.length > 0) {
      await prisma.deviceTemplateTag.deleteMany({
        where: { templateId: { in: createdTemplateIds } },
      });
      await prisma.deviceTemplate.deleteMany({
        where: { id: { in: createdTemplateIds } },
      });
    }
    if (createdTagIds.length > 0) {
      await prisma.tagDefinition.deleteMany({
        where: { id: { in: createdTagIds } },
      });
    }
    if (createdTenantIds.length > 0) {
      await prisma.tenant.deleteMany({
        where: { id: { in: createdTenantIds } },
      });
    }
    if (createdCompanyIds.length > 0) {
      await prisma.company.deleteMany({
        where: { id: { in: createdCompanyIds } },
      });
    }
    console.log('✅ Cleanup completed.');
  }

  console.log('\n======================================================');
  console.log('🎉 All Device Template & Tag Catalog Tests Passed!');
  console.log('======================================================\n');
}

runDeviceTemplateTests()
  .then(() => {
    setTimeout(() => process.exit(0), 100).unref();
  })
  .catch((err) => {
    console.error('❌ Device Template tests failed:', err);
    process.exit(1);
  });
