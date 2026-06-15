/*
  Warnings:

  - The primary key for the `areas` table will be changed. If it partially fails, the table could be left without primary key constraint.
  - The `id` column on the `areas` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The `buildingId` column on the `areas` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The primary key for the `buildings` table will be changed. If it partially fails, the table could be left without primary key constraint.
  - The `id` column on the `buildings` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The primary key for the `device_commands` table will be changed. If it partially fails, the table could be left without primary key constraint.
  - The `id` column on the `device_commands` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The primary key for the `devices` table will be changed. If it partially fails, the table could be left without primary key constraint.
  - The `id` column on the `devices` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The `areaId` column on the `devices` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The `buildingId` column on the `devices` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The `energyGroupId` column on the `devices` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The primary key for the `dg_sessions` table will be changed. If it partially fails, the table could be left without primary key constraint.
  - The `id` column on the `dg_sessions` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The primary key for the `energy_groups` table will be changed. If it partially fails, the table could be left without primary key constraint.
  - The `id` column on the `energy_groups` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The primary key for the `module_action_logs` table will be changed. If it partially fails, the table could be left without primary key constraint.
  - The `id` column on the `module_action_logs` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The primary key for the `report_devices` table will be changed. If it partially fails, the table could be left without primary key constraint.
  - The primary key for the `reports` table will be changed. If it partially fails, the table could be left without primary key constraint.
  - The `id` column on the `reports` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The primary key for the `sites` table will be changed. If it partially fails, the table could be left without primary key constraint.
  - The `id` column on the `sites` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The primary key for the `ticket_attachments` table will be changed. If it partially fails, the table could be left without primary key constraint.
  - The `id` column on the `ticket_attachments` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The primary key for the `ticket_comments` table will be changed. If it partially fails, the table could be left without primary key constraint.
  - The `id` column on the `ticket_comments` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The primary key for the `tickets` table will be changed. If it partially fails, the table could be left without primary key constraint.
  - The `id` column on the `tickets` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The `buildingId` column on the `tickets` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The `areaId` column on the `tickets` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The `deviceId` column on the `tickets` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - Changed the type of `siteId` on the `areas` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `siteId` on the `buildings` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `siteId` on the `device_commands` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `deviceId` on the `device_commands` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `siteId` on the `devices` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `siteId` on the `dg_sessions` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `deviceId` on the `dg_sessions` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `siteId` on the `energy_groups` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `siteId` on the `module_action_logs` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `deviceId` on the `module_action_logs` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `reportId` on the `report_devices` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `deviceId` on the `report_devices` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `siteId` on the `reports` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `ticketId` on the `ticket_attachments` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `ticketId` on the `ticket_comments` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `siteId` on the `tickets` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.

*/
-- CreateEnum
CREATE TYPE "FieldDataType" AS ENUM ('FLOAT', 'INTEGER', 'BOOLEAN', 'STRING', 'ENUM');

-- DropForeignKey
ALTER TABLE "areas" DROP CONSTRAINT "areas_buildingId_fkey";

-- DropForeignKey
ALTER TABLE "areas" DROP CONSTRAINT "areas_siteId_fkey";

-- DropForeignKey
ALTER TABLE "buildings" DROP CONSTRAINT "buildings_siteId_fkey";

-- DropForeignKey
ALTER TABLE "device_commands" DROP CONSTRAINT "device_commands_deviceId_fkey";

-- DropForeignKey
ALTER TABLE "device_commands" DROP CONSTRAINT "device_commands_siteId_fkey";

-- DropForeignKey
ALTER TABLE "devices" DROP CONSTRAINT "devices_areaId_fkey";

-- DropForeignKey
ALTER TABLE "devices" DROP CONSTRAINT "devices_buildingId_fkey";

-- DropForeignKey
ALTER TABLE "devices" DROP CONSTRAINT "devices_energyGroupId_fkey";

-- DropForeignKey
ALTER TABLE "devices" DROP CONSTRAINT "devices_siteId_fkey";

-- DropForeignKey
ALTER TABLE "dg_sessions" DROP CONSTRAINT "dg_sessions_deviceId_fkey";

-- DropForeignKey
ALTER TABLE "dg_sessions" DROP CONSTRAINT "dg_sessions_siteId_fkey";

