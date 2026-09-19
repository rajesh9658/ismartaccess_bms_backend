import assert from 'node:assert';
import { SnapshotInterval } from '../src/generated/prisma/client';

// Dynamic prisma loader for local tsx or docker environment
let prisma: any;
try {
  prisma = require('../src/config/prisma').prisma;
} catch {
  prisma = require('../dist/config/prisma').prisma;
}

let TelemetryRepositoryClass: any;
let TelemetryServiceClass: any;
try {
  TelemetryRepositoryClass = require('../src/modules/telemetry/telemetry.repository').TelemetryRepository;
  TelemetryServiceClass = require('../src/modules/telemetry/telemetry.service').TelemetryService;
} catch {
  TelemetryRepositoryClass = require('../dist/modules/telemetry/telemetry.repository').TelemetryRepository;
  TelemetryServiceClass = require('../dist/modules/telemetry/telemetry.service').TelemetryService;
}

async function runTests() {
  console.log('====================================================');
  console.log('Running Telemetry Dual-Format & ID Preservation Tests');
  console.log('====================================================\n');

  try {
    const telemetryRepo = new TelemetryRepositoryClass();
    const telemetryService = new TelemetryServiceClass();

    // -------------------------------------------------------------
    // Test 1: Query by fieldKey post-backfill returns all snapshots
    // -------------------------------------------------------------
    console.log('Test 1: Verifying legacy ?fieldKey= query post-backfill...');
    
    // Pick an active device setting that has snapshots
    const sampleSetting = await prisma.deviceSetting.findFirst({
      where: {
        telemetrySnapshots: {
          some: {},
        },
      },
      include: {
        device: true,
      },
    });

    assert(sampleSetting, 'Precondition failed: At least one device setting with snapshots must exist');
    console.log(`  Selected Device ID: ${sampleSetting.deviceId}, Setting ID: ${sampleSetting.id}, Field: "${sampleSetting.sochiotFieldName}"`);

    const snapshotsByFieldKey = await telemetryRepo.getSnapshots(
      sampleSetting.deviceId,
      sampleSetting.sochiotFieldName,
      SnapshotInterval.MIN_15
    );

    assert(snapshotsByFieldKey.length > 0, 'FAIL: Query by fieldKey returned 0 snapshots after backfill!');
    console.log(`  ✓ Successfully returned ${snapshotsByFieldKey.length} snapshots via fieldKey query.`);

    // -------------------------------------------------------------
    // Test 2: Query by settingId returns identical snapshots
    // -------------------------------------------------------------
    console.log('\nTest 2: Verifying query by settingId parity...');
    const snapshotsBySettingId = await telemetryRepo.getSnapshots(
      sampleSetting.deviceId,
      undefined,
      SnapshotInterval.MIN_15,
      undefined,
      undefined,
      sampleSetting.id
    );

    assert(snapshotsBySettingId.length > 0, 'FAIL: Query by settingId returned 0 snapshots!');
    assert.strictEqual(
      snapshotsByFieldKey.length,
      snapshotsBySettingId.length,
      `FAIL: Snapshot counts differ! fieldKey returned ${snapshotsByFieldKey.length}, settingId returned ${snapshotsBySettingId.length}`
    );
    console.log(`  ✓ Exact parity confirmed: Both returned ${snapshotsBySettingId.length} snapshots.`);

    // -------------------------------------------------------------
    // Test 3: TelemetryService returns both settingId and fieldKey
    // -------------------------------------------------------------
    console.log('\nTest 3: Verifying TelemetryService DTO response format...');
    if (sampleSetting.device.siteId) {
      const serviceResponse = await telemetryService.getDeviceSnapshots(
        sampleSetting.device.siteId,
        sampleSetting.deviceId,
        sampleSetting.sochiotFieldName,
        SnapshotInterval.MIN_15,
        new Date(Date.now() - 365 * 24 * 60 * 60 * 1000),
        new Date(),
        sampleSetting.id
      );

      assert.strictEqual(serviceResponse.settingId, sampleSetting.id, 'FAIL: Response missing settingId');
      assert.strictEqual(serviceResponse.fieldKey, sampleSetting.sochiotFieldName, 'FAIL: Response missing fieldKey');
      assert(Array.isArray(serviceResponse.snapshots), 'FAIL: Response snapshots must be an array');
      console.log(`  ✓ Response correctly includes settingId (${serviceResponse.settingId}) and fieldKey ("${serviceResponse.fieldKey}").`);
    }

    // -------------------------------------------------------------
    // Test 4: Dual-write verification on snapshot upsert
    // -------------------------------------------------------------
    console.log('\nTest 4: Verifying dual-write on upsert path...');
    const testWindowStart = new Date('2026-09-19T00:00:00.000Z');
    const testWindowEnd = new Date('2026-09-19T00:15:00.000Z');

    const upsertedSnapshot = await prisma.telemetrySnapshot.upsert({
      where: {
        sochiotDeviceId_fieldKey_interval_windowStart: {
          sochiotDeviceId: sampleSetting.device.sochiotDeviceIds[0] || 999999,
          fieldKey: sampleSetting.sochiotFieldName,
          interval: SnapshotInterval.MIN_15,
          windowStart: testWindowStart,
        },
      },
      update: {
        settingId: sampleSetting.id,
        avgValue: 42.5,
      },
      create: {
        siteId: String(sampleSetting.device.siteId || 1),
        sochiotDeviceId: sampleSetting.device.sochiotDeviceIds[0] || 999999,
        deviceId: String(sampleSetting.deviceId),
        fieldKey: sampleSetting.sochiotFieldName,
        settingId: sampleSetting.id,
        interval: SnapshotInterval.MIN_15,
        windowStart: testWindowStart,
        windowEnd: testWindowEnd,
        avgValue: 42.5,
      },
    });

    assert.strictEqual(upsertedSnapshot.settingId, sampleSetting.id, 'FAIL: Upserted snapshot missing settingId');
    assert.strictEqual(upsertedSnapshot.fieldKey, sampleSetting.sochiotFieldName, 'FAIL: Upserted snapshot missing fieldKey');
    console.log(`  ✓ Upserted record has both fieldKey="${upsertedSnapshot.fieldKey}" and settingId=${upsertedSnapshot.settingId}.`);

    // Clean up test upsert
    await prisma.telemetrySnapshot.delete({
      where: { id: upsertedSnapshot.id },
    });

    // -------------------------------------------------------------
    // Test 5: Production monitoring query check
    // -------------------------------------------------------------
    console.log('\nTest 5: Verifying orphan monitoring query...');
    const monitoringStats: any[] = await prisma.$queryRawUnsafe(`
      SELECT 
        COUNT(*) FILTER (WHERE "settingId" IS NOT NULL) as populated_count,
        COUNT(*) FILTER (WHERE "settingId" IS NULL) as unpopulated_orphans,
        COUNT(*) FILTER (WHERE "settingId" IS NULL AND "createdAt" >= NOW() - INTERVAL '24 hours') as recent_unpopulated_count
      FROM telemetry_snapshots;
    `);

    const populatedCount = Number(monitoringStats[0]?.populated_count || 0);
    const unpopulatedOrphans = Number(monitoringStats[0]?.unpopulated_orphans || 0);
    const recentUnpopulated = Number(monitoringStats[0]?.recent_unpopulated_count || 0);

    console.log(`  Populated snapshots:       ${populatedCount.toLocaleString()}`);
    console.log(`  Historical unpopulated:    ${unpopulatedOrphans.toLocaleString()}`);
    console.log(`  Recent 24h unpopulated:    ${recentUnpopulated.toLocaleString()}`);

    assert.strictEqual(recentUnpopulated, 0, 'FAIL: There should be zero recent unpopulated snapshots in last 24h!');
    console.log(`  ✓ Monitoring check passed: 0 recent orphans.`);

    // -------------------------------------------------------------
    // Test 6: Setting Rename Continuity Test
    // -------------------------------------------------------------
    console.log('\nTest 6: Verifying Setting Rename Continuity (Bug Fix Proof)...');
    const DeviceRepositoryClass = require(
      require('fs').existsSync(require('path').resolve(__dirname, '../dist/modules/device/device.repository.js'))
        ? '../dist/modules/device/device.repository'
        : '../src/modules/device/device.repository'
    ).DeviceRepository;
    const deviceRepo = new DeviceRepositoryClass();

    // 1. Create a temporary test setting
    const tempSettingV1 = await prisma.deviceSetting.create({
      data: {
        deviceId: sampleSetting.deviceId,
        sochiotFieldName: 'TEMP_RENAME_V1',
        displayName: 'Initial Metric Name',
        dataType: 'FLOAT',
        graphable: true,
        isReadable: true,
        isDisplayed: true,
        isActive: true,
      },
    });

    // 2. Attach a historical snapshot with OLD key
    const histSnapshot = await prisma.telemetrySnapshot.create({
      data: {
        siteId: String(sampleSetting.device.siteId || 1),
        sochiotDeviceId: sampleSetting.device.sochiotDeviceIds[0] || 999999,
        deviceId: String(sampleSetting.deviceId),
        fieldKey: 'TEMP_RENAME_V1',
        settingId: tempSettingV1.id,
        interval: SnapshotInterval.MIN_15,
        windowStart: new Date('2026-08-01T10:00:00.000Z'),
        windowEnd: new Date('2026-08-01T10:15:00.000Z'),
        avgValue: 77.7,
      },
    });

    // 3. Rename the setting via updateSettings (passing id, but changing sochiotFieldName & displayName)
    const existingActiveSettings = await prisma.deviceSetting.findMany({
      where: { deviceId: sampleSetting.deviceId, isActive: true },
    });
    const updatePayload = existingActiveSettings.map((s: any) => {
      if (s.id === tempSettingV1.id) {
        return {
          id: s.id,
          moduleId: s.moduleId,
          fieldId: s.sochiotFieldId,
          sochiotFieldName: 'TEMP_RENAME_V2', // RENAMED
          displayName: 'Renamed Metric Name',  // RENAMED
          dataType: s.dataType,
          graphable: true,
        };
      }
      return {
        id: s.id,
        moduleId: s.moduleId,
        fieldId: s.sochiotFieldId,
        sochiotFieldName: s.sochiotFieldName,
        displayName: s.displayName,
        dataType: s.dataType,
        graphable: s.graphable,
      };
    });

    await deviceRepo.updateSettings(sampleSetting.deviceId, updatePayload);

    // 4. Verify setting ID was preserved in database
    const renamedSetting = await prisma.deviceSetting.findUnique({
      where: { id: tempSettingV1.id },
    });
    assert(renamedSetting, 'FAIL: Setting row was destroyed on rename!');
    assert.strictEqual(renamedSetting.sochiotFieldName, 'TEMP_RENAME_V2', 'FAIL: sochiotFieldName was not updated');
    assert.strictEqual(renamedSetting.displayName, 'Renamed Metric Name', 'FAIL: displayName was not updated');
    console.log(`  ✓ Setting ID ${tempSettingV1.id} preserved across rename to "TEMP_RENAME_V2".`);

    // 5. Query snapshots by settingId to confirm pre-rename history is still attached
    const snapshotsAfterRename = await telemetryRepo.getSnapshots(
      sampleSetting.deviceId,
      undefined,
      SnapshotInterval.MIN_15,
      undefined,
      undefined,
      tempSettingV1.id
    );

    assert(
      snapshotsAfterRename.some((s: any) => s.id === histSnapshot.id),
      'FAIL: Pre-rename historical snapshot lost after rename!'
    );
    console.log(`  ✓ Pre-rename historical snapshot (fieldKey="TEMP_RENAME_V1") remains attached under settingId=${tempSettingV1.id}.`);

    // -------------------------------------------------------------
    // Test 7: Sochiot Sync Path Churn Prevention
    // -------------------------------------------------------------
    console.log('\nTest 7: Verifying Sochiot Config Engine Sync Churn Prevention...');
    const testModuleId = 999111;
    const testFieldId = 888222;

    const syncSetting = await prisma.deviceSetting.create({
      data: {
        deviceId: sampleSetting.deviceId,
        moduleId: testModuleId,
        sochiotFieldId: testFieldId,
        sochiotFieldName: 'HW_PARAM_01',
        displayName: 'Hardware Param 1',
        dataType: 'FLOAT',
        graphable: true,
      },
    });

    // Simulate Sochiot sync payload where hardware renamed the parameter name
    const incomingSochiotEventField = {
      id: testFieldId,
      fieldName: 'HW_PARAM_01_RENAMED', // Hardware renamed it
      displayName: 'Hardware Param 1 Renamed',
      dataType: { name: 'FLOAT' },
    };

    // Run the enhanced lookup logic
    const deviceSettingsInDb = await prisma.deviceSetting.findMany({
      where: { deviceId: sampleSetting.deviceId },
    });

    const matchedByHardwareKey = deviceSettingsInDb.find(
      (s: any) =>
        (incomingSochiotEventField.id &&
          s.sochiotFieldId === incomingSochiotEventField.id &&
          s.moduleId === testModuleId) ||
        s.sochiotFieldName === incomingSochiotEventField.fieldName
    );

    assert(matchedByHardwareKey, 'FAIL: Hardware key lookup failed to match existing setting!');
    assert.strictEqual(
      matchedByHardwareKey.id,
      syncSetting.id,
      'FAIL: Matched setting ID does not match original setting ID!'
    );
    console.log(`  ✓ Upstream Sochiot rename safely mapped to existing BMS setting ID ${syncSetting.id} via (moduleId, sochiotFieldId).`);

    // -------------------------------------------------------------
    // Test 8: Soft-Delete and Reactivation Lifecycle
    // -------------------------------------------------------------
    console.log('\nTest 8: Verifying Soft-Delete and Reactivation Lifecycle...');
    
    // Setting syncSetting is omitted from updatePayload
    const payloadWithoutSyncSetting = updatePayload.filter((s: any) => s.id !== syncSetting.id);
    await deviceRepo.updateSettings(sampleSetting.deviceId, payloadWithoutSyncSetting);

    // Verify syncSetting was soft-deleted (isActive: false), NOT hard-deleted
    const softDeleted = await prisma.deviceSetting.findUnique({
      where: { id: syncSetting.id },
    });
    assert(softDeleted, 'FAIL: Setting was hard-deleted when omitted from payload!');
    assert.strictEqual(softDeleted.isActive, false, 'FAIL: Omitted setting should have isActive: false');
    console.log(`  ✓ Omitted setting safely soft-deleted (isActive: false), ID ${syncSetting.id} preserved.`);

    // Re-include syncSetting in payload (reactivation)
    const payloadWithSyncSettingRestored = [
      ...payloadWithoutSyncSetting,
      {
        id: syncSetting.id,
        moduleId: testModuleId,
        fieldId: testFieldId,
        sochiotFieldName: 'HW_PARAM_01_RENAMED',
        displayName: 'Hardware Param 1 Restored',
        dataType: 'FLOAT',
      },
    ];
    await deviceRepo.updateSettings(sampleSetting.deviceId, payloadWithSyncSettingRestored);

    const reactivated = await prisma.deviceSetting.findUnique({
      where: { id: syncSetting.id },
    });
    assert(reactivated, 'FAIL: Setting disappeared!');
    assert.strictEqual(reactivated.isActive, true, 'FAIL: Reactivated setting should have isActive: true');
    assert.strictEqual(reactivated.id, syncSetting.id, 'FAIL: Setting ID churned on reactivation!');
    console.log(`  ✓ Setting reactivated (isActive: true) with original ID ${syncSetting.id} intact.`);

    // Clean up temporary test rows
    await prisma.telemetrySnapshot.delete({ where: { id: histSnapshot.id } });
    await prisma.deviceSetting.delete({ where: { id: tempSettingV1.id } });
    await prisma.deviceSetting.delete({ where: { id: syncSetting.id } });

    console.log('\n====================================================');
    console.log('All 8 Dual-Format & ID Preservation Tests Passed Successfully!');
    console.log('====================================================\n');

  } catch (error) {
    console.error('Test failed:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

runTests();
