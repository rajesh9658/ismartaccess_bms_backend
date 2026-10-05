-- AlterTable: Add locationRestricted to users
ALTER TABLE "users" ADD COLUMN "locationRestricted" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable: user_location_mappings
CREATE TABLE "user_location_mappings" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdById" TEXT,
    "companyId" TEXT,
    "tenantId" TEXT,
    "zoneId" TEXT,
    "tenantAreaId" TEXT,
    "siteId" INTEGER,
    "areaId" INTEGER,
    "assetId" TEXT,
    "deviceId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_location_mappings_pkey" PRIMARY KEY ("id")
);

-- Target Indexes for fast lookups and reverse-lookup cache eviction
CREATE INDEX "user_location_mappings_userId_idx" ON "user_location_mappings"("userId");
CREATE INDEX "user_location_mappings_createdById_idx" ON "user_location_mappings"("createdById");
CREATE INDEX "user_location_mappings_companyId_idx" ON "user_location_mappings"("companyId");
CREATE INDEX "user_location_mappings_tenantId_idx" ON "user_location_mappings"("tenantId");
CREATE INDEX "user_location_mappings_zoneId_idx" ON "user_location_mappings"("zoneId");
CREATE INDEX "user_location_mappings_tenantAreaId_idx" ON "user_location_mappings"("tenantAreaId");
CREATE INDEX "user_location_mappings_siteId_idx" ON "user_location_mappings"("siteId");
CREATE INDEX "user_location_mappings_areaId_idx" ON "user_location_mappings"("areaId");
CREATE INDEX "user_location_mappings_assetId_idx" ON "user_location_mappings"("assetId");
CREATE INDEX "user_location_mappings_deviceId_idx" ON "user_location_mappings"("deviceId");

-- Partial Unique Indexes per target column (prevent duplicate grants per entity)
CREATE UNIQUE INDEX "uq_ulm_user_company" ON "user_location_mappings"("userId", "companyId") WHERE "companyId" IS NOT NULL;
CREATE UNIQUE INDEX "uq_ulm_user_tenant" ON "user_location_mappings"("userId", "tenantId") WHERE "tenantId" IS NOT NULL;
CREATE UNIQUE INDEX "uq_ulm_user_zone" ON "user_location_mappings"("userId", "zoneId") WHERE "zoneId" IS NOT NULL;
CREATE UNIQUE INDEX "uq_ulm_user_tenant_area" ON "user_location_mappings"("userId", "tenantAreaId") WHERE "tenantAreaId" IS NOT NULL;
CREATE UNIQUE INDEX "uq_ulm_user_site" ON "user_location_mappings"("userId", "siteId") WHERE "siteId" IS NOT NULL;
CREATE UNIQUE INDEX "uq_ulm_user_area" ON "user_location_mappings"("userId", "areaId") WHERE "areaId" IS NOT NULL;
CREATE UNIQUE INDEX "uq_ulm_user_asset" ON "user_location_mappings"("userId", "assetId") WHERE "assetId" IS NOT NULL;
CREATE UNIQUE INDEX "uq_ulm_user_device" ON "user_location_mappings"("userId", "deviceId") WHERE "deviceId" IS NOT NULL;

-- CHECK Constraint: exactly one target entity per mapping row
ALTER TABLE "user_location_mappings" ADD CONSTRAINT "chk_ulm_exactly_one_target" CHECK (
    (CASE WHEN "companyId" IS NOT NULL THEN 1 ELSE 0 END +
     CASE WHEN "tenantId" IS NOT NULL THEN 1 ELSE 0 END +
     CASE WHEN "zoneId" IS NOT NULL THEN 1 ELSE 0 END +
     CASE WHEN "tenantAreaId" IS NOT NULL THEN 1 ELSE 0 END +
     CASE WHEN "siteId" IS NOT NULL THEN 1 ELSE 0 END +
     CASE WHEN "areaId" IS NOT NULL THEN 1 ELSE 0 END +
     CASE WHEN "assetId" IS NOT NULL THEN 1 ELSE 0 END +
     CASE WHEN "deviceId" IS NOT NULL THEN 1 ELSE 0 END) = 1
);

-- Foreign Key Constraints with Cascade deletion (createdById SetNull)
ALTER TABLE "user_location_mappings" ADD CONSTRAINT "user_location_mappings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_location_mappings" ADD CONSTRAINT "user_location_mappings_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "user_location_mappings" ADD CONSTRAINT "user_location_mappings_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_location_mappings" ADD CONSTRAINT "user_location_mappings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_location_mappings" ADD CONSTRAINT "user_location_mappings_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "zones"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_location_mappings" ADD CONSTRAINT "user_location_mappings_tenantAreaId_fkey" FOREIGN KEY ("tenantAreaId") REFERENCES "tenant_areas"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_location_mappings" ADD CONSTRAINT "user_location_mappings_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_location_mappings" ADD CONSTRAINT "user_location_mappings_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "areas"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_location_mappings" ADD CONSTRAINT "user_location_mappings_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_location_mappings" ADD CONSTRAINT "user_location_mappings_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
