/*
  Warnings:

  - You are about to drop the column `sochiotModuleId` on the `devices` table. All the data in the column will be lost.
  - You are about to drop the column `sochiotPanelId` on the `devices` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "device_settings" ADD COLUMN     "lastsyncedat" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "devices" DROP COLUMN "sochiotModuleId",
DROP COLUMN "sochiotPanelId";
