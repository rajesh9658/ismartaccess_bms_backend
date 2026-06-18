/*
  Warnings:

  - You are about to drop the column `feature_permissions` on the `users` table. All the data in the column will be lost.
  - You are about to drop the column `reatedAt` on the `users` table. All the data in the column will be lost.
  - You are about to drop the column `role` on the `users` table. All the data in the column will be lost.
  - A unique constraint covering the columns `[sochiotUserId]` on the table `users` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[email]` on the table `users` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `organizationId` to the `users` table without a default value. This is not possible if the table is not empty.
  - Added the required column `roleId` to the `users` table without a default value. This is not possible if the table is not empty.
  - Added the required column `roleName` to the `users` table without a default value. This is not possible if the table is not empty.
  - Added the required column `sochiotUserId` to the `users` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "users" DROP COLUMN "feature_permissions",
DROP COLUMN "reatedAt",
DROP COLUMN "role",
ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "featurePermissions" JSONB,
ADD COLUMN     "lastLoginAt" TIMESTAMP(3),
ADD COLUMN     "organizationId" INTEGER NOT NULL,
ADD COLUMN     "organizationType" TEXT,
ADD COLUMN     "roleId" INTEGER NOT NULL,
ADD COLUMN     "roleName" TEXT NOT NULL,
ADD COLUMN     "sochiotUserId" INTEGER NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "users_sochiotUserId_key" ON "users"("sochiotUserId");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_sochiotUserId_idx" ON "users"("sochiotUserId");

-- CreateIndex
CREATE INDEX "users_email_idx" ON "users"("email");
