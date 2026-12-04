import type Redis from 'ioredis';
import type { Server } from 'socket.io';
import { env } from '../config/env';
import { redis, redisKey } from '../config/redis';
import { isTelemetrySourceId } from '../mongo/telemetry-source';
import logger from '../common/utils/logger';

const topic = redisKey('live_device_events', String(env.REDIS_DB));

export async function publishLiveDeviceEvent(siteId: number, event: Record<string, unknown>): Promise<void> {
  const subscribers = await redis.publish(topic, JSON.stringify({ siteId, event }));
  if (subscribers === 0) throw new Error('No web gateway subscribed to live device events');
}

export async function subscribeToLiveDeviceEvents(subscriber: Redis, io: Server): Promise<void> {
  const onMessage = (channel: string, message: string) => {
    if (channel !== topic) return;

    try {
      const { siteId, event } = JSON.parse(message);
      if (!isTelemetrySourceId(siteId) || !event || typeof event !== 'object' || Array.isArray(event)) return;
      io.local.to(`site:${siteId}`).emit('device:event', event);
    } catch {
      logger.warn('Could not relay a live device event from Redis');
    }
  };

  subscriber.on('message', onMessage);
  try {
    await subscriber.subscribe(topic);
  } catch (error) {
    subscriber.off('message', onMessage);
    throw error;
  }
}
