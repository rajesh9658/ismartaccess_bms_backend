/*
  Warnings:

  - Added the required column `organizationId` to the `sites` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "sites" ADD COLUMN     "organizationId" INTEGER NOT NULL,
ADD COLUMN     "organizationType" TEXT;
