# Telemetry Snapshot Rollup Logic — Correctness Audit Report

**Date:** September 19, 2026  
**Auditor:** Antigravity Engineering (BMS / SCADA Backend Audit)  
**Scope:** Correctness audit of the computation pipeline converting raw IoT device events (`MongoDB isa_db.deviceEvents`) into periodic snapshots (`PostgreSQL telemetry_snapshots`) and higher-interval aggregates (`telemetry_aggregates`).  
**Files Audited:**
- `src/scheduler/telemetryRollup.ts`
- `src/services/aggregation.service.ts`
- `src/repositories/telemetry-aggregate.repository.ts`
- `src/mongo/models/deviceEvent.model.ts`
- `src/services/mongo-query.service.ts`
- `src/common/utils/energyAggregation.ts`
- `src/common/utils/distributedLock.ts`
- `src/scheduler/index.ts`
- `src/scheduler/raw-telemetry-scheduler.ts`
- `src/workers/telemetry-aggregate.worker.ts`
- `prisma/schema/device.prisma` & `prisma/schema/telemetry.prisma`

---

## Executive Summary & Findings Matrix

| Section | Topic | Status | Impact / Risk |
| :--- | :--- | :---: | :--- |
| **1. Window Boundaries** | MongoDB Half-Open Interval `[$gte, $lt)` | ✅ Verified | Boundary edge documents counted exactly once. |
| **1. Window Boundaries** | Timezone Handling in `aggregation.service.ts` | 🔴 Confirmed Bug | Double IST (+5.5h) offset breaks MIN_15 rollup queries. |
| **1. Window Boundaries** | Hardcoded IST (`+5:30`) Offset | 🟡 Risk | Non-Indian deployments will misalign daily midnight boundaries. |
| **2. Aggregation Math** | Single Reading Delta & SumValue | 🔴 Confirmed Bug | Windows with 1 reading return `null` delta, losing consumption data. |
| **2. Aggregation Math** | Instantaneous Delta Calculation | 🔴 Confirmed Bug | Voltage/Temperature analog sensors compute meaningless delta. |
| **2. Aggregation Math** | Average of Averages in `aggregation.service` | 🔴 Confirmed Bug | Rollup from MIN_15 to HOURLY/DAILY skews weighted averages. |
| **2. Aggregation Math** | Glitch Zero Reset Spike | 🔴 Confirmed Bug | Transient 0 reading doubles cumulative energy consumption. |
| **2. Aggregation Math** | Zero vs. Offline Distinguishability | ✅ Verified | Offline writes no row; reporting zero writes row with values 0. |
| **2. Aggregation Math** | Non-Numeric Types (BOOLEAN/ENUM) | 🟡 Risk | `parseFloat` returns `NaN`, silently skipping boolean state flags. |
| **3. Idempotency & Lock**| Redis Distributed Locking | ✅ Verified | Prevents multi-replica race conditions across schedulers. |
| **3. Idempotency & Lock**| Silent Mutation on Late Re-Run | 🟡 Risk | Upsert modifies historical snapshots in-place without audit trail. |
| **4. Late Events** | Auto-Resync Offline Buffer Detection | ✅ Verified | Backfills and re-rolls memory-card events up to 15 days back. |
| **4. Late Events** | Ingestion Buffer Coverage | 🔴 Confirmed Bug | Events arriving late without `eventSync: 1` are permanently missed. |
| **5. Gaps & Missing Data**| Offline Device Behavior | ✅ Verified | Sparse data storage; no artificial zero fabrication. |
| **5. Gaps & Missing Data**| API Gap-Filling | 🟡 Risk | Missing window rows can render as false continuous slopes in UI. |
| **6. Setting Lifecycle**| Soft-Deleted `isActive` Filter | 🔴 Confirmed Bug | `getActiveDevicesWithGraphableFields` ignores `setting.isActive`. |
| **6. Setting Lifecycle**| Settings Sync Atomicity | 🔴 Confirmed Bug | `updateSettings` lacks transaction, risking race with rollup. |
| **7. Scheduling** | 15-Minute Cron Ingestion Lag Buffer | 🔴 Confirmed Bug | Cron runs at `:00s` with 0s buffer; late-arriving packets are lost. |
| **7. Scheduling** | Error Isolation | ✅ Verified | `Promise.allSettled` prevents single device failure from aborting run. |
| **7. Scheduling** | Rollup Failure Alerting | 🟡 Risk | Only local logger warnings; no external monitoring/alerting. |
| **8. Performance** | Unbounded Promise Concurrency | 🔴 Confirmed Bug | 5,000 concurrent upsert promises exhaust Prisma connection pool. |
| **8. Performance** | Monolithic MongoDB In-Memory Array | 🟡 Risk | Large device counts can trigger Node.js V8 heap out-of-memory. |

