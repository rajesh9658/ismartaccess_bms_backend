import { PrismaClient } from '../generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import logger from '../common/utils/logger';
import { env } from './env';
import { Pool } from 'pg';

/**
 * Prisma singleton for PostgreSQL database access
 * All BMS data stored here - never write to MongoDB isa_db
 */

// Create a pool with timeout settings
const pool = new Pool({
  connectionString: env.DATABASE_URL,
  connectionTimeoutMillis: 30000,
  idleTimeoutMillis: 0,           
  keepAlive: true,                
  keepAliveInitialDelayMillis: 10000, 
  max: 10,                        
  min: 2,                         
  allowExitOnIdle: false,         
});

const adapter = new PrismaPg(pool);

const prisma = new PrismaClient({
  adapter,
});

// Handle connection events (don't exit on failure, just log and continue)
prisma.$connect()
  .then(() => logger.info('✅ PostgreSQL connected successfully'))
  .catch((err: unknown) => {
    logger.error('❌ PostgreSQL connection failed:', err);
    // Don't exit - let the app continue and retry connections
    logger.warn('⚠️ Continuing without database - retrying connections automatically');
  });

// Graceful disconnect on app termination
process.on('beforeExit', async () => {
  await pool.end();
  await prisma.$disconnect();
});

export async function disconnectPostgres(): Promise<void> {
  await prisma.$disconnect();
  await pool.end().catch(() => {});
}

export { prisma };
