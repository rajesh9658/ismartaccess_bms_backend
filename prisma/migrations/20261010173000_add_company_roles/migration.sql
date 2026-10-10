-- AlterTable: Add companyId to roles
ALTER TABLE "roles" ADD COLUMN "companyId" TEXT;

-- CreateIndex
CREATE INDEX "roles_companyId_idx" ON "roles"("companyId");

-- AddForeignKey
ALTER TABLE "roles" ADD CONSTRAINT "roles_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Update unique index to scope by tenantId and companyId
DROP INDEX IF EXISTS "roles_scope_name_uq";
CREATE UNIQUE INDEX "roles_scope_name_uq"
ON "roles" (COALESCE("tenantId", '__no_tenant__'), COALESCE("companyId", '__no_company__'), lower("name"))
WHERE "isDeleted" = false;
