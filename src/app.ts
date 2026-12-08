import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import { requestPathForLog } from './common/utils/log-redaction';
import { Server as HttpServer } from 'http';
import { Server as SocketServer } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { redis } from './config/redis';
import logger from './common/utils/logger';
import { errorHandler } from './common/middleware/errorHandler';
import { notFoundHandler } from './common/middleware/notFound';
import cookieParser from 'cookie-parser';
import { corsOptions } from './config/cors';
import { httpCompression } from './common/middleware/compression';
import { getLivenessPayload, getReadinessStatus } from './common/utils/health';

// Import routes
import siteRoutes from './modules/site/site.routes';
import buildingRoutes from './modules/building/building.routes';
import areaRoutes from './modules/area/area.routes';
import energyGroupRoutes from './modules/energy-group/energy-group.routes';
import profileRoutes from './modules/profile/profile.routes';
import deviceRoutes, { crossSiteDeviceRouter, globalResyncRouter } from './modules/device/device.routes';
import commandRoutes from './modules/command/command.routes';
import telemetryRoutes from './modules/telemetry/telemetry.routes';
import dgRoutes, { crossSiteRouter as dgCrossSiteRouter } from './modules/dg/dg.routes';
import reportRoutes from './modules/report/report.routes';
import reportsRoutes from './modules/reports/reports.routes';
import ticketRoutes from './modules/ticket/ticket.routes';
import userRoutes from './modules/user/user.routes';
import aqiDeviationRoutes from './modules/aqi-deviation/aqi-deviation.routes';
import deviceRuleRoutes from './modules/device-rule/device_rule.routes';
import companyRoutes from './modules/company/company.routes';
import tenantRoutes from './modules/tenant/tenant.routes';
import zoneRoutes from './modules/zone/zone.routes';
import tenantAreaRoutes from './modules/tenant-area/tenant-area.routes';
import assetRoutes from './modules/asset/asset.routes';
import widgetRoutes, { standaloneWidgetRouter } from './modules/device/widget/widget.routes';
import authRoutes from './modules/identity/auth.routes';
import internalAuthRoutes from './modules/identity/internal-auth.routes';
import apiKeyRoutes from './modules/identity/api-key.routes';
import { roleRoutes, permissionRoutes } from './modules/rbac/role.routes';
import locationRoutes from './modules/location/location.routes';
import invitationRoutes from './modules/invitation/invitation.routes';
import tagRoutes from './modules/tag/tag.routes';
import deviceTemplateRoutes from './modules/device-template/device-template.routes';
import {
  configEngineProxyRoutes,
  deviceEngineProxyRoutes,
  eventEngineProxyRoutes,
} from './modules/engine-proxy/engine-proxy.routes';

export const MOUNTED_ROUTERS: Array<{ mount: string; router: express.Router }> = [
  { mount: '/api/v1/auth', router: authRoutes },
  { mount: '/api/v1/internal/auth', router: internalAuthRoutes },
  { mount: '/api/v1/api-keys', router: apiKeyRoutes },
  { mount: '/api/v1/roles', router: roleRoutes },
  { mount: '/api/v1/permissions', router: permissionRoutes },
  { mount: '/api/v1/invitations', router: invitationRoutes },
  { mount: '/api/v1/locations', router: locationRoutes },
  { mount: '/api/v1/companies', router: companyRoutes },
  { mount: '/api/v1/tenants', router: tenantRoutes },
  { mount: '/api/v1/tags', router: tagRoutes },
  { mount: '/api/v1/device-templates', router: deviceTemplateRoutes },
  { mount: '/api/v1/config-engine', router: configEngineProxyRoutes },
  { mount: '/api/v1/event-engine', router: eventEngineProxyRoutes },
  { mount: '/api/v1/sites/:siteId/devices/:deviceId', router: deviceEngineProxyRoutes },
  { mount: '/api/v1/users', router: userRoutes },
  { mount: '/api/v1/sites', router: siteRoutes },
  { mount: '/api/v1/sites/:siteId/buildings', router: buildingRoutes },
  { mount: '/api/v1/sites/:siteId/areas', router: areaRoutes },
  { mount: '/api/v1/sites/:siteId/energy-groups', router: energyGroupRoutes },
  { mount: '/api/v1/profiles', router: profileRoutes },
  { mount: '/api/v1/sites/:siteId/devices', router: deviceRoutes },
  { mount: '/api/v1/sites/:siteId/devices/:deviceId', router: commandRoutes },
  { mount: '/api/v1/sites/:siteId', router: telemetryRoutes },
  { mount: '/api/v1/sites/:siteId', router: dgRoutes },
  { mount: '/api/v1/dg', router: dgCrossSiteRouter },
  { mount: '/api/v1/devices', router: crossSiteDeviceRouter },
  { mount: '/api/v1/sites/:siteId/reports', router: reportRoutes },
  { mount: '/api/v1/reports', router: reportsRoutes },
  { mount: '/api/v1/sites/:siteId/tickets', router: ticketRoutes },
  { mount: '/api/v1/sites/:siteId/aqi-deviation-range', router: aqiDeviationRoutes },
  { mount: '/api/v1', router: globalResyncRouter },
  { mount: '/api/v1/sites/:siteId/devices/:deviceId', router: deviceRuleRoutes },
  { mount: '/api/v1/tenants/:tenantId/zones', router: zoneRoutes },
  { mount: '/api/v1/zones', router: zoneRoutes },
  { mount: '/api/v1/tenants/:tenantId/zones/:zoneId/areas', router: tenantAreaRoutes },
  { mount: '/api/v1/tenants/:tenantId/areas', router: tenantAreaRoutes },
  { mount: '/api/v1/areas', router: tenantAreaRoutes },
  { mount: '/api/v1/sites/:siteId/assets', router: assetRoutes },
  { mount: '/api/v1/assets', router: assetRoutes },
  { mount: '/api/v1/sites/:siteId/devices/:deviceId/widgets', router: widgetRoutes },
  { mount: '/api/v1/widgets', router: standaloneWidgetRouter },
  { mount: '/invitations', router: invitationRoutes },
];

