import { deviceRepository } from '../modules/device/device.repository';
import { isTelemetrySourceId } from '../mongo/telemetry-source';
import { getSocketGateway } from '../gateway/socket.gateway';
import logger from '../common/utils/logger';

/**
 * Resolve the broker's module to its active BMS site room.
 */
export async function processDeviceEvent(payload: Record<string, any>): Promise<void> {
  try {
    const moduleId = payload.moduleId ?? payload.module_id;
    if (!isTelemetrySourceId(moduleId) || moduleId > 2_147_483_647) return;
    if (payload.moduleId != null && payload.module_id != null && payload.moduleId !== payload.module_id) return;

    const sites = await deviceRepository.findActiveSitesForModule(moduleId);
    if (sites.length !== 1) return;
    const [site] = sites;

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
