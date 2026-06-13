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
let reconnectAttempts = 0;
const MAX_RECONNECT_ATTEMPTS = 10;
const RECONNECT_DELAY_MS = 5000;

export async function connectRabbitMQ(): Promise<void> {
  if (channel && connection) {
    logger.debug('RabbitMQ already connected');
    return;
  }

  try {
    connection = await amqp.connect(env.RABBITMQ_URL);
    channel = await connection.createChannel();
    
    // Prefetch 1 message at a time for fair distribution
    await channel.prefetch(1);
    
    // Assert queue exists (created by event engine, but ensure it's there)
    await channel.assertQueue(env.RABBITMQ_DEVICE_QUEUE, {
      durable: true,
      autoDelete: false,
    });

    reconnectAttempts = 0;
    logger.info('✅ RabbitMQ connected successfully');

    // Handle connection close
    connection.on('close', () => {
      logger.warn('RabbitMQ connection closed');
      channel = null;
      connection = null;
      attemptReconnect();
    });

    connection.on('error', (err: Error) => {
      logger.error('RabbitMQ connection error:', err);
    });

  } catch (error) {
    logger.error('Failed to connect to RabbitMQ:', error);
    attemptReconnect();
  }
}

function attemptReconnect(): void {
  if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
    logger.error(`Max reconnect attempts (${MAX_RECONNECT_ATTEMPTS}) reached. Giving up.`);
    return;
  }

  reconnectAttempts++;
  logger.info(`Attempting to reconnect to RabbitMQ in ${RECONNECT_DELAY_MS}ms (attempt ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})`);
  
  setTimeout(() => {
    connectRabbitMQ().catch((err) => {
      logger.error('Reconnect attempt failed:', err);
    });
  }, RECONNECT_DELAY_MS);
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


