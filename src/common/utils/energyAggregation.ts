/**
 * Calculate usage from cumulative meter readings without summing the samples.
 * A lower current value is treated as a meter reset.
 */
export function calculateCumulativeDelta(values: number[]): number | null {
  if (values.length < 2) return null;

  let delta = 0;
  for (let i = 1; i < values.length; i++) {
    const previous = values[i - 1];
    const current = values[i];
    delta += current >= previous ? current - previous : current;
  }

  return delta;
}

export function isCumulativeEnergyField(fieldKey: string, setting?: any): boolean {
  const descriptor = [fieldKey, setting?.displayName, setting?.unit]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ');

  return /\b(kwh|kvah|energy)\b/.test(descriptor);
}