-- DropForeignKey
ALTER TABLE "energy_groups" DROP CONSTRAINT "energy_groups_siteId_fkey";

-- DropForeignKey
ALTER TABLE "module_action_logs" DROP CONSTRAINT "module_action_logs_deviceId_fkey";

-- DropForeignKey
ALTER TABLE "module_action_logs" DROP CONSTRAINT "module_action_logs_siteId_fkey";

-- DropForeignKey
ALTER TABLE "report_devices" DROP CONSTRAINT "report_devices_deviceId_fkey";

-- DropForeignKey
ALTER TABLE "report_devices" DROP CONSTRAINT "report_devices_reportId_fkey";

-- DropForeignKey
ALTER TABLE "reports" DROP CONSTRAINT "reports_siteId_fkey";

-- DropForeignKey
ALTER TABLE "ticket_attachments" DROP CONSTRAINT "ticket_attachments_ticketId_fkey";

-- DropForeignKey
ALTER TABLE "ticket_comments" DROP CONSTRAINT "ticket_comments_ticketId_fkey";

-- DropForeignKey
ALTER TABLE "tickets" DROP CONSTRAINT "tickets_areaId_fkey";

-- DropForeignKey
ALTER TABLE "tickets" DROP CONSTRAINT "tickets_buildingId_fkey";

-- DropForeignKey
ALTER TABLE "tickets" DROP CONSTRAINT "tickets_deviceId_fkey";

-- DropForeignKey
ALTER TABLE "tickets" DROP CONSTRAINT "tickets_siteId_fkey";

-- AlterTable
ALTER TABLE "areas" DROP CONSTRAINT "areas_pkey",
DROP COLUMN "id",
ADD COLUMN     "id" SERIAL NOT NULL,
DROP COLUMN "siteId",
ADD COLUMN     "siteId" INTEGER NOT NULL,
DROP COLUMN "buildingId",
ADD COLUMN     "buildingId" INTEGER,
ADD CONSTRAINT "areas_pkey" PRIMARY KEY ("id");

-- AlterTable
ALTER TABLE "buildings" DROP CONSTRAINT "buildings_pkey",
DROP COLUMN "id",
ADD COLUMN     "id" SERIAL NOT NULL,
DROP COLUMN "siteId",
ADD COLUMN     "siteId" INTEGER NOT NULL,
ADD CONSTRAINT "buildings_pkey" PRIMARY KEY ("id");

-- AlterTable
ALTER TABLE "device_commands" DROP CONSTRAINT "device_commands_pkey",
DROP COLUMN "id",
ADD COLUMN     "id" SERIAL NOT NULL,
DROP COLUMN "siteId",
ADD COLUMN     "siteId" INTEGER NOT NULL,
DROP COLUMN "deviceId",
ADD COLUMN     "deviceId" INTEGER NOT NULL,
ADD CONSTRAINT "device_commands_pkey" PRIMARY KEY ("id");

-- AlterTable
ALTER TABLE "devices" DROP CONSTRAINT "devices_pkey",
ADD COLUMN     "sochiotTemplateId" INTEGER,
ADD COLUMN     "templateName" TEXT,
DROP COLUMN "id",
ADD COLUMN     "id" SERIAL NOT NULL,
DROP COLUMN "siteId",
ADD COLUMN     "siteId" INTEGER NOT NULL,
DROP COLUMN "areaId",
ADD COLUMN     "areaId" INTEGER,
DROP COLUMN "buildingId",
ADD COLUMN     "buildingId" INTEGER,
DROP COLUMN "energyGroupId",
ADD COLUMN     "energyGroupId" INTEGER,
ADD CONSTRAINT "devices_pkey" PRIMARY KEY ("id");

-- AlterTable
ALTER TABLE "dg_sessions" DROP CONSTRAINT "dg_sessions_pkey",
DROP COLUMN "id",
ADD COLUMN     "id" SERIAL NOT NULL,
DROP COLUMN "siteId",
ADD COLUMN     "siteId" INTEGER NOT NULL,
DROP COLUMN "deviceId",
ADD COLUMN     "deviceId" INTEGER NOT NULL,
ADD CONSTRAINT "dg_sessions_pkey" PRIMARY KEY ("id");

