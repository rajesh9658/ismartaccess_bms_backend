-- AlterTable
ALTER TABLE "device_settings" ADD COLUMN "isTelemetry" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "device_settings" ADD COLUMN "isCumulative" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "device_settings_deviceId_isTelemetry_idx" ON "device_settings"("deviceId", "isTelemetry");
