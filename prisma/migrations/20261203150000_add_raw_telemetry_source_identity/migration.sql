CREATE TABLE "raw_telemetry_source_events" (
    "siteId" INTEGER NOT NULL,
    "deviceId" INTEGER NOT NULL,
    "moduleId" INTEGER NOT NULL,
    "sourceEventId" TEXT NOT NULL,
    "rawTelemetryId" INTEGER NOT NULL,

    CONSTRAINT "raw_telemetry_source_events_pkey" PRIMARY KEY ("siteId", "deviceId", "moduleId", "sourceEventId"),
    CONSTRAINT "raw_telemetry_source_events_rawTelemetryId_fkey" FOREIGN KEY ("rawTelemetryId") REFERENCES "raw_telemetry"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "raw_telemetry_source_events_rawTelemetryId_idx" ON "raw_telemetry_source_events"("rawTelemetryId");
