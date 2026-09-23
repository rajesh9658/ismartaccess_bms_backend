-- AlterTable
ALTER TABLE "device_rule_fields" ADD COLUMN     "lastValue" TEXT,
ADD COLUMN     "lastValueFormatted" JSONB;
