import logger from './logger';

export interface CumulativeDeltaOptions {
  maxCeiling?: number;
  glitchZeroThreshold?: number;
}

/**
 * Calculate usage from cumulative meter readings without summing the samples.
 * Handles:
 * 1. Previous-window baseline carry-forward for the first reading in each bucket
 * 2. In-window transient glitch zeros (P0.5)
 * 3. Cross-window tail glitch vs. legitimate zero start disambiguation (P0.5 Scenario A vs B)
 * 4. Sanity ceiling clamping to prevent runaway surges
 */
export function calculateCumulativeDelta(
  values: number[],
  previousWindow?: { lastValue: number | null; maxValue: number | null } | null,
  options?: CumulativeDeltaOptions
): number | null {
  if (!values || values.length === 0) return null;

  const glitchThreshold = options?.glitchZeroThreshold ?? 10;
  const maxCeiling = options?.maxCeiling ?? 500;

  // 1. Filter out in-window transient zero glitches (e.g. [500, 0, 505])
  const filteredValues: number[] = [];
  for (let i = 0; i < values.length; i++) {
    const val = values[i];
    if (val === 0) {
      const prevNonZero = filteredValues[filteredValues.length - 1];
      const nextNonZero = values.slice(i + 1).find(v => v > glitchThreshold);
      if (prevNonZero !== undefined && prevNonZero > glitchThreshold && nextNonZero !== undefined) {
        logger.debug(`[GlitchFilter] Ignored transient zero reading between ${prevNonZero} and ${nextNonZero}`);
        continue;
      }
    }
    filteredValues.push(val);
  }

  if (filteredValues.length === 0) return null;

  const lastValue = previousWindow?.lastValue;
  const previousMax = previousWindow?.maxValue ?? 0;
  // A high preceding maximum makes a trailing zero a likely transient glitch.
  let baseline = lastValue === 0 && previousMax > glitchThreshold ? previousMax : lastValue;
  let delta = 0;
  for (const reading of filteredValues) {
    if (baseline != null) {
      // A falling counter is treated as a reset to zero. Meter rollover
      // needs a device-specific maximum, which the source does not provide.
      const step = reading >= baseline ? reading - baseline : reading;
      if (step > maxCeiling) {
        logger.warn('[GLITCH_SANITY_CEILING_EXCEEDED] Clamping cumulative increment', {
          baseline, reading, step, maxCeiling,
        });
      }
      delta += Math.min(step, maxCeiling);
    }
    baseline = reading;
  }
  return delta;
}

export interface TelemetryPointSample {
  eventId?: string;
  eventAt: Date | string | number;
  arrivalAt?: Date | string | number;
  firstMode?: 'live' | 'replay';
  timeQuality?: 'verified' | 'estimated' | string;
  excludeFromHistoricalTotals?: boolean;
  quality?: string | null;
  freshness?: string | null;
  normalizedValue: number | null;
  resetFlag?: 'reset' | 'rollover' | 'hardware_swap' | null;
  counterReset?: boolean;
  meterMax?: number;
}

export interface EvaluatedWindowMetrics {
  avgValue: number | null;
  minValue: number | null;
  maxValue: number | null;
  firstValue: number | null;
  lastValue: number | null;
  delta: number | null;
  sumValue: number | null;
  readingCount: number;
  badQualityCount: number;
  excludedCount: number;
  dataQuality: 'good' | 'partial' | 'degraded' | 'absent' | 'counter_anomaly';
  freshnessState: 'live' | 'replay' | null;
  latestVerifiedGoodValue: number | null;
  latestVerifiedGoodAt: Date | null;
  anomalyFlags: string[];
}

const BAD_TELEMETRY_QUALITIES = new Set([
  'timeout',
  'crc_error',
  'exception',
  'absent',
  'bad',
  'error',
  'comm_error',
]);

export function isBadTelemetryQuality(quality?: string | null): boolean {
  if (!quality) return false;
  return BAD_TELEMETRY_QUALITIES.has(quality.trim().toLowerCase());
}

/**
 * Evaluate a window of typed Event Engine point samples without ever inventing 0
 * for absent/error points, honoring excludeFromHistoricalTotals, preserving
 * latestVerifiedGood against estimated timestamps, and rejecting negative
 * cumulative kWh deltas as explicit anomalies.
 */
