import { ReportCalculator } from '../interfaces/report-calculator.interface';
import { SnapshotInterval } from '../generated/prisma/client';

export class DefaultCalculator implements ReportCalculator {
  async generate(
    deviceId: number,
    startDate: Date,
    endDate: Date,
    interval: SnapshotInterval = SnapshotInterval.HOURLY
  ): Promise<any> {
    return {
      deviceId,
      startDate,
      endDate,
      interval,
      summary: {},
      data: [],
    };
  }
}
