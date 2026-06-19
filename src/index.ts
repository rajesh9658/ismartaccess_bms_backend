import { env } from './config/env';
import { prisma } from './config/prisma';
import { connectMongo } from './config/mongo';
import { redis } from './config/redis';
import { connectRabbitMQ, closeRabbitMQ } from './config/rabbitmq';
import { startScheduler } from './scheduler';
import logger from './common/utils/logger';
import { createApp, createSocketIO } from './app';
import http from 'http';
import { startConsumer } from './consumer/rabbitmq.consumer';
import { startTelemetryAggregateWorker } from './workers/telemetry-aggregate.worker';

/**
 * Bootstraps the BMS application
 *
 * Single-process architecture:
 *  - Express HTTP server + Socket.IO
 *  - RabbitMQ consumer (event processing)
 *  - node-cron scheduler (telemetry rollups)
 *
 * All run in one process. No cluster/worker overhead needed
 * since the real heavy lifting (Postgres, Redis, Mongo, RabbitMQ)
 * is already offloaded to external services.
 */
async function bootstrap() {
  try {
    logger.info('🚀 Starting BMS Backend Service...');
    logger.info(`Environment: ${env.NODE_ENV}`);

    // 1. Connect to databases
    await connectMongo();
    await prisma.$connect();
    logger.info('✅ Databases connected');

    // 2. Redis connection
    await redis.ping();
    logger.info('✅ Redis connected');

    // 3. Create Express app and HTTP server
    const app = createApp();
    const server = http.createServer(app);
    createSocketIO(server);

    // 4. Start HTTP server
    const port = parseInt(env.PORT, 10);
    server.listen(port, () => {
      logger.info(`✅ HTTP server listening on port ${port}`);
      logger.info(`✅ Socket.IO available at /socket.io`);
      logger.info(`✅ API available at http://localhost:${port}/api/v1`);
    });

    // 5. Connect to RabbitMQ (event consumer)
    await connectRabbitMQ();
    logger.info('✅ RabbitMQ connected');

    // Start RabbitMQ consumers and aggregation workers
    await startConsumer();
    await startTelemetryAggregateWorker();
    logger.info('✅ RabbitMQ consumers and workers started');

    // 6. Start cron scheduler (telemetry rollups, raw telemetry sync)
    startScheduler();
    logger.info('✅ Scheduler started');

    // 7. Graceful shutdown
    const shutdown = async (signal: string) => {
      logger.info(`Received ${signal}. Starting graceful shutdown...`);

      const timeout = setTimeout(() => {
        logger.error('Graceful shutdown timeout. Forcing exit...');
        process.exit(1);
      }, 30000);

      try {
        server.close(() => {
          logger.info('HTTP server closed');
        });

        await closeRabbitMQ();
        await prisma.$disconnect();
        await redis.quit();

        clearTimeout(timeout);
        logger.info('✅ Graceful shutdown completed');
        process.exit(0);
      } catch (error) {
        logger.error('Error during graceful shutdown:', error);
        process.exit(1);
      }
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));

    logger.info('✅ BMS Backend Service started successfully');

  } catch (error) {
    logger.error('❌ Failed to start BMS Backend Service:', error);
    process.exit(1);
  }
}

// Start the application
bootstrap();