---

## Architectural Context: Two Parallel Pipelines

The audit revealed an architectural split between two distinct aggregation pipelines in the codebase:
1. **Active Production Pipeline (`src/scheduler/telemetryRollup.ts`):** Registered directly in `node-cron` via `src/scheduler/index.ts`. It rolls up `MIN_15`, `HOURLY`, and `DAILY` directly from MongoDB `deviceEvents` into PostgreSQL `telemetry_snapshots`.
2. **Dormant Worker Pipeline (`src/services/aggregation.service.ts`):** Reads from MongoDB and writes `MIN_15` into `telemetry_aggregates`, then cascades `MIN_15 → HOURLY → DAILY`. Its RabbitMQ consumer worker (`src/workers/telemetry-aggregate.worker.ts`) is currently commented out in `src/index.ts:12`.

Both pipelines have been audited below.

---

## 1. Window Boundary Correctness

### ✅ Verified Correct: MongoDB Query Boundary Half-Open Interval
- **Code Citations:**
  - `src/scheduler/telemetryRollup.ts#L528-L531`:
    ```ts
    events = await DeviceEventModel.find({
      module_id: { $in: moduleIds },
      generated_at: { $gte: windowStart.getTime(), $lt: windowEnd.getTime() },
    } as any).lean();
    ```
  - `src/services/mongo-query.service.ts#L21-L24`:
    ```ts
    generated_at: { $gte: startDate.getTime(), $lt: endDate.getTime() }
    ```
- **Verification:** The query boundary is strictly half-open `[$gte, $lt)`. A document whose timestamp matches exactly `windowEnd` is excluded from the current window and captured by the subsequent window's `$gte`. There is **no double-counting** and **no dropped boundary millisecond**.

---

### 🔴 Confirmed Bug: Double IST (+5.5h) Shifting in `aggregation.service.ts` & Repository
- **Code Citations:**
  - `src/repositories/telemetry-aggregate.repository.ts#L29-L39`:
    ```ts
    const istStart = toIST(data.windowStart); // adds 5.5 hours
    const istEnd = toIST(data.windowEnd);
    ```
  - `src/services/aggregation.service.ts#L217-L224`:
    ```ts
    const toIST = (d: Date) => new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
    const subRecords = await prisma.telemetryAggregate.findMany({
      where: {
        interval: SnapshotInterval.MIN_15,
        windowStart: {
          gte: toIST(windowStart),
          lt: toIST(windowEnd),
        },
      },
    });
    ```
- **Failure Scenario:**
  1. `TelemetryAggregateRepository.upsert()` unconditionally shifts incoming UTC timestamps forward by 5.5 hours before inserting into PostgreSQL.
  2. When `AggregationService.rollupToHigherInterval()` queries `telemetry_aggregates` for `MIN_15` rows to roll into `HOURLY`/`DAILY`, it adds 5.5 hours *again* to `windowStart`.
  3. This causes the query to search 11 hours ahead of the intended window, returning 0 records and leaving `HOURLY` and `DAILY` rows unpopulated.
- **Proposed Fix:** Store all timestamp columns (`windowStart`, `windowEnd`) as canonical UTC in PostgreSQL (`DateTime` in Prisma is stored as UTC `timestamptz`). Remove manual `toIST()` mutations inside repository write methods.

---

### 🟡 Risk / Unconfirmed: Hardcoded IST (UTC+5:30) vs. Multi-Timezone Deployments
- **Code Citations:** `src/scheduler/telemetryRollup.ts#L14`, `#L120-L162`
- **Finding:**
  - India Standard Time (IST) has a constant offset of UTC+5:30 without Daylight Saving Time (DST). For Indian deployments, 15-minute boundaries (:00, :15, :30, :45) are immune to DST shifts.
  - However, `DAILY` window truncation in `telemetryRollup.ts#L151` hardcodes `windowEndIST.setUTCHours(0, 0, 0, 0)`. Daily boundaries are locked to 00:00 IST (18:30 UTC).
  - If devices are deployed in other countries or timezones (e.g., UTC+4 Dubai, UTC+0 London), daily rollups will not match the site's local calendar day.
