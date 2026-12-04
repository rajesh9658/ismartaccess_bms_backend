import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import amqp, { type Message } from 'amqplib';
import type Redis from 'ioredis';
import type { Server } from 'socket.io';
import { env } from '../config/env';
import { redis } from '../config/redis';
import { subscribeToLiveDeviceEvents } from '../gateway/live-device-events';
import { deviceRepository } from '../modules/device/device.repository';
import { startConsumer, stopConsumer } from '../consumer/rabbitmq.consumer';

class TestChannel extends EventEmitter {
  deliveries?: (message: Message | null) => void;
  readonly acks: Message[] = [];
  readonly nacks: Message[] = [];
  canceled = false;

  async prefetch(count: number) { assert.equal(count, 20); }
  async assertQueue(queue: string, options: unknown) {
    assert.equal(queue, env.RABBITMQ_DEVICE_QUEUE);
    assert.deepEqual(options, { durable: true, autoDelete: false });
  }
  async bindQueue(queue: string, exchange: string, key: string) {
    assert.deepEqual([queue, exchange, key], [env.RABBITMQ_DEVICE_QUEUE, 'amq.topic', 'event.logging']);
  }
  async consume(queue: string, handler: (message: Message | null) => void, options: unknown) {
    assert.equal(queue, env.RABBITMQ_DEVICE_QUEUE);
    assert.deepEqual(options, { noAck: false });
    this.deliveries = handler;
    return { consumerTag: 'test-consumer' };
  }
  async cancel(tag: string) { assert.equal(tag, 'test-consumer'); this.canceled = true; }
  ack(message: Message) { this.acks.push(message); }
  nack(message: Message, all: boolean, requeue: boolean) {
    assert.equal(all, false);
    assert.equal(requeue, true);
    this.nacks.push(message);
  }
}

function delivery(content: string): Message {
  return { content: Buffer.from(content) } as Message;
}

async function until(predicate: () => boolean, label: string) {
  const expires = Date.now() + 2000;
  while (!predicate() && Date.now() < expires) await delay(5);
  assert(predicate(), label);
}

async function test() {
  const received: string[][] = [[], []];
  let topic: string;
  const subscribers = received.map(events => {
    const subscriber = new EventEmitter();
    Object.assign(subscriber, { subscribe: async (channel: string) => { topic = channel; } });
    const io = { local: { to: (room: string) => ({ emit: (name: string) => events.push(`${room}:${name}`) }) } };
    return subscribeToLiveDeviceEvents(subscriber as Redis, io as unknown as Server).then(() => subscriber);
  });
  const relays = await Promise.all(subscribers);

  let simulateFailure = true;
  let noGateways = false;
  let pausePublish: Promise<void> | undefined;
  let resumePublish: (() => void) | undefined;
  let publishAttempts = 0;
  Object.assign(redis, {
    publish: async (channel: string, json: string) => {
      publishAttempts++;
      assert.equal(channel, topic);
      if (simulateFailure) throw new Error('Synthetic Redis failure');
      if (noGateways) return 0;
      if (pausePublish) await pausePublish;
      for (const subscriber of relays) subscriber.emit('message', channel, json);
      return relays.length;
    },
  });
  Object.assign(deviceRepository, { findActiveSitesForModule: async () => [{ id: 7, name: 'Test site' }] });

  const channels: TestChannel[] = [];
  const closed = new Set<TestChannel>();
  let connectionAttempts = 0;
  Object.assign(amqp, {
    connect: async () => {
      if (++connectionAttempts === 1) throw new Error('Synthetic connection failure');
      const channel = new TestChannel();
      channels.push(channel);
      const connection = new EventEmitter();
      return Object.assign(connection, {
        createChannel: async () => channel,
        close: async () => { closed.add(channel); channel.emit('close'); },
      });
    },
  });

  startConsumer({ reconnectDelayMs: 5, retryDelayMs: 5 });
  startConsumer();
  try {
    await until(() => !!channels[0]?.deliveries, 'consumer recovered from connection failure');
    const first = channels[0];
    const invalid = delivery('{invalid');
    const event = delivery('{"moduleId":42}');
    first.deliveries!(invalid);
    first.deliveries!(event);
    await until(() => first.nacks.length === 1, 'Redis failure requeues the message');
    assert.deepEqual(first.acks, [invalid]);
    assert.deepEqual(first.nacks, [event]);

    simulateFailure = false;
    noGateways = true;
    first.deliveries!(event);
    await until(() => first.nacks.length === 2, 'no gateway subscriber requeues the message');
    noGateways = false;
    first.emit('close');
    await until(() => !!channels[1]?.deliveries, 'closed channel resubscribed to the durable queue');
    assert.equal(connectionAttempts, 3);

    const second = channels[1];
    second.deliveries!(event);
    await until(() => second.acks.length === 1, 'redelivery acknowledged after Redis publish');
    assert.deepEqual(received, [['site:7:device:event'], ['site:7:device:event']]);
    second.deliveries!(null);
    await until(() => !!channels[2]?.deliveries, 'broker cancellation resubscribed');

    pausePublish = new Promise<void>(resolve => { resumePublish = resolve; });
    const last = channels[2];
    last.deliveries!(event);
    await until(() => publishAttempts === 4, 'pending event reached the publisher');
    assert.deepEqual(last.acks, []);
    const stopping = stopConsumer();
    await until(() => last.canceled, 'shutdown cancels new deliveries');
    assert(!closed.has(last), 'connection stays open while processing drains');
    resumePublish?.();
    await stopping;
    assert.deepEqual(last.acks, [event]);
    assert(closed.has(last));
    assert.deepEqual(received, [
      ['site:7:device:event', 'site:7:device:event'],
      ['site:7:device:event', 'site:7:device:event'],
    ]);
    assert.equal(connectionAttempts, 4);
    console.log('RabbitMQ recovery, deferred acknowledgements, worker-to-web delivery and shutdown passed');
  } finally {
    resumePublish?.();
    await stopConsumer();
  }
}

test().then(() => process.exit(0), error => {
  console.error(error);
  process.exit(1);
});
