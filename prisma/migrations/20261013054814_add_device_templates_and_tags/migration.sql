-- CreateEnum
CREATE TYPE "TagCategory" AS ENUM ('ELECTRICAL', 'ENGINE', 'WATER', 'ENVIRONMENT', 'HVAC', 'OTHER');

-- AlterTable
ALTER TABLE "devices" ADD COLUMN     "deviceTemplateId" TEXT,
ADD COLUMN     "templateVersion" INTEGER;

-- CreateTable
CREATE TABLE "tag_definitions" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "unit" TEXT,
    "dataType" "FieldDataType" NOT NULL,
    "category" "TagCategory" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tag_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tag_aliases" (
    "id" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,
    "alias" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tag_aliases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_templates" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "parentId" TEXT,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "deviceCategory" "DeviceCategory" NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "device_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_template_tags" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,
    "labelOverride" TEXT,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "device_template_tags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_register_maps" (
    "id" TEXT NOT NULL,
    "templateId" TEXT,
    "deviceId" INTEGER,
    "tagId" TEXT NOT NULL,
    "registerAddress" TEXT NOT NULL,
    "scaleFactor" DOUBLE PRECISION DEFAULT 1.0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "device_register_maps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tag_definitions_key_key" ON "tag_definitions"("key");

-- CreateIndex
CREATE UNIQUE INDEX "tag_aliases_alias_key" ON "tag_aliases"("alias");

-- CreateIndex
CREATE INDEX "tag_aliases_tagId_idx" ON "tag_aliases"("tagId");

-- CreateIndex
CREATE INDEX "device_templates_tenantId_idx" ON "device_templates"("tenantId");

-- CreateIndex
CREATE INDEX "device_templates_parentId_idx" ON "device_templates"("parentId");

-- CreateIndex
CREATE INDEX "device_templates_deviceCategory_idx" ON "device_templates"("deviceCategory");

-- CreateIndex
CREATE INDEX "device_template_tags_templateId_idx" ON "device_template_tags"("templateId");

-- CreateIndex
CREATE INDEX "device_template_tags_tagId_idx" ON "device_template_tags"("tagId");

-- CreateIndex
CREATE UNIQUE INDEX "device_template_tags_templateId_tagId_key" ON "device_template_tags"("templateId", "tagId");

-- CreateIndex
CREATE INDEX "device_register_maps_templateId_idx" ON "device_register_maps"("templateId");

-- CreateIndex
CREATE INDEX "device_register_maps_deviceId_idx" ON "device_register_maps"("deviceId");

-- CreateIndex
CREATE INDEX "device_register_maps_tagId_idx" ON "device_register_maps"("tagId");

-- CreateIndex
CREATE INDEX "device_register_maps_registerAddress_idx" ON "device_register_maps"("registerAddress");

-- CreateIndex
CREATE INDEX "devices_deviceTemplateId_idx" ON "devices"("deviceTemplateId");

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_deviceTemplateId_fkey" FOREIGN KEY ("deviceTemplateId") REFERENCES "device_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tag_aliases" ADD CONSTRAINT "tag_aliases_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "tag_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_templates" ADD CONSTRAINT "device_templates_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_templates" ADD CONSTRAINT "device_templates_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "device_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_template_tags" ADD CONSTRAINT "device_template_tags_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "device_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_template_tags" ADD CONSTRAINT "device_template_tags_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "tag_definitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_register_maps" ADD CONSTRAINT "device_register_maps_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "device_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_register_maps" ADD CONSTRAINT "device_register_maps_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_register_maps" ADD CONSTRAINT "device_register_maps_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "tag_definitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Partial unique index for system templates (where tenantId IS NULL)
CREATE UNIQUE INDEX "device_templates_system_code_version_uidx" ON "device_templates"("code", "version") WHERE "tenantId" IS NULL;

-- Partial unique index for tenant-scoped templates (where tenantId IS NOT NULL)
CREATE UNIQUE INDEX "device_templates_tenant_code_version_uidx" ON "device_templates"("tenantId", "code", "version") WHERE "tenantId" IS NOT NULL;

-- Partial unique indexes for device register mappings
CREATE UNIQUE INDEX "device_register_maps_template_reg_uidx" ON "device_register_maps"("templateId", "registerAddress") WHERE "templateId" IS NOT NULL;
CREATE UNIQUE INDEX "device_register_maps_device_reg_uidx" ON "device_register_maps"("deviceId", "registerAddress") WHERE "deviceId" IS NOT NULL;

