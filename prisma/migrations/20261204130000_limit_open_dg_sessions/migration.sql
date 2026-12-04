CREATE UNIQUE INDEX "dg_sessions_one_open_per_device_idx"
ON "dg_sessions" ("deviceId")
WHERE "stoppedAt" IS NULL;