-- AlterTable
ALTER TABLE "energy_groups" DROP CONSTRAINT "energy_groups_pkey",
DROP COLUMN "id",
ADD COLUMN     "id" SERIAL NOT NULL,
DROP COLUMN "siteId",
ADD COLUMN     "siteId" INTEGER NOT NULL,
ADD CONSTRAINT "energy_groups_pkey" PRIMARY KEY ("id");

-- AlterTable
ALTER TABLE "module_action_logs" DROP CONSTRAINT "module_action_logs_pkey",
DROP COLUMN "id",
ADD COLUMN     "id" SERIAL NOT NULL,
DROP COLUMN "siteId",
ADD COLUMN     "siteId" INTEGER NOT NULL,
DROP COLUMN "deviceId",
ADD COLUMN     "deviceId" INTEGER NOT NULL,
ADD CONSTRAINT "module_action_logs_pkey" PRIMARY KEY ("id");

-- AlterTable
ALTER TABLE "report_devices" DROP CONSTRAINT "report_devices_pkey",
DROP COLUMN "reportId",
ADD COLUMN     "reportId" INTEGER NOT NULL,
DROP COLUMN "deviceId",
ADD COLUMN     "deviceId" INTEGER NOT NULL,
ADD CONSTRAINT "report_devices_pkey" PRIMARY KEY ("reportId", "deviceId");

-- AlterTable
ALTER TABLE "reports" DROP CONSTRAINT "reports_pkey",
DROP COLUMN "id",
ADD COLUMN     "id" SERIAL NOT NULL,
DROP COLUMN "siteId",
ADD COLUMN     "siteId" INTEGER NOT NULL,
ADD CONSTRAINT "reports_pkey" PRIMARY KEY ("id");

-- AlterTable
ALTER TABLE "sites" DROP CONSTRAINT "sites_pkey",
DROP COLUMN "id",
ADD COLUMN     "id" SERIAL NOT NULL,
ADD CONSTRAINT "sites_pkey" PRIMARY KEY ("id");

-- AlterTable
ALTER TABLE "ticket_attachments" DROP CONSTRAINT "ticket_attachments_pkey",
DROP COLUMN "id",
ADD COLUMN     "id" SERIAL NOT NULL,
DROP COLUMN "ticketId",
ADD COLUMN     "ticketId" INTEGER NOT NULL,
ADD CONSTRAINT "ticket_attachments_pkey" PRIMARY KEY ("id");

-- AlterTable
ALTER TABLE "ticket_comments" DROP CONSTRAINT "ticket_comments_pkey",
DROP COLUMN "id",
ADD COLUMN     "id" SERIAL NOT NULL,
DROP COLUMN "ticketId",
ADD COLUMN     "ticketId" INTEGER NOT NULL,
ADD CONSTRAINT "ticket_comments_pkey" PRIMARY KEY ("id");

-- AlterTable
ALTER TABLE "tickets" DROP CONSTRAINT "tickets_pkey",
DROP COLUMN "id",
ADD COLUMN     "id" SERIAL NOT NULL,
DROP COLUMN "siteId",
ADD COLUMN     "siteId" INTEGER NOT NULL,
DROP COLUMN "buildingId",
ADD COLUMN     "buildingId" INTEGER,
DROP COLUMN "areaId",
ADD COLUMN     "areaId" INTEGER,
DROP COLUMN "deviceId",
ADD COLUMN     "deviceId" INTEGER,
ADD CONSTRAINT "tickets_pkey" PRIMARY KEY ("id");

