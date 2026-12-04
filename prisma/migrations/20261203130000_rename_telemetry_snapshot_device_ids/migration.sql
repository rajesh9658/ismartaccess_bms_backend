BEGIN;

ALTER TABLE "telemetry_snapshots" RENAME COLUMN "sochiotDeviceId" TO "externalDeviceId";
ALTER TABLE "telemetry_snapshots" RENAME COLUMN "deviceId" TO "internalDeviceId";

ALTER INDEX "telemetry_snapshots_sochiotDeviceId_interval_windowStart_idx"
    RENAME TO "telemetry_snapshots_externalDeviceId_interval_windowStart_idx";
ALTER INDEX "telemetry_snapshots_deviceId_interval_windowStart_idx"
    RENAME TO "telemetry_snapshots_internalDeviceId_interval_windowStart_idx";
ALTER INDEX "telemetry_snapshots_deviceId_settingId_interval_windowStart_idx"
    RENAME TO "telemetry_snapshots_internalDeviceId_settingId_interval_win_idx";
ALTER INDEX "telemetry_snapshots_deviceId_fieldKey_interval_windowStart_key"
    RENAME TO "telemetry_snapshots_internalDeviceId_fieldKey_interval_wind_key";

COMMIT;
