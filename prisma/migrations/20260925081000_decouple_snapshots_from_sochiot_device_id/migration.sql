-- AlterTable
ALTER TABLE "telemetry_snapshots" ALTER COLUMN "sochiotDeviceId" DROP NOT NULL;

-- DropIndex
DROP INDEX IF EXISTS "telemetry_snapshots_sochiotDeviceId_fieldKey_interval_windo_key";
DROP INDEX IF EXISTS "telemetry_snapshots_deviceId_fieldKey_interval_windowStart_idx";

-- CreateIndex
CREATE UNIQUE INDEX "telemetry_snapshots_deviceId_fieldKey_interval_windowStart_key" ON "telemetry_snapshots"("deviceId", "fieldKey", "interval", "windowStart");
