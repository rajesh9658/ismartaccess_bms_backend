import type { Channel, Message } from 'amqplib';
import { setTimeout as delay } from 'node:timers/promises';
import { openRabbitMQChannel } from '../config/rabbitmq';
import { env } from '../config/env';
import { processDeviceEvent } from './event.processor';
import logger from '../common/utils/logger';

const prefetch = 20;

async function handleDelivery(channel: Channel, message: Message, retryDelayMs: number) {
  let payload: unknown;
  try {
    payload = JSON.parse(message.content.toString());
  } catch {
    logger.warn('Discarded malformed RabbitMQ event');
    channel.ack(message);
    return;
  }

  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    logger.warn('Discarded RabbitMQ event with an invalid payload');
    channel.ack(message);
    return;
  }

  try {
    await processDeviceEvent(payload as Record<string, unknown>);
  } catch (error) {
    logger.warn('RabbitMQ event processing failed; requeueing delivery', { error });
    await delay(retryDelayMs);
    channel.nack(message, false, true);
    return;
  }

  channel.ack(message);
}

async function consumeChannel(channel: Channel, signal: AbortSignal, retryDelayMs: number) {
  const inFlight = new Set<Promise<void>>();
  let accepting = true;
  let finish!: () => void;
  const finished = new Promise<void>(resolve => {
    finish = () => { accepting = false; resolve(); };
  });
  let channelClosed = false;
  let consumerTag: string | undefined;
  const onClose = () => {
    channelClosed = true;
    finish();
  };

  channel.once('close', onClose);
  signal.addEventListener('abort', finish, { once: true });
  try {
    await channel.prefetch(prefetch);
    await channel.assertQueue(env.RABBITMQ_DEVICE_QUEUE, { durable: true, autoDelete: false });
    await channel.bindQueue(env.RABBITMQ_DEVICE_QUEUE, 'amq.topic', 'event.logging');
    if (signal.aborted) return;

    ({ consumerTag } = await channel.consume(env.RABBITMQ_DEVICE_QUEUE, message => {
      if (!message) {
        finish();
        return;
      }
      if (!accepting || signal.aborted) return;

      const delivery = handleDelivery(channel, message, retryDelayMs);
      inFlight.add(delivery);
      void delivery.then(
        () => { inFlight.delete(delivery); },
        error => {
          inFlight.delete(delivery);
          logger.warn('RabbitMQ delivery could not be settled; reopening the consumer channel', { error });
          finish();
        },
      );
    }, { noAck: false }));

    logger.info('RabbitMQ consumer subscribed', { queue: env.RABBITMQ_DEVICE_QUEUE });
    consumerState = 'subscribed';
    lastConsumerError = undefined;
    lastConsumerConnectedAt = new Date().toISOString();
    await finished;
  } finally {
    accepting = false;
    try {
      if (consumerTag && !channelClosed) await channel.cancel(consumerTag).catch(() => {});
      await Promise.allSettled(inFlight);
    } finally {
      signal.removeEventListener('abort', finish);
      channel.off('close', onClose);
    }
  }
}

async function supervise(signal: AbortSignal, reconnectDelayMs: number, retryDelayMs: number) {
  while (!signal.aborted) {
    try {
      const { channel, connection } = await openRabbitMQChannel();
      try {
        if (!signal.aborted) await consumeChannel(channel, signal, retryDelayMs);
      } finally {
        await connection.close().catch(() => {});
      }
    } catch (error) {
      consumerState = signal.aborted ? 'stopped' : 'reconnecting';
      lastConsumerError = error instanceof Error ? error.message : String(error);
      logger.warn('RabbitMQ consumer connection or subscription failed', { error });
    }
    if (!signal.aborted) {
      consumerState = 'reconnecting';
      await delay(reconnectDelayMs, undefined, { signal }).catch(() => {});
    }
  }
}

let runtime: { controller: AbortController; finished: Promise<void> } | undefined;
let consumerState: 'stopped' | 'connecting' | 'subscribed' | 'reconnecting' = 'stopped';
let lastConsumerError: string | undefined;
let lastConsumerConnectedAt: string | undefined;

export function startConsumer({ reconnectDelayMs = 5000, retryDelayMs = 1000 } = {}): void {
  if (runtime) return;
  consumerState = 'connecting';
  lastConsumerError = undefined;
  const controller = new AbortController();
  runtime = { controller, finished: supervise(controller.signal, reconnectDelayMs, retryDelayMs) };
}

export async function stopConsumer(): Promise<void> {
  const current = runtime;
  if (!current) {
    consumerState = 'stopped';
    return;
  }
  current.controller.abort();
  await current.finished;
  if (runtime === current) runtime = undefined;
  consumerState = 'stopped';
}

export function getConsumerHealth() {
  return {
    active: Boolean(runtime),
    state: consumerState,
    lastConnectedAt: lastConsumerConnectedAt ?? null,
    lastError: lastConsumerError ?? null,
  };
}
