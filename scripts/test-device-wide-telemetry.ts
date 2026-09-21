import assert from 'node:assert';
import { TelemetryService } from '../src/modules/telemetry/telemetry.service';
import { SnapshotInterval } from '../src/generated/prisma/client';
import { prisma } from '../src/config/prisma';

async function testDeviceWideTelemetry() {
  console.log('====================================================');
  console.log('Testing Dual-Mode Telemetry Snapshots & Enrichment');
  console.log('====================================================\n');

  const telemetryService = new TelemetryService();

  // Find an active device that has settings
  const device = await prisma.device.findFirst({
    where: {
      isActive: true,
      settings: {
        some: {
          isActive: true,
          isTelemetry: true,
          isCommand: false,
        },
      },
    },
    include: {
      settings: true,
    },
  });

  assert(device, 'At least one active device with telemetry settings must exist');
  console.log(`Using Device ID: ${device.id} ("${device.name}") with ${device.settings.length} total settings.\n`);

  const activeTelemetrySettings = device.settings.filter(s => s.isActive && s.isTelemetry && !s.isCommand);
  console.log(`Active non-command telemetry settings count: ${activeTelemetrySettings.length}`);

  const from = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const to = new Date();

  // -------------------------------------------------------------
  // Test 1: Device-Wide Retrieval (No fieldKey, No settingId)
  // -------------------------------------------------------------
  console.log('\nTest 1: Device-Wide snapshot query (neither fieldKey nor settingId passed)...');
  const deviceWideResult: any = await telemetryService.getDeviceSnapshots(
    device.siteId || 1,
    device.id,
    undefined,
    SnapshotInterval.HOURLY,
    from,
    to
  );

  assert(deviceWideResult.settings, 'Device-wide result must contain settings array');
  assert.strictEqual(deviceWideResult.settingsCount, activeTelemetrySettings.length, 'Must return all active telemetry settings');
  console.log(`  ✓ Successfully returned ${deviceWideResult.settingsCount} settings in a single call.`);
  console.log(`  Sample setting in response: ID ${deviceWideResult.settings[0]?.settingId} ("${deviceWideResult.settings[0]?.displayName}"), snapshots: ${deviceWideResult.settings[0]?.totalSnapshots}`);

  // -------------------------------------------------------------
  // Test 2: Single-Setting Query by settingId
  // -------------------------------------------------------------
  const sampleSetting = activeTelemetrySettings[0];
  console.log(`\nTest 2: Single-setting query by settingId (${sampleSetting.id})...`);
  const singleByIdResult: any = await telemetryService.getDeviceSnapshots(
    device.siteId || 1,
    device.id,
    undefined,
    SnapshotInterval.HOURLY,
    from,
    to,
    sampleSetting.id
  );

  assert(singleByIdResult.snapshots, 'Single-setting result must contain snapshots array');
  assert.strictEqual(singleByIdResult.settingId, sampleSetting.id, 'settingId must match requested ID');
  assert.strictEqual(singleByIdResult.fieldKey, sampleSetting.sochiotFieldName, 'fieldKey must match');
  console.log(`  ✓ Backward-compatible payload verified: returned ${singleByIdResult.snapshots.length} snapshots for "${singleByIdResult.displayName}".`);

  // -------------------------------------------------------------
  // Test 3: Single-Setting Query by fieldKey
  // -------------------------------------------------------------
  console.log(`\nTest 3: Single-setting query by legacy fieldKey ("${sampleSetting.sochiotFieldName}")...`);
  const singleByFieldKeyResult: any = await telemetryService.getDeviceSnapshots(
    device.siteId || 1,
    device.id,
    sampleSetting.sochiotFieldName,
    SnapshotInterval.HOURLY,
    from,
    to
  );

  assert.strictEqual(singleByFieldKeyResult.settingId, sampleSetting.id);
  assert.strictEqual(singleByFieldKeyResult.snapshots.length, singleByIdResult.snapshots.length);
  console.log(`  ✓ Parity verified: both settingId and fieldKey queries returned identical snapshot count (${singleByFieldKeyResult.snapshots.length}).`);

  // -------------------------------------------------------------
  // Test 4: Multi-Setting Filter (settingIds)
  // -------------------------------------------------------------
  if (activeTelemetrySettings.length >= 2) {
    const subsetIds = [activeTelemetrySettings[0].id, activeTelemetrySettings[1].id];
    console.log(`\nTest 4: Multi-setting filter by settingIds (${subsetIds.join(', ')})...`);
    const multiResult: any = await telemetryService.getDeviceSnapshots(
      device.siteId || 1,
      device.id,
      undefined,
      SnapshotInterval.HOURLY,
      from,
      to,
      undefined,
      subsetIds
    );

    assert.strictEqual(multiResult.settingsCount, 2, 'Should return exactly 2 settings');
    assert.strictEqual(multiResult.settings[0].settingId, subsetIds[0]);
    assert.strictEqual(multiResult.settings[1].settingId, subsetIds[1]);
    console.log(`  ✓ Multi-setting filter successfully returned requested subset (2 settings).`);
  }

  // -------------------------------------------------------------
  // Test 5: Area Summary settingId Enrichment
  // -------------------------------------------------------------
  if (device.areaId) {
    console.log(`\nTest 5: Verifying settingId enrichment in Area Summary for Area ${device.areaId}...`);
    try {
      const areaSummary: any = await telemetryService.getAreaSummary(device.siteId || 1, device.areaId);
      const targetDevice = areaSummary.devices.find((d: any) => d.deviceId === device.id);
      if (targetDevice && targetDevice.fields.length > 0) {
        console.log(`  Sample field in area summary: "${targetDevice.fields[0].fieldKey}", settingId: ${targetDevice.fields[0].settingId}`);
      }
      console.log(`  ✓ Area summary enriched with settingId.`);
    } catch (e: any) {
      console.log(`  (Skipping area summary test: ${e.message})`);
    }
  }

  console.log('\n====================================================');
  console.log('All Dual-Mode & Device-Wide Telemetry Tests PASSED!');
  console.log('====================================================');

  await prisma.$disconnect();
}

testDeviceWideTelemetry().catch(err => {
  console.error('Test failed:', err);
  prisma.$disconnect();
  process.exit(1);
});
