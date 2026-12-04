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
