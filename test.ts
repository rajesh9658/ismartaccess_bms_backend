
import { prisma } from './src/config/prisma';
import { EnergyMeterCalculator } from './src/calculators/energy-meter.calculator';
import { SnapshotInterval } from './src/generated/prisma/client';

async function main() {
  const calc = new EnergyMeterCalculator();
  const res = await calc.generate(9, new Date('2026-06-23T00:00:00.000Z'), new Date('2026-06-28T00:00:00.000Z'), SnapshotInterval.MIN_15);
  console.log('DATA LENGTH:', res.data.length);
  console.log('SUMMARY:', res.summary);
}
main().catch(console.error).finally(() => prisma.\\\());