-- CreateTable
CREATE TABLE "device_settings" (
    "id" SERIAL NOT NULL,
    "deviceId" INTEGER NOT NULL,
    "moduleId" INTEGER,
    "moduleName" TEXT,
    "sochiotFieldId" INTEGER,
    "sochiotFieldName" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "dataType" "FieldDataType" NOT NULL,
    "unit" TEXT,
    "enumValues" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "defaultThresholds" JSONB,
    "warningHigh" DOUBLE PRECISION,
    "criticalHigh" DOUBLE PRECISION,
    "warningLow" DOUBLE PRECISION,
    "criticalLow" DOUBLE PRECISION,
    "isCommand" BOOLEAN NOT NULL DEFAULT false,
    "commandAlias" TEXT,
    "isReadable" BOOLEAN NOT NULL DEFAULT true,
    "isDisplayed" BOOLEAN NOT NULL DEFAULT true,
    "graphable" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "meta" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "device_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "device_settings_deviceId_idx" ON "device_settings"("deviceId");

-- CreateIndex
CREATE INDEX "device_settings_deviceId_isCommand_idx" ON "device_settings"("deviceId", "isCommand");

-- CreateIndex
CREATE UNIQUE INDEX "device_settings_deviceId_sochiotFieldName_key" ON "device_settings"("deviceId", "sochiotFieldName");

-- CreateIndex
CREATE INDEX "areas_siteId_idx" ON "areas"("siteId");

-- CreateIndex
CREATE INDEX "areas_buildingId_idx" ON "areas"("buildingId");

-- CreateIndex
CREATE INDEX "areas_siteId_scope_idx" ON "areas"("siteId", "scope");

-- CreateIndex
CREATE INDEX "areas_siteId_functionalSystem_idx" ON "areas"("siteId", "functionalSystem");

-- CreateIndex
CREATE INDEX "buildings_siteId_idx" ON "buildings"("siteId");

-- CreateIndex
CREATE INDEX "device_commands_deviceId_idx" ON "device_commands"("deviceId");

-- CreateIndex
CREATE INDEX "device_commands_siteId_idx" ON "device_commands"("siteId");

-- CreateIndex
CREATE INDEX "device_commands_deviceId_sentAt_idx" ON "device_commands"("deviceId", "sentAt");

-- CreateIndex
CREATE INDEX "devices_siteId_idx" ON "devices"("siteId");

-- CreateIndex
CREATE INDEX "devices_areaId_idx" ON "devices"("areaId");

-- CreateIndex
CREATE INDEX "devices_buildingId_idx" ON "devices"("buildingId");

-- CreateIndex
CREATE INDEX "devices_energyGroupId_idx" ON "devices"("energyGroupId");

-- CreateIndex
CREATE INDEX "devices_siteId_category_idx" ON "devices"("siteId", "category");

-- CreateIndex
CREATE INDEX "dg_sessions_deviceId_idx" ON "dg_sessions"("deviceId");

-- CreateIndex
CREATE INDEX "dg_sessions_siteId_startedAt_idx" ON "dg_sessions"("siteId", "startedAt");

-- CreateIndex
CREATE INDEX "energy_groups_siteId_idx" ON "energy_groups"("siteId");

-- CreateIndex
CREATE UNIQUE INDEX "energy_groups_siteId_name_key" ON "energy_groups"("siteId", "name");

-- CreateIndex
CREATE INDEX "module_action_logs_deviceId_createdAt_idx" ON "module_action_logs"("deviceId", "createdAt");

-- CreateIndex
CREATE INDEX "module_action_logs_siteId_createdAt_idx" ON "module_action_logs"("siteId", "createdAt");

-- CreateIndex
CREATE INDEX "report_devices_deviceId_idx" ON "report_devices"("deviceId");

-- CreateIndex
CREATE INDEX "reports_siteId_reportType_idx" ON "reports"("siteId", "reportType");

-- CreateIndex
CREATE INDEX "reports_siteId_scope_idx" ON "reports"("siteId", "scope");

-- CreateIndex
CREATE INDEX "ticket_attachments_ticketId_idx" ON "ticket_attachments"("ticketId");

-- CreateIndex
CREATE INDEX "ticket_comments_ticketId_idx" ON "ticket_comments"("ticketId");

-- CreateIndex
CREATE INDEX "tickets_siteId_status_idx" ON "tickets"("siteId", "status");

-- CreateIndex
CREATE INDEX "tickets_deviceId_idx" ON "tickets"("deviceId");

-- CreateIndex
CREATE INDEX "tickets_areaId_idx" ON "tickets"("areaId");

-- CreateIndex
CREATE INDEX "tickets_buildingId_idx" ON "tickets"("buildingId");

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
ALTER TABLE "devices" ADD CONSTRAINT "devices_energyGroupId_fkey" FOREIGN KEY ("energyGroupId") REFERENCES "energy_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_settings" ADD CONSTRAINT "device_settings_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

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
