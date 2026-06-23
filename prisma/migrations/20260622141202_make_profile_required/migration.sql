/*
  Warnings:

  - Made the column `profileId` on table `devices` required. This step will fail if there are existing NULL values in that column.

*/
-- DropForeignKey
ALTER TABLE "devices" DROP CONSTRAINT "devices_profileId_fkey";

-- AlterTable
ALTER TABLE "devices" ALTER COLUMN "profileId" SET NOT NULL;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "device_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
