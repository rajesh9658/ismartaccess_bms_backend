import amqp from 'amqplib';
import logger from '../common/utils/logger';
import { env } from './env';

export async function openRabbitMQChannel() {
  const connection = await amqp.connect(env.RABBITMQ_URL, { timeout: 5000 });
  connection.on('error', error => logger.warn('RabbitMQ connection error', { error }));

  try {
    const channel = await connection.createChannel();
    channel.on('error', error => logger.warn('RabbitMQ channel error', { error }));
    return { connection, channel };
  } catch (error) {
    await connection.close().catch(() => {});
    throw error;
  }
}
