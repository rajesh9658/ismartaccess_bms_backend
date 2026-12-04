ALTER TYPE "CommandStatus" ADD VALUE 'UNKNOWN';

ALTER TABLE "reports"
  ADD COLUMN "jobToken" TEXT,
  ADD COLUMN "jobLeaseUntil" TIMESTAMP(3),
  ADD COLUMN "jobAttempts" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX "reports_status_jobLeaseUntil_idx" ON "reports" ("status", "jobLeaseUntil");

CREATE TABLE "report_artifacts" (
    "reportId" INTEGER NOT NULL,
    "pdf" BYTEA NOT NULL,
    CONSTRAINT "report_artifacts_pkey" PRIMARY KEY ("reportId"),
    CONSTRAINT "report_artifacts_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "reports"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

ALTER TABLE "device_commands" ADD COLUMN "idempotencyKey" VARCHAR(128);
CREATE UNIQUE INDEX "device_commands_siteId_deviceId_idempotencyKey_key" ON "device_commands" ("siteId", "deviceId", "idempotencyKey");
CREATE INDEX "device_commands_status_sentAt_idx" ON "device_commands" ("status", "sentAt");
