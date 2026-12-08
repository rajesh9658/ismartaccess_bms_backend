-- Additive migration for Event Engine watermarks, data quality, freshness, and verified-good tracking

ALTER TABLE "telemetry_snapshots"
  ADD COLUMN IF NOT EXISTS "dataQuality" TEXT DEFAULT 'good',
  ADD COLUMN IF NOT EXISTS "freshnessState" TEXT,
  ADD COLUMN IF NOT EXISTS "latestVerifiedGoodValue" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "latestVerifiedGoodAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "anomalyFlags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE TABLE IF NOT EXISTS "telemetry_device_watermarks" (
  "siteId" INTEGER NOT NULL,
  "deviceId" INTEGER NOT NULL,
  "lastArrivalAt" TIMESTAMP(3),
  "lastEventAt" TIMESTAMP(3),
  "lastEventId" TEXT,
  "cursor" TEXT,
  "lastMode" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "telemetry_device_watermarks_pkey" PRIMARY KEY ("siteId", "deviceId")
);

CREATE INDEX IF NOT EXISTS "telemetry_device_watermarks_lastArrivalAt_idx"
  ON "telemetry_device_watermarks"("lastArrivalAt");
