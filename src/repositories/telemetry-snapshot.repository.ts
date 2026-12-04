import { prisma } from '../config/prisma';
import { Prisma, SnapshotInterval } from '../generated/prisma/client';

interface BucketKey {
  deviceId: string;
  interval: SnapshotInterval;
  windowStart: Date;
}

export type StagedSnapshot = Prisma.TelemetrySnapshotUncheckedCreateInput;

export class TelemetrySnapshotRepository {
  async getLateReplayCheckpoint(initialArrivalAt: Date): Promise<Date> {
    const where = { job: 'late-event-replay' };
    const checkpoint = await prisma.telemetryReplayCheckpoint.findUnique({ where });
    if (checkpoint) return checkpoint.nextArrivalAt;

    await prisma.telemetryReplayCheckpoint.createMany({
      data: { ...where, nextArrivalAt: initialArrivalAt },
      skipDuplicates: true,
    });
    return (await prisma.telemetryReplayCheckpoint.findUniqueOrThrow({ where })).nextArrivalAt;
  }

  async advanceLateReplayCheckpoint(from: Date, to: Date): Promise<void> {
    await prisma.telemetryReplayCheckpoint.updateMany({
      where: { job: 'late-event-replay', nextArrivalAt: from },
      data: { nextArrivalAt: to },
    });
  }

  async claimBuckets(deviceIds: string[], interval: SnapshotInterval, windowStart: Date, token: string) {
    // Use the same row order for overlapping runs and bound the statement size.
    const ids = [...new Set(deviceIds)].sort();
    for (let offset = 0; offset < ids.length; offset += 250) {
      const batch = ids.slice(offset, offset + 250);
      await prisma.$executeRaw`
        INSERT INTO "telemetry_rollup_claims" ("deviceId", "interval", "windowStart", "token")
        SELECT id, ${interval}::"SnapshotInterval", ${windowStart.toISOString()}::timestamptz AT TIME ZONE 'UTC', ${token}
        FROM unnest(ARRAY[${Prisma.join(batch)}]::text[]) AS ids(id)
        ORDER BY id
        ON CONFLICT ("deviceId", "interval", "windowStart") DO UPDATE SET "token" = EXCLUDED."token"
      `;
    }
  }

  async releaseClaims(token: string) {
    await prisma.telemetryRollupClaim.deleteMany({ where: { token } });
  }

  async findSnapshots(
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
          gte: startDate,
          lt: endDate,
        },
      },
      orderBy: {
        windowStart: 'asc',
      },
    });
  }

  async findPreviousSnapshots(deviceIds: string[], interval: SnapshotInterval, windowStart: Date) {
    return prisma.telemetrySnapshot.findMany({
      where: { internalDeviceId: { in: deviceIds }, interval, windowStart },
      select: { internalDeviceId: true, siteId: true, fieldKey: true, lastValue: true, maxValue: true, avgValue: true, delta: true },
    });
  }

  async publishBucket(key: BucketKey, token: string, activeFieldKeys: string[], snapshots: StagedSnapshot[]) {
    return prisma.$transaction(async tx => {
      // A successful delete acquires the row lock until publication commits.
      // A newer claim replaces the token before it reads MongoDB, fencing old runs.
      const claim = await tx.telemetryRollupClaim.deleteMany({ where: { ...key, token } });
      if (claim.count === 0) return 'superseded';

      const existing = await tx.telemetrySnapshot.findMany({
        where: {
          internalDeviceId: key.deviceId,
          interval: key.interval,
          windowStart: key.windowStart,
          fieldKey: { in: activeFieldKeys },
        },
        select: { fieldKey: true },
      });
      const stagedFields = new Set(snapshots.map(snapshot => snapshot.fieldKey));
      if (existing.some(snapshot => !stagedFields.has(snapshot.fieldKey))) return 'incomplete';

      for (const snapshot of snapshots) {
        const { internalDeviceId, fieldKey, interval, windowStart, ...values } = snapshot;
        await tx.telemetrySnapshot.upsert({
          where: { internalDeviceId_fieldKey_interval_windowStart: { internalDeviceId, fieldKey, interval, windowStart } },
          update: values,
          create: snapshot,
        });
      }
      return 'published';
    }, { maxWait: 5000, timeout: 15000 });
  }
}
