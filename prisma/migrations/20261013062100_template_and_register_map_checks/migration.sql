-- DropForeignKey
ALTER TABLE "device_templates" DROP CONSTRAINT "device_templates_tenantId_fkey";

-- AddForeignKey
ALTER TABLE "device_templates" ADD CONSTRAINT "device_templates_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Check constraint: (isSystem AND tenantId IS NULL) OR (NOT isSystem AND tenantId IS NOT NULL)
ALTER TABLE "device_templates" ADD CONSTRAINT "device_templates_system_tenant_check"
  CHECK (("isSystem" = TRUE AND "tenantId" IS NULL) OR ("isSystem" = FALSE AND "tenantId" IS NOT NULL));

-- Check constraint: exactly one of templateId / deviceId is set
ALTER TABLE "device_register_maps" ADD CONSTRAINT "device_register_maps_target_check"
  CHECK (("templateId" IS NOT NULL AND "deviceId" IS NULL) OR ("templateId" IS NULL AND "deviceId" IS NOT NULL));

-- Check constraint: key matches ^[a-z][a-z0-9_]*$
ALTER TABLE "tag_definitions" ADD CONSTRAINT "tag_definitions_key_format_check"
  CHECK ("key" ~ '^[a-z][a-z0-9_]*$');

