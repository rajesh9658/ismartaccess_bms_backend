/**
 * Threshold configuration interface
 * All values are nullable - not all thresholds need to be defined
 */
export interface ThresholdResult {
  warningHigh: number | null;
  criticalHigh: number | null;
  warningLow: number | null;
  criticalLow: number | null;
}

/**
 * Resolves effective thresholds for a field
 * Device override wins over profile default if present
 * 
 * Resolution priority:
 * 1. device.thresholdConfig[fieldKey] - Device-specific override
 * 2. profile.defaultThresholds[fieldKey] - Profile default
 * 3. null - No threshold defined
 * 
 * @param deviceThresholdConfig - Device's custom threshold config (from device.thresholdConfig JSON)
 * @param profileDefaultThresholds - Profile's default thresholds (from profile.defaultThresholds JSON)
 * @param fieldKey - Field key to resolve thresholds for (e.g., "LEVEL", "CURRENT")
 * @returns Resolved threshold values with null for undefined thresholds
 * 
 * @example
 * const thresholds = resolveThreshold(
 *   device.thresholdConfig,           // { LEVEL: { warningHigh: 85 } }
 *   profile.defaultThresholds,        // { LEVEL: { warningHigh: 90, criticalHigh: 95 } }
 *   'LEVEL'
 * );
 * // Returns: { warningHigh: 85, criticalHigh: 95, warningLow: null, criticalLow: null }
 */
export function resolveThreshold(
  deviceThresholdConfig: Record<string, unknown> | null,
  profileDefaultThresholds: Record<string, unknown>,
  fieldKey: string
): ThresholdResult {
  const result: ThresholdResult = {
    warningHigh: null,
    criticalHigh: null,
    warningLow: null,
    criticalLow: null,
  };

  // Get profile defaults for this field
  const profileFieldThresholds = profileDefaultThresholds[fieldKey] as Record<string, unknown> | undefined;
  
  // Get device overrides for this field
  const deviceFieldThresholds = deviceThresholdConfig?.[fieldKey] as Record<string, unknown> | undefined;

  // Helper to resolve a single threshold value
  const resolve = (key: 'warningHigh' | 'criticalHigh' | 'warningLow' | 'criticalLow'): number | null => {
    // Device override wins if present
    if (deviceFieldThresholds && typeof deviceFieldThresholds[key] === 'number') {
      return deviceFieldThresholds[key] as number;
    }
    // Fall back to profile default
    if (profileFieldThresholds && typeof profileFieldThresholds[key] === 'number') {
      return profileFieldThresholds[key] as number;
    }
    return null;
  };

  result.warningHigh = resolve('warningHigh');
  result.criticalHigh = resolve('criticalHigh');
  result.warningLow = resolve('warningLow');
  result.criticalLow = resolve('criticalLow');

  return result;
}

