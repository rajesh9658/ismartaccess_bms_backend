-- CreateEnum: SiteTemplate (idempotent)
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'SiteTemplate') THEN
    CREATE TYPE "SiteTemplate" AS ENUM ('Smart-DG', 'EnergyMeter', 'AirCompressor', 'SolarSystem', 'Pumps', 'Chillers', 'AHUs', 'Cooling-Towers', 'Boilers', 'HVAC-System');
  END IF;
END $$;

-- CreateEnum: SiteFeature (idempotent)
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'SiteFeature') THEN
    CREATE TYPE "SiteFeature" AS ENUM ('Dashboard', 'Water-Management', 'Motors', 'DG-Set', 'Alarm-System', 'LT-Panel', 'Transformer', 'Fire', 'Ticketing', 'Service-History', 'Maintenance', 'Energy-Metering', 'Daily-DPR', 'VRV', 'AQI-Sensor', 'HVAC', 'AC');
  END IF;
END $$;

-- AlterEnum: DeviceCategory (idempotent)
ALTER TYPE "DeviceCategory" ADD VALUE IF NOT EXISTS 'MAIN_ENERGY_METER';
ALTER TYPE "DeviceCategory" ADD VALUE IF NOT EXISTS 'SUB_ENERGY_METER';

-- AlterEnum: AssetType (idempotent)
ALTER TYPE "AssetType" ADD VALUE IF NOT EXISTS 'AREA';
ALTER TYPE "AssetType" ADD VALUE IF NOT EXISTS 'CUBICLE';
ALTER TYPE "AssetType" ADD VALUE IF NOT EXISTS 'EQUIPMENT';

-- DropForeignKey
ALTER TABLE "assets" DROP CONSTRAINT IF EXISTS "assets_parentAssetId_fkey";

-- DropIndex
DROP INDEX IF EXISTS "assets_parentAssetId_idx";

-- AlterTable: sites
ALTER TABLE "sites" DROP COLUMN IF EXISTS "tenantOrgId",
ALTER COLUMN "sochiotLocationId" DROP NOT NULL,
ALTER COLUMN "organizationId" DROP NOT NULL;

-- AlterTable: assets (preserving data from parentAssetId -> parent_id)
ALTER TABLE "assets" 
ADD COLUMN IF NOT EXISTS "depth" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "metadata" JSONB,
ADD COLUMN IF NOT EXISTS "order" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "parent_id" TEXT,
ADD COLUMN IF NOT EXISTS "path" TEXT;

-- Data preservation: migrate existing parent hierarchy references if parentAssetId exists
DO $$ 
BEGIN 
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'assets' AND column_name = 'parentAssetId') THEN
    UPDATE "assets" SET "parent_id" = "parentAssetId" WHERE "parentAssetId" IS NOT NULL AND "parent_id" IS NULL;
  END IF;
END $$;

-- Drop deprecated column
ALTER TABLE "assets" DROP COLUMN IF EXISTS "parentAssetId";

-- CreateIndex
CREATE INDEX IF NOT EXISTS "assets_parent_id_idx" ON "assets"("parent_id");
CREATE INDEX IF NOT EXISTS "assets_depth_idx" ON "assets"("depth");
CREATE INDEX IF NOT EXISTS "assets_path_idx" ON "assets"("path");
CREATE INDEX IF NOT EXISTS "assets_order_idx" ON "assets"("order");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assets_parent_id_fkey') THEN
    ALTER TABLE "assets" ADD CONSTRAINT "assets_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
