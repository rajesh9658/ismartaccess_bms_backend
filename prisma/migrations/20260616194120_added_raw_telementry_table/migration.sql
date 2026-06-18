-- CreateTable
CREATE TABLE "raw_telemetry" (
    "id" SERIAL NOT NULL,
    "siteId" INTEGER NOT NULL,
    "deviceId" INTEGER NOT NULL,
    "moduleId" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "raw_telemetry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "raw_telemetry_siteId_idx" ON "raw_telemetry"("siteId");

-- CreateIndex
CREATE INDEX "raw_telemetry_deviceId_idx" ON "raw_telemetry"("deviceId");

-- CreateIndex
CREATE INDEX "raw_telemetry_moduleId_idx" ON "raw_telemetry"("moduleId");

-- CreateIndex
CREATE INDEX "raw_telemetry_createdAt_idx" ON "raw_telemetry"("createdAt");
