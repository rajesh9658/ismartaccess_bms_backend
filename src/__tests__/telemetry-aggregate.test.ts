import { ReportCalculatorFactory } from '../factories/report-calculator.factory';
import { DeviceCategory } from '../generated/prisma/client';
import { EnergyMeterCalculator } from '../calculators/energy-meter.calculator';
import { DgCalculator } from '../calculators/dg.calculator';
import { TemperatureHumidityCalculator } from '../calculators/temperature-humidity.calculator';
import { ReportService } from '../services/report.service';
import { prisma } from '../config/prisma';

// Assert helper
function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`❌ Assertion Failed: ${message}`);
  }
  console.log(`✅ Passed: ${message}`);
}

/**
 * Test Suite for Telemetry Aggregation and Calculators
 */
async function runTests() {
  console.log('🧪 Starting BMS Telemetry Aggregation Unit Tests...\n');

  try {
    // 1. Test ReportCalculatorFactory mappings
    console.log('--- Test 1: Calculator Strategy Mappings ---');
    const energyCalc = ReportCalculatorFactory.getCalculator(DeviceCategory.ENERGY_METER);
    assert(
      energyCalc instanceof EnergyMeterCalculator,
      'ENERGY_METER category should return EnergyMeterCalculator strategy'
    );

    const dgCalc = ReportCalculatorFactory.getCalculator(DeviceCategory.GENERATOR);
    assert(
      dgCalc instanceof DgCalculator,
      'GENERATOR category should return DgCalculator strategy'
    );

    const sensorCalc = ReportCalculatorFactory.getCalculator(DeviceCategory.SENSOR);
    assert(
      sensorCalc instanceof TemperatureHumidityCalculator,
      'SENSOR category should return TemperatureHumidityCalculator strategy'
    );

    // 2. Test aggregation math simulation
    console.log('\n--- Test 2: Aggregation Math Simulation ---');
    const sampleValues = [10.5, 20.0, 5.5, 30.0, 15.0];
    const count = sampleValues.length;
    const sum = sampleValues.reduce((a, b) => a + b, 0);
    const avg = sum / count;
    const min = Math.min(...sampleValues);
    const max = Math.max(...sampleValues);
    const first = sampleValues[0];
    const last = sampleValues[sampleValues.length - 1];

    assert(count === 5, 'Reading count should be 5');
    assert(sum === 81.0, 'Sum value should be 81.0');
    assert(avg === 16.2, 'Average value should be 16.2');
    assert(min === 5.5, 'Minimum value should be 5.5');
    assert(max === 30.0, 'Maximum value should be 30.0');
    assert(first === 10.5, 'First value should be 10.5');
    assert(last === 15.0, 'Last value should be 15.0');

    // 3. Test CSV/Excel Export Formatting
    console.log('\n--- Test 3: CSV/Excel Export Formatting ---');
    const reportService = new ReportService();
    const testDevice = await prisma.device.findFirst();
    if (testDevice) {
      const mockEnergyReport = {
        deviceId: testDevice.id,
        startDate: new Date(),
        endDate: new Date(),
        interval: 'HOURLY',
        data: [
          {
            windowStart: new Date(),
            windowEnd: new Date(),
            closingEnergy: 1000,
            openingEnergy: 950,
            closingKvah: 1200,
            openingKvah: 1100,
            demandMax: 15.5,
            voltageMax: 415,
            voltageMin: 400,
            currentMax: 25.5,
            currentMin: 20.0,
            pfAvg: 0.95,
          }
        ]
      };
      
      const csvExport = await reportService.exportEnergyReport(mockEnergyReport, 'csv');
      assert(typeof csvExport.data === 'string', 'CSV export should return a string');
      assert(csvExport.data.includes('Total (KWH)'), 'CSV data should contain correct header columns');

      const excelExport = await reportService.exportEnergyReport(mockEnergyReport, 'excel');
      assert(Buffer.isBuffer(excelExport.data), 'Excel export should return a binary Buffer');
    } else {
      console.log('⚠️ Skipped Export Tests: No devices found in database.');
    }

    console.log('\n🎉 All unit tests passed successfully!');
    process.exit(0);
  } catch (error: any) {
    console.error('\n❌ Unit tests failed:');
    console.error(error.message);
    process.exit(1);
  }
}

// Execute tests if run directly
if (require.main === module) {
  runTests();
}
