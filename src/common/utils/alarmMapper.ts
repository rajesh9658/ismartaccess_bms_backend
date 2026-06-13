import { AlarmState } from '../../generated/prisma/client';

/**
 * Maps Sochiot event status to BMS AlarmState enum
 * 
 * Source data from event engine has inconsistent casing and typos:
 * - "MAINTAINENCE" (note typo) maps to MAINTENANCE
 * - "DISABLED" maps to SENSOR_FAULT (indicates sensor not working)
 * - "ENABLED" and "ACTIVE" are treated as NORMAL (no alarm)
 * 
 * @param status - Status string from RabbitMQ event or MongoDB document
 * @returns Normalized AlarmState enum value
 * 
 * @example
 * mapSochiotStatus('ALARM')      // returns AlarmState.ALARM
 * mapSochiotStatus('MAINTAINENCE') // returns AlarmState.MAINTENANCE
 * mapSochiotStatus('DISABLED')   // returns AlarmState.SENSOR_FAULT
 * mapSochiotStatus('UNKNOWN')    // returns AlarmState.NORMAL (default)
 */
export function mapSochiotStatus(status: string | undefined | null): AlarmState {
  if (!status) return AlarmState.NORMAL;

  const normalized = status.toUpperCase();

  switch (normalized) {
    case 'NORMAL':
    case 'ENABLED':
    case 'ACTIVE':
      return AlarmState.NORMAL;

    case 'ALARM':
      return AlarmState.ALARM;

    case 'INACTIVE':
      return AlarmState.INACTIVE;

    case 'MAINTAINENCE': // Note source typo - matches event engine data
      return AlarmState.MAINTENANCE;

    case 'DISABLED':
      return AlarmState.SENSOR_FAULT;

    default:
      // Log unknown status for debugging but default to NORMAL
      // This prevents errors from new status values
      console.warn(`Unknown status received: ${status}, defaulting to NORMAL`);
      return AlarmState.NORMAL;
  }
}


