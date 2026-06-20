-- AlterTable
ALTER TABLE "buildings" ADD COLUMN     "rooms" INTEGER;

-- AlterTable
ALTER TABLE "devices" ADD COLUMN     "floorNo" INTEGER,
ADD COLUMN     "roomNo" INTEGER;
