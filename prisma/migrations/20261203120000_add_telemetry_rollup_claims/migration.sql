CREATE TABLE "telemetry_rollup_claims" (
    "deviceId" TEXT NOT NULL,
    "interval" "SnapshotInterval" NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "token" TEXT NOT NULL,
    CONSTRAINT "telemetry_rollup_claims_pkey" PRIMARY KEY ("deviceId", "interval", "windowStart")
);

CREATE INDEX "telemetry_rollup_claims_token_idx" ON "telemetry_rollup_claims"("token");
