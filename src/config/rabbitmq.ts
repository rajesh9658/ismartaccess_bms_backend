import amqp, { Channel, ChannelModel } from 'amqplib';
import logger from '../common/utils/logger';
import { env } from './env';

/**
 * RabbitMQ connection manager for consuming device events
 * Subscribes to rule-engine.events.bms queue
 * Always acks messages - never leave unacked messages
 */

let connection: ChannelModel | null = null;
let channel: Channel | null = null;
const MAX_RECONNECT_ATTEMPTS = 10;
const RECONNECT_DELAY_MS = 5000;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Connect to RabbitMQ with retry logic.
 * This function will keep retrying until connected or max attempts are exhausted.
 * It properly awaits each retry so callers can trust the connection is ready on resolve.
 */
export async function connectRabbitMQ(): Promise<void> {
  if (channel && connection) {
    logger.debug('RabbitMQ already connected');
    return;
  }

  for (let attempt = 1; attempt <= MAX_RECONNECT_ATTEMPTS; attempt++) {
    try {
      logger.info(`Connecting to RabbitMQ (attempt ${attempt}/${MAX_RECONNECT_ATTEMPTS})...`);
      
      connection = await amqp.connect(env.RABBITMQ_URL);
      channel = await connection.createChannel();

      // Prefetch 1 message at a time for fair distribution
      await channel.prefetch(1);

      // Assert queue exists (created by event engine, but ensure it's there)
      await channel.assertQueue(env.RABBITMQ_DEVICE_QUEUE, {
        durable: true,
        autoDelete: false,
      });

      logger.info('✅ RabbitMQ connected successfully');

      // Handle connection close — schedule background reconnect
      connection.on('close', () => {
        logger.warn('RabbitMQ connection closed unexpectedly');
        channel = null;
        connection = null;
        // Background reconnect for runtime disconnections (not awaited)
        connectRabbitMQ().catch((err) => {
          logger.error('Background RabbitMQ reconnect failed:', err);
        });
      });

      connection.on('error', (err: Error) => {
        logger.error('RabbitMQ connection error:', err);
      });

      // Successfully connected — exit the retry loop
      return;

    } catch (error) {
      logger.error(`Failed to connect to RabbitMQ (attempt ${attempt}/${MAX_RECONNECT_ATTEMPTS}):`, error);
      
      // Clean up any partial connection state
      channel = null;
      connection = null;

      if (attempt < MAX_RECONNECT_ATTEMPTS) {
        logger.info(`Retrying RabbitMQ connection in ${RECONNECT_DELAY_MS}ms...`);
        await delay(RECONNECT_DELAY_MS);
      }
    }
  }

  // All attempts exhausted
  throw new Error(`Failed to connect to RabbitMQ after ${MAX_RECONNECT_ATTEMPTS} attempts`);
}

export function getChannel(): Channel {
  if (!channel) {
    throw new Error('RabbitMQ channel not available. Call connectRabbitMQ() first.');
  }
  return channel;
}

export async function closeRabbitMQ(): Promise<void> {
  try {
    if (channel) {
      await channel.close();
      channel = null;
    }
    if (connection) {
      await connection.close();
      connection = null;
    }
    logger.info('RabbitMQ connection closed');
  } catch (error) {
    logger.error('Error closing RabbitMQ connection:', error);
  }
}

export function isConnected(): boolean {
  return channel !== null && connection !== null;
}


