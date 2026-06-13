-- CreateEnum
CREATE TYPE "DeviceCategory" AS ENUM ('ENERGY_METER', 'UG_TANK', 'AG_TANK', 'PUMP', 'VALVE', 'GENERATOR', 'LT_PANEL', 'FIRE_PUMP', 'HVAC_CHILLER', 'HVAC_AHU', 'HVAC_COOLING_TOWER', 'VRV', 'AQI_SENSOR', 'BREAKER', 'STP', 'WTP', 'LIFT', 'LIGHTING', 'FIRE_PANEL', 'CONTROLLER', 'SENSOR', 'OTHER');

-- CreateEnum
CREATE TYPE "AreaScope" AS ENUM ('SITE', 'BUILDING');

-- CreateEnum
CREATE TYPE "FunctionalSystem" AS ENUM ('WATER_SUPPLY', 'SEWAGE', 'WATER_TREATMENT', 'DG_POWER', 'ELECTRICAL', 'FIRE_SAFETY', 'HVAC', 'LIGHTING_CONTROL', 'LIFT_ELEVATOR', 'AIR_QUALITY', 'GENERIC');

-- CreateEnum
CREATE TYPE "ReportScope" AS ENUM ('SITE', 'BUILDING', 'AREA', 'DEVICE', 'ENERGY_GROUP');

-- CreateEnum
CREATE TYPE "ReportType" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('PENDING', 'GENERATING', 'READY', 'FAILED');

-- CreateEnum
CREATE TYPE "CommandStatus" AS ENUM ('SENT', 'ACKNOWLEDGED', 'FAILED');

-- CreateEnum
CREATE TYPE "ActionSource" AS ENUM ('USER', 'RULE_ENGINE', 'SCHEDULE', 'SYSTEM');

-- CreateEnum
CREATE TYPE "SnapshotInterval" AS ENUM ('MIN_15', 'HOURLY', 'DAILY');

-- CreateEnum
CREATE TYPE "AlarmState" AS ENUM ('NORMAL', 'WARNING', 'ALARM', 'CRITICAL', 'MAINTENANCE', 'INACTIVE', 'SENSOR_FAULT');

-- CreateEnum
CREATE TYPE "TicketStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "TicketPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateTable
CREATE TABLE "sites" (
    "id" TEXT NOT NULL,
    "sochiotLocationId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "city" TEXT,
    "state" TEXT,
    "pincode" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "buildings" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "totalFloors" INTEGER,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "buildings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "areas" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "buildingId" TEXT,
    "scope" "AreaScope" NOT NULL,
    "functionalSystem" "FunctionalSystem" NOT NULL DEFAULT 'GENERIC',
    "name" TEXT NOT NULL,
    "description" TEXT,
    "floorNumber" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "areas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "energy_groups" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "energy_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_profiles" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "DeviceCategory" NOT NULL,
    "functionalSystem" "FunctionalSystem" NOT NULL DEFAULT 'GENERIC',
    "description" TEXT,
    "fieldMappings" JSONB NOT NULL,
    "defaultThresholds" JSONB NOT NULL,
    "dashboardConfig" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "device_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "devices" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "areaId" TEXT,
    "buildingId" TEXT,
    "profileId" TEXT NOT NULL,
    "energyGroupId" TEXT,
    "sochiotDeviceId" INTEGER NOT NULL,
    "sochiotPanelId" INTEGER,
    "sochiotModuleId" INTEGER,
    "sochiotMeta" JSONB,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "serialNumber" TEXT,
    "category" "DeviceCategory" NOT NULL,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "thresholdConfig" JSONB,
    "liveFields" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "installedAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "telemetry_snapshots" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "sochiotDeviceId" INTEGER NOT NULL,
    "deviceId" TEXT NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "interval" "SnapshotInterval" NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "windowEnd" TIMESTAMP(3) NOT NULL,
    "avgValue" DOUBLE PRECISION,
    "minValue" DOUBLE PRECISION,
    "maxValue" DOUBLE PRECISION,
    "firstValue" DOUBLE PRECISION,
    "lastValue" DOUBLE PRECISION,
    "sumValue" DOUBLE PRECISION,
    "readingCount" INTEGER NOT NULL DEFAULT 0,
    "alarmState" "AlarmState" NOT NULL DEFAULT 'NORMAL',
    "alarmCount" INTEGER NOT NULL DEFAULT 0,
    "normalCount" INTEGER NOT NULL DEFAULT 0,
    "maintenanceCount" INTEGER NOT NULL DEFAULT 0,
    "sensorFaultCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "telemetry_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_commands" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "requestedByUserId" TEXT,
    "source" "ActionSource" NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "commandValue" TEXT NOT NULL,
    "sochiotPayload" JSONB,
    "sochiotResponse" JSONB,
    "status" "CommandStatus" NOT NULL DEFAULT 'SENT',
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "metadata" JSONB,

    CONSTRAINT "device_commands_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "module_action_logs" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "source" "ActionSource" NOT NULL,
    "performedByUserId" TEXT,
    "previousValue" TEXT,
    "newValue" TEXT,
    "metadata" JSONB,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "succeededAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "failureReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "module_action_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dg_sessions" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "stoppedAt" TIMESTAMP(3),
    "runtimeMinutes" INTEGER,
    "generatedUnits" DOUBLE PRECISION,
    "fuelConsumedLitres" DOUBLE PRECISION,
    "dieselRatePerLitre" DOUBLE PRECISION,
    "totalCost" DOUBLE PRECISION,
    "costPerUnit" DOUBLE PRECISION,
    "avgLoadKw" DOUBLE PRECISION,
    "peakLoadKw" DOUBLE PRECISION,
    "startedByUserId" TEXT,
    "stoppedByUserId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dg_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reports" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "reportType" "ReportType" NOT NULL,
    "scope" "ReportScope" NOT NULL,
    "status" "ReportStatus" NOT NULL DEFAULT 'PENDING',
    "scopeEntityId" TEXT NOT NULL,
    "functionalSystem" "FunctionalSystem",
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "generatedData" JSONB,
    "pdfUrl" TEXT,
    "generatedAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    "requestedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_devices" (
    "reportId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,

    CONSTRAINT "report_devices_pkey" PRIMARY KEY ("reportId","deviceId")
);

