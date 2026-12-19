import winston from 'winston';
import { env } from '../../config/env';
import { redactLogValue } from './log-redaction';

/**
 * Winston logger configuration
 * Logs to console with different levels based on NODE_ENV
 * 
 * Log levels (from most to least important):
 * - error: 0 - System errors, failed operations
 * - warn:  1 - Warnings, deprecations, edge cases
 * - info:  2 - Normal application events
 * - debug: 3 - Detailed debugging info (only in development)
 * 
 * Format: timestamp [LEVEL]: message {metadata}
 */

const colorizer = winston.format.colorize();

const createLogFormat = (colorize: boolean) =>
  winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.errors({ stack: true }),
    winston.format.splat(),
    winston.format.printf((info) => {
      const { timestamp, level, message, stack } = info;
      const rawLevel = ((info[Symbol.for('level')] as string | undefined) || level).toLowerCase();
      const upperLevel = rawLevel.toUpperCase();
      const levelLabel = colorize ? colorizer.colorize(rawLevel, upperLevel) : upperLevel;

      const meta: Record<string, any> = {};
      for (const [key, val] of Object.entries(info)) {
        if (['timestamp', 'level', 'message', 'stack'].includes(key)) continue;
        meta[key] = val;
      }

      const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(redactLogValue(meta))}` : '';
      const stackStr = stack ? `\n${redactLogValue(stack)}` : '';
      const cleanMessage = redactLogValue(message);
      const msgStr = typeof cleanMessage === 'object' ? JSON.stringify(cleanMessage) : (cleanMessage ?? '');
      return `${timestamp} [${levelLabel}]: ${msgStr}${metaStr}${stackStr}`;
    })
  );

const logger = winston.createLogger({
  level: env.NODE_ENV === 'production' ? 'info' : 'debug',
  format: createLogFormat(false),
  transports: [
    new winston.transports.Console({
      format: createLogFormat(Boolean(process.stdout.isTTY)),
    }),
  ],
  // Don't exit on uncaught exceptions - let process handle them
  exitOnError: false,
});

export default logger;

