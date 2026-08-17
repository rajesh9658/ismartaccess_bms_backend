import { UserRole, ScopeType, AccessLevel, UserStatus, DeviceCategory } from '../src/generated/prisma/client';
import { prisma } from '../src/config/prisma';
import { PasswordService } from '../src/modules/identity/application/password.service';

const passwordService = new PasswordService();

/**
 * Seed script for BMS Platform
 * 
 * Creates:
 * 1. Super Admin user (sa@ismartaccess.com / I0t3ch)
 * 2. Organization/Tenant (sochiot)
 * 3. Zone (Noida)
 * 4. Area (Sector 63)
 * 5. Site (Testing)
 * 6. Asset hierarchy (Building → Floor → Room → Device)
 * 7. Device with widgets and settings
 * 8. Additional users with different roles
 */

async function hashPassword(password: string): Promise<string> {
  return passwordService.hash(password);
}

async function main() {
  console.log('🌱 Starting BMS Platform seeding...');

  // ============================================================
  // 1. Create Super Admin User (BMS Identity - No Sochiot)
  // ============================================================
  console.log('\n📝 Creating Super Admin...');

  const adminPassword = await hashPassword('I0t3ch');

  const superAdmin = await prisma.user.upsert({
    where: { email: 'sa@ismartaccess.com' },
    update: {},
    create: {
      name: 'Super Admin',
      email: 'sa@ismartaccess.com',
      passwordHash: adminPassword,
      role: UserRole.SUPER_ADMIN,
      scopeType: ScopeType.TENANT,
      scopeId: 'system',
      access: AccessLevel.BOTH,
      status: UserStatus.ACTIVE,
      features: {
        dashboard: true,
        reports: true,
        alarm: true,
        ackAlarm: true,
        ticket: true,
        serviceHistory: true,
        dpr: true,
      },
    },
  });
  console.log(`  ✅ Super Admin created: ${superAdmin.email}`);

  // ============================================================
  // 1.5. Create SAAS Company
  // ============================================================
  console.log('\n🏢 Creating SAAS Company...');

  const company = await prisma.company.upsert({
    where: { code: 'SAAS_HQ' },
    update: {},
    create: {
      name: 'SAAS Headquarters',
      code: 'SAAS_HQ',
      email: 'hq@saascompany.com',
      status: 'ACTIVE',
    },
  });
  console.log(`  ✅ SAAS Company created: ${company.name}`);

  // ============================================================
  // 2. Create Organization/Tenant
  // ============================================================
  console.log('\n🏢 Creating Organization/Tenant...');

  const tenant = await prisma.tenant.upsert({
    where: { sochiotOrgId: 7 },
    update: { companyId: company.id },
    create: {
      companyId: company.id,
      name: 'sochiot',
      email: 'info@sochiot.com',
      phone: '+91-1234567890',
      address: 'Sochiot HQ, Noida',
      sochiotOrgId: 7,
      subscription: 'PREMIUM',
      subscriptionPeriod: 'YEARLY',
      licenseValidity: new Date('2026-12-31'),
      features: {
        alarm: true,
        reports: true,
        canMakeUser: true,
        dashboard: true,
        tickets: true,
        serviceHistory: true,
        dpr: true,
      },
      dashboardTemplate: 'V1',
      status: 'ACTIVE',
    },
  });
  console.log(`  ✅ Tenant created: ${tenant.name}`);

  // Link Super Admin to tenant
  await prisma.user.update({
    where: { id: superAdmin.id },
    data: { tenantId: tenant.id, scopeId: tenant.id },
  });
  console.log(`  ✅ Super Admin linked to tenant: ${tenant.name}`);

  // ============================================================
  // 3. Create Zone
  // ============================================================
  console.log('\n📍 Creating Zone...');

  const zone = await prisma.zone.upsert({
    where: { tenantId_name: { tenantId: tenant.id, name: 'Noida' } },
    update: {},
    create: {
      tenantId: tenant.id,
      name: 'Noida',
      region: 'North India',
      timezone: 'Asia/Kolkata',
      country: 'India',
      description: 'Noida region operations',
      status: 'ACTIVE',
    },
  });
  console.log(`  ✅ Zone created: ${zone.name}`);

  // ============================================================
  // 4. Create Area
  // ============================================================
  console.log('\n🗺️ Creating Area...');

  const area = await prisma.tenantArea.upsert({
    where: { zoneId_name: { zoneId: zone.id, name: 'Sector 63' } },
    update: {},
    create: {
      tenantId: tenant.id,
      zoneId: zone.id,
      name: 'Sector 63',
      description: 'Sector 63 industrial area',
      status: 'ACTIVE',
    },
  });
  console.log(`  ✅ Area created: ${area.name}`);

  // ============================================================
  // 5. Create Site
  // ============================================================
  console.log('\n🏗️ Creating Site...');

  const site = await prisma.site.upsert({
    where: { sochiotLocationId: 7 },
    update: {},
    create: {
      sochiotLocationId: 7,
      name: 'Testing Site',
      organizationId: 7,
      organizationType: 'CLIENT',
      tenantId: tenant.id,
      zoneId: zone.id,
      areaId: area.id,
      address: 'Sector 63, Noida',
      city: 'Noida',
      state: 'Uttar Pradesh',
      pincode: '201301',
      latitude: 28.5745096,
      longitude: 77.3905778,
      timezone: 'Asia/Kolkata',
      isActive: true,
    },
  });
  console.log(`  ✅ Site created: ${site.name}`);

  // ============================================================
  // 6. Create Building (Asset - Level 5)
  // ============================================================
  console.log('\n🏢 Creating Asset Hierarchy...');

  // Create Building asset
  const building = await prisma.asset.upsert({
    where: { id: 'building_main' },
    update: {},
    create: {
      id: 'building_main',
      siteId: site.id,
      name: 'Main Building',
      assetType: 'BUILDING',
      description: 'Main testing building',
      status: 'ACTIVE',
      depth: 0,
      path: '/building_main',
      order: 0,
      sochiotDeviceIds: [],
    },
  });
  console.log(`  ✅ Building created: ${building.name}`);

  // Create Floor asset
  const floor = await prisma.asset.upsert({
    where: { id: 'floor_1' },
    update: {},
    create: {
      id: 'floor_1',
      siteId: site.id,
      name: 'Floor 1',
      assetType: 'FLOOR',
      description: 'First floor',
      parentId: building.id,
      depth: 1,
      path: `/building_main/floor_1`,
      order: 0,
      status: 'ACTIVE',
      sochiotDeviceIds: [],
    },
  });
  console.log(`  ✅ Floor created: ${floor.name}`);

  // Create Room asset
  const room = await prisma.asset.upsert({
    where: { id: 'room_101' },
    update: {},
    create: {
      id: 'room_101',
      siteId: site.id,
      name: 'Room 101',
      assetType: 'ROOM',
      description: 'Main equipment room',
      parentId: floor.id,
      depth: 2,
      path: `/building_main/floor_1/room_101`,
      order: 0,
      status: 'ACTIVE',
      sochiotDeviceIds: [1231],
    },
  });
  console.log(`  ✅ Room created: ${room.name}`);

  // ============================================================
  // 7. Create Device Profile
  // ============================================================
  console.log('\n📱 Creating Device Profile...');

  const deviceProfile = await prisma.deviceProfile.upsert({
    where: { category: DeviceCategory.ENERGY_METER },
    update: {},
    create: {
      name: 'Livwize EM V1',
      category: DeviceCategory.ENERGY_METER,
      functionalSystem: 'ELECTRICAL',
      description: 'Energy Meter profile for Livwize EM V1',
      fieldMappings: {
        '3,100F': {
          displayName: 'Voltage R-N',
          unit: 'V',
          dataType: 'FLOAT',
          graphable: true,
          isCommand: false,
          displayOrder: 1,
        },
        '3,102F': {
          displayName: 'Voltage Y-N',
          unit: 'V',
          dataType: 'FLOAT',
          graphable: true,
          isCommand: false,
          displayOrder: 2,
        },
        '3,104F': {
          displayName: 'Voltage B-N',
          unit: 'V',
          dataType: 'FLOAT',
          graphable: true,
          isCommand: false,
          displayOrder: 3,
        },
        '3,108F': {
          displayName: 'Current L1',
          unit: 'A',
          dataType: 'FLOAT',
          graphable: true,
          isCommand: false,
          displayOrder: 4,
        },
        '3,110F': {
          displayName: 'Current L2',
          unit: 'A',
          dataType: 'FLOAT',
          graphable: true,
          isCommand: false,
          displayOrder: 5,
        },
        '3,112F': {
          displayName: 'Current L3',
          unit: 'A',
          dataType: 'FLOAT',
          graphable: true,
          isCommand: false,
          displayOrder: 6,
        },
        '3,116F': {
          displayName: 'KW-R',
          unit: 'KW',
          dataType: 'FLOAT',
          graphable: true,
          isCommand: false,
          displayOrder: 7,
        },
        '3,118F': {
          displayName: 'KW-Y',
          unit: 'KW',
          dataType: 'FLOAT',
          graphable: true,
          isCommand: false,
          displayOrder: 8,
        },
        '3,120F': {
          displayName: 'KW-B',
          unit: 'KW',
          dataType: 'FLOAT',
          graphable: true,
          isCommand: false,
          displayOrder: 9,
        },
        '3,124F': {
          displayName: 'PF-R',
          unit: 'PF',
          dataType: 'FLOAT',
          graphable: true,
          isCommand: false,
          displayOrder: 10,
        },
        '3,126F': {
          displayName: 'PF-Y',
          unit: 'PF',
          dataType: 'FLOAT',
          graphable: true,
          isCommand: false,
          displayOrder: 11,
        },
        '3,128F': {
          displayName: 'PF-B',
          unit: 'PF',
          dataType: 'FLOAT',
          graphable: true,
          isCommand: false,
          displayOrder: 12,
        },
        '3,132F': {
          displayName: 'KWH-R',
          unit: 'KWH',
          dataType: 'FLOAT',
          graphable: true,
          isCommand: false,
          displayOrder: 13,
        },
        '3,134F': {
          displayName: 'KWH-Y',
          unit: 'KWH',
          dataType: 'FLOAT',
          graphable: true,
          isCommand: false,
          displayOrder: 14,
        },
        '3,136F': {
          displayName: 'KWH-B',
          unit: 'KWH',
          dataType: 'FLOAT',
          graphable: true,
          isCommand: false,
          displayOrder: 15,
        },
        '3,140F': {
          displayName: 'Avg. Voltage L-L',
          unit: 'V',
          dataType: 'FLOAT',
          graphable: true,
          isCommand: false,
          displayOrder: 16,
        },
        '3,142F': {
          displayName: 'Average Current',
          unit: 'A',
          dataType: 'FLOAT',
          graphable: true,
          isCommand: false,
          displayOrder: 17,
        },
        '3,146F': {
          displayName: 'Power kVA (Avg.)',
          unit: 'kVA',
          dataType: 'FLOAT',
          graphable: true,
          isCommand: false,
          displayOrder: 18,
        },
      },
      defaultThresholds: {
        '3,100F': { warningHigh: 250, criticalHigh: 270, warningLow: 200, criticalLow: 180 },
        '3,102F': { warningHigh: 250, criticalHigh: 270, warningLow: 200, criticalLow: 180 },
        '3,104F': { warningHigh: 250, criticalHigh: 270, warningLow: 200, criticalLow: 180 },
        '3,108F': { warningHigh: 100, criticalHigh: 120 },
        '3,110F': { warningHigh: 100, criticalHigh: 120 },
        '3,112F': { warningHigh: 100, criticalHigh: 120 },
        '3,124F': { warningLow: 0.8, criticalLow: 0.7 },
        '3,126F': { warningLow: 0.8, criticalLow: 0.7 },
        '3,128F': { warningLow: 0.8, criticalLow: 0.7 },
      },
      dashboardConfig: {
        primaryField: '3,132F',
        statusField: '3,124F',
        gaugeFields: ['3,100F', '3,102F', '3,104F'],
        chartFields: ['3,132F', '3,134F', '3,136F', '3,146F'],
      },
      isActive: true,
    },
  });
  console.log(`  ✅ Device Profile created: ${deviceProfile.name}`);

  // ============================================================
  // 8. Create Device with Widgets and Settings
  // ============================================================
  console.log('\n📟 Creating Device...');

  const device = await prisma.device.upsert({
    where: { bmsDeviceId: 'BMS-0001' },
    update: {},
    create: {
      siteId: site.id,
      assetId: room.id,
      name: 'EM_LIVEWIZE_178',
      description: 'Energy Meter - Livwize EM V1',
      serialNumber: '9454c5f385e821',
      category: DeviceCategory.ENERGY_METER,
      profileId: deviceProfile.id,
      bmsDeviceId: 'BMS-0001',
      templateType: 'ENERGY_METER',
      templateView: 'V1',
      dashboardView: 'V1',
      sochiotDeviceIds: [1231],
      sochiotTemplateId: 171,
      templateName: 'Livwize_EM_V1',
      sochiotMeta: {
        deviceId: 1231,
        deviceName: 'EM_LIVEWIZE_178',
        locationId: 7,
        locationName: 'Testing',
        mode: 'ONLINE',
        modules: [
          { id: 4565, name: 'CHANGE', moduleNumber: 1 },
          { id: 4566, name: 'PARM', moduleNumber: 2 },
        ],
        template: {
          id: 171,
          name: 'Livwize_EM_V1',
        },
      },
      isActive: true,
      installedAt: new Date(),
    },
  });
  console.log(`  ✅ Device created: ${device.name} (${device.bmsDeviceId})`);

  // ============================================================
  // 9. Create Device Settings
  // ============================================================
  console.log('\n⚙️ Creating Device Settings...');

  const settingsData = [
    // CHANGE module settings
    { field: '3,100F', displayName: 'Voltage R-N', moduleId: 4565, moduleName: 'CHANGE', unit: 'V', dataType: 'FLOAT', graphable: true, displayOrder: 1, warningHigh: 250, criticalHigh: 270, warningLow: 200, criticalLow: 180 },
    { field: '3,102F', displayName: 'Voltage Y-N', moduleId: 4565, moduleName: 'CHANGE', unit: 'V', dataType: 'FLOAT', graphable: true, displayOrder: 2, warningHigh: 250, criticalHigh: 270, warningLow: 200, criticalLow: 180 },
    { field: '3,104F', displayName: 'Voltage B-N', moduleId: 4565, moduleName: 'CHANGE', unit: 'V', dataType: 'FLOAT', graphable: true, displayOrder: 3, warningHigh: 250, criticalHigh: 270, warningLow: 200, criticalLow: 180 },
    { field: '3,108F', displayName: 'Current L1', moduleId: 4565, moduleName: 'CHANGE', unit: 'A', dataType: 'FLOAT', graphable: true, displayOrder: 4, warningHigh: 100, criticalHigh: 120 },
    { field: '3,110F', displayName: 'Current L2', moduleId: 4565, moduleName: 'CHANGE', unit: 'A', dataType: 'FLOAT', graphable: true, displayOrder: 5, warningHigh: 100, criticalHigh: 120 },
    { field: '3,112F', displayName: 'Current L3', moduleId: 4565, moduleName: 'CHANGE', unit: 'A', dataType: 'FLOAT', graphable: true, displayOrder: 6, warningHigh: 100, criticalHigh: 120 },
    { field: '3,116F', displayName: 'KW-R', moduleId: 4565, moduleName: 'CHANGE', unit: 'KW', dataType: 'FLOAT', graphable: true, displayOrder: 7 },
    { field: '3,118F', displayName: 'KW-Y', moduleId: 4565, moduleName: 'CHANGE', unit: 'KW', dataType: 'FLOAT', graphable: true, displayOrder: 8 },
    { field: '3,120F', displayName: 'KW-B', moduleId: 4565, moduleName: 'CHANGE', unit: 'KW', dataType: 'FLOAT', graphable: true, displayOrder: 9 },
    { field: '3,140F', displayName: 'Avg. Voltage L-L', moduleId: 4565, moduleName: 'CHANGE', unit: 'V', dataType: 'FLOAT', graphable: true, displayOrder: 10 },
    { field: '3,142F', displayName: 'Average Current', moduleId: 4565, moduleName: 'CHANGE', unit: 'A', dataType: 'FLOAT', graphable: true, displayOrder: 11 },
    { field: '3,146F', displayName: 'Power kVA (Avg.)', moduleId: 4565, moduleName: 'CHANGE', unit: 'kVA', dataType: 'FLOAT', graphable: true, displayOrder: 12 },
    // PARM module settings
    { field: '3,124F', displayName: 'PF-R', moduleId: 4566, moduleName: 'PARM', unit: 'PF', dataType: 'FLOAT', graphable: true, displayOrder: 13, warningLow: 0.8, criticalLow: 0.7 },
    { field: '3,126F', displayName: 'PF-Y', moduleId: 4566, moduleName: 'PARM', unit: 'PF', dataType: 'FLOAT', graphable: true, displayOrder: 14, warningLow: 0.8, criticalLow: 0.7 },
    { field: '3,128F', displayName: 'PF-B', moduleId: 4566, moduleName: 'PARM', unit: 'PF', dataType: 'FLOAT', graphable: true, displayOrder: 15, warningLow: 0.8, criticalLow: 0.7 },
    { field: '3,132F', displayName: 'KWH-R', moduleId: 4566, moduleName: 'PARM', unit: 'KWH', dataType: 'FLOAT', graphable: true, displayOrder: 16 },
    { field: '3,134F', displayName: 'KWH-Y', moduleId: 4566, moduleName: 'PARM', unit: 'KWH', dataType: 'FLOAT', graphable: true, displayOrder: 17 },
    { field: '3,136F', displayName: 'KWH-B', moduleId: 4566, moduleName: 'PARM', unit: 'KWH', dataType: 'FLOAT', graphable: true, displayOrder: 18 },
  ];

  for (const settingData of settingsData) {
    await prisma.deviceSetting.upsert({
      where: {
        deviceId_sochiotFieldName: {
          deviceId: device.id,
          sochiotFieldName: settingData.field,
        },
      },
      update: {
        displayName: settingData.displayName,
        moduleId: settingData.moduleId,
        moduleName: settingData.moduleName,
        unit: settingData.unit,
        dataType: settingData.dataType as any,
        graphable: settingData.graphable,
        displayOrder: settingData.displayOrder,
        warningHigh: settingData.warningHigh || null,
        criticalHigh: settingData.criticalHigh || null,
        warningLow: settingData.warningLow || null,
        criticalLow: settingData.criticalLow || null,
        sochiotFieldId: null,
        isCommand: false,
        isReadable: true,
        isDisplayed: true,
      },
      create: {
        deviceId: device.id,
        sochiotFieldName: settingData.field,
        displayName: settingData.displayName,
        moduleId: settingData.moduleId,
        moduleName: settingData.moduleName,
        unit: settingData.unit,
        dataType: settingData.dataType as any,
        graphable: settingData.graphable,
        displayOrder: settingData.displayOrder,
        warningHigh: settingData.warningHigh || null,
        criticalHigh: settingData.criticalHigh || null,
        warningLow: settingData.warningLow || null,
        criticalLow: settingData.criticalLow || null,
        sochiotFieldId: null,
        isCommand: false,
        isReadable: true,
        isDisplayed: true,
      },
    });
  }
  console.log(`  ✅ ${settingsData.length} Device Settings created`);

  // ============================================================
  // 10. Create Device Widgets (E1, E2, E3...)
  // ============================================================
  console.log('\n📊 Creating Device Widgets...');

  const widgets = [
    { widgetId: 'E1', displayName: 'Voltage R-N', moduleId: 4565, eventId: 3477, eventKey: '3,100F', displayOrder: 1 },
    { widgetId: 'E2', displayName: 'Voltage Y-N', moduleId: 4565, eventId: 3478, eventKey: '3,102F', displayOrder: 2 },
    { widgetId: 'E3', displayName: 'Voltage B-N', moduleId: 4565, eventId: 3479, eventKey: '3,104F', displayOrder: 3 },
    { widgetId: 'E4', displayName: 'Current L1', moduleId: 4565, eventId: 3480, eventKey: '3,108F', displayOrder: 4 },
    { widgetId: 'E5', displayName: 'Current L2', moduleId: 4565, eventId: 3481, eventKey: '3,110F', displayOrder: 5 },
    { widgetId: 'E6', displayName: 'Current L3', moduleId: 4565, eventId: 3482, eventKey: '3,112F', displayOrder: 6 },
    { widgetId: 'E7', displayName: 'KWH-R', moduleId: 4566, eventId: 3489, eventKey: '3,132F', displayOrder: 7 },
    { widgetId: 'E8', displayName: 'KWH-Y', moduleId: 4566, eventId: 3490, eventKey: '3,134F', displayOrder: 8 },
    { widgetId: 'E9', displayName: 'KWH-B', moduleId: 4566, eventId: 3491, eventKey: '3,136F', displayOrder: 9 },
    { widgetId: 'E10', displayName: 'PF-R', moduleId: 4566, eventId: 3486, eventKey: '3,124F', displayOrder: 10 },
  ];

  for (const widgetData of widgets) {
    await prisma.deviceWidget.upsert({
      where: {
        deviceId_widgetId: {
          deviceId: device.id,
          widgetId: widgetData.widgetId,
        },
      },
      update: {
        displayName: widgetData.displayName,
        moduleId: widgetData.moduleId,
        eventId: widgetData.eventId,
        eventKey: widgetData.eventKey,
        displayOrder: widgetData.displayOrder,
        isActive: true,
      },
      create: {
        deviceId: device.id,
        widgetId: widgetData.widgetId,
        displayName: widgetData.displayName,
        bmsName: widgetData.displayName,
        moduleId: widgetData.moduleId,
        eventId: widgetData.eventId,
        eventKey: widgetData.eventKey,
        displayOrder: widgetData.displayOrder,
        isActive: true,
        telemetryType: 'AVERAGE',
        deviationRequired: false,
        alarmRequired: false,
        reportType: 'OVERALL',
        samplingInterval: 'MIN_15',
        downloadable: false,
      },
    });
  }
  console.log(`  ✅ ${widgets.length} Device Widgets created`);

  // ============================================================
  // 11. Create Additional Users
  // ============================================================
  console.log('\n👥 Creating additional users...');

  const users = [
    {
      name: 'Admin User',
      email: 'admin@sochiot.com',
      password: 'Admin@123',
      role: UserRole.ADMIN,
      features: {
        dashboard: true,
        reports: true,
        alarm: true,
        ackAlarm: true,
        ticket: true,
        serviceHistory: true,
        dpr: true,
      },
    },
    {
      name: 'Manager User',
      email: 'manager@sochiot.com',
      password: 'Manager@123',
      role: UserRole.MANAGER,
      features: {
        dashboard: true,
        reports: true,
        alarm: true,
        ackAlarm: false,
        ticket: true,
        serviceHistory: true,
        dpr: false,
      },
    },
    {
      name: 'Operator User',
      email: 'operator@sochiot.com',
      password: 'Operator@123',
      role: UserRole.OPERATOR,
      features: {
        dashboard: true,
        reports: false,
        alarm: true,
        ackAlarm: false,
        ticket: true,
        serviceHistory: false,
        dpr: false,
      },
    },
    {
      name: 'Viewer User',
      email: 'viewer@sochiot.com',
      password: 'Viewer@123',
      role: UserRole.VIEWER,
      features: {
        dashboard: true,
        reports: false,
        alarm: false,
        ackAlarm: false,
        ticket: false,
        serviceHistory: false,
        dpr: false,
      },
    },
  ];

  for (const userData of users) {
    const existing = await prisma.user.findUnique({
      where: { email: userData.email },
    });

    if (existing) {
      console.log(`  ⏭️ User already exists: ${userData.email}`);
      continue;
    }

    const passwordHash = await hashPassword(userData.password);
    await prisma.user.create({
      data: {
        tenantId: tenant.id,
        name: userData.name,
        email: userData.email,
        passwordHash: passwordHash,
        role: userData.role,
        scopeType: ScopeType.SITE,
        scopeId: String(site.id),
        access: AccessLevel.BOTH,
        status: UserStatus.ACTIVE,
        features: userData.features,
      },
    });
    console.log(`  ✅ User created: ${userData.email} (${userData.role})`);
  }

  // ============================================================
  // 12. Summary
  // ============================================================
  console.log('\n' + '='.repeat(60));
  console.log('✅ BMS PLATFORM SEEDING COMPLETED SUCCESSFULLY!');
  console.log('='.repeat(60));

  console.log('\n📊 Summary:');
  console.log(`  • Super Admin: sa@ismartaccess.com / I0t3ch`);
  console.log(`  • Tenant: ${tenant.name}`);
  console.log(`  • Zone: ${zone.name}`);
  console.log(`  • Area: ${area.name}`);
  console.log(`  • Site: ${site.name}`);
  console.log(`  • Asset Hierarchy: ${building.name} → ${floor.name} → ${room.name}`);
  console.log(`  • Device: ${device.name} (${device.bmsDeviceId})`);
  console.log(`  • Device Settings: ${settingsData.length}`);
  console.log(`  • Device Widgets: ${widgets.length}`);
  console.log(`  • Users: ${users.length + 1} (including Super Admin)`);

  console.log('\n🔑 Login Credentials:');
  console.log(`  • Super Admin: sa@ismartaccess.com / I0t3ch`);
  console.log(`  • Admin: admin@sochiot.com / Admin@123`);
  console.log(`  • Manager: manager@sochiot.com / Manager@123`);
  console.log(`  • Operator: operator@sochiot.com / Operator@123`);
  console.log(`  • Viewer: viewer@sochiot.com / Viewer@123`);

  console.log('\n📟 Device Details:');
  console.log(`  • Device ID: ${device.id}`);
  console.log(`  • BMS Device ID: ${device.bmsDeviceId}`);
  console.log(`  • Sochiot Device IDs: [1231]`);
  console.log(`  • Widgets: E1-E10 configured`);

  console.log('\n🚀 BMS Platform is ready to use!');
}

main()
  .catch((e) => {
    console.error('\n❌ Seeding failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
