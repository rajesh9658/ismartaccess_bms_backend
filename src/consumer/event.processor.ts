import { prisma } from '../config/prisma';
import { redis, redisKey } from '../config/redis';
import { getSocketGateway } from '../gateway/socket.gateway';
import logger from '../common/utils/logger';

/**
 * Look up a site name by sochiotLocationId, with Redis cache.
 */
async function getSiteNameByLocationId(locationId: number): Promise<string | null> {
  const cacheKey = redisKey('site_loc', String(locationId));

  const cached = await redis.get(cacheKey);
  if (cached) return cached;

  const site = await prisma.site.findUnique({
    where: { sochiotLocationId: locationId },
    select: { name: true },
  });

  if (site) {
    await redis.set(cacheKey, site.name, 'EX', 300); // cache 5 min
    return site.name;
  }

  return null;
}

/**
 * Process a raw MQTT event: resolve the site from locationId
 * and publish the entire payload to the matching site room.
 */
export async function processDeviceEvent(payload: Record<string, any>): Promise<void> {
  try {
    const locationId = payload.locationId as number | undefined;

    if (!locationId) {
      logger.debug('No locationId in payload, skipping', { moduleId: payload.moduleId });
      return;
    }

    const siteName = await getSiteNameByLocationId(locationId);

    if (!siteName) {
      logger.debug(`No site found for locationId ${locationId}`);
      return;
    }

    // Publish the raw payload to the site room
    const gateway = getSocketGateway();
    const io = gateway.getIO();
    const room = `site:${siteName}`;
    const socketsInRoom = await io.in(room).fetchSockets();
    
    console.log(`🔍 locationId=${locationId} → site="${siteName}" → room="${room}" → ${socketsInRoom.length} clients`);

    if (socketsInRoom.length > 0) {
      io.to(room).emit('device:event', {
        ...payload,
        _site: siteName,
        _receivedAt: new Date().toISOString(),
      });
      console.log(`✅ Emitted device:event to ${room}`);
    }

  } catch (error) {
    logger.error('processDeviceEvent failed', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
