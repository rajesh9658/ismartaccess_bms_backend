import assert from 'node:assert';
import { prisma } from '../src/config/prisma';
import { connectMongo } from '../src/config/mongo';
import { getActiveDevicesWithGraphableFields } from '../src/scheduler/telemetryRollup';
import { TelemetryService } from '../src/modules/telemetry/telemetry.service';
import { SnapshotInterval } from '../src/generated/prisma/client';

async function verify() {
  console.log('====================================================');
  console.log('Verifying Telemetry Rollup & Snapshots for Device 4');
  console.log('====================================================\n');

  await prisma.$connect();
  await connectMongo();

  // 1. Verify getActiveDevicesWithGraphableFields includes Device 4
  console.log('Step 1: Checking getActiveDevicesWithGraphableFields()...');
  const pairs = await getActiveDevicesWithGraphableFields();
  const dev4Pairs = pairs.filter(p => p.deviceId === 4);
  console.log(`  Found ${dev4Pairs.length} graphable field pairs for Device 4:`);
  for (const p of dev4Pairs) {
    console.log(`    - Field "${p.fieldKey}" (sochiotDeviceId: ${p.sochiotDeviceId}, setting: "${p.fieldDef.displayName}")`);
  }
  assert(dev4Pairs.length > 0, 'Device 4 must have graphable pairs');

  // 2. Perform resync for Device 4 covering the gap: 2026-09-23 09:00 UTC to now
  console.log('\nStep 2: Resyncing telemetry for Device 4 (Site 1, Device 4)...');
  const telemetryService = new TelemetryService();
  const fromDate = new Date('2026-09-23T09:00:00.000Z');
  const toDate = new Date();

  const resyncResult = await telemetryService.resyncDeviceTelemetry(1, 4, {
    from: fromDate.toISOString(),
    to: toDate.toISOString(),
  });
  console.log('  Resync result:', resyncResult);

  // 3. Query snapshots for Device 4 using the exact URL query params from user:
  // interval=HOURLY&from=2026-09-24T06:22:51.533Z&to=2026-09-25T06:22:51.533Z
  console.log('\nStep 3: Querying snapshots for Device 4 with user params...');
  const userFrom = new Date('2026-09-24T06:22:51.533Z');
  const userTo = new Date('2026-09-25T06:22:51.533Z');

  const hourlySnapshots: any = await telemetryService.getDeviceSnapshots(
    1,
    4,
    undefined,
    SnapshotInterval.HOURLY,
    userFrom,
    userTo
  );

  console.log(`  Device Name: ${hourlySnapshots.deviceName}`);
  console.log(`  Settings Count: ${hourlySnapshots.settingsCount}`);
  for (const s of hourlySnapshots.settings) {
    console.log(`    Setting: ${s.displayName} (${s.fieldKey}) -> Snapshots: ${s.totalSnapshots}`);
    if (s.snapshots.length > 0) {
      const firstSnap = s.snapshots[0];
      const lastSnap = s.snapshots[s.snapshots.length - 1];
      console.log(`      First: ${firstSnap.windowStart} (avg: ${firstSnap.avgValue})`);
      console.log(`      Last:  ${lastSnap.windowStart} (avg: ${lastSnap.avgValue})`);
    }
  }

  const totalSnapshots = hourlySnapshots.settings.reduce((acc: number, s: any) => acc + s.totalSnapshots, 0);
  assert(totalSnapshots > 0, 'Hourly snapshots must now exist in the requested window');
  console.log(`\n  ✓ SUCCESS: Verified ${totalSnapshots} hourly snapshots generated for Device 4 in requested window!`);

  // 4. Also check 15-minute snapshots
  const min15Snapshots: any = await telemetryService.getDeviceSnapshots(
    1,
    4,
    undefined,
    SnapshotInterval.MIN_15,
    userFrom,
    userTo
  );
  const totalMin15 = min15Snapshots.settings.reduce((acc: number, s: any) => acc + s.totalSnapshots, 0);
  console.log(`  ✓ SUCCESS: Verified ${totalMin15} 15-minute snapshots generated for Device 4 in requested window!`);

  process.exit(0);
}

verify().catch(err => {
  console.error('Verification error:', err);
  process.exit(1);
});
