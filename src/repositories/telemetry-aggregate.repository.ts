import { prisma } from '../config/prisma';
import { SnapshotInterval } from '../generated/prisma/client';

// Helper to shift a Date object to IST (adds 5.5 hours)
const toIST = (date: Date): Date => {
  return new Date(date.getTime() + 5.5 * 60 * 60 * 1000);
};
/**
 * ⚠️ DEPRECATED & DORMANT (DO NOT USE)
 * This repository manages writes/reads to `telemetry_aggregates`, which is superseded by `telemetry_snapshots`.
 * Retained temporarily to prevent breakage; planned for full removal.
 */
export class TelemetryAggregateRepository {
  /**
   * Idempotently upsert a single telemetry aggregate record (stored in IST)
   */
  upsert(data: {
    siteId: number;
    deviceId: number;
    fieldKey: string;
    settingId?: number | null;
    interval: SnapshotInterval;
    windowStart: Date;
    windowEnd: Date;
    avgValue?: number | null;
    minValue?: number | null;
    maxValue?: number | null;
    firstValue?: number | null;
    lastValue?: number | null;
    sumValue?: number | null;
    readingCount: number;
  }) {
    const istStart = toIST(data.windowStart);
    const istEnd = toIST(data.windowEnd);

    return prisma.telemetryAggregate.upsert({
      where: {
        deviceId_fieldKey_interval_windowStart: {
          deviceId: data.deviceId,
          fieldKey: data.fieldKey,
          interval: data.interval,
          windowStart: istStart,
        },
      },
      update: {
        settingId: data.settingId,
        avgValue: data.avgValue,
        minValue: data.minValue,
        maxValue: data.maxValue,
        firstValue: data.firstValue,
        lastValue: data.lastValue,
        sumValue: data.sumValue,
        readingCount: data.readingCount,
        windowEnd: istEnd,
        siteId: data.siteId,
      },
      create: {
        siteId: data.siteId,
        deviceId: data.deviceId,
        fieldKey: data.fieldKey,
        settingId: data.settingId,
        interval: data.interval,
        windowStart: istStart,
        windowEnd: istEnd,
        avgValue: data.avgValue,
        minValue: data.minValue,
        maxValue: data.maxValue,
        firstValue: data.firstValue,
        lastValue: data.lastValue,
        sumValue: data.sumValue,
        readingCount: data.readingCount,
      },
    });
  }

  /**
   * Batch upsert telemetry aggregates
   */
  async upsertMany(records: Array<{
    siteId: number;
    deviceId: number;
    fieldKey: string;
    settingId?: number | null;
    interval: SnapshotInterval;
    windowStart: Date;
    windowEnd: Date;
    avgValue?: number | null;
    minValue?: number | null;
    maxValue?: number | null;
    firstValue?: number | null;
    lastValue?: number | null;
    sumValue?: number | null;
    readingCount: number;
  }>) {
    // Perform upserts in a transaction to guarantee atomicity and efficiency
    return prisma.$transaction(
      records.map((record) =>
        this.upsert(record)
      )
    );
  }

  /**
   * Query telemetry aggregates for a given device, fields, interval, and date range
   */
  async findAggregates(
    deviceId: number,
    fieldKeys: string[],
    interval: SnapshotInterval,
    startDate: Date,
    endDate: Date
  ) {
    return prisma.telemetrySnapshot.findMany({
      where: {
        internalDeviceId: String(deviceId),
        fieldKey: { in: fieldKeys },
        interval,
        windowStart: {
          // TelemetrySnapshot timestamps are already stored in UTC.
          gte: startDate,
          lt: endDate,
        },
      },
      orderBy: {
        windowStart: 'asc',
      },
    });
  }

  /**
   * Delete aggregates within a date range for re-runs
   */
  async deleteAggregates(
    deviceId: number,
    fieldKeys: string[],
    interval: SnapshotInterval,
    startDate: Date,
    endDate: Date
  ) {
    return prisma.telemetryAggregate.deleteMany({
      where: {
        deviceId,
        fieldKey: { in: fieldKeys },
        interval,
        windowStart: {
          gte: toIST(startDate),
          lte: toIST(endDate),
        },
      },
    });
  }
}
