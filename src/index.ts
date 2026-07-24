import { env } from './config/env';
import { prisma } from './config/prisma';
import { connectMongo, disconnectMongo } from './config/mongo';
import { redis } from './config/redis';
import { connectRabbitMQ, closeRabbitMQ } from './config/rabbitmq';
import { startScheduler, stopScheduler } from './scheduler';
import logger from './common/utils/logger';
import { createApp } from './app';
import http from 'http';
import { initSocketGateway } from './gateway/socket.gateway';
import { startConsumer } from './consumer/rabbitmq.consumer';
// import { startTelemetryAggregateWorker } from './workers/telemetry-aggregate.worker';

/**
 * Bootstraps the BMS application
 *
 * Single-process architecture:
 *  - Express HTTP server + Socket.IO (via SocketGateway)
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

    // 4. Initialize Socket.IO gateway — MUST happen before startConsumer()
    //    so getSocketGateway() is ready when the first MQTT messages arrive
    const gateway = initSocketGateway(server);
    
    // Set up Redis adapter for Socket.IO
    const pubClient = redis;
    const subClient = redis.duplicate();
    const { createAdapter } = require('@socket.io/redis-adapter');
    gateway.setRedisAdapter(createAdapter(pubClient, subClient));
    
    logger.info('✅ Socket.IO gateway initialized with Redis adapter');

    // 5. Start HTTP server
    const port = parseInt(env.PORT, 10);
    server.listen(port, () => {
      logger.info(`✅ HTTP server listening on port ${port}`);
      logger.info(`✅ Socket.IO available at /socket.io`);
      logger.info(`✅ API available at http://localhost:${port}/api/v1`);
    });

    // 6. Connect to RabbitMQ (event consumer) — temporarily disabled in production
    if (env.NODE_ENV !== 'production') {
      await connectRabbitMQ();

      // Start RabbitMQ consumers and aggregation workers
      await startConsumer();
      // await startTelemetryAggregateWorker(); // Paused for now
      logger.info('✅ RabbitMQ consumers and workers started');
    } else {
      logger.info('⚠️ RabbitMQ consumers and workers are temporarily disabled in production');
    }

    // 7. Start cron scheduler (telemetry rollups, raw telemetry sync)
    startScheduler();
    logger.info('✅ Scheduler started');

    // 8. Graceful shutdown
    const shutdown = async (signal: string) => {
      logger.info(`Received ${signal}. Starting graceful shutdown...`);

      const timeout = setTimeout(() => {
        logger.error('Graceful shutdown timeout. Forcing exit...');
        process.exit(1);
      }, 30000);

      try {
        // Stop background cron jobs
        stopScheduler();

        // Wait for existing HTTP requests to finish
        await new Promise<void>((resolve, reject) => {
          server.close((err) => {
            if (err) return reject(err);
            logger.info('HTTP server closed');
            resolve();
          });
        });

        // Close downstream connections
        await closeRabbitMQ();
        await prisma.$disconnect();
        await disconnectMongo();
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