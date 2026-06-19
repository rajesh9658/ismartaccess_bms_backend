import { DeviceCategory } from '../generated/prisma/client';
import { ReportCalculator } from '../interfaces/report-calculator.interface';
import { EnergyMeterCalculator } from '../calculators/energy-meter.calculator';
import { DgCalculator } from '../calculators/dg.calculator';
import { TemperatureHumidityCalculator } from '../calculators/temperature-humidity.calculator';
import { TankCalculator } from '../calculators/tank.calculator';
import { PumpCalculator } from '../calculators/pump.calculator';
import { DefaultCalculator } from '../calculators/default.calculator';

export class ReportCalculatorFactory {
  /**
   * Select and return the correct ReportCalculator strategy based on device category.
   */
  static getCalculator(category: DeviceCategory): ReportCalculator {
    switch (category) {
      case DeviceCategory.ENERGY_METER:
      case DeviceCategory.LT_PANEL:
        return new EnergyMeterCalculator();
      case DeviceCategory.GENERATOR:
        return new DgCalculator();
      case DeviceCategory.UG_TANK:
      case DeviceCategory.AG_TANK:
        return new TankCalculator();
      case DeviceCategory.PUMP:
        return new PumpCalculator();
      case DeviceCategory.SENSOR:
      case DeviceCategory.AQI_SENSOR:
        return new TemperatureHumidityCalculator();
      default:
        return new DefaultCalculator();
    }
  }
}
