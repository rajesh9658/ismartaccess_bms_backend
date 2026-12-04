import { env } from './config/env';
import { disconnectPostgres, prisma } from './config/prisma';
import { connectMongo, disconnectMongo } from './config/mongo';
import { quitRedisSafely, redis } from './config/redis';
import { drainScheduler, startScheduler, stopScheduler } from './scheduler';
import logger from './common/utils/logger';
import { createApp } from './app';
import http from 'http';
import { initSocketGateway, type SocketGateway } from './gateway/socket.gateway';
import { subscribeToLiveDeviceEvents } from './gateway/live-device-events';
import { startConsumer, stopConsumer } from './consumer/rabbitmq.consumer';
import { ReportService } from './modules/report/report.service';
import { executeGracefulShutdown } from './common/utils/shutdown';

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
    let gateway: SocketGateway | null = null;
    let socketSubscriber: ReturnType<typeof redis.duplicate> | null = null;

    // 3. Web workload: HTTP server + Socket.IO
    if (isWeb) {
      const app = createApp();
      server = http.createServer(app);

      // Initialize Socket.IO gateway
      gateway = initSocketGateway(server);
      
      // Set up Redis adapter for Socket.IO multi-instance pub/sub
      socketSubscriber = redis.duplicate();
      const { createAdapter } = require('@socket.io/redis-adapter');
      gateway.setRedisAdapter(createAdapter(redis, socketSubscriber));
      await subscribeToLiveDeviceEvents(socketSubscriber, gateway.getIO());
      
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
      const consumerEnabled = env.RABBITMQ_CONSUMER_ENABLED ?? (env.NODE_ENV !== 'production');
      if (consumerEnabled) {
        startConsumer();
      } else {
        logger.info('RabbitMQ live event consumer disabled');
      }

      // Start cron scheduler (telemetry rollups, raw telemetry sync)
      startScheduler();
      logger.info('✅ Scheduler started');
    }

    // 5. Graceful shutdown
    let shutdownPromise: Promise<void> | null = null;
    const shutdown = (signal: string) => {
      if (shutdownPromise) return shutdownPromise;
      logger.info(`Received ${signal}. Starting graceful shutdown...`);

      shutdownPromise = (async () => {
        const result = await executeGracefulShutdown({
          closeGateway: gateway ? () => gateway!.close(5000) : undefined,
          server,
          stopScheduler: isWorker ? stopScheduler : undefined,
          drainWorker: isWorker
            ? () => Promise.allSettled([stopConsumer(), ReportService.waitForActiveDrain(), drainScheduler(15_000)])
            : undefined,
          disconnectPostgres,
          disconnectMongo,
          quitRedis: () => Promise.allSettled([quitRedisSafely(socketSubscriber), quitRedisSafely(redis)]),
        });

        if (result.timedOut) {
          process.exit(1);
        }
        logger.info('✅ Graceful shutdown completed');
        process.exit(0);
      })();

      return shutdownPromise;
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
