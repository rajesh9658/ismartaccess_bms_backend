-- CreateEnum
CREATE TYPE "deviceSyncStatus" AS ENUM ('SYNCING', 'SYNCED', 'NOTSYNCED');

-- DropIndex
DROP INDEX "devices_sochiotDeviceId_key";

-- AlterTable
ALTER TABLE "devices" ADD COLUMN     "syncError" TEXT,
ADD COLUMN     "syncStatus" "deviceSyncStatus" NOT NULL DEFAULT 'NOTSYNCED',
ADD COLUMN     "synchedAt" TIMESTAMP(3),
ALTER COLUMN "sochiotDeviceId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "telemetry_snapshots" ADD COLUMN     "delta" DOUBLE PRECISION;
