CREATE TABLE "telemetry_replay_checkpoints" (
    "job" TEXT NOT NULL,
    "nextArrivalAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "telemetry_replay_checkpoints_pkey" PRIMARY KEY ("job")
);
