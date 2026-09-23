import { updateDeviceSchema } from '../modules/device/device.dto';
import { crossSiteDeviceRouter } from '../modules/device/device.routes';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ Assertion Failed: ${message}`);
    process.exit(1);
  }
  console.log(`✅ Passed: ${message}`);
}

async function runDevicePatchTests() {
  console.log('🧪 Starting Device PATCH Endpoint Self-Checks...\n');

  // Test 1: updateDeviceSchema parses valid payload with siteId
  console.log('--- Test 1: updateDeviceSchema with siteId ---');
  const validWithSite = updateDeviceSchema.parse({
    name: 'Updated Device Name',
    siteId: 1,
    isActive: true,
  });
  assert(validWithSite.name === 'Updated Device Name', 'Name should match');
  assert(validWithSite.siteId === 1, 'siteId should be parsed correctly as number');
  assert(validWithSite.isActive === true, 'isActive should be boolean true');

  // Test 2: updateDeviceSchema parses valid payload without siteId
  console.log('--- Test 2: updateDeviceSchema without siteId ---');
  const validWithoutSite = updateDeviceSchema.parse({
    name: 'Device Without Site',
    category: 'HVAC_AHU',
  });
  assert(validWithoutSite.name === 'Device Without Site', 'Name matches without siteId');
  assert(validWithoutSite.siteId === undefined, 'siteId is undefined when not provided');

  // Test 3: updateDeviceSchema rejects invalid siteId
  console.log('--- Test 3: updateDeviceSchema rejects invalid siteId ---');
  let rejected = false;
  try {
    updateDeviceSchema.parse({ siteId: -5 });
  } catch (err) {
    rejected = true;
  }
  assert(rejected, 'Negative siteId should be rejected by validation schema');

  // Test 3b: updateDeviceSchema accepts settings, template_settings, moduleIds
  console.log('--- Test 3b: updateDeviceSchema accepts settings, template_settings, moduleIds ---');
  const payloadWithSettings = updateDeviceSchema.parse({
    name: 'AQI-T&h',
    category: 'AQI_SENSOR',
    sochiotDeviceIds: [1242],
    moduleIds: [4596],
    serialNumber: '20e7c8e7def08',
    templateName: 'Livewizw AQI Sensor',
    settings: [
      {
        id: 27,
        moduleId: 4596,
        moduleName: 'Sensor',
        sochiotFieldName: '3,100',
        displayName: 'Temperature',
        dataType: 'INTEGER',
        unit: 'Deg.C',
        isCommand: false,
        graphable: true,
        deviceName: 'AQI-T&h',
      },
    ],
    siteId: 1,
  });
  assert(Array.isArray(payloadWithSettings.settings), 'settings should be parsed as an array');
  assert(payloadWithSettings.settings?.[0].sochiotFieldName === '3,100', 'setting fieldName parsed correctly');
  assert(payloadWithSettings.moduleIds?.[0] === 4596, 'moduleIds parsed correctly');

  // Test 4: crossSiteDeviceRouter has PATCH /:id registered
  console.log('--- Test 4: crossSiteDeviceRouter route registration ---');
  const patchRoute = crossSiteDeviceRouter.stack.find(
    (layer: any) => layer.route && layer.route.path === '/:id' && layer.route.methods.patch
  );
  assert(!!patchRoute, 'crossSiteDeviceRouter should have a PATCH /:id route registered');

  // Test 5: Check middleware stack on PATCH /:id has authentication & permission check
  assert(
    (patchRoute?.route?.stack?.length ?? 0) >= 2,
    'PATCH /:id should have permission and handler middleware attached'
  );

  console.log('\n🎉 All Device PATCH tests passed successfully!');
  process.exit(0);
}

runDevicePatchTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
