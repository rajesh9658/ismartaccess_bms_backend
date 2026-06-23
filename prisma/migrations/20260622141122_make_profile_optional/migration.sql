-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "device_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
