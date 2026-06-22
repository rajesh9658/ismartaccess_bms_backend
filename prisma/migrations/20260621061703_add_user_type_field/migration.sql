-- AlterTable
ALTER TABLE "devices" ALTER COLUMN "roomNo" SET DEFAULT 0;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "userType" TEXT NOT NULL DEFAULT 'SYSTEM';
