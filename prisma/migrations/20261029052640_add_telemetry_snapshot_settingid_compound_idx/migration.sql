-- CreateIndex
CREATE INDEX "telemetry_snapshots_deviceId_settingId_interval_windowStart_idx" ON "telemetry_snapshots"("deviceId", "settingId", "interval", "windowStart");
