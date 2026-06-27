-- Rename column and change type to JSONB to preserve data
ALTER TABLE "devices" RENAME COLUMN "sochiotDeviceId" TO "sochiotDeviceIds";
ALTER TABLE "devices" ALTER COLUMN "sochiotDeviceIds" TYPE JSONB USING to_jsonb(ARRAY["sochiotDeviceIds"]);
