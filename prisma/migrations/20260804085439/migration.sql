/*
  Warnings:

  - You are about to drop the column `syncError` on the `devices` table. All the data in the column will be lost.
  - You are about to drop the column `syncStatus` on the `devices` table. All the data in the column will be lost.
  - You are about to drop the column `synchedAt` on the `devices` table. All the data in the column will be lost.
  - The `sochiotDeviceIds` column on the `devices` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The primary key for the `users` table will be changed. If it partially fails, the table could be left without primary key constraint.
  - You are about to drop the column `enabled` on the `users` table. All the data in the column will be lost.
  - You are about to drop the column `featurePermissions` on the `users` table. All the data in the column will be lost.
  - You are about to drop the column `organizationId` on the `users` table. All the data in the column will be lost.
  - You are about to drop the column `organizationType` on the `users` table. All the data in the column will be lost.
  - You are about to drop the column `roleId` on the `users` table. All the data in the column will be lost.
  - You are about to drop the column `roleName` on the `users` table. All the data in the column will be lost.
  - You are about to drop the column `siteId` on the `users` table. All the data in the column will be lost.
  - You are about to drop the column `userType` on the `users` table. All the data in the column will be lost.
  - A unique constraint covering the columns `[bmsDeviceId]` on the table `devices` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "OrganizationStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "CompanyStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "TenantStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "SubscriptionType" AS ENUM ('PREMIUM', 'BASIC', 'FREE', 'TRIAL');

-- CreateEnum
CREATE TYPE "SubscriptionPeriod" AS ENUM ('MONTHLY', 'QUARTERLY', 'YEARLY', 'TEST', 'NO_LICENSE');

-- CreateEnum
CREATE TYPE "BMSServiceTemplate" AS ENUM ('V1', 'V2', 'V3', 'DEFAULT', 'CUSTOM');

-- CreateEnum
CREATE TYPE "ZoneStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "AreaStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "AssetType" AS ENUM ('BUILDING', 'FLOOR', 'ROOM', 'MACHINE', 'LINE', 'PANEL', 'DG', 'LT_ROOM', 'PUMP_ROOM', 'OTHER');

-- CreateEnum
CREATE TYPE "AssetStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'MAINTENANCE');

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('SUPER_ADMIN', 'ADMIN', 'MANAGER', 'OPERATOR', 'ZONE_MANAGER', 'ZONE_OPERATOR', 'ZONE_VIEWER', 'AREA_MANAGER', 'AREA_OPERATOR', 'AREA_VIEWER', 'SITE_INCHARGE', 'SITE_OPERATOR', 'SITE_VIEWER', 'INSTALLER', 'VIEWER');

-- CreateEnum
CREATE TYPE "ScopeType" AS ENUM ('COMPANY', 'TENANT', 'ZONE', 'AREA', 'SITE', 'ASSET');

-- CreateEnum
CREATE TYPE "AccessLevel" AS ENUM ('READ', 'WRITE', 'BOTH');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'PENDING', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "TemplateType" AS ENUM ('TANKS', 'AQI', 'ENERGY_METER', 'PUMPS', 'GENERATOR', 'HVAC', 'CUSTOM');

-- CreateEnum
CREATE TYPE "TemplateView" AS ENUM ('DEFAULT', 'V1', 'V2', 'V3');

-- CreateEnum
CREATE TYPE "DashboardView" AS ENUM ('V1', 'V2', 'V3');

-- CreateEnum
CREATE TYPE "TelemetryType" AS ENUM ('AVERAGE', 'ABSOLUTE');

-- CreateEnum
CREATE TYPE "ReportWidgetType" AS ENUM ('OVERALL', 'INDIVIDUAL', 'BOTH');

-- CreateEnum
CREATE TYPE "SamplingInterval" AS ENUM ('MIN_15', 'HOURLY', 'DAILY', 'WEEKLY', 'MONTHLY');

-- DropForeignKey
ALTER TABLE "devices" DROP CONSTRAINT "devices_profileId_fkey";

-- DropForeignKey
ALTER TABLE "users" DROP CONSTRAINT "users_siteId_fkey";

-- DropIndex
DROP INDEX "devices_energyGroupId_idx";

-- DropIndex
DROP INDEX "devices_profileId_idx";

-- DropIndex
DROP INDEX "devices_siteId_category_idx";

-- DropIndex
DROP INDEX "devices_sochiotDeviceId_idx";

-- DropIndex
DROP INDEX "users_siteId_idx";

-- DropIndex
DROP INDEX "users_sochiotUserId_idx";

-- AlterTable
ALTER TABLE "devices" DROP COLUMN "syncError",
DROP COLUMN "syncStatus",
DROP COLUMN "synchedAt",
ADD COLUMN     "assetId" TEXT,
ADD COLUMN     "bmsDeviceId" TEXT,
ADD COLUMN     "dashboardView" "DashboardView" NOT NULL DEFAULT 'V1',
ADD COLUMN     "templateType" "TemplateType" NOT NULL DEFAULT 'CUSTOM',
ADD COLUMN     "templateView" "TemplateView" NOT NULL DEFAULT 'DEFAULT',
ALTER COLUMN "profileId" DROP NOT NULL,
DROP COLUMN "sochiotDeviceIds",
ADD COLUMN     "sochiotDeviceIds" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ALTER COLUMN "siteId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "sites" ADD COLUMN     "areaId" TEXT,
ADD COLUMN     "tenantId" TEXT,
ADD COLUMN     "tenantOrgId" TEXT,
ADD COLUMN     "zoneId" TEXT;

-- AlterTable
ALTER TABLE "users" DROP CONSTRAINT "users_pkey",
DROP COLUMN "enabled",
DROP COLUMN "featurePermissions",
DROP COLUMN "organizationId",
DROP COLUMN "organizationType",
DROP COLUMN "roleId",
DROP COLUMN "roleName",
DROP COLUMN "siteId",
DROP COLUMN "userType",
ADD COLUMN     "access" "AccessLevel" NOT NULL DEFAULT 'BOTH',
ADD COLUMN     "companyId" TEXT,
ADD COLUMN     "createdBy" TEXT,
ADD COLUMN     "employeeId" TEXT,
ADD COLUMN     "features" JSONB,
ADD COLUMN     "lastLoginIP" TEXT,
ADD COLUMN     "lastLoginUserAgent" TEXT,
ADD COLUMN     "mfaBackupCodes" JSONB,
ADD COLUMN     "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "mfaSecret" TEXT,
ADD COLUMN     "passwordHash" TEXT,
ADD COLUMN     "phone" TEXT,
ADD COLUMN     "preferredView" TEXT,
ADD COLUMN     "role" "UserRole" NOT NULL DEFAULT 'VIEWER',
ADD COLUMN     "salt" TEXT,
ADD COLUMN     "scopeId" TEXT,
ADD COLUMN     "scopeType" "ScopeType",
ADD COLUMN     "scopedRoles" JSONB,
ADD COLUMN     "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "tenantId" TEXT,
ADD COLUMN     "zoneLocations" JSONB,
ALTER COLUMN "id" SET DATA TYPE TEXT,
ALTER COLUMN "sochiotUserId" DROP NOT NULL,
ADD CONSTRAINT "users_pkey" PRIMARY KEY ("id");

-- CreateTable
CREATE TABLE "companies" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "address" TEXT,
    "sochiotOrgId" INTEGER,
    "status" "CompanyStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenants" (
    "id" TEXT NOT NULL,
    "companyId" TEXT,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "address" TEXT,
    "sochiotOrgId" INTEGER,
    "subscription" "SubscriptionType" NOT NULL DEFAULT 'BASIC',
    "subscriptionPeriod" "SubscriptionPeriod" NOT NULL DEFAULT 'MONTHLY',
    "licenseValidity" TIMESTAMP(3),
    "features" JSONB NOT NULL DEFAULT '{"alarm":true,"reports":true,"canMakeUser":true}',
    "dashboardTemplate" "BMSServiceTemplate" NOT NULL DEFAULT 'V1',
    "status" "TenantStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "tenants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "zones" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "region" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "country" TEXT,
    "description" TEXT,
    "features" JSONB,
    "dashboardTemplate" "BMSServiceTemplate" NOT NULL DEFAULT 'V1',
    "status" "ZoneStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "zones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_areas" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "zoneId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "features" JSONB,
    "dashboardTemplate" "BMSServiceTemplate" NOT NULL DEFAULT 'V1',
    "status" "AreaStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "tenant_areas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets" (
    "id" TEXT NOT NULL,
    "siteId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "assetType" "AssetType" NOT NULL,
    "description" TEXT,
    "parentAssetId" TEXT,
    "status" "AssetStatus" NOT NULL DEFAULT 'ACTIVE',
    "installDate" TIMESTAMP(3),
    "installBy" TEXT,
    "lastVisitDate" TIMESTAMP(3),
    "firmware" TEXT,
    "serialNumber" TEXT,
    "sochiotDeviceIds" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "widgetConfig" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revoked" BOOLEAN NOT NULL DEFAULT false,
    "userAgent" TEXT,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "userAgent" TEXT,
    "ipAddress" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "login_history" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "success" BOOLEAN NOT NULL,
    "message" TEXT,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "location" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "login_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_keys" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "permissions" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "api_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_resets" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "resetCode" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "used" BOOLEAN NOT NULL DEFAULT false,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_resets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_widgets" (
    "id" SERIAL NOT NULL,
    "deviceId" INTEGER NOT NULL,
    "widgetId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "bmsName" TEXT,
    "moduleId" INTEGER,
    "eventId" INTEGER,
    "eventKey" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "telemetryType" "TelemetryType" NOT NULL DEFAULT 'AVERAGE',
    "deviationRequired" BOOLEAN NOT NULL DEFAULT false,
    "lowerValue" DOUBLE PRECISION,
    "upperValue" DOUBLE PRECISION,
    "alarmRequired" BOOLEAN NOT NULL DEFAULT false,
    "reportType" "ReportWidgetType" NOT NULL DEFAULT 'OVERALL',
    "samplingInterval" "SamplingInterval" NOT NULL DEFAULT 'MIN_15',
    "downloadable" BOOLEAN NOT NULL DEFAULT false,
    "firmware" TEXT,
    "dashboardView" TEXT,
    "parentWidgetId" TEXT,
    "parentSochiotId" TEXT,
    "deviceSochiotId" INTEGER,
    "moduleSochiotId" INTEGER,
    "locationSochiotId" INTEGER,
    "installDate" TIMESTAMP(3),
    "installBy" TEXT,
    "visitDate" TIMESTAMP(3),
    "alarmConfig" JSONB,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "device_widgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "in_app_notifications" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "data" JSONB,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "in_app_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "companies_code_key" ON "companies"("code");

-- CreateIndex
CREATE UNIQUE INDEX "companies_sochiotOrgId_key" ON "companies"("sochiotOrgId");

-- CreateIndex
CREATE UNIQUE INDEX "tenants_sochiotOrgId_key" ON "tenants"("sochiotOrgId");

-- CreateIndex
CREATE INDEX "tenants_companyId_idx" ON "tenants"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "zones_tenantId_name_key" ON "zones"("tenantId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_areas_zoneId_name_key" ON "tenant_areas"("zoneId", "name");

-- CreateIndex
CREATE INDEX "assets_siteId_idx" ON "assets"("siteId");

-- CreateIndex
CREATE INDEX "assets_parentAssetId_idx" ON "assets"("parentAssetId");

-- CreateIndex
CREATE INDEX "assets_assetType_idx" ON "assets"("assetType");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_key" ON "refresh_tokens"("token");

-- CreateIndex
CREATE INDEX "refresh_tokens_userId_idx" ON "refresh_tokens"("userId");

-- CreateIndex
CREATE INDEX "refresh_tokens_token_idx" ON "refresh_tokens"("token");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_key" ON "sessions"("token");

-- CreateIndex
CREATE INDEX "sessions_userId_idx" ON "sessions"("userId");

-- CreateIndex
CREATE INDEX "sessions_token_idx" ON "sessions"("token");

-- CreateIndex
CREATE INDEX "login_history_userId_idx" ON "login_history"("userId");

-- CreateIndex
CREATE INDEX "login_history_createdAt_idx" ON "login_history"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "api_keys_key_key" ON "api_keys"("key");

-- CreateIndex
CREATE UNIQUE INDEX "api_keys_hash_key" ON "api_keys"("hash");

-- CreateIndex
CREATE INDEX "api_keys_userId_idx" ON "api_keys"("userId");

-- CreateIndex
CREATE INDEX "api_keys_key_idx" ON "api_keys"("key");

-- CreateIndex
CREATE UNIQUE INDEX "password_resets_token_key" ON "password_resets"("token");

-- CreateIndex
CREATE INDEX "password_resets_userId_idx" ON "password_resets"("userId");

-- CreateIndex
CREATE INDEX "password_resets_token_idx" ON "password_resets"("token");

-- CreateIndex
CREATE INDEX "device_widgets_deviceId_idx" ON "device_widgets"("deviceId");

-- CreateIndex
CREATE UNIQUE INDEX "device_widgets_deviceId_widgetId_key" ON "device_widgets"("deviceId", "widgetId");

-- CreateIndex
CREATE INDEX "in_app_notifications_userId_idx" ON "in_app_notifications"("userId");

-- CreateIndex
CREATE INDEX "in_app_notifications_createdAt_idx" ON "in_app_notifications"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "devices_bmsDeviceId_key" ON "devices"("bmsDeviceId");

-- CreateIndex
CREATE INDEX "devices_assetId_idx" ON "devices"("assetId");

-- CreateIndex
CREATE INDEX "devices_bmsDeviceId_idx" ON "devices"("bmsDeviceId");

-- CreateIndex
CREATE INDEX "sites_tenantId_idx" ON "sites"("tenantId");

-- CreateIndex
CREATE INDEX "sites_zoneId_idx" ON "sites"("zoneId");

-- CreateIndex
CREATE INDEX "sites_areaId_idx" ON "sites"("areaId");

-- CreateIndex
CREATE INDEX "users_companyId_idx" ON "users"("companyId");

-- CreateIndex
CREATE INDEX "users_tenantId_idx" ON "users"("tenantId");

-- CreateIndex
CREATE INDEX "users_scopeType_scopeId_idx" ON "users"("scopeType", "scopeId");

-- AddForeignKey
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "zones" ADD CONSTRAINT "zones_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_areas" ADD CONSTRAINT "tenant_areas_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_areas" ADD CONSTRAINT "tenant_areas_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "zones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sites" ADD CONSTRAINT "sites_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sites" ADD CONSTRAINT "sites_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "zones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sites" ADD CONSTRAINT "sites_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "tenant_areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_parentAssetId_fkey" FOREIGN KEY ("parentAssetId") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "login_history" ADD CONSTRAINT "login_history_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_resets" ADD CONSTRAINT "password_resets_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "device_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_widgets" ADD CONSTRAINT "device_widgets_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "in_app_notifications" ADD CONSTRAINT "in_app_notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
