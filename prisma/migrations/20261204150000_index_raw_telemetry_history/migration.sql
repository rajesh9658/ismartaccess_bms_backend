CREATE INDEX "raw_telemetry_siteId_createdAt_id_idx" ON "raw_telemetry" ("siteId", "createdAt" DESC, "id" DESC);
CREATE INDEX "raw_telemetry_siteId_deviceId_createdAt_id_idx" ON "raw_telemetry" ("siteId", "deviceId", "createdAt" DESC, "id" DESC);
CREATE INDEX "raw_telemetry_siteId_moduleId_createdAt_id_idx" ON "raw_telemetry" ("siteId", "moduleId", "createdAt" DESC, "id" DESC);
