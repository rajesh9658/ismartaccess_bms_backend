import http from 'http';
import { createApp, createSocketIO } from './app';
import { env } from './config/env';
import { prisma } from './config/prisma';
import { connectMongo } from './config/mongo';
import { redis } from './config/redis';
import { connectRabbitMQ, closeRabbitMQ } from './config/rabbitmq';
import logger from './common/utils/logger';
import { startConsumer } from './consumer/rabbitmq.consumer';
import { initSocketGateway } from './gateway/socket.gateway';
import { startScheduler } from './scheduler';


const app = createApp();
const server = http.createServer(app);
const io = createSocketIO(server);

// Store io instance for use in other modules
export { io };

async function bootstrap(): Promise<void> {
  try {
    logger.info('🚀 Starting BMS Backend Service...');
    logger.info(`Environment: ${env.NODE_ENV}`);

    // 1. Connect to MongoDB (READ ONLY)
    await connectMongo();

    // 2. Connect to PostgreSQL
    await prisma.$connect();
    logger.info('✅ PostgreSQL connected');

    // 3. Redis connection is handled by the redis module
    // Check Redis connection
    await redis.ping();
    logger.info('✅ Redis connected');

    // 4. Start HTTP server
    const port = parseInt(env.PORT, 10);
    server.listen(port, () => {
      logger.info(`✅ HTTP server listening on port ${port}`);
      logger.info(`✅ Socket.IO available at /socket.io`);
      logger.info(`✅ API available at http://localhost:${port}/api/v1`);
    });

    // 5. Initialize Socket.IO gateway
    initSocketGateway(server);

    // 6. Connect to RabbitMQ and start consumer
    await connectRabbitMQ();
    await startConsumer();
    startScheduler();
    // 6. Scheduled jobs will be started here in Sprint 4

    logger.info('✅ BMS Backend Service started successfully');

  } catch (error) {
    logger.error('❌ Failed to start BMS Backend Service:', error);
    process.exit(1);
  }
}

// Graceful shutdown
async function shutdown(signal: string): Promise<void> {
  logger.info(`Received ${signal}. Starting graceful shutdown...`);

  const shutdownTimeout = setTimeout(() => {
    logger.error('Graceful shutdown timeout. Forcing exit...');
    process.exit(1);
  }, 30000);

  try {
    // Stop accepting new requests
    server.close(() => {
      logger.info('HTTP server closed');
    });

    // Close RabbitMQ connection
    await closeRabbitMQ();

    // Disconnect from PostgreSQL
    await prisma.$disconnect();
    logger.info('PostgreSQL disconnected');

    // Disconnect from MongoDB
    // disconnectMongo will be imported and called here
    // await disconnectMongo();

    // Quit Redis
    await redis.quit();
    logger.info('Redis disconnected');

    clearTimeout(shutdownTimeout);
    logger.info('✅ Graceful shutdown completed');
    process.exit(0);

  } catch (error) {
    logger.error('Error during graceful shutdown:', error);
    process.exit(1);
  }
}

// Register shutdown handlers
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// Start the application
bootstrap();

