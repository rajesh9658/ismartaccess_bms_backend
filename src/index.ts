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
 * Supports workload isolation via PROCESS_ROLE env var:
 *  - 'all' (default): Runs HTTP API, Socket.IO, RabbitMQ consumer, and cron scheduler in a single process.
 *  - 'web': Runs HTTP API and Socket.IO server only (horizontally scalable behind load balancers).
 *  - 'worker': Runs RabbitMQ consumer and cron scheduler only (background processing).
 */
async function bootstrap() {
  try {
    const processRole = (process.env.PROCESS_ROLE || 'all').toLowerCase();
    const isWeb = processRole === 'all' || processRole === 'web';
    const isWorker = processRole === 'all' || processRole === 'worker';

    logger.info(`🚀 Starting BMS Backend Service [Role: ${processRole}]...`);
    logger.info(`Environment: ${env.NODE_ENV}`);

    // 1. Connect to databases
    await connectMongo();
    await prisma.$connect();
    logger.info('✅ Databases connected');

    // 2. Redis connection
    await redis.ping();
    logger.info('✅ Redis connected');

    let server: http.Server | null = null;

    // 3. Web workload: HTTP server + Socket.IO
    if (isWeb) {
      const app = createApp();
      server = http.createServer(app);

      // Initialize Socket.IO gateway
      const gateway = initSocketGateway(server);
      
      // Set up Redis adapter for Socket.IO multi-instance pub/sub
      const pubClient = redis;
      const subClient = redis.duplicate();
      const { createAdapter } = require('@socket.io/redis-adapter');
      gateway.setRedisAdapter(createAdapter(pubClient, subClient));
      
      logger.info('✅ Socket.IO gateway initialized with Redis adapter');

      const port = parseInt(env.PORT, 10);
      server.listen(port, () => {
        logger.info(`✅ HTTP server listening on port ${port}`);
        logger.info(`✅ Socket.IO available at /socket.io`);
        logger.info(`✅ API available at http://localhost:${port}/api/v1`);
      });
    }

    // 4. Worker workload: RabbitMQ consumer + Cron scheduler
    if (isWorker) {
      // Connect to RabbitMQ (event consumer) — temporarily disabled in production
      if (env.NODE_ENV !== 'production') {
        await connectRabbitMQ();
        await startConsumer();
        logger.info('✅ RabbitMQ consumers and workers started');
      } else {
        logger.info('⚠️ RabbitMQ consumers and workers are temporarily disabled in production');
      }

      // Start cron scheduler (telemetry rollups, raw telemetry sync)
      startScheduler();
      logger.info('✅ Scheduler started');
    }

    // 5. Graceful shutdown
    const shutdown = async (signal: string) => {
      logger.info(`Received ${signal}. Starting graceful shutdown...`);

      const timeout = setTimeout(() => {
        logger.error('Graceful shutdown timeout. Forcing exit...');
        process.exit(1);
      }, 30000);

      try {
        if (isWorker) {
          stopScheduler();
          await closeRabbitMQ();
        }

        if (server) {
          await new Promise<void>((resolve, reject) => {
            server!.close((err) => {
              if (err) return reject(err);
              logger.info('HTTP server closed');
              resolve();
            });
          });
        }

        // Close downstream connections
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

    logger.info(`✅ BMS Backend Service [${processRole}] started successfully`);

  } catch (error) {
    logger.error('❌ Failed to start BMS Backend Service:', error);
    process.exit(1);
  }
}

// Start the application
bootstrap();