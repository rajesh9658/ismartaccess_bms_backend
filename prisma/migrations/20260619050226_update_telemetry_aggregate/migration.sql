-- AlterEnum
ALTER TYPE "SnapshotInterval" ADD VALUE 'MONTHLY';

-- CreateTable
CREATE TABLE "telemetry_aggregates" (
    "id" SERIAL NOT NULL,
    "siteId" INTEGER NOT NULL,
    "deviceId" INTEGER NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "interval" "SnapshotInterval" NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "windowEnd" TIMESTAMP(3) NOT NULL,
    "avgValue" DOUBLE PRECISION,
    "minValue" DOUBLE PRECISION,
    "maxValue" DOUBLE PRECISION,
    "firstValue" DOUBLE PRECISION,
    "lastValue" DOUBLE PRECISION,
    "sumValue" DOUBLE PRECISION,
    "readingCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "telemetry_aggregates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "telemetry_aggregates_deviceId_idx" ON "telemetry_aggregates"("deviceId");

-- CreateIndex
CREATE INDEX "telemetry_aggregates_windowStart_idx" ON "telemetry_aggregates"("windowStart");

-- CreateIndex
CREATE UNIQUE INDEX "telemetry_aggregates_deviceId_fieldKey_interval_windowStart_key" ON "telemetry_aggregates"("deviceId", "fieldKey", "interval", "windowStart");