-- CreateTable
CREATE TABLE "tickets" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "buildingId" TEXT,
    "areaId" TEXT,
    "deviceId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" "TicketStatus" NOT NULL DEFAULT 'OPEN',
    "priority" "TicketPriority" NOT NULL DEFAULT 'MEDIUM',
    "reportedByUserId" TEXT NOT NULL,
    "assignedToUserId" TEXT,
    "resolvedByUserId" TEXT,
    "slaHours" INTEGER,
    "dueAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_comments" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "authorUserId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "isInternal" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ticket_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_attachments" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "uploadedByUserId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSizeBytes" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ticket_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sites_sochiotLocationId_key" ON "sites"("sochiotLocationId");

-- CreateIndex
CREATE INDEX "sites_sochiotLocationId_idx" ON "sites"("sochiotLocationId");

-- CreateIndex
CREATE INDEX "buildings_siteId_idx" ON "buildings"("siteId");

-- CreateIndex
CREATE INDEX "areas_siteId_idx" ON "areas"("siteId");

-- CreateIndex
CREATE INDEX "areas_buildingId_idx" ON "areas"("buildingId");

-- CreateIndex
CREATE INDEX "areas_siteId_scope_idx" ON "areas"("siteId", "scope");

-- CreateIndex
CREATE INDEX "areas_siteId_functionalSystem_idx" ON "areas"("siteId", "functionalSystem");

-- CreateIndex
CREATE INDEX "energy_groups_siteId_idx" ON "energy_groups"("siteId");

-- CreateIndex
CREATE UNIQUE INDEX "energy_groups_siteId_name_key" ON "energy_groups"("siteId", "name");

-- CreateIndex
CREATE INDEX "device_profiles_category_idx" ON "device_profiles"("category");

-- CreateIndex
CREATE INDEX "device_profiles_functionalSystem_idx" ON "device_profiles"("functionalSystem");

-- CreateIndex
CREATE UNIQUE INDEX "device_profiles_category_key" ON "device_profiles"("category");

-- CreateIndex
CREATE UNIQUE INDEX "devices_sochiotDeviceId_key" ON "devices"("sochiotDeviceId");

-- CreateIndex
CREATE INDEX "devices_siteId_idx" ON "devices"("siteId");

-- CreateIndex
CREATE INDEX "devices_areaId_idx" ON "devices"("areaId");

-- CreateIndex
CREATE INDEX "devices_buildingId_idx" ON "devices"("buildingId");

-- CreateIndex
CREATE INDEX "devices_sochiotDeviceId_idx" ON "devices"("sochiotDeviceId");

-- CreateIndex
CREATE INDEX "devices_profileId_idx" ON "devices"("profileId");

-- CreateIndex
CREATE INDEX "devices_energyGroupId_idx" ON "devices"("energyGroupId");

-- CreateIndex
CREATE INDEX "devices_siteId_category_idx" ON "devices"("siteId", "category");

-- CreateIndex
CREATE INDEX "telemetry_snapshots_siteId_interval_windowStart_idx" ON "telemetry_snapshots"("siteId", "interval", "windowStart");

