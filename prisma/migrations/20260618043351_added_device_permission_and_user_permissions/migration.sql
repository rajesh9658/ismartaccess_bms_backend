-- AlterTable
ALTER TABLE "sites" ADD COLUMN     "contacts" JSONB,
ADD COLUMN     "feature_permissions" JSONB;

-- CreateTable
CREATE TABLE "users" (
    "id" INTEGER NOT NULL,
    "siteId" INTEGER NOT NULL,
    "feature_permissions" JSONB,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "reatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "users_siteId_idx" ON "users"("siteId");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;
