-- CreateIndex
CREATE INDEX "assets_siteId_deletedAt_idx" ON "assets"("siteId", "deletedAt");

-- CreateIndex
CREATE INDEX "assets_parent_id_deletedAt_idx" ON "assets"("parent_id", "deletedAt");

-- CreateIndex
CREATE INDEX "devices_siteId_isActive_idx" ON "devices"("siteId", "isActive");

-- CreateIndex
CREATE INDEX "devices_assetId_isActive_idx" ON "devices"("assetId", "isActive");

-- CreateIndex
CREATE INDEX "devices_energyGroupId_idx" ON "devices"("energyGroupId");

-- CreateIndex
CREATE INDEX "dg_sessions_deviceId_stoppedAt_idx" ON "dg_sessions"("deviceId", "stoppedAt");

-- CreateIndex
CREATE INDEX "dg_sessions_stoppedAt_startedAt_idx" ON "dg_sessions"("stoppedAt", "startedAt");
