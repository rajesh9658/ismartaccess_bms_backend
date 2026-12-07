-- CreateEnum
CREATE TYPE "ServiceIdentity" AS ENUM ('CONFIG_ENGINE', 'SCHEDULER_ENGINE', 'EVENT_ENGINE');

-- AlterTable
ALTER TABLE "api_keys"
ADD COLUMN "serviceIdentity" "ServiceIdentity",
ADD COLUMN "tenantId" TEXT,
ADD COLUMN "siteIds" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN "allTenantSites" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "rotatedFromId" TEXT,
ADD COLUMN "revokedAt" TIMESTAMP(3),
ADD COLUMN "revokedById" TEXT,
ADD COLUMN "revokeReason" TEXT;

-- CreateIndex
CREATE INDEX "api_keys_tenantId_idx" ON "api_keys"("tenantId");
CREATE INDEX "api_keys_serviceIdentity_idx" ON "api_keys"("serviceIdentity");
CREATE INDEX "api_keys_rotatedFromId_idx" ON "api_keys"("rotatedFromId");

-- AddForeignKey
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
