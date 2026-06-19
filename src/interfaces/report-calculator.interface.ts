import { SnapshotInterval } from '../generated/prisma/client';

/**
 * Report Calculator strategy interface
 */
export interface ReportCalculator {
  generate(
    deviceId: number,
    startDate: Date,
    endDate: Date,
    interval?: SnapshotInterval
  ): Promise<any>;
}
