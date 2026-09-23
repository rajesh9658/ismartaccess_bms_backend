-- AlterTable device_settings
ALTER TABLE "device_settings" ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN NOT NULL DEFAULT true;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "device_settings_deviceId_isActive_idx" ON "device_settings"("deviceId", "isActive");
