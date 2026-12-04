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
import rawTelemetryRoutes from './modules/raw-telemetry/raw-telemetry.routes';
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
import { roleRoutes, permissionRoutes } from './modules/rbac/role.routes';
import locationRoutes from './modules/location/location.routes';
import invitationRoutes from './modules/invitation/invitation.routes';
import tagRoutes from './modules/tag/tag.routes';
import deviceTemplateRoutes from './modules/device-template/device-template.routes';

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
  apiRouter.use('/auth', authRoutes);
  apiRouter.use('/roles', roleRoutes);
  apiRouter.use('/permissions', permissionRoutes);
  apiRouter.use('/invitations', invitationRoutes);
  apiRouter.use('/locations', locationRoutes);
  apiRouter.use('/companies', companyRoutes);
  apiRouter.use('/tenants', tenantRoutes);
  apiRouter.use('/tags', tagRoutes);
  apiRouter.use('/device-templates', deviceTemplateRoutes);
  apiRouter.use('/users', userRoutes);
  apiRouter.use('/sites', siteRoutes);
  apiRouter.use('/sites/:siteId/buildings', buildingRoutes);
  apiRouter.use('/sites/:siteId/areas', areaRoutes);
  apiRouter.use('/sites/:siteId/energy-groups', energyGroupRoutes);
  apiRouter.use('/profiles', profileRoutes);
  apiRouter.use('/sites/:siteId/devices', deviceRoutes);
  apiRouter.use('/sites/:siteId/devices/:deviceId', commandRoutes);
  apiRouter.use('/sites/:siteId', telemetryRoutes);
  apiRouter.use('/sites/:siteId', rawTelemetryRoutes);
  apiRouter.use('/sites/:siteId', dgRoutes);
  apiRouter.use('/dg', dgCrossSiteRouter);
  apiRouter.use('/devices', crossSiteDeviceRouter);
  apiRouter.use('/sites/:siteId/reports', reportRoutes);
  apiRouter.use('/reports', reportsRoutes);
  apiRouter.use('/sites/:siteId/tickets', ticketRoutes);
  apiRouter.use('/sites/:siteId/aqi-deviation-range', aqiDeviationRoutes);
  apiRouter.use('/', globalResyncRouter);
  apiRouter.use('/sites/:siteId/devices/:deviceId', deviceRuleRoutes);
  apiRouter.use('/tenants/:tenantId/zones', zoneRoutes);
  apiRouter.use('/zones', zoneRoutes);
  apiRouter.use('/tenants/:tenantId/zones/:zoneId/areas', tenantAreaRoutes);
  apiRouter.use('/tenants/:tenantId/areas', tenantAreaRoutes);
  apiRouter.use('/areas', tenantAreaRoutes);
  apiRouter.use('/sites/:siteId/assets', assetRoutes);
  apiRouter.use('/assets', assetRoutes);
  apiRouter.use('/sites/:siteId/devices/:deviceId/widgets', widgetRoutes);
  apiRouter.use('/widgets', standaloneWidgetRouter);
  
  app.use('/api/v1', apiRouter);
  app.use('/invitations', invitationRoutes);
  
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


