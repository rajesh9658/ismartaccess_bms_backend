-- AlterTable telemetry_snapshots
ALTER TABLE "telemetry_snapshots" ADD COLUMN IF NOT EXISTS "settingId" INTEGER;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "telemetry_snapshots_settingId_interval_windowStart_idx" ON "telemetry_snapshots"("settingId", "interval", "windowStart");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'telemetry_snapshots_settingId_fkey'
    ) THEN
        ALTER TABLE "telemetry_snapshots" 
        ADD CONSTRAINT "telemetry_snapshots_settingId_fkey" 
        FOREIGN KEY ("settingId") REFERENCES "device_settings"("id") 
        ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

-- AlterTable telemetry_aggregates
ALTER TABLE "telemetry_aggregates" ADD COLUMN IF NOT EXISTS "settingId" INTEGER;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "telemetry_aggregates_settingId_interval_windowStart_idx" ON "telemetry_aggregates"("settingId", "interval", "windowStart");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'telemetry_aggregates_settingId_fkey'
    ) THEN
        ALTER TABLE "telemetry_aggregates" 
        ADD CONSTRAINT "telemetry_aggregates_settingId_fkey" 
        FOREIGN KEY ("settingId") REFERENCES "device_settings"("id") 
        ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;
