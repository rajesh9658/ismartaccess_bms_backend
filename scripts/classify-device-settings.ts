import { prisma } from '../src/config/prisma';

// Exact static patterns that indicate configuration or nameplate fields (isTelemetry: false)
const STATIC_PATTERNS = [
  /\b(ct[_\s-]?ratio|pt[_\s-]?ratio|multiplication[_\s-]?factor)\b/i,
  /\b(eb[_\s-]?tariff|dg[_\s-]?tariff|tariff|tariff[_\s-]?rate)\b/i,
  /\b(sanctioned[_\s-]?load|contract[_\s-]?demand|connected[_\s-]?load)\b/i,
  /\b(serial[_\s-]?no|serial[_\s-]?number|model[_\s-]?no|model[_\s-]?number)\b/i,
  /\b(firmware[_\s-]?version|hardware[_\s-]?version|mac[_\s-]?address|ip[_\s-]?address)\b/i,
];

// Patterns that MUST NOT be classified as static even if they contain words like "factor"
const EXCLUDE_FROM_STATIC = [
  /\b(power[_\s-]?factor|pf|load[_\s-]?factor|distortion[_\s-]?factor)\b/i,
];

// Patterns that indicate cumulative register counters (isCumulative: true)
const CUMULATIVE_PATTERNS = [
  /\b(kwh|kvah|kvarh|dmd-kwh|dmd-kvah)\b/i,
  /\b(total[_\s-]?active[_\s-]?energy|total[_\s-]?reactive[_\s-]?energy|apparent[_\s-]?energy|net[_\s-]?energy)\b/i,
  /\b(water[_\s-]?meter|run[_\s-]?hours|operating[_\s-]?hours|gas[_\s-]?volume)\b/i,
];

const CUMULATIVE_UNITS = new Set([
  'KWH', 'KVAH', 'KVARH', 'DMD-KWH', 'DMD-KVAH', 'M3', 'L', 'LITERS', 'HOURS', 'HRS'
]);

export async function classifyDeviceSettings(execute = false) {
  console.log('====================================================');
  console.log(`Device Settings Classification Job [Mode: ${execute ? 'EXECUTE' : 'DRY-RUN'}]`);
  console.log('====================================================\n');

  const allSettings = await prisma.deviceSetting.findMany({
    select: {
      id: true,
      deviceId: true,
      sochiotFieldName: true,
      displayName: true,
      unit: true,
      dataType: true,
      isCommand: true,
      isTelemetry: true,
      isCumulative: true,
    },
  });

  console.log(`Loaded ${allSettings.length} total device settings from database.\n`);

  let telemetryToFalseCount = 0;
  let cumulativeToTrueCount = 0;
  let cumulativeToFalseCount = 0;
  const ambiguousMatches: any[] = [];
  const updatesToApply: Array<{ id: number; isTelemetry: boolean; isCumulative: boolean }> = [];

  for (const s of allSettings) {
    const descriptor = [s.sochiotFieldName, s.displayName].filter(Boolean).join(' ').trim();
    const unitUpper = (s.unit || '').trim().toUpperCase();

    // 1. Determine isTelemetry
    let isTelemetry = true;
    if (s.isCommand) {
      // Command and setting fields are control registers, not incoming time-series telemetry
      isTelemetry = false;
    } else {
      const isExcluded = EXCLUDE_FROM_STATIC.some(pattern => pattern.test(descriptor));
      
      if (!isExcluded) {
        if (STATIC_PATTERNS.some(pattern => pattern.test(descriptor))) {
          isTelemetry = false;
        } else if (/\b(ratio|factor)\b/i.test(descriptor)) {
          ambiguousMatches.push({
            id: s.id,
            deviceId: s.deviceId,
            field: s.sochiotFieldName,
            displayName: s.displayName,
            reason: 'Contains "ratio" or "factor" but not matched to known patterns'
          });
        }
      }
    }

    // 2. Determine isCumulative
    let isCumulative = false;
    if (isTelemetry) {
      if (CUMULATIVE_UNITS.has(unitUpper) || CUMULATIVE_PATTERNS.some(pattern => pattern.test(descriptor))) {
        // Double check not instantaneous power (kW is instantaneous, kWh is cumulative)
        if (!/\b(kw|kva|kvar)\b/i.test(unitUpper) || unitUpper.includes('H')) {
          isCumulative = true;
        }
      }
    }

    // Check if changes needed
    const telemetryChanged = s.isTelemetry !== isTelemetry;
    const cumulativeChanged = s.isCumulative !== isCumulative;

    if (telemetryChanged || cumulativeChanged) {
      if (!isTelemetry && s.isTelemetry) telemetryToFalseCount++;
      if (isCumulative && !s.isCumulative) cumulativeToTrueCount++;
      if (!isCumulative && s.isCumulative) cumulativeToFalseCount++;

      updatesToApply.push({
        id: s.id,
        isTelemetry,
        isCumulative,
      });
    }
  }

  console.log('Classification Summary:');
  console.log(`- Settings to mark isTelemetry = false (static metadata): ${telemetryToFalseCount}`);
  console.log(`- Settings to mark isCumulative = true (counters):        ${cumulativeToTrueCount}`);
  console.log(`- Settings to mark isCumulative = false (instantaneous):   ${cumulativeToFalseCount}`);
  console.log(`- Total settings requiring update:                         ${updatesToApply.length}`);
  console.log(`- Ambiguous matches flagged for human review:              ${ambiguousMatches.length}\n`);

  if (ambiguousMatches.length > 0) {
    console.log('⚠️ Ambiguous Matches (left as-is):');
    console.table(ambiguousMatches.slice(0, 15));
    if (ambiguousMatches.length > 15) {
      console.log(`... and ${ambiguousMatches.length - 15} more.`);
    }
    console.log('');
  }

  if (execute && updatesToApply.length > 0) {
    console.log('Applying updates to PostgreSQL in batched transaction...');
    const BATCH_SIZE = 500;
    for (let i = 0; i < updatesToApply.length; i += BATCH_SIZE) {
      const batch = updatesToApply.slice(i, i + BATCH_SIZE);
      await prisma.$transaction(
        batch.map(u =>
          prisma.deviceSetting.update({
            where: { id: u.id },
            data: {
              isTelemetry: u.isTelemetry,
              isCumulative: u.isCumulative,
            },
          })
        )
      );
      console.log(`✓ Applied batch ${i + 1} - ${Math.min(i + BATCH_SIZE, updatesToApply.length)} of ${updatesToApply.length}`);
    }
    console.log('\n✅ Classification backfill successfully executed.');
  } else if (!execute) {
    console.log('ℹ️ Dry-run completed. No changes written to database. Run with --execute to apply.');
  }

  return {
    total: allSettings.length,
    updates: updatesToApply.length,
    ambiguousCount: ambiguousMatches.length,
  };
}

if (require.main === module) {
  const isExecute = process.argv.includes('--execute');
  classifyDeviceSettings(isExecute)
    .then(() => prisma.$disconnect())
    .catch((err) => {
      console.error('Fatal error during classification backfill:', err);
      prisma.$disconnect();
      process.exit(1);
    });
}
