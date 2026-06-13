import { PrismaClient } from '../generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import logger from '../common/utils/logger';
import { env } from './env';

/**
 * Prisma singleton for PostgreSQL database access
 * All BMS data stored here - never write to MongoDB isa_db
 */
const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });

const prisma = new PrismaClient({
  adapter,
  log: env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
});

// Handle connection events
prisma.$connect()
  .then(() => logger.info('✅ PostgreSQL connected successfully'))
  .catch((err: unknown) => {
    logger.error('❌ PostgreSQL connection failed:', err);
    process.exit(1);
  });

// Graceful disconnect on app termination
process.on('beforeExit', async () => {
  await prisma.$disconnect();
});

export { prisma };


