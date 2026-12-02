import { prisma } from '../config/prisma';
import { getSocketGateway } from '../gateway/socket.gateway';
import logger from '../common/utils/logger';

/**
 * Resolve the broker's location ID to the active site's internal room ID.
 */
export async function processDeviceEvent(payload: Record<string, any>): Promise<void> {
  try {
    const locationId = payload.locationId;
    if (typeof locationId !== 'number' || !Number.isInteger(locationId) ||
        locationId <= 0 || locationId > 2_147_483_647) {
      return;
    }

    const site = await prisma.site.findUnique({
      where: { sochiotLocationId: locationId, isActive: true },
      select: { id: true, name: true },
    });
    if (!site) return;

    getSocketGateway().getIO().to(`site:${site.id}`).emit('device:event', {
      ...payload,
      _site: site.name,
      _receivedAt: new Date().toISOString(),
    });
  } catch (error) {
    logger.error('processDeviceEvent failed', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
