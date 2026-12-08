import { Router } from 'express';
import { authenticate } from '../../common/middleware/authenticate';
import { requireAnyPermission } from '../../common/middleware/requirePermission';
import { requireDeviceAccess, requireSiteAccess } from '../../common/middleware/requireScopeAccess';
import { EngineProxyController } from './engine-proxy.controller';

export const configEngineProxyRoutes = Router({ mergeParams: true });
configEngineProxyRoutes.use(authenticate);

// Catalog
configEngineProxyRoutes.get(
  '/catalog/hardware-models',
  requireAnyPermission(['config.read', 'template:read', 'device:read']),
  EngineProxyController.listHardwareModels
);
configEngineProxyRoutes.get(
  '/catalog/device-templates',
  requireAnyPermission(['config.read', 'template:read', 'device:read']),
  EngineProxyController.listDeviceTemplates
);
configEngineProxyRoutes.get(
  '/catalog/device-templates/:templateId',
  requireAnyPermission(['config.read', 'template:read', 'device:read']),
  EngineProxyController.getDeviceTemplate
);
configEngineProxyRoutes.get(
  '/catalog/tags',
  requireAnyPermission(['config.read', 'tag:read', 'device:read']),
  EngineProxyController.listTagDefinitions
);
configEngineProxyRoutes.get(
  '/catalog/tags/:tagId/revisions',
  requireAnyPermission(['config.read', 'tag:read', 'device:read']),
  EngineProxyController.getTagRevisions
);

// Commissioning, registry & releases (site-scoped)
configEngineProxyRoutes.get(
  '/sites/:siteId/gateways',
  requireSiteAccess(),
  requireAnyPermission(['config.read', 'device:read']),
  EngineProxyController.listGateways
);
configEngineProxyRoutes.post(
  '/sites/:siteId/gateways/claims',
  requireSiteAccess(),
  requireAnyPermission(['gateway.claim', 'device:write']),
  EngineProxyController.claimGateway
);
configEngineProxyRoutes.get(
  '/sites/:siteId/gateways/:gatewayId',
  requireSiteAccess(),
  requireAnyPermission(['config.read', 'device:read']),
  EngineProxyController.getGatewayDetail
);
configEngineProxyRoutes.post(
  '/sites/:siteId/gateways/:gatewayId/approve',
  requireSiteAccess(),
  requireAnyPermission(['gateway.approve', 'site:manage']),
  EngineProxyController.approveGateway
);
configEngineProxyRoutes.get(
  '/sites/:siteId/gateways/:gatewayId/buses',
  requireSiteAccess(),
  requireAnyPermission(['config.read', 'device:read']),
  EngineProxyController.listRs485Buses
);
configEngineProxyRoutes.put(
  '/sites/:siteId/gateways/:gatewayId/buses',
  requireSiteAccess(),
  requireAnyPermission(['gateway.configure', 'device:write']),
  EngineProxyController.upsertRs485Bus
);
configEngineProxyRoutes.get(
  '/sites/:siteId/gateways/:gatewayId/modbus-devices',
  requireSiteAccess(),
  requireAnyPermission(['config.read', 'device:read']),
  EngineProxyController.listModbusDevices
);
configEngineProxyRoutes.put(
  '/sites/:siteId/gateways/:gatewayId/modbus-devices',
  requireSiteAccess(),
  requireAnyPermission(['gateway.configure', 'device:write']),
  EngineProxyController.upsertModbusDevice
);
configEngineProxyRoutes.get(
  '/sites/:siteId/gateways/:gatewayId/releases',
  requireSiteAccess(),
  requireAnyPermission(['config.read', 'device:read']),
  EngineProxyController.listReleases
);
configEngineProxyRoutes.post(
  '/sites/:siteId/gateways/:gatewayId/releases/preview',
  requireSiteAccess(),
  requireAnyPermission(['gateway.configure', 'release.publish', 'device:write']),
  EngineProxyController.previewRelease
);
configEngineProxyRoutes.post(
  '/sites/:siteId/gateways/:gatewayId/releases/publish',
  requireSiteAccess(),
  requireAnyPermission(['release.publish', 'device:write']),
  EngineProxyController.publishRelease
);
configEngineProxyRoutes.get(
  '/sites/:siteId/releases/:releaseId',
  requireSiteAccess(),
  requireAnyPermission(['config.read', 'device:read']),
  EngineProxyController.getReleaseDetail
);
configEngineProxyRoutes.post(
  '/sites/:siteId/releases/:releaseId/resend',
  requireSiteAccess(),
  requireAnyPermission(['release.publish', 'device:write']),
  EngineProxyController.resendRelease
);
configEngineProxyRoutes.post(
  '/sites/:siteId/releases/:releaseId/rollback',
  requireSiteAccess(),
  requireAnyPermission(['release.rollback', 'device:write']),
  EngineProxyController.rollbackRelease
);
configEngineProxyRoutes.get(
  '/sites/:siteId/releases/:releaseId/status',
  requireSiteAccess(),
  requireAnyPermission(['config.read', 'device:read']),
  EngineProxyController.getDeploymentStatus
);

export const deviceEngineProxyRoutes = Router({ mergeParams: true });
deviceEngineProxyRoutes.use(authenticate);

deviceEngineProxyRoutes.get(
  '/placement',
  requireDeviceAccess(),
  requireAnyPermission(['config.read', 'device:read']),
  EngineProxyController.getDevicePlacement
);
deviceEngineProxyRoutes.put(
  '/placement',
  requireDeviceAccess(),
  requireAnyPermission(['gateway.configure', 'device:write']),
  EngineProxyController.putDevicePlacement
);

export const eventEngineProxyRoutes = Router({ mergeParams: true });
eventEngineProxyRoutes.use(authenticate);

eventEngineProxyRoutes.get(
  '/sites/:siteId/devices/:deviceId/latest',
  requireDeviceAccess(),
  requireAnyPermission(['config.read', 'device:read']),
  EngineProxyController.getEventLatest
);
eventEngineProxyRoutes.get(
  '/sites/:siteId/devices/:deviceId/history',
  requireDeviceAccess(),
  requireAnyPermission(['config.read', 'device:read']),
  EngineProxyController.getEventHistory
);
