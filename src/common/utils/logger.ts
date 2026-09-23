import winston from 'winston';
import { env } from '../../config/env';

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

const logFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.errors({ stack: true }),
  winston.format.splat(),
  winston.format.printf((info) => {
    const { timestamp, level, message, stack } = info;

    const meta: Record<string, any> = {};
    for (const [key, val] of Object.entries(info)) {
      if (['timestamp', 'level', 'message', 'stack'].includes(key)) continue;
      if (val instanceof Error) {
        const { message: errMsg, name: errName, stack: errStack, ...restErr } = val as any;
        meta[key] = { message: errMsg, name: errName, stack: errStack, ...restErr };
      } else {
        meta[key] = val;
      }
    }

    const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
    const stackStr = stack ? `\n${stack}` : '';
    const msgStr = typeof message === 'object' ? JSON.stringify(message) : (message ?? '');
    return `${timestamp} [${level.toUpperCase()}]: ${msgStr}${metaStr}${stackStr}`;
  })
);

const logger = winston.createLogger({
  level: env.NODE_ENV === 'production' ? 'info' : 'debug',
  format: logFormat,
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        logFormat
      ),
    }),
  ],
  // Don't exit on uncaught exceptions - let process handle them
  exitOnError: false,
});

export default logger;

