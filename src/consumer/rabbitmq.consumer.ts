import { Message } from 'amqplib';
import { getChannel, isConnected, connectRabbitMQ } from '../config/rabbitmq';
import { processDeviceEvent } from './event.processor';
import logger from '../common/utils/logger';



let isConsuming = false;

/**
 * Start consuming messages from RabbitMQ queue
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
    
    // Assert an exclusive temporary queue
    const q = await channel.assertQueue('', {
      exclusive: true,
      autoDelete: true,
    });
    
    // Bind queue to the topic exchange
    await channel.bindQueue(q.queue, exchange, routingKey);
    
    // Start consuming
    await channel.consume(q.queue, async (msg: Message | null) => {
      if (!msg) {
        logger.warn('Received null message from queue');
        return;
      }
      
      try {
        // Parse message content
        const content = msg.content.toString();
        let payload: any;
        
        try {
          payload = JSON.parse(content);
        } catch (parseError) {
          logger.error(`Failed to parse message JSON`, { content: content.substring(0, 200), error: parseError });
          // Still ack to avoid poison messages blocking the queue
          channel.ack(msg);
          return;
        }
        
        // Validate required fields
        if (!payload.moduleId) {
          logger.warn(`Invalid message: missing moduleId`, { payload: JSON.stringify(payload).substring(0, 200) });
          channel.ack(msg);
          return;
        }
        
        // Process the event
        await processDeviceEvent(payload);
        
        // Always ack on success
        channel.ack(msg);
        
      } catch (error) {
        // Log error but still ack the message - we never leave messages unacked
        logger.error(`Unhandled error in consumer`, {
          error: error instanceof Error ? error.message : String(error),
          moduleId: (() => {
            try {
              const parsed = JSON.parse(msg.content.toString());
              return parsed.moduleId;
            } catch {
              return 'unknown';
            }
          })(),
        });
        
        // ALWAYS ACK - even on errors
        channel.ack(msg);
      }
    });
    
    isConsuming = true;
    logger.info(`RabbitMQ consumer started on exchange: ${exchange}, routingKey: ${routingKey}`);
    
  } catch (error) {
    logger.error(`Failed to start RabbitMQ consumer`, { error });
    throw error;
  }
}

/**
 * Stop consuming messages
 */
export async function stopConsumer(): Promise<void> {
  if (!isConsuming) return;
  
  try {
    const channel = getChannel();
    await channel.cancel('bms-consumer');
    isConsuming = false;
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