export function evaluateTelemetryWindowSamples(
  samples: TelemetryPointSample[],
  options: {
    isCumulative: boolean;
    previousWindow?: {
      lastValue: number | null;
      maxValue: number | null;
      latestVerifiedGoodValue?: number | null;
      latestVerifiedGoodAt?: Date | null;
    } | null;
    maxCeiling?: number;
    glitchZeroThreshold?: number;
  }
): EvaluatedWindowMetrics {
  const maxCeiling = options.maxCeiling ?? 500;
  const glitchThreshold = options.glitchZeroThreshold ?? 10;

  let badQualityCount = 0;
  let excludedCount = 0;
  let hasReplay = false;
  let hasLive = false;
  const anomalyFlags = new Set<string>();

  let latestVerifiedGoodValue: number | null =
    options.previousWindow?.latestVerifiedGoodValue ?? null;
  let latestVerifiedGoodAt: Date | null =
    options.previousWindow?.latestVerifiedGoodAt ?? null;

  const validSamples: Array<{ val: number; sample: TelemetryPointSample }> = [];

  for (const sample of samples) {
    if (sample.firstMode === 'replay') hasReplay = true;
    else if (sample.firstMode === 'live') hasLive = true;

    const qualityLower = sample.quality?.trim().toLowerCase() || null;
    if (
      isBadTelemetryQuality(qualityLower) ||
      sample.normalizedValue === null ||
      sample.normalizedValue === undefined ||
      !Number.isFinite(sample.normalizedValue)
    ) {
      badQualityCount++;
      if (qualityLower && isBadTelemetryQuality(qualityLower)) {
        anomalyFlags.add(`QUALITY_${qualityLower.toUpperCase()}`);
      } else {
        anomalyFlags.add('NULL_VALUE');
      }
      continue;
    }

    const numericVal = Number(sample.normalizedValue);
    const eventTime = new Date(sample.eventAt);

    if (sample.timeQuality !== 'estimated' && !Number.isNaN(eventTime.getTime())) {
      if (!latestVerifiedGoodAt || eventTime.getTime() >= latestVerifiedGoodAt.getTime()) {
        latestVerifiedGoodValue = numericVal;
        latestVerifiedGoodAt = eventTime;
      }
    }

    if (sample.excludeFromHistoricalTotals) {
      excludedCount++;
      anomalyFlags.add('EXCLUDED_HISTORICAL_TOTALS');
      continue;
    }

    validSamples.push({ val: numericVal, sample });
  }

  const freshnessState: 'live' | 'replay' | null = hasReplay
    ? 'replay'
    : hasLive
      ? 'live'
      : null;

  if (validSamples.length === 0) {
    return {
      avgValue: null,
      minValue: null,
      maxValue: null,
      firstValue: null,
      lastValue: null,
      delta: null,
      sumValue: null,
      readingCount: 0,
      badQualityCount,
      excludedCount,
      dataQuality: badQualityCount > 0 ? 'degraded' : 'absent',
      freshnessState,
      latestVerifiedGoodValue,
      latestVerifiedGoodAt,
      anomalyFlags: Array.from(anomalyFlags),
    };
  }

  let sum = 0;
  let minValue = Infinity;
  let maxValue = -Infinity;
  for (const { val } of validSamples) {
    sum += val;
    minValue = Math.min(minValue, val);
    maxValue = Math.max(maxValue, val);
  }

  let delta: number | null = null;
  let hasCounterAnomaly = false;

  if (options.isCumulative) {
    // Filter out in-window transient zero glitches while keeping explicit resets/rollovers
    const filtered: Array<{ val: number; sample: TelemetryPointSample }> = [];
    for (let i = 0; i < validSamples.length; i++) {
      const curr = validSamples[i];
      if (curr.val === 0 && !curr.sample.counterReset && curr.sample.resetFlag !== 'reset') {
        const prevNonZero = filtered[filtered.length - 1]?.val;
        const nextNonZero = validSamples.slice(i + 1).find((v) => v.val > glitchThreshold);
        if (prevNonZero !== undefined && prevNonZero > glitchThreshold && nextNonZero !== undefined) {
          continue;
        }
      }
      filtered.push(curr);
    }

    const lastValue = options.previousWindow?.lastValue;
    const previousMax = options.previousWindow?.maxValue ?? 0;
    let baseline: number | null | undefined =
      lastValue === 0 && previousMax > glitchThreshold ? previousMax : lastValue;

    let totalDelta = 0;
    for (const { val, sample } of filtered) {
      if (baseline != null) {
        if (val >= baseline) {
          const step = val - baseline;
          if (step > maxCeiling) {
            anomalyFlags.add('SANITY_CEILING_CLAMPED');
          }
          totalDelta += Math.min(step, maxCeiling);
        } else if (sample.counterReset || sample.resetFlag === 'reset') {
          anomalyFlags.add('EXPLICIT_COUNTER_RESET');
          totalDelta += Math.min(val, maxCeiling);
        } else if (
          sample.resetFlag === 'rollover' &&
          typeof sample.meterMax === 'number' &&
          sample.meterMax >= baseline
        ) {
          anomalyFlags.add('METER_ROLLOVER');
          const step = (sample.meterMax - baseline) + val;
          totalDelta += Math.min(step, maxCeiling);
        } else {
          // Negative kWh delta policy: never emit negative energy consumption
          hasCounterAnomaly = true;
          anomalyFlags.add('NEGATIVE_COUNTER_DELTA');
        }
      }
      baseline = val;
    }

    delta = hasCounterAnomaly ? null : totalDelta;
  }

  const dataQuality: EvaluatedWindowMetrics['dataQuality'] = hasCounterAnomaly
    ? 'counter_anomaly'
    : badQualityCount > 0 || excludedCount > 0
      ? 'partial'
      : 'good';

  return {
    avgValue: sum / validSamples.length,
    minValue,
    maxValue,
    firstValue: validSamples[0].val,
    lastValue: validSamples[validSamples.length - 1].val,
    delta,
    sumValue: delta,
    readingCount: validSamples.length,
    badQualityCount,
    excludedCount,
    dataQuality,
    freshnessState,
    latestVerifiedGoodValue,
    latestVerifiedGoodAt,
    anomalyFlags: Array.from(anomalyFlags),
  };
}

export function isCumulativeEnergyField(fieldKey: string, setting?: any): boolean {
  if (setting?.isCumulative !== undefined && setting.isCumulative !== null) {
    return Boolean(setting.isCumulative);
  }

  const descriptor = [fieldKey, setting?.displayName, setting?.unit]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ');

  return /\b(kwh|kvah|kvarh|energy|m3|liters|hours)\b/.test(descriptor);
}