- **Verification Log Query:** Verify whether any `Site` record in the database has a timezone other than `Asia/Kolkata`:
  ```sql
  SELECT DISTINCT timezone FROM sites;
  ```

---

## 2. Aggregation Math Correctness

### 🔴 Confirmed Bug: Point-in-Time Single Reading Produces Null Delta and Zero Consumption
- **Code Citations:**
  - `src/common/utils/energyAggregation.ts#L5-L7`:
    ```ts
    export function calculateCumulativeDelta(values: number[]): number | null {
      if (values.length < 2) return null; // <-- RETURNS NULL FOR SINGLE READING
    ```
  - `src/scheduler/telemetryRollup.ts#L379-L385`:
    ```ts
    const cumulativeDelta = isCumulativeEnergy ? calculateCumulativeDelta(numericValues) : null;
    const delta = isCumulativeEnergy ? cumulativeDelta : ...;
    const sumValue = isCumulativeEnergy ? cumulativeDelta : null;
    ```
- **Failure Scenario:**
  If an energy meter transmits once per 15-minute window (or only 1 reading arrives due to jitter), `values.length === 1`. `calculateCumulativeDelta` returns `null`.
  In `telemetryRollup.ts`, `sumValue` and `delta` are saved as `null`.
  Downstream energy charts and billing reports summing `sumValue` or `delta` drop that 15-minute period completely, leading to under-reported energy consumption.
- **Proposed Fix:** For counter fields with 1 reading in window $W_n$, the delta calculation should compare against the `lastValue` of the previous window $W_{n-1}$.

---

### 🔴 Confirmed Bug: Instantaneous Fields (Voltage, Temperature) Populate Misleading `delta`
- **Code Citation:** `src/scheduler/telemetryRollup.ts#L382-L384`:
  ```ts
  const delta = isCumulativeEnergy
    ? cumulativeDelta
    : (lastValue !== null && firstValue !== null ? lastValue - firstValue : null);
  ```
- **Failure Scenario:**
  For any field not matching regex `/\b(kwh|kvah|energy)\b/` (such as Voltage, Frequency, Temperature, Power Factor), `isCumulativeEnergy` is `false`. The code calculates `delta = lastValue - firstValue`.
  For example, Phase Voltage drifting from 232V to 228V stores a `delta` of `-4.0`.
  In analytics, reports, and tenant billing, `delta` is expected to represent consumption/throughput. Computing `last - first` on instantaneous analog sensors produces meaningless values.
  Furthermore, non-energy cumulative counters (e.g. `WATER_METER_M3`, `GAS_FLOW_M3`, `RUN_HOURS`) fail the regex and are treated as instantaneous, causing massive negative deltas on hardware counter resets.
- **Proposed Fix:** Guard delta calculation with a semantic check on `DeviceSetting.dataType` or a dedicated `isCumulative` boolean flag on the setting definition. Suppress `delta` (`null`) for instantaneous analog metrics.

---

### 🔴 Confirmed Bug: Unweighted "Average of Averages" in `aggregation.service.ts`
- **Code Citation:** `src/services/aggregation.service.ts#L254-L260`:
  ```ts
  const avgValues = records.map(r => r.avgValue).filter((v): v is number => v !== null);
  const avg = avgValues.length > 0 ? avgValues.reduce((acc, val) => acc + val, 0) / avgValues.length : null;
  ```
- **Failure Scenario:**
  When rolling `MIN_15` rows into `HOURLY`/`DAILY`, the service computes a simple unweighted arithmetic mean of `avgValue`.
  If Bucket 1 had 100 readings at average 10.0, and Bucket 2 had 1 reading at average 50.0:
  - Code output: `(10.0 + 50.0) / 2 = 30.0`
  - Statistically correct weighted average: `((10.0 * 100) + (50.0 * 1)) / 101 = 10.39`
