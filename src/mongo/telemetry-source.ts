export function isTelemetrySourceId(id: unknown): id is number {
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0;
}

export function telemetrySourceKey(locationId: number, moduleId: number): string {
  return `${locationId}:${moduleId}`;
}
