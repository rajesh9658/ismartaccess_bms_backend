-- CreateTable
CREATE TABLE "aqi_deviation_ranges" (
    "id" SERIAL NOT NULL,
    "siteId" INTEGER NOT NULL,
    "minTemp" DOUBLE PRECISION NOT NULL DEFAULT 4.0,
    "maxTemp" DOUBLE PRECISION NOT NULL DEFAULT 6.0,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "aqi_deviation_ranges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "aqi_deviation_ranges_siteId_createdAt_idx" ON "aqi_deviation_ranges"("siteId", "createdAt");

-- AddForeignKey
ALTER TABLE "aqi_deviation_ranges" ADD CONSTRAINT "aqi_deviation_ranges_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;