/**
 * Express application factory
 * Creates configured Express app with Socket.IO attached
 */
export function createApp() {
  const app = express();
  
  // Security middleware
  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }));
  
  // CORS configuration
  app.use(cors(corsOptions));
  
  // HTTP response compression (Brotli with Gzip fallback, 1KB threshold)
  app.use(httpCompression);
  
  // Logging
  morgan.token<express.Request, express.Response>('safe-path', req => requestPathForLog(req.originalUrl || req.url));
  app.use(morgan(':remote-addr :method :safe-path :status :res[content-length] :response-time ms', {
    stream: {
      write: (message) => logger.info(message.trim()),
    },
  }));
  
  // Body parsing
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

    // Cookie parsing
  app.use(cookieParser());
  
  // Health (liveness) and readiness endpoints
  app.get('/health', (_req, res) => {
    res.status(200).json(getLivenessPayload());
  });
  app.get('/ready', async (_req, res) => {
    const readiness = await getReadinessStatus();
    res.status(readiness.httpStatus).json(readiness.body);
  });

  // API routes
  const apiRouter = express.Router();
  apiRouter.get('/health', (_req, res) => {
    res.status(200).json(getLivenessPayload());
  });
  apiRouter.get('/ready', async (_req, res) => {
    const readiness = await getReadinessStatus();
    res.status(readiness.httpStatus).json(readiness.body);
  });
  for (const { mount, router } of MOUNTED_ROUTERS) {
    if (mount.startsWith('/api/v1')) {
      const subMount = mount.slice('/api/v1'.length) || '/';
      apiRouter.use(subMount, router);
    } else {
      app.use(mount, router);
    }
  }

  app.use('/api/v1', apiRouter);
  
  // root check
  app.get('/', (_req, res) => {
      res.send('Hello World!');
  });
  
  // 404 handler
  app.use(notFoundHandler);
  
  // Global error handler
  app.use(errorHandler);
  
  return app;
}

/**
 * Creates and configures Socket.IO server attached to HTTP server
 */
export function createSocketIO(server: HttpServer): SocketServer {
  const io = new SocketServer(server, {
    cors: corsOptions,
  });
  
  const pubClient = redis;
  const subClient = redis.duplicate();
  io.adapter(createAdapter(pubClient, subClient));
  
  logger.info('Socket.IO server configured with Redis adapter');
  // Authentication middleware will be added in future
  io.use((socket, next) => {
    // Placeholder - will be implemented in future
    logger.debug(`Socket connection attempt from ${socket.id}`);
    next();
  });
  
  io.on('connection', (socket) => {
    logger.info(`Socket connected: ${socket.id}`);
    
    socket.on('disconnect', () => {
      logger.info(`Socket disconnected: ${socket.id}`);
    });
  });
  
  return io;
}