- **Proposed Fix:** Calculate weighted average:
  ```ts
  const totalReadings = records.reduce((acc, r) => acc + r.readingCount, 0);
  const weightedSum = records.reduce((acc, r) => acc + ((r.avgValue ?? 0) * r.readingCount), 0);
  const avg = totalReadings > 0 ? weightedSum / totalReadings : null;
  ```

---

### 🔴 Confirmed Bug: Counter Glitch Spike in `calculateCumulativeDelta`
- **Code Citation:** `src/common/utils/energyAggregation.ts#L8-L14`:
  ```ts
  for (let i = 1; i < values.length; i++) {
    const previous = values[i - 1];
    const current = values[i];
    delta += current >= previous ? current - previous : current;
  }
  ```
- **Failure Scenario:**
  If a hardware sensor transmits a glitch zero or reboots (`[500, 0, 500]`):
  - `i = 1`: `0 < 500` $\rightarrow$ `delta += 0`
  - `i = 2`: `500 >= 0` $\rightarrow$ `delta += 500 - 0 = 500`
  Total `delta` is calculated as `500`, doubling the recorded energy consumption on a single glitch sample.
- **Proposed Fix:** Filter out transient zero drops (`current === 0` when `previous > 100`) or clamp sudden large resets against maximum device throughput.

---

### ✅ Verified Correct: Empty Window Suppression & Zero Distinguishability
- **Code Citation:** `src/scheduler/telemetryRollup.ts#L356-L364`:
  ```ts
  if (numericValues.length === 0) {
    logger.debug(`No numeric values for rollup`, ...);
    return { success: true };
  }
  ```
- **Verification:** If 0 valid readings exist, `rollupDeviceField` aborts without writing a database row. A window where the device reported valid 0s writes a row with `readingCount > 0` and `avgValue = 0`. An offline device produces no row. The two states are strictly distinguishable in PostgreSQL.

---

### 🟡 Risk / Unconfirmed: Non-Numeric Types (BOOLEAN, ENUM, STRING) Silently Skipped
- **Code Citation:** `src/scheduler/telemetryRollup.ts#L266-L268`:
  ```ts
  const numericValue = parseFloat(String(fieldValue));
  if (!isNaN(numericValue)) { ... }
  ```
- **Finding:**
  `BOOLEAN` fields (`"true"`) and `ENUM`/`STRING` fields (`"ON"`, `"TRIP"`) parse as `NaN`. They are silently omitted from `numericValues`. As a result, `numericValues.length === 0`, and no snapshot row is written for boolean alarms or state flags.
- **Verification Log Query:** Check if boolean settings are configured with `graphable = true`:
  ```sql
  SELECT count(*) FROM device_settings WHERE "dataType" = 'BOOLEAN' AND graphable = true;
  ```

---

## 3. Idempotency & Concurrency

### ✅ Verified Correct: Redis Distributed Locking on Schedulers
- **Code Citations:** `src/scheduler/index.ts#L58, L79, L102, L128` and `src/common/utils/distributedLock.ts#L23-L49`
- **Verification:** Schedulers use Redis distributed locking (`SET lock:rollup:15min <uuid> EX 840 NX` with Lua script unlock). Multiple backend replicas running concurrently cannot execute the same scheduled rollup window simultaneously.

---

### 🟡 Risk / Unconfirmed: Silent In-Place Mutation on Re-Run
- **Code Citation:** `src/scheduler/telemetryRollup.ts#L391-L440`
- **Finding:**
  If a window is re-rolled (manually or via `checkAndAutoResync`), `prisma.telemetrySnapshot.upsert` updates existing rows in-place based on the unique key `[sochiotDeviceId, fieldKey, interval, windowStart]`.
  If late-arriving events change the aggregates, previous values are overwritten with only `updatedAt` changing. There is **no snapshot audit trail/revision history**.
- **Verification Data Query:**
  ```sql
  SELECT COUNT(*) FROM telemetry_snapshots WHERE "updatedAt" > "createdAt" + INTERVAL '30 minutes';
  ```

---

## 4. Late-Arriving / Out-of-Order Events

### ✅ Verified Correct: Auto-Resync Engine for Offline Memory-Card Events
- **Code Citation:** `src/scheduler/telemetryRollup.ts#L633-L676`
- **Verification:**
  `checkAndAutoResync()` queries MongoDB every 15 minutes for recently received events (`created_at_timestamp >= now - 20min`) that have past device timestamps (`generated_at`). It determines the bounding interval `[minGenerated, maxGenerated]`, deletes stale snapshots, and re-rolls all 15-minute, hourly, and daily windows across that period.

---

### 🔴 Confirmed Bug: Late Events Without `eventSync: 1` Are Permanently Lost
- **Code Citation:** `src/scheduler/telemetryRollup.ts#L633-L636`:
  ```ts
  const memoryCardEvents = await DeviceEventModel.find({
    eventSync: 1,
    created_at_timestamp: { $gte: recentCutoff },
  } as any)
  ```
- **Failure Scenario:**
  If a device loses cellular connectivity for 2 hours, buffers events in local RAM/flash, and pushes them upon reconnecting **without** the hardware firmware setting `eventSync = 1` (e.g. normal MQTT backlog drain), `checkAndAutoResync` will **never detect them**.
  Because the 15-minute rollup for that period already ran 2 hours ago, those events are **permanently excluded** from historical snapshots and higher-interval aggregates.
- **Proposed Fix:** Modify the auto-resync query to inspect any document where `created_at_timestamp - generated_at > 15 * 60 * 1000` regardless of whether `eventSync === 1`.

---

## 5. Gaps & Missing Data

### ✅ Verified Correct: Missing Data Storage Semantics
- **Code Citation:** `src/scheduler/telemetryRollup.ts#L356-L364`
- **Verification:** No pseudo-records with fabricated zeroes or interpolated values are written to PostgreSQL. When a device is silent, no row exists. Database rows represent measured telemetry only.

---

### 🟡 Risk / Unconfirmed: Lack of Gap-Filling in API Layer
- **Code Citation:** `src/modules/telemetry/telemetry.repository.ts#L17-L30`
- **Finding:**
  The repository executes `prisma.telemetrySnapshot.findMany(...)` and returns the sparse array directly. There is no bucket alignment or gap detection.
  If an offline period occurs between 10:00 and 12:00, standard chart libraries connecting successive points will draw a straight line between 10:00 and 12:00, misleading operators into thinking the plant operated steadily throughout the outage.
- **Evidence Needed to Resolve:** Verify frontend chart rendering to confirm whether the UI inserts `{ timestamp, value: null }` for missing intervals or renders connected points.

---

## 6. Field-Type / Setting-State Interaction

### 🔴 Confirmed Bug: `getActiveDevicesWithGraphableFields` Does Not Filter `setting.isActive`
- **Code Citation:** `src/scheduler/telemetryRollup.ts#L70-L112`:
  ```ts
  const devices = await prisma.device.findMany({
    where: {
      isActive: true,
      profile: { isActive: true },
    },
    include: { settings: true }, // <-- LOADS INACTIVE SETTINGS
  });
  ...
  for (const setting of device.settings) {
    if (setting.graphable === true && setting.sochiotFieldName) { // <-- DOES NOT CHECK setting.isActive
  ```
- **Failure Scenario:**
  When a setting is soft-deleted or marked inactive (`isActive: false`), if `graphable` is still `true` in PostgreSQL, the scheduler continues to include this setting in `deviceFieldPairs`. The engine queries MongoDB for events and computes snapshots for deactivated settings.
  In `AggregationService.aggregate15MinWindow` (`src/services/aggregation.service.ts#L54`), it checks `if (setting.moduleId && setting.sochiotFieldName)` — checking **neither `isActive` nor `graphable`**!
- **Proposed Fix:** Filter `setting.isActive === true`:
  ```ts
  include: {
    settings: {
      where: { isActive: true, graphable: true }
    }
  }
  ```

---

### 🔴 Confirmed Bug: Non-Transactional Settings Sync Race Condition
- **Code Citation:** `src/modules/device/device.repository.ts#L254-L315`
- **Failure Scenario:**
  In `DeviceRepository.updateSettings()`, old settings are soft-deleted via `await prisma.deviceSetting.updateMany(...)` at line 254. Then, new settings are updated/upserted one-by-one in an asynchronous `for` loop (lines 274-315).
  **This operation is not wrapped in `prisma.$transaction()`**.
  If `getActiveDevicesWithGraphableFields()` executes during this multi-second loop, it reads an incomplete, intermediate settings state. Furthermore, if the server crashes or throws midway through the loop, the device settings remain permanently half-deleted.
