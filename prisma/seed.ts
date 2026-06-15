import { PrismaClient, DeviceCategory, FunctionalSystem, AreaScope, SnapshotInterval } from '../src/generated/prisma/client';
import { prisma } from '../src/config/prisma';


/**
 * Seed script for BMS database
 * 
 * Run with: npx tsx prisma/seed.ts
 * 
 * This creates:
 * - DeviceProfiles (matching Sochiot device types)
 * - Site "LIT India" (matches location ID 43 from auth response)
 * - Buildings, Areas, EnergyGroups
 * - Sample devices with proper sochiotDeviceId mappings
 */

async function main() {
  console.log('🌱 Starting database seeding...');

  // ==================== DeviceProfiles ====================
  console.log('\n📝 Creating DeviceProfiles...');

  // 1. UG Tank Profile
  const ugTankProfile = await prisma.deviceProfile.upsert({
    where: { category: DeviceCategory.UG_TANK },
    update: {},
    create: {
      name: 'Underground Water Tank',
      category: DeviceCategory.UG_TANK,
      functionalSystem: FunctionalSystem.WATER_SUPPLY,
      description: 'Water level monitoring for underground tanks',
      fieldMappings: {
        LEVEL: {
          displayName: 'Water Level',
          unit: '%',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 1,
          enumValues: [],
        },
        STATE: {
          displayName: 'State',
          unit: null,
          dataType: 'ENUM',
          isCommand: false,
          graphable: false,
          displayOrder: 2,
          enumValues: ['FILLING', 'EMPTY', 'IDLE'],
        },
        TEMPERATURE: {
          displayName: 'Temperature',
          unit: '°C',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 3,
          enumValues: [],
        },
      },
      defaultThresholds: {
        LEVEL: {
          warningHigh: 90,
          criticalHigh: 95,
          warningLow: 20,
          criticalLow: 10,
        },
        TEMPERATURE: {
          warningHigh: 35,
          criticalHigh: 40,
        },
      },
      dashboardConfig: {
        primaryField: 'LEVEL',
        gaugeFields: ['LEVEL'],
        statusField: 'STATE',
        chartFields: ['LEVEL', 'TEMPERATURE'],
      },
      isActive: true,
    },
  });
  console.log(`  ✅ ${ugTankProfile.name}`);

  // 2. Generator Profile
  const generatorProfile = await prisma.deviceProfile.upsert({
    where: { category: DeviceCategory.GENERATOR },
    update: {},
    create: {
      name: 'Diesel Generator',
      category: DeviceCategory.GENERATOR,
      functionalSystem: FunctionalSystem.DG_POWER,
      description: 'DG monitoring with command support',
      fieldMappings: {
        STATE: {
          displayName: 'State',
          unit: null,
          dataType: 'ENUM',
          isCommand: true,
          graphable: false,
          displayOrder: 1,
          enumValues: ['ON', 'OFF', 'AUTO'],
        },
        FUEL_LEVEL: {
          displayName: 'Fuel Level',
          unit: '%',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 2,
          enumValues: [],
        },
        VOLTAGE: {
          displayName: 'Voltage',
          unit: 'V',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 3,
          enumValues: [],
        },
        FREQUENCY: {
          displayName: 'Frequency',
          unit: 'Hz',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 4,
          enumValues: [],
        },
        LOAD: {
          displayName: 'Load',
          unit: 'kW',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 5,
          enumValues: [],
        },
        RUN_HOURS: {
          displayName: 'Run Hours',
          unit: 'hrs',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 6,
          enumValues: [],
        },
      },
      defaultThresholds: {
        FUEL_LEVEL: {
          warningLow: 25,
          criticalLow: 10,
        },
        VOLTAGE: {
          warningLow: 380,
          criticalLow: 360,
          warningHigh: 440,
          criticalHigh: 460,
        },
        FREQUENCY: {
          warningLow: 47,
          criticalLow: 45,
          warningHigh: 53,
          criticalHigh: 55,
        },
      },
      dashboardConfig: {
        primaryField: 'LOAD',
        statusField: 'STATE',
        gaugeFields: ['FUEL_LEVEL', 'LOAD', 'VOLTAGE'],
        chartFields: ['VOLTAGE', 'FREQUENCY', 'LOAD', 'FUEL_LEVEL'],
      },
      isActive: true,
    },
  });
  console.log(`  ✅ ${generatorProfile.name}`);

  // 3. Energy Meter Profile
  const energyMeterProfile = await prisma.deviceProfile.upsert({
    where: { category: DeviceCategory.ENERGY_METER },
    update: {},
    create: {
      name: 'Energy Meter',
      category: DeviceCategory.ENERGY_METER,
      functionalSystem: FunctionalSystem.ELECTRICAL,
      description: 'Energy consumption monitoring',
      fieldMappings: {
        KWH: {
          displayName: 'Energy',
          unit: 'kWh',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 1,
          enumValues: [],
        },
        ACTIVE_POWER: {
          displayName: 'Active Power',
          unit: 'kW',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 2,
          enumValues: [],
        },
        REACTIVE_POWER: {
          displayName: 'Reactive Power',
          unit: 'kVAR',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 3,
          enumValues: [],
        },
        VOLTAGE_R: {
          displayName: 'Voltage R Phase',
          unit: 'V',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 4,
          enumValues: [],
        },
        VOLTAGE_Y: {
          displayName: 'Voltage Y Phase',
          unit: 'V',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 5,
          enumValues: [],
        },
        VOLTAGE_B: {
          displayName: 'Voltage B Phase',
          unit: 'V',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 6,
          enumValues: [],
        },
        CURRENT_R: {
          displayName: 'Current R Phase',
          unit: 'A',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 7,
          enumValues: [],
        },
        CURRENT_Y: {
          displayName: 'Current Y Phase',
          unit: 'A',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 8,
          enumValues: [],
        },
        CURRENT_B: {
          displayName: 'Current B Phase',
          unit: 'A',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 9,
          enumValues: [],
        },
        POWER_FACTOR: {
          displayName: 'Power Factor',
          unit: null,
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 10,
          enumValues: [],
        },
        FREQUENCY: {
          displayName: 'Frequency',
          unit: 'Hz',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 11,
          enumValues: [],
        },
      },
      defaultThresholds: {
        VOLTAGE_R: {
          warningLow: 400,
          criticalLow: 380,
          warningHigh: 460,
          criticalHigh: 480,
        },
        POWER_FACTOR: {
          warningLow: 0.8,
          criticalLow: 0.7,
        },
      },
      dashboardConfig: {
        primaryField: 'KWH',
        gaugeFields: ['ACTIVE_POWER', 'POWER_FACTOR'],
        chartFields: ['KWH', 'ACTIVE_POWER', 'POWER_FACTOR'],
      },
      isActive: true,
    },
  });
  console.log(`  ✅ ${energyMeterProfile.name}`);

  // 4. Pump Profile
  const pumpProfile = await prisma.deviceProfile.upsert({
    where: { category: DeviceCategory.PUMP },
    update: {},
    create: {
      name: 'Water Pump',
      category: DeviceCategory.PUMP,
      functionalSystem: FunctionalSystem.WATER_SUPPLY,
      description: 'Pump monitoring with command support',
      fieldMappings: {
        STATE: {
          displayName: 'State',
          unit: null,
          dataType: 'ENUM',
          isCommand: true,
          graphable: false,
          displayOrder: 1,
          enumValues: ['ON', 'OFF', 'AUTO'],
        },
        CURRENT: {
          displayName: 'Current',
          unit: 'A',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 2,
          enumValues: [],
        },
        VOLTAGE: {
          displayName: 'Voltage',
          unit: 'V',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 3,
          enumValues: [],
        },
        RUN_HOURS: {
          displayName: 'Run Hours',
          unit: 'hrs',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 4,
          enumValues: [],
        },
        FLOW_RATE: {
          displayName: 'Flow Rate',
          unit: 'L/min',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 5,
          enumValues: [],
        },
        PRESSURE: {
          displayName: 'Pressure',
          unit: 'PSI',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 6,
          enumValues: [],
        },
      },
      defaultThresholds: {
        CURRENT: {
          warningHigh: 35,
          criticalHigh: 45,
        },
        PRESSURE: {
          warningHigh: 60,
          criticalHigh: 75,
          warningLow: 20,
          criticalLow: 10,
        },
      },
      dashboardConfig: {
        primaryField: 'CURRENT',
        statusField: 'STATE',
        gaugeFields: ['CURRENT', 'PRESSURE'],
        chartFields: ['CURRENT', 'FLOW_RATE', 'PRESSURE', 'RUN_HOURS'],
      },
      isActive: true,
    },
  });
  console.log(`  ✅ ${pumpProfile.name}`);

  // 5. HVAC Chiller Profile
  const hvacProfile = await prisma.deviceProfile.upsert({
    where: { category: DeviceCategory.HVAC_CHILLER },
    update: {},
    create: {
      name: 'HVAC Chiller',
      category: DeviceCategory.HVAC_CHILLER,
      functionalSystem: FunctionalSystem.HVAC,
      description: 'Chiller monitoring with command support',
      fieldMappings: {
        STATE: {
          displayName: 'State',
          unit: null,
          dataType: 'ENUM',
          isCommand: true,
          graphable: false,
          displayOrder: 1,
          enumValues: ['ON', 'OFF', 'AUTO'],
        },
        SUPPLY_TEMP: {
          displayName: 'Supply Temperature',
          unit: '°C',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 2,
          enumValues: [],
        },
        RETURN_TEMP: {
          displayName: 'Return Temperature',
          unit: '°C',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 3,
          enumValues: [],
        },
        POWER: {
          displayName: 'Power',
          unit: 'kW',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 4,
          enumValues: [],
        },
        PRESSURE: {
          displayName: 'Pressure',
          unit: 'PSI',
          dataType: 'FLOAT',
          isCommand: false,
          graphable: true,
          displayOrder: 5,
          enumValues: [],
        },
      },
      defaultThresholds: {
        SUPPLY_TEMP: {
          warningHigh: 12,
          criticalHigh: 15,
          warningLow: 4,
          criticalLow: 2,
        },
        PRESSURE: {
          warningHigh: 150,
          criticalHigh: 180,
        },
      },
      dashboardConfig: {
        primaryField: 'POWER',
        statusField: 'STATE',
        gaugeFields: ['POWER', 'SUPPLY_TEMP'],
        chartFields: ['SUPPLY_TEMP', 'RETURN_TEMP', 'POWER'],
      },
      isActive: true,
    },
  });
  console.log(`  ✅ ${hvacProfile.name}`);

  // ==================== Site (Matches location ID 43 from auth response) ====================
  console.log('\n🏢 Creating Site...');

  const site = await prisma.site.upsert({
    where: { sochiotLocationId: 43 },
    update: {},
    create: {
      sochiotLocationId: 43,
      name: 'LIT India',
      address: 'Plot No. 123, Sector 18',
      city: 'Gurugram',
      state: 'Haryana',
      pincode: '122001',
      latitude: 28.4595,
      longitude: 77.0266,
      timezone: 'Asia/Kolkata',
      isActive: true,
    },
  });
  console.log(`  ✅ ${site.name} (Location ID: ${site.sochiotLocationId})`);

  // ==================== Buildings ====================
  console.log('\n🏗️ Creating Buildings...');

  const towerA = await prisma.building.create({
    data: {
      siteId: site.id,
      name: 'Tower A',
      code: 'TWR-A',
      totalFloors: 15,
      description: 'Main office tower',
      displayOrder: 1,
      isActive: true,
    },
  });
  console.log(`  ✅ ${towerA.name}`);

  const towerB = await prisma.building.create({
    data: {
      siteId: site.id,
      name: 'Tower B',
      code: 'TWR-B',
      totalFloors: 12,
      description: 'Annex building',
      displayOrder: 2,
      isActive: true,
    },
  });
  console.log(`  ✅ ${towerB.name}`);

  // ==================== Areas ====================
  console.log('\n📍 Creating Areas...');

  // Building-level areas (Tower A)
  const pumpRoom = await prisma.area.create({
    data: {
      siteId: site.id,
      buildingId: towerA.id,
      scope: AreaScope.BUILDING,
      functionalSystem: FunctionalSystem.WATER_SUPPLY,
      name: 'Pump Room',
      description: 'Main water pump room',
      floorNumber: 0,
      displayOrder: 1,
      isActive: true,
    },
  });
  console.log(`  ✅ ${pumpRoom.name} (Building: ${towerA.name})`);

  const dgRoom = await prisma.area.create({
    data: {
      siteId: site.id,
      buildingId: towerA.id,
      scope: AreaScope.BUILDING,
      functionalSystem: FunctionalSystem.DG_POWER,
      name: 'DG Room',
      description: 'Generator room',
      floorNumber: 0,
      displayOrder: 2,
      isActive: true,
    },
  });
  console.log(`  ✅ ${dgRoom.name} (Building: ${towerA.name})`);

  const elecRoom = await prisma.area.create({
    data: {
      siteId: site.id,
      buildingId: towerA.id,
      scope: AreaScope.BUILDING,
      functionalSystem: FunctionalSystem.ELECTRICAL,
      name: 'Electrical Room',
      description: 'Main electrical panel room',
      floorNumber: 0,
      displayOrder: 3,
      isActive: true,
    },
  });
  console.log(`  ✅ ${elecRoom.name} (Building: ${towerA.name})`);

  const hvacRoom = await prisma.area.create({
    data: {
      siteId: site.id,
      buildingId: towerA.id,
      scope: AreaScope.BUILDING,
      functionalSystem: FunctionalSystem.HVAC,
      name: 'HVAC Room',
      description: 'Chiller and HVAC equipment room',
      floorNumber: 1,
      displayOrder: 4,
      isActive: true,
    },
  });
  console.log(`  ✅ ${hvacRoom.name} (Building: ${towerA.name})`);

  // Site-level areas
  const stp = await prisma.area.create({
    data: {
      siteId: site.id,
      buildingId: null,
      scope: AreaScope.SITE,
      functionalSystem: FunctionalSystem.SEWAGE,
      name: 'STP (Sewage Treatment Plant)',
      description: 'Sewage treatment facility',
      floorNumber: null,
      displayOrder: 1,
      isActive: true,
    },
  });
  console.log(`  ✅ ${stp.name} (Site-level)`);

  const dgYard = await prisma.area.create({
    data: {
      siteId: site.id,
      buildingId: null,
      scope: AreaScope.SITE,
      functionalSystem: FunctionalSystem.DG_POWER,
      name: 'DG Yard',
      description: 'External generator yard',
      floorNumber: null,
      displayOrder: 2,
      isActive: true,
    },
  });
  console.log(`  ✅ ${dgYard.name} (Site-level)`);

  // ==================== Energy Groups ====================
  console.log('\n⚡ Creating Energy Groups...');

  const towerACommon = await prisma.energyGroup.create({
    data: {
      siteId: site.id,
      name: 'Tower A Common',
      description: 'Common area energy consumption for Tower A',
      displayOrder: 1,
    },
  });
  console.log(`  ✅ ${towerACommon.name}`);

  const towerBCommon = await prisma.energyGroup.create({
    data: {
      siteId: site.id,
      name: 'Tower B Common',
      description: 'Common area energy consumption for Tower B',
      displayOrder: 2,
    },
  });
  console.log(`  ✅ ${towerBCommon.name}`);

  const stpGroup = await prisma.energyGroup.create({
    data: {
      siteId: site.id,
      name: 'STP',
      description: 'STP energy consumption',
      displayOrder: 3,
    },
  });
  console.log(`  ✅ ${stpGroup.name}`);

  const dgBackup = await prisma.energyGroup.create({
    data: {
      siteId: site.id,
      name: 'DG Backup',
      description: 'DG backup power group',
      displayOrder: 4,
    },
  });
  console.log(`  ✅ ${dgBackup.name}`);

  // ==================== Devices ====================
  console.log('\n🔧 Creating Devices...');

  const currentTime = new Date().toISOString();

  // 1. UG Tank Device
  const ugTank = await prisma.device.create({
    data: {
      siteId: site.id,
      areaId: pumpRoom.id,
      buildingId: towerA.id,
      profileId: ugTankProfile.id,
      sochiotDeviceId: 101,
      name: 'UG Tank A-1',
      description: 'Underground water tank for Tower A - Capacity 50,000L',
      category: DeviceCategory.UG_TANK,
      displayOrder: 1,
      isActive: true,
      liveFields: {
        LEVEL: {
          rawValue: '75.5',
          numericValue: 75.5,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        STATE: {
          rawValue: 'IDLE',
          numericValue: null,
          stringValue: 'IDLE',
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        TEMPERATURE: {
          rawValue: '24.5',
          numericValue: 24.5,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
      },
      lastSeenAt: new Date(),
    },
  });
  console.log(`  ✅ ${ugTank.name} (sochiotDeviceId: ${ugTank.sochiotDeviceId})`);

  // 2. Pump Motor Device
  const motor = await prisma.device.create({
    data: {
      siteId: site.id,
      areaId: pumpRoom.id,
      buildingId: towerA.id,
      profileId: pumpProfile.id,
      energyGroupId: towerACommon.id,
      sochiotDeviceId: 201,
      name: 'Motor M-1',
      description: 'Main water pump motor - 25HP',
      category: DeviceCategory.PUMP,
      displayOrder: 2,
      isActive: true,
      liveFields: {
        STATE: {
          rawValue: 'AUTO',
          numericValue: null,
          stringValue: 'AUTO',
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        CURRENT: {
          rawValue: '28.5',
          numericValue: 28.5,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        VOLTAGE: {
          rawValue: '415',
          numericValue: 415,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        RUN_HOURS: {
          rawValue: '1250.5',
          numericValue: 1250.5,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        FLOW_RATE: {
          rawValue: '350',
          numericValue: 350,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        PRESSURE: {
          rawValue: '45',
          numericValue: 45,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
      },
      lastSeenAt: new Date(),
    },
  });
  console.log(`  ✅ ${motor.name} (sochiotDeviceId: ${motor.sochiotDeviceId})`);

  // 3. Generator Device
  const generator = await prisma.device.create({
    data: {
      siteId: site.id,
      areaId: dgRoom.id,
      buildingId: towerA.id,
      profileId: generatorProfile.id,
      energyGroupId: dgBackup.id,
      sochiotDeviceId: 301,
      name: 'Generator G-1',
      description: 'Main backup generator - 500kVA / 400kW',
      category: DeviceCategory.GENERATOR,
      displayOrder: 3,
      isActive: true,
      liveFields: {
        STATE: {
          rawValue: 'AUTO',
          numericValue: null,
          stringValue: 'AUTO',
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        FUEL_LEVEL: {
          rawValue: '85',
          numericValue: 85,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        VOLTAGE: {
          rawValue: '415',
          numericValue: 415,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        FREQUENCY: {
          rawValue: '50.0',
          numericValue: 50.0,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        LOAD: {
          rawValue: '0',
          numericValue: 0,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        RUN_HOURS: {
          rawValue: '125.5',
          numericValue: 125.5,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
      },
      lastSeenAt: new Date(),
    },
  });
  console.log(`  ✅ ${generator.name} (sochiotDeviceId: ${generator.sochiotDeviceId})`);

  // 4. Energy Meter Device
  const energyMeter = await prisma.device.create({
    data: {
      siteId: site.id,
      areaId: elecRoom.id,
      buildingId: towerA.id,
      profileId: energyMeterProfile.id,
      energyGroupId: towerACommon.id,
      sochiotDeviceId: 401,
      name: 'EM-Main',
      description: 'Main energy meter for Tower A - 3 Phase',
      category: DeviceCategory.ENERGY_METER,
      displayOrder: 4,
      isActive: true,
      liveFields: {
        KWH: {
          rawValue: '12450.5',
          numericValue: 12450.5,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        ACTIVE_POWER: {
          rawValue: '45.2',
          numericValue: 45.2,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        REACTIVE_POWER: {
          rawValue: '22.5',
          numericValue: 22.5,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        VOLTAGE_R: {
          rawValue: '415',
          numericValue: 415,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        VOLTAGE_Y: {
          rawValue: '412',
          numericValue: 412,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        VOLTAGE_B: {
          rawValue: '418',
          numericValue: 418,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        CURRENT_R: {
          rawValue: '65',
          numericValue: 65,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        CURRENT_Y: {
          rawValue: '62',
          numericValue: 62,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        CURRENT_B: {
          rawValue: '68',
          numericValue: 68,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        POWER_FACTOR: {
          rawValue: '0.92',
          numericValue: 0.92,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        FREQUENCY: {
          rawValue: '50.0',
          numericValue: 50.0,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
      },
      lastSeenAt: new Date(),
    },
  });
  console.log(`  ✅ ${energyMeter.name} (sochiotDeviceId: ${energyMeter.sochiotDeviceId})`);

  // 5. HVAC Chiller Device
  const chiller = await prisma.device.create({
    data: {
      siteId: site.id,
      areaId: hvacRoom.id,
      buildingId: towerA.id,
      profileId: hvacProfile.id,
      sochiotDeviceId: 501,
      name: 'Chiller C-1',
      description: 'Main HVAC chiller - 150 TR',
      category: DeviceCategory.HVAC_CHILLER,
      displayOrder: 5,
      isActive: true,
      liveFields: {
        STATE: {
          rawValue: 'AUTO',
          numericValue: null,
          stringValue: 'AUTO',
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        SUPPLY_TEMP: {
          rawValue: '7.5',
          numericValue: 7.5,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        RETURN_TEMP: {
          rawValue: '12.5',
          numericValue: 12.5,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        POWER: {
          rawValue: '112.5',
          numericValue: 112.5,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
        PRESSURE: {
          rawValue: '120',
          numericValue: 120,
          stringValue: null,
          alarmState: 'NORMAL',
          receivedAt: currentTime,
        },
      },
      lastSeenAt: new Date(),
    },
  });
  console.log(`  ✅ ${chiller.name} (sochiotDeviceId: ${chiller.sochiotDeviceId})`);

  // ==================== Summary ====================
  console.log('\n' + '='.repeat(50));
  console.log('✅ DATABASE SEEDING COMPLETED SUCCESSFULLY!');
  console.log('='.repeat(50));
  console.log('\n📊 Summary:');
  console.log(`  • DeviceProfiles: 5`);
  console.log(`  • Site: 1 (LIT India - Location ID: 43)`);
  console.log(`  • Buildings: 2 (Tower A, Tower B)`);
  console.log(`  • Areas: 6 (4 building-level, 2 site-level)`);
  console.log(`  • EnergyGroups: 4`);
  console.log(`  • Devices: 5`);
  console.log('\n🔧 Device Mappings:');
  console.log(`  • UG Tank A-1    → sochiotDeviceId: 101`);
  console.log(`  • Motor M-1      → sochiotDeviceId: 201`);
  console.log(`  • Generator G-1  → sochiotDeviceId: 301`);
  console.log(`  • EM-Main        → sochiotDeviceId: 401`);
  console.log(`  • Chiller C-1    → sochiotDeviceId: 501`);
  console.log('\n📍 Location ID Reference:');
  console.log(`  • Site matches auth response location ID: 43 (LIT India)`);
  console.log('\n🚀 BMS is ready to start!');
  console.log('   npm run dev\n');
}

main()
  .catch((e) => {
  console.error('\n❌ Seeding failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });