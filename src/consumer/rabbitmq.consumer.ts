import { Message } from 'amqplib';
import { getChannel, isConnected, connectRabbitMQ } from '../config/rabbitmq';
import { processDeviceEvent } from './event.processor';
import logger from '../common/utils/logger';

let isConsuming = false;
let activeConsumerTag: string | null = null;

/**
 * Safely ack a message — never let ack throw uncaught
 */
function safeAck(channel: ReturnType<typeof getChannel>, msg: Message): void {
  try {
    channel.ack(msg);
  } catch (ackErr) {
    logger.error('Failed to ack message (channel likely closed)', {
      error: ackErr instanceof Error ? ackErr.message : String(ackErr),
    });
  }
}

/**
 * Start consuming messages from RabbitMQ
 */
export async function startConsumer(): Promise<void> {
  try {
    // Ensure connection is established
    if (!isConnected()) {
      await connectRabbitMQ();
    }

    const channel = getChannel();
    const exchange = 'amq.topic';
    const routingKey = 'event.logging';

    // --- Channel health listeners ---
    channel.on('error', (err) => {
      logger.error('RabbitMQ channel error', {
        error: err instanceof Error ? err.message : String(err),
      });
      isConsuming = false;
      activeConsumerTag = null;
    });

    channel.on('close', () => {
      logger.warn('RabbitMQ channel closed');
      isConsuming = false;
      activeConsumerTag = null;
    });

    // --- Prefetch ---
    await channel.prefetch(20);

    // Assert an exclusive temporary queue
    const q = await channel.assertQueue('', {
      exclusive: true,
      autoDelete: true,
    });

    // Bind queue to the topic exchange
    await channel.bindQueue(q.queue, exchange, routingKey);

    // Start consuming
    const { consumerTag } = await channel.consume(
      q.queue,
      (msg: Message | null) => {
        if (!msg) return;

        try {
          const content = JSON.parse(msg.content.toString());
          processDeviceEvent(content);
          console.log('📩 MSG:', JSON.stringify(content, null, 2));
        } catch {
          console.log('📩 RAW:', msg.content.toString().substring(0, 500));
        }

        safeAck(channel, msg);
      },
    );

    // Capture real consumer tag for clean shutdown
    activeConsumerTag = consumerTag;
    isConsuming = true;
    logger.info(
      `RabbitMQ consumer started on exchange: ${exchange}, routingKey: ${routingKey}, tag: ${consumerTag}`,
    );
  } catch (error) {
    logger.error('Failed to start RabbitMQ consumer', { error });
    throw error;
  }
}

/**
 * Stop consuming messages
 */
export async function stopConsumer(): Promise<void> {
  if (!isConsuming || !activeConsumerTag) return;

  try {
    const channel = getChannel();
    await channel.cancel(activeConsumerTag);
    isConsuming = false;
    activeConsumerTag = null;
    logger.info('RabbitMQ consumer stopped');
  } catch (error) {
    logger.error('Error stopping consumer', { error });
  }
}

/**
 * Check if consumer is active
 */
export function isConsumerActive(): boolean {
  return isConsuming;
}