-- CreateIndex
CREATE INDEX "telemetry_snapshots_sochiotDeviceId_interval_windowStart_idx" ON "telemetry_snapshots"("sochiotDeviceId", "interval", "windowStart");

-- CreateIndex
CREATE INDEX "telemetry_snapshots_deviceId_interval_windowStart_idx" ON "telemetry_snapshots"("deviceId", "interval", "windowStart");

-- CreateIndex
CREATE INDEX "telemetry_snapshots_deviceId_fieldKey_interval_windowStart_idx" ON "telemetry_snapshots"("deviceId", "fieldKey", "interval", "windowStart");

-- CreateIndex
CREATE UNIQUE INDEX "telemetry_snapshots_sochiotDeviceId_fieldKey_interval_windo_key" ON "telemetry_snapshots"("sochiotDeviceId", "fieldKey", "interval", "windowStart");

-- CreateIndex
CREATE INDEX "device_commands_deviceId_idx" ON "device_commands"("deviceId");

-- CreateIndex
CREATE INDEX "device_commands_siteId_idx" ON "device_commands"("siteId");

-- CreateIndex
CREATE INDEX "device_commands_deviceId_sentAt_idx" ON "device_commands"("deviceId", "sentAt");

-- CreateIndex
CREATE INDEX "device_commands_requestedByUserId_idx" ON "device_commands"("requestedByUserId");

-- CreateIndex
CREATE INDEX "module_action_logs_deviceId_createdAt_idx" ON "module_action_logs"("deviceId", "createdAt");

-- CreateIndex
CREATE INDEX "module_action_logs_siteId_createdAt_idx" ON "module_action_logs"("siteId", "createdAt");

-- CreateIndex
CREATE INDEX "module_action_logs_performedByUserId_createdAt_idx" ON "module_action_logs"("performedByUserId", "createdAt");

-- CreateIndex
CREATE INDEX "dg_sessions_deviceId_idx" ON "dg_sessions"("deviceId");

-- CreateIndex
CREATE INDEX "dg_sessions_siteId_startedAt_idx" ON "dg_sessions"("siteId", "startedAt");

-- CreateIndex
CREATE INDEX "reports_siteId_reportType_idx" ON "reports"("siteId", "reportType");

-- CreateIndex
CREATE INDEX "reports_siteId_scope_idx" ON "reports"("siteId", "scope");

-- CreateIndex
CREATE INDEX "reports_status_idx" ON "reports"("status");

-- CreateIndex
CREATE INDEX "reports_periodStart_periodEnd_idx" ON "reports"("periodStart", "periodEnd");

-- CreateIndex
CREATE INDEX "report_devices_deviceId_idx" ON "report_devices"("deviceId");

-- CreateIndex
CREATE INDEX "tickets_siteId_status_idx" ON "tickets"("siteId", "status");

-- CreateIndex
CREATE INDEX "tickets_deviceId_idx" ON "tickets"("deviceId");

-- CreateIndex
CREATE INDEX "tickets_areaId_idx" ON "tickets"("areaId");

-- CreateIndex
CREATE INDEX "tickets_buildingId_idx" ON "tickets"("buildingId");

-- CreateIndex
CREATE INDEX "tickets_assignedToUserId_idx" ON "tickets"("assignedToUserId");

-- CreateIndex
CREATE INDEX "tickets_status_priority_idx" ON "tickets"("status", "priority");

-- CreateIndex
CREATE INDEX "ticket_comments_ticketId_idx" ON "ticket_comments"("ticketId");

-- CreateIndex
CREATE INDEX "ticket_attachments_ticketId_idx" ON "ticket_attachments"("ticketId");

-- AddForeignKey
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "areas" ADD CONSTRAINT "areas_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "areas" ADD CONSTRAINT "areas_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "buildings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "energy_groups" ADD CONSTRAINT "energy_groups_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "buildings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "device_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_energyGroupId_fkey" FOREIGN KEY ("energyGroupId") REFERENCES "energy_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_commands" ADD CONSTRAINT "device_commands_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_commands" ADD CONSTRAINT "device_commands_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "module_action_logs" ADD CONSTRAINT "module_action_logs_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "module_action_logs" ADD CONSTRAINT "module_action_logs_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dg_sessions" ADD CONSTRAINT "dg_sessions_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dg_sessions" ADD CONSTRAINT "dg_sessions_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_devices" ADD CONSTRAINT "report_devices_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_devices" ADD CONSTRAINT "report_devices_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "buildings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_comments" ADD CONSTRAINT "ticket_comments_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_attachments" ADD CONSTRAINT "ticket_attachments_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
