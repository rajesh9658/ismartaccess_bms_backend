import { Message } from 'amqplib';
import { getChannel, isConnected, connectRabbitMQ } from '../config/rabbitmq';
import { AggregationService } from '../services/aggregation.service';
import logger from '../common/utils/logger';

const QUEUE_NAME = 'telemetry.aggregate.15min';
const aggregationService = new AggregationService();

/**
 * Helper to determine the previous completed 15-minute window.
 * e.g., if now is 10:23, the previous window is 10:00 - 10:15.
 * if now is 10:34, the previous window is 10:15 - 10:30.
 */
export function getPrevious15MinWindow(): { windowStart: Date; windowEnd: Date } {
  const now = new Date();
  const minutes = now.getMinutes();
  const roundedMinutes = Math.floor(minutes / 15) * 15;
  
  const windowEnd = new Date(now);
  windowEnd.setMinutes(roundedMinutes, 0, 0);
  
  const windowStart = new Date(windowEnd.getTime() - 15 * 60 * 1000);
  return { windowStart, windowEnd };
}

/**
 * Start the RabbitMQ worker for telemetry aggregation
 */
export async function startTelemetryAggregateWorker(): Promise<void> {
  try {
    if (!isConnected()) {
      await connectRabbitMQ();
    }

    const channel = getChannel();

    // Assert queue is durable and matching constraints
    await channel.assertQueue(QUEUE_NAME, {
      durable: true,
      autoDelete: false,
    });

    logger.info(`RabbitMQ aggregation worker listening on queue: ${QUEUE_NAME}`);

    await channel.consume(QUEUE_NAME, async (msg: Message | null) => {
      if (!msg) {
        logger.warn('Aggregation worker received null message');
        return;
      }

      try {
        const content = msg.content.toString();
        logger.info(`Received aggregation job message: ${content}`);
        
        let payload: { windowStart?: string; windowEnd?: string } = {};
        
        if (content && content.trim() !== '') {
          try {
            payload = JSON.parse(content);
          } catch (parseError) {
            logger.warn('Failed to parse aggregation message content, defaulting to previous window', { error: parseError });
          }
        }

        let windowStart: Date;
        let windowEnd: Date;

        if (payload.windowStart && payload.windowEnd) {
          windowStart = new Date(payload.windowStart);
          windowEnd = new Date(payload.windowEnd);
        } else {
          const window = getPrevious15MinWindow();
          windowStart = window.windowStart;
          windowEnd = window.windowEnd;
        }

        // Run aggregation
        const result = await aggregationService.aggregate15MinWindow(windowStart, windowEnd);
        logger.info(`Aggregation job completed. Succeeded: ${result.succeeded}, Failed: ${result.failed}`);

        // Acknowledge the message to complete the task
        channel.ack(msg);
      } catch (error) {
        logger.error('Error processing aggregation queue message:', error);
        // Still acknowledge to prevent queue blocking/poison messages
        channel.ack(msg);
      }
    });

  } catch (error) {
    logger.error('Failed to start RabbitMQ telemetry aggregation worker:', error);
    throw error;
  }
}
