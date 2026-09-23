import logger from './logger';

export interface CumulativeDeltaOptions {
  maxCeiling?: number;
  glitchZeroThreshold?: number;
}

/**
 * Calculate usage from cumulative meter readings without summing the samples.
 * Handles:
 * 1. Single-reading windows via previous window baseline carry-forward (P0.3)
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

  // 2. Single-reading window handling (P0.3)
  if (filteredValues.length === 1) {
    const current = filteredValues[0];
    
    if (previousWindow?.lastValue !== undefined && previousWindow?.lastValue !== null) {
      let baseline = previousWindow.lastValue;

      // Cross-window glitch guard (P0.3 + P0.5 interaction):
      // Scenario A: Previous window had a tail glitch to 0, but was actually operating normally
      if (baseline === 0 && (previousWindow.maxValue ?? 0) > glitchThreshold) {
        baseline = previousWindow.maxValue!;
        logger.warn(`[GlitchGuard] Previous window lastValue was 0 but maxValue was ${baseline}. Discarding tail glitch and using maxValue as baseline.`);
      }
      // Scenario B: Previous window was legitimately operating near zero (maxValue <= threshold) -> keep baseline = 0

      let step = current >= baseline ? current - baseline : current;
      if (step > maxCeiling) {
        logger.warn(`[GLITCH_SANITY_CEILING_EXCEEDED] Single-reading delta ${step} exceeded ceiling ${maxCeiling}. Clamping to ${maxCeiling}.`, {
          current,
          baseline,
          step,
          maxCeiling,
        });
        step = maxCeiling;
      }
      return step;
    }

    // Brand-new meter with no prior window history: safely establish baseline at 0 consumption
    logger.debug(`[CumulativeDelta] Establishing initial baseline for single-reading window: value ${current}, delta 0`);
    return 0;
  }

  // 3. Multi-reading window calculation
  let delta = 0;
  for (let i = 1; i < filteredValues.length; i++) {
    const previous = filteredValues[i - 1];
    const current = filteredValues[i];

    let step = 0;
    if (current >= previous) {
      step = current - previous;
    } else {
      // Counter reset handling: lower value treated as reset to 0
      logger.info(`[CumulativeDelta] Meter reset detected: ${previous} -> ${current}`);
      step = current;
    }

    if (step > maxCeiling) {
      logger.warn(`[GLITCH_SANITY_CEILING_EXCEEDED] Step increment ${step} exceeded ceiling ${maxCeiling}. Clamping to ${maxCeiling}.`, {
        previous,
        current,
        step,
        maxCeiling,
      });
      step = maxCeiling;
    }

    delta += step;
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
