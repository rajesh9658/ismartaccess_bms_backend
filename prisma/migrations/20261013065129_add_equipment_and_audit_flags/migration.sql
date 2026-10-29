-- AlterEnum
ALTER TYPE "TagCategory" ADD VALUE 'EQUIPMENT';

-- AlterTable
ALTER TABLE "tag_aliases" ADD COLUMN     "needsAudit" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sourceParameter" TEXT,
ADD COLUMN     "templateCode" TEXT;

-- AlterTable
ALTER TABLE "tag_definitions" ADD COLUMN     "needsAudit" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "tag_aliases_templateCode_idx" ON "tag_aliases"("templateCode");
