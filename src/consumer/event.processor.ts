import { deviceRepository } from '../modules/device/device.repository';
import { isTelemetrySourceId } from '../mongo/telemetry-source';
import { publishLiveDeviceEvent } from '../gateway/live-device-events';

/**
 * Resolve the broker's module to its active BMS site room.
 */
export async function processDeviceEvent(payload: Record<string, unknown>): Promise<void> {
  const moduleId = payload.moduleId ?? payload.module_id;
  if (!isTelemetrySourceId(moduleId) || moduleId > 2_147_483_647) return;
  if (payload.moduleId != null && payload.module_id != null && payload.moduleId !== payload.module_id) return;

  const sites = await deviceRepository.findActiveSitesForModule(moduleId);
  if (sites.length !== 1) return;
  const [site] = sites;

  await publishLiveDeviceEvent(site.id, {
    ...payload,
    _site: site.name,
    _receivedAt: new Date().toISOString(),
  });
}
