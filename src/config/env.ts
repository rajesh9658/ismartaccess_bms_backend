import { z } from 'zod';
import dotenv from 'dotenv';
import path from 'path';

const isTestEnv =
  process.env.NODE_ENV === 'test' ||
  process.env.npm_lifecycle_event === 'test' ||
  process.argv.includes('--test') ||
  process.argv.slice(1).some(arg => /(?:^|[/\\])(?:__tests__[/\\]|test-[^/\\]+\.[cm]?[jt]s$)/.test(arg));

if (isTestEnv) {
  dotenv.config({ path: path.resolve(process.cwd(), '.env.test') });
  process.env.NODE_ENV = 'test';
} else {
  dotenv.config();
}

/**
 * Environment variables schema with validation
 * All env vars must be defined in .env file
 */
const envSchema = z.object({
  // Server
  PORT: z.string().default('3001'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),

  // API Gateway (all external service calls go through this)
  ISA_API_GATEWAY_URL: z.string().url('ISA_API_GATEWAY_URL is required'),
  
  // Hardware API Key for service-to-service communication
  HARDWARE_API_KEY: z.string().min(1, 'HARDWARE_API_KEY is required'),
  
  // PostgreSQL
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  // MongoDB (READ ONLY)
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  MONGODB_EVENTS_COLLECTION: z.string().default('deviceEvents'),

  // Redis
  REDIS_HOST: z.string().default('localhost'),
  REDIS_PORT: z.string().default('6379').transform(Number),
  REDIS_DB: z.string().optional().default('0').transform(Number),
  REDIS_USERNAME: z.string().optional(),
  REDIS_PASSWORD: z.string().optional(),
  REDIS_TLS: z.enum(['true', 'false']).default('false').transform(value => value === 'true'),
  REDIS_TLS_SERVER_NAME: z.string().optional(),

  // RabbitMQ
  RABBITMQ_URL: z.string().min(1, 'RABBITMQ_URL is required'),
  RABBITMQ_DEVICE_QUEUE: z.string().min(1).default('rule-engine.events.bms'),
  RABBITMQ_CONSUMER_ENABLED: z.enum(['true', 'false']).transform(value => value === 'true').optional(),

  // JWT
  JWT_SECRET: z.string().min(10, 'JWT_SECRET must be at least 32 characters'),
  JWT_ACCESS_SECRET: z.string().optional(),
  JWT_REFRESH_SECRET: z.string().optional(),
  JWT_ACCESS_EXPIRY: z.string().optional().default('900'),
  JWT_REFRESH_EXPIRY: z.string().optional().default('604800'),
  COOKIE_DOMAIN: z.string().optional(),

  // Config engine (legacy gateway paths + independent service URL)
  CONFIG_ENGINE_COMMAND_PATH: z.string().default('/v1/api/commands/device/111111/commands'),
  CONFIG_ENGINE_DEVICE_PATH: z.string().default('/v1/api/devices/111111'),
  CONFIG_ENGINE_BASE_URL: z.string().url().optional(),
  CONFIG_ENGINE_API_KEY: z.string().optional(),

  // Device Event Engine (independent service URL)
  EVENT_ENGINE_BASE_URL: z.string().url().optional(),
  EVENT_ENGINE_API_KEY: z.string().optional(),
  EVENT_ENGINE_DEVICE_BINDINGS: z.string().default('[]').transform((value, ctx) => {
    try {
      const bindings = z.array(z.object({
        tenantId: z.string().min(1), siteId: z.number().int().positive(), deviceId: z.number().int().positive(),
        eventDeviceId: z.string().uuid(), moduleId: z.number().int().min(1).max(2147483647),
      }).strict()).parse(JSON.parse(value));
      const keys = bindings.map((item) => JSON.stringify([item.tenantId, item.siteId, item.deviceId]));
      if (new Set(keys).size !== keys.length) throw new Error('Ambiguous BMS device bindings');
      return bindings;
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Expected scoped Event Engine device bindings' });
      return z.NEVER;
    }
  }),
  ENGINE_REQUEST_TIMEOUT_MS: z.string().default('10000').transform(Number),

  // Reports
  REPORT_OUTPUT_DIR: z.string().default('./reports'),

  // Frontend & Branding
  FRONTEND_URL: z.string().optional().default('http://localhost:3000'),
  COMPANY_NAME: z.string().optional().default('BMS Platform'),

  // SMTP Configuration
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.string().optional(),
  SMTP_SECURE: z.string().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  SMTP_FROM_NAME: z.string().optional().default('iSmartAccess BMS'),
  SMTP_REPLY_TO: z.string().optional(),
  SMTP_TLS: z.string().optional(),

  // Sochiot superadmin credentials (for service-to-service token)
  USER_NAME: z.string().optional(),
  SOCHIOT_EMAIL: z.string().optional(),
  PASSWORD: z.string().optional(),
  SOCHIOT_PASSWORD: z.string().optional(),

  // Auto-resync & backfill limits
  AUTO_RESYNC_WINDOW_DAYS: z.string().default('15').transform(Number),
  MAX_BACKFILL_DAYS: z.string().default('365').transform(Number),
  BACKFILL_BATCH_DAYS: z.string().default('1').transform(Number),
}).refine(
  (data) => Boolean(data.SOCHIOT_EMAIL || data.USER_NAME),
  { message: 'Either SOCHIOT_EMAIL or USER_NAME is required for Sochiot auth', path: ['SOCHIOT_EMAIL'] }
).refine(
  (data) => Boolean(data.SOCHIOT_PASSWORD || data.PASSWORD),
  { message: 'Either SOCHIOT_PASSWORD or PASSWORD is required for Sochiot auth', path: ['SOCHIOT_PASSWORD'] }
);

const result = envSchema.safeParse(process.env);

if (!result.success) {
    const missingVars = result.error.issues.map((err) => err.path.join('.'));
    console.error('[env] Environment validation failed. Missing or invalid variables:');
    console.error(missingVars.join(', '));
    console.error(result.error.format());
    process.exit(1);
}

export const env = result.success ? result.data : ({} as z.infer<typeof envSchema>);


