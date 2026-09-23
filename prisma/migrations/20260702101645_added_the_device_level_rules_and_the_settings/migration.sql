-- CreateEnum
CREATE TYPE "displayName" AS ENUM ('ON', 'OFF', 'OPEN', 'CLOSE');

-- CreateTable
CREATE TABLE "device_rules" (
    "id" SERIAL NOT NULL,
    "deviceId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "ruleType" TEXT NOT NULL,
    "sochiotModuleId" INTEGER NOT NULL,
    "sochiotTemplateId" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "lastTriggeredAt" TIMESTAMP(3),
    "triggerCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "device_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_rule_fields" (
    "id" SERIAL NOT NULL,
    "ruleId" INTEGER NOT NULL,
    "fieldName" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "fieldGroup" TEXT,
    "moduleFieldMappingId" INTEGER,
    "settingFieldId" INTEGER,
    "sochiotFieldName" TEXT,
    "value" TEXT,
    "valueFormatted" JSONB,
    "dataType" TEXT NOT NULL,
    "supportedValues" JSONB,
    "defaultValue" TEXT,
    "isRequired" BOOLEAN NOT NULL DEFAULT false,
    "minValue" DOUBLE PRECISION,
    "maxValue" DOUBLE PRECISION,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "isReadable" BOOLEAN NOT NULL DEFAULT true,
    "isWritable" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "device_rule_fields_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_rule_logs" (
    "id" SERIAL NOT NULL,
    "ruleId" INTEGER NOT NULL,
    "deviceId" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "message" TEXT,
    "triggeredBy" TEXT,
    "fieldValues" JSONB,
    "executedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_rule_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "device_rules_deviceId_idx" ON "device_rules"("deviceId");

-- CreateIndex
CREATE INDEX "device_rules_deviceId_isActive_idx" ON "device_rules"("deviceId", "isActive");

-- CreateIndex
CREATE INDEX "device_rules_sochiotModuleId_idx" ON "device_rules"("sochiotModuleId");

-- CreateIndex
CREATE UNIQUE INDEX "device_rules_deviceId_name_key" ON "device_rules"("deviceId", "name");

-- CreateIndex
CREATE INDEX "device_rule_fields_ruleId_idx" ON "device_rule_fields"("ruleId");

-- CreateIndex
CREATE INDEX "device_rule_fields_moduleFieldMappingId_idx" ON "device_rule_fields"("moduleFieldMappingId");

-- CreateIndex
CREATE INDEX "device_rule_fields_fieldName_idx" ON "device_rule_fields"("fieldName");

-- CreateIndex
CREATE UNIQUE INDEX "device_rule_fields_ruleId_fieldName_key" ON "device_rule_fields"("ruleId", "fieldName");

-- CreateIndex
CREATE INDEX "device_rule_logs_ruleId_idx" ON "device_rule_logs"("ruleId");

-- CreateIndex
CREATE INDEX "device_rule_logs_deviceId_idx" ON "device_rule_logs"("deviceId");

-- CreateIndex
CREATE INDEX "device_rule_logs_executedAt_idx" ON "device_rule_logs"("executedAt");

-- AddForeignKey
ALTER TABLE "device_rules" ADD CONSTRAINT "device_rules_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_rule_fields" ADD CONSTRAINT "device_rule_fields_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "device_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_rule_logs" ADD CONSTRAINT "device_rule_logs_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "device_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE;
