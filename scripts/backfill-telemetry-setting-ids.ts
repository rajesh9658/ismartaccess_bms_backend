// Support both src/config/prisma (for local tsx) and dist/config/prisma (for container)
let prisma: any;
try {
  prisma = require('../src/config/prisma').prisma;
} catch {
  prisma = require('../dist/config/prisma').prisma;
}

async function backfillTelemetrySettingIds() {
  const startTime = Date.now();
  console.log('====================================================');
  console.log('Starting Telemetry Setting ID Backfill Maintenance Job');
  console.log('====================================================\n');

  try {
    // -----------------------------------------------------------
    // Step 1: Backfill telemetry_aggregates
    // -----------------------------------------------------------
    console.log('[1/2] Backfilling telemetry_aggregates...');
    const aggResult = await prisma.$executeRawUnsafe(`
      UPDATE telemetry_aggregates ta
      SET "settingId" = ds.id
      FROM device_settings ds
      WHERE ds."deviceId" = ta."deviceId"
        AND ds."sochiotFieldName" = ta."fieldKey"
        AND ta."settingId" IS NULL;
    `);
    console.log(`✓ Updated ${aggResult} rows in telemetry_aggregates.\n`);

    // -----------------------------------------------------------
    // Step 2: Batched backfill of telemetry_snapshots
    // -----------------------------------------------------------
    console.log('[2/2] Backfilling telemetry_snapshots in batches of 20,000...');

    const initialStats: any[] = await prisma.$queryRawUnsafe(`
      SELECT 
        COUNT(*) as total_snapshots,
        COUNT("settingId") as already_populated,
        COUNT(*) - COUNT("settingId") as remaining
      FROM telemetry_snapshots;
    `);
    const totalSnapshots = Number(initialStats[0]?.total_snapshots || 0);
    const alreadyPopulated = Number(initialStats[0]?.already_populated || 0);
    const remaining = Number(initialStats[0]?.remaining || 0);

    console.log(`Total snapshots: ${totalSnapshots.toLocaleString()}`);
    console.log(`Already populated: ${alreadyPopulated.toLocaleString()}`);
    console.log(`Remaining unpopulated: ${remaining.toLocaleString()}\n`);

    const BATCH_SIZE = 20000;
    let batchNumber = 0;
    let totalUpdatedInBatches = 0;

    while (true) {
      batchNumber++;
      const batchStart = Date.now();

      const updatedCount = await prisma.$executeRawUnsafe(`
        WITH to_update AS (
          SELECT ts.id AS snapshot_id, ds.id AS setting_id
          FROM telemetry_snapshots ts
          JOIN device_settings ds 
            ON ds."deviceId" = CAST(ts."internalDeviceId" AS INTEGER)
           AND ds."sochiotFieldName" = ts."fieldKey"
          WHERE ts."settingId" IS NULL
          LIMIT ${BATCH_SIZE}
        )
        UPDATE telemetry_snapshots ts
        SET "settingId" = to_update.setting_id
        FROM to_update
        WHERE ts.id = to_update.snapshot_id;
      `);

      totalUpdatedInBatches += updatedCount;
      const batchDuration = ((Date.now() - batchStart) / 1000).toFixed(2);

      if (updatedCount > 0) {
        console.log(
          `  Batch #${batchNumber}: Updated ${updatedCount.toLocaleString()} snapshots (${batchDuration}s) | Total updated: ${totalUpdatedInBatches.toLocaleString()}`
        );
      }

      if (updatedCount < BATCH_SIZE) {
        console.log(`\n✓ Batched snapshot backfill complete (${batchNumber} batches processed).`);
        break;
      }
    }

    // -----------------------------------------------------------
    // Step 3: Final Verification Summary
    // -----------------------------------------------------------
    const finalStats: any[] = await prisma.$queryRawUnsafe(`
      SELECT 
        COUNT(*) as total_snapshots,
        COUNT("settingId") as populated_snapshots,
        COUNT(*) - COUNT("settingId") as unpopulated_snapshots
      FROM telemetry_snapshots;
    `);

    const totalDuration = ((Date.now() - startTime) / 1000).toFixed(2);
    console.log('\n====================================================');
    console.log('Backfill Summary Report');
    console.log('====================================================');
    console.log(`Total duration:              ${totalDuration}s`);
    console.log(`Total snapshots:             ${Number(finalStats[0]?.total_snapshots).toLocaleString()}`);
    console.log(`Successfully populated:      ${Number(finalStats[0]?.populated_snapshots).toLocaleString()}`);
    console.log(`Unpopulated (orphaned rows): ${Number(finalStats[0]?.unpopulated_snapshots).toLocaleString()}`);
    console.log('====================================================\n');

  } catch (error) {
    console.error('CRITICAL: Backfill script failed with error:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

backfillTelemetrySettingIds();