- **Proposed Fix:** Wrap `updateSettings()` in `prisma.$transaction([...])`.

---

## 7. Scheduling & Failure Handling

### 🔴 Confirmed Bug: Zero-Second Ingestion Lag Buffer for MIN_15 Rollup
- **Code Citations:** `src/scheduler/index.ts#L52` and `src/scheduler/telemetryRollup.ts#L130-L137`
- **Failure Scenario:**
  1. Cron schedule: `*/15 * * * *` (fires at exactly `:00, :15, :30, :45` at second 0).
  2. At `10:15:00`, `getTimeWindow(MIN_15)` computes `windowStart = 10:00:00` and `windowEnd = 10:15:00`.
  3. IoT hardware events generated at `10:14:55` typically experience 5–15 seconds of cellular network latency, MQTT queuing, and MongoDB write delay, landing in `deviceEvents` at `10:15:08`.
  4. Because the rollup executed at `10:15:00.100`, the query misses the tail events of the window. And per Section 4, unless marked `eventSync: 1`, those events are never re-evaluated.
- **Proposed Fix:** Run the 15-minute cron with an ingestion offset (e.g. at `2, 17, 32, 47 * * * *` — 2 minutes after window closes) while keeping the evaluated window strictly aligned to `[:00 - :15]`.

---

### ✅ Verified Correct: Per-Device Error Isolation in Batch Processing
- **Code Citation:** `src/scheduler/telemetryRollup.ts#L547-L589`
- **Verification:**
  `Promise.allSettled(deviceFieldPairs.map(...))` processes all pairs concurrently. Inside `rollupDeviceField`, execution is wrapped in `try/catch`. A malformed payload or database error on one device does not fail the batch. The failed pair is recorded in `stats.errors`, and all other devices complete their snapshots.

---

### 🟡 Risk / Unconfirmed: Absence of Rollup Failure Alerting
- **Code Citation:** `src/scheduler/telemetryRollup.ts#L600-L604`
- **Finding:**
  When rollups fail, the system outputs `logger.warn('Rollup failures: ...')`. There is no Prometheus gauge, Slack/webhook alert, or Sentry error capture. A silent failure can persist unnoticed until users report missing graphs.

---

## 8. Performance at Scale

### 🔴 Confirmed Bug: Unbounded Concurrency in `Promise.allSettled`
- **Code Citation:** `src/scheduler/telemetryRollup.ts#L547-L563`:
  ```ts
  const results = await Promise.allSettled(
    deviceFieldPairs.map(pair => { ... return rollupDeviceField(...); })
  );
  ```
- **Failure Scenario:**
  At 200 devices with 25 graphable fields each, `deviceFieldPairs.length === 5,000`.
  `Promise.allSettled` launches 5,000 simultaneous asynchronous promises, each executing `prisma.telemetrySnapshot.upsert()`.
  Because Prisma's database connection pool defaults to 10–20 connections, 5,000 concurrent database queries cause connection pool exhaustion, latency spikes, and query timeouts.
- **Proposed Fix:** Batch promises with a concurrency limiter (e.g. `p-limit` set to 25–50 concurrent workers) or chunk into batches of 100.

---

### 🟡 Risk / Unconfirmed: Monolithic MongoDB Event Heap Allocation
- **Code Citation:** `src/scheduler/telemetryRollup.ts#L528-L531`
- **Finding:**
  The query fetches all events for all active modules in the 15-minute window in a single unpaginated array:
  ```ts
  events = await DeviceEventModel.find({
    module_id: { $in: moduleIds },
    generated_at: { $gte: windowStart.getTime(), $lt: windowEnd.getTime() },
  } as any).lean();
  ```
  At 1,000 devices reporting every 5 seconds, this returns 180,000 documents in one payload (~180MB–350MB of raw JSON loaded directly into V8 heap memory), creating high garbage collection pause times.
- **Verification Data Query:**
  ```js
  db.deviceEvents.countDocuments({
    generated_at: { $gte: Date.now() - 15 * 60 * 1000, $lt: Date.now() }
  })
  ```
