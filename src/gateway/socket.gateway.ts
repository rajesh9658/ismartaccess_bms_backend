import { Server as SocketServer, Socket } from 'socket.io';
import { Server as HttpServer } from 'http';
import jwt from 'jsonwebtoken';
import { corsOptions } from '../config/cors';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import logger from '../common/utils/logger';
import { accessScopeResolver } from '../modules/rbac/access-scope-resolver';
import { userLocationMappingRepository } from '../modules/location/user-location-mapping.repository';

/**
 * JWT payload structure from Spring Boot auth service
 */
interface JwtPayload {
  sub: string;      // userId
  username: string; // email
  roles: string[];  // ["ROLE_ADMIN", "ROLE_USER"]
}

/**
 * Socket.IO Gateway - Real-time event emission
 * 
 * Features:
 * - Authentication middleware
 * - On-request room creation (site, area, device rooms)
 * - Snapshot delivery on subscription
 * - Real-time telemetry and alarm events
 */
export class SocketGateway {
  private io: SocketServer;
  private socketRooms: Map<string, Set<string>> = new Map(); // socketId -> Set of room names

  constructor(server: HttpServer) {
    this.io = new SocketServer(server, {
      cors: corsOptions,
      adapter: undefined,
    });

    this.setupMiddleware();
    this.setupEventHandlers();
    
    logger.info('✅ Socket.IO gateway initialized');
  }

  /**
   * Set Redis adapter for multi-instance support
   */
  setRedisAdapter(redisAdapter: any): void {
    this.io.adapter(redisAdapter);
    logger.info('✅ Socket.IO Redis adapter configured');
  }

  /**
   * Authentication middleware for Socket.IO
   */
  private setupMiddleware(): void {
    this.io.use(async (socket: Socket, next: (err?: Error) => void) => {
      try {
        const token = socket.handshake.auth?.token || socket.handshake.query?.token;
        
        if (!token || typeof token !== 'string') {
          logger.warn(`Socket rejected: No token`, { socketId: socket.id });
          return next(new Error('UNAUTHORIZED: No token provided'));
        }

        let payload: JwtPayload;
        try {
          payload = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
        } catch (err) {
          logger.warn(`Socket rejected: Invalid token`, { socketId: socket.id });
          return next(new Error('UNAUTHORIZED: Invalid token'));
        }

        if (!payload.sub || !payload.username) {
          return next(new Error('UNAUTHORIZED: Invalid token payload'));
        }

        const roles = (payload.roles || []).map(role => 
          role.startsWith('ROLE_') ? role.substring(5) : role
        );

        const userContext = await userLocationMappingRepository.getUserLocationContext(payload.sub);

        socket.data.userId = payload.sub;
        socket.data.userEmail = payload.username;
        socket.data.roles = roles;
        socket.data.tenantId = userContext?.tenantId ?? null;
        socket.data.user = userContext;
        
        // Initialize room tracking for this socket
        this.socketRooms.set(socket.id, new Set());
        
        logger.debug(`Socket authenticated: ${payload.username}`, { socketId: socket.id });
        next();
        
      } catch (error) {
        logger.error(`Socket auth error`, { socketId: socket.id, error });
        next(new Error('UNAUTHORIZED: Authentication failed'));
      }
    });
  }

  /**
   * Setup socket event handlers
   */
  private setupEventHandlers(): void {
    this.io.on('connection', (socket: Socket) => {
      logger.info(`Socket connected: ${socket.id}`, { userId: socket.data.userId });

      // Subscribe to room
      socket.on('subscribe', async (payload: any) => {
        await this.handleSubscribe(socket, payload);
      });

      // Unsubscribe from room
      socket.on('unsubscribe', (payload: any) => {
        this.handleUnsubscribe(socket, payload);
      });

      // Get rooms (debug)
      socket.on('getRooms', () => {
        const rooms = Array.from(this.socketRooms.get(socket.id) || []);
        socket.emit('rooms', { rooms });
      });

      // Disconnect
      socket.on('disconnect', () => {
        this.socketRooms.delete(socket.id);
        logger.info(`Socket disconnected: ${socket.id}`, { userId: socket.data.userId });
      });

      // Error handling
      socket.on('error', (error) => {
        logger.error(`Socket error: ${socket.id}`, { error, userId: socket.data.userId });
      });
    });
  }

  /**
   * Handle subscription to a room
   */
  private async handleSubscribe(socket: Socket, payload: any): Promise<void> {
    try {
      // Support both { room: 'site:Name' } and plain string
      const room = typeof payload === 'string' ? payload : payload?.room;
      
      logger.info(`Subscribe request: ${socket.id} -> ${room}`);

      if (!room || typeof room !== 'string') {
        socket.emit('error', { message: 'Invalid subscription payload' });
        return;
      }

      // Parse room type: site:name, area:id, device:id
      const match = room.match(/^(site|area|device):(.+)$/);
      if (!match) {
        socket.emit('error', { 
          message: 'Invalid room format. Use "site:{name}", "area:{id}" or "device:{id}"' 
        });
        return;
      }

      const [, type, identifier] = match;
      const userId = socket.data.userId;

      // Validate access via AccessScopeResolver
      let hasAccess = false;
      const isSuperAdmin = socket.data.roles?.includes('SUPER_ADMIN');

      if (isSuperAdmin) {
        hasAccess = true;
      } else {
        const scope = await accessScopeResolver.resolve(userId);

        if (type === 'site') {
          const isNumeric = !isNaN(Number(identifier));
          const site = await prisma.site.findFirst({
            where: isNumeric ? { id: Number(identifier) } : { name: identifier },
            select: { id: true, name: true, tenantId: true },
          });
          if (!site) {
            socket.emit('error', { message: `Site "${identifier}" not found` });
            return;
          }
          // Cross-tenant denied
          if (socket.data.tenantId && site.tenantId !== socket.data.tenantId) {
            socket.emit('error', { message: 'Access denied: Cross-tenant access forbidden' });
            logger.warn(`Cross-tenant access denied: ${userId} -> ${room}`);
            return;
          }
          // Site rooms reject device-restricted users (no filtering option)
          if (scope.deviceIds !== null) {
            hasAccess = false;
          } else if (scope.operationalSiteIds !== null) {
            hasAccess = scope.operationalSiteIds.includes(site.id);
          } else {
            hasAccess = true;
          }
        } else if (type === 'area') {
          const areaId = parseInt(identifier);
          if (isNaN(areaId)) {
            socket.emit('error', { message: `Invalid area ID ${identifier}` });
            return;
          }
          const area = await prisma.area.findUnique({
            where: { id: areaId },
            select: { siteId: true, name: true, site: { select: { tenantId: true } } },
          });
          if (!area) {
            socket.emit('error', { message: `Area ${identifier} not found` });
            return;
          }
          // Cross-tenant denied
          if (socket.data.tenantId && area.site?.tenantId !== socket.data.tenantId) {
            socket.emit('error', { message: 'Access denied: Cross-tenant access forbidden' });
            logger.warn(`Cross-tenant access denied: ${userId} -> ${room}`);
            return;
          }
          // Area rooms reject device-restricted users
          if (scope.deviceIds !== null) {
            hasAccess = false;
          } else if (scope.operationalSiteIds !== null) {
            hasAccess = Boolean(area.siteId && scope.operationalSiteIds.includes(area.siteId));
          } else {
            hasAccess = true;
          }
        } else if (type === 'device') {
          const devId = parseInt(identifier);
          if (isNaN(devId)) {
            socket.emit('error', { message: `Invalid device ID ${identifier}` });
            return;
          }
          try {
            const userObj = {
              id: userId,
              tenantId: socket.data.tenantId,
              role: 'USER',
              roles: socket.data.roles || [],
              locationRestricted: socket.data.user?.locationRestricted ?? true,
            };
            await accessScopeResolver.assertAccess(userObj as any, { type: 'device', id: devId });
            hasAccess = true;
          } catch (err: any) {
            hasAccess = false;
            logger.warn(`Device room access rejected by resolver: ${userId} -> ${room}: ${err?.message}`);
          }
        }
      }

      if (!hasAccess) {
        socket.emit('error', { message: 'Access denied' });
        logger.warn(`Access denied: ${userId} -> ${room}`);
        return;
      }

      // Join the room
      socket.join(room);
      
      // Track room for this socket
      const socketRooms = this.socketRooms.get(socket.id);
      if (socketRooms) {
        socketRooms.add(room);
      }

      socket.emit('subscribed', { room, timestamp: new Date().toISOString() });

      // Send snapshot
      const snapshot = await this.getSnapshot(type, identifier);
      if (snapshot) {
        socket.emit('snapshot', { room, data: snapshot });
      }

      logger.info(`✅ Subscribed: ${userId} -> ${room}`);

    } catch (error) {
      logger.error(`Subscribe error: ${socket.id}`, { error });
      socket.emit('error', { message: 'Failed to subscribe' });
    }
  }

  /**
   * Handle unsubscription
   */
  private handleUnsubscribe(socket: Socket, payload: any): void {
    const room = typeof payload === 'string' ? payload : payload?.room;
    if (!room) return;

    socket.leave(room);
    
    const socketRooms = this.socketRooms.get(socket.id);
    if (socketRooms) {
      socketRooms.delete(room);
    }
    
    socket.emit('unsubscribed', { room, timestamp: new Date().toISOString() });
    logger.debug(`Unsubscribed: ${socket.data.userId} -> ${room}`);
  }



  /**
   * Get snapshot for site, area, or device
   */
  private async getSnapshot(type: string, identifier: string): Promise<any> {
    try {
      if (type === 'site') {
        const site = await prisma.site.findFirst({
          where: { name: identifier },
          include: {
            devices: {
              where: { isActive: true },
              include: {
                profile: { select: { fieldMappings: true } },
              },
            },
          },
        });

        if (!site) return null;

        const now = new Date();
        const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);

        const devices = site.devices.map((device: any) => {
          const liveFields = device.liveFields as Record<string, any> || {};
          const fieldMappings = device.profile.fieldMappings as Record<string, any>;
          const primaryFieldKey = Object.keys(fieldMappings)[0];
          const primaryField = liveFields[primaryFieldKey];
          
          return {
            deviceId: device.id,
            name: device.name,
            category: device.category,
            isOnline: device.lastSeenAt ? device.lastSeenAt > fiveMinutesAgo : false,
            lastSeenAt: device.lastSeenAt,
            primaryValue: primaryField?.numericValue ?? primaryField?.stringValue ?? null,
            alarmState: primaryField?.alarmState || 'NORMAL',
          };
        });

        return {
          siteId: site.id,
          siteName: site.name,
          deviceCount: devices.length,
          alarmCount: devices.filter((d: any) => d.alarmState !== 'NORMAL').length,
          devices,
        };
        
      } else if (type === 'area') {
        const area = await prisma.area.findUnique({
          where: { id: parseInt(identifier) },
          include: {
            devices: {
              where: { isActive: true },
              include: {
                profile: { select: { fieldMappings: true } },
              },
            },
          },
        });

        if (!area) return null;

        const now = new Date();
        const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);

        const devices = area.devices.map((device: any) => {
          const liveFields = device.liveFields as Record<string, any> || {};
          const fieldMappings = device.profile.fieldMappings as Record<string, any>;
          const primaryFieldKey = Object.keys(fieldMappings)[0];
          const primaryField = liveFields[primaryFieldKey];
          
          return {
            deviceId: device.id,
            name: device.name,
            category: device.category,
            isOnline: device.lastSeenAt ? device.lastSeenAt > fiveMinutesAgo : false,
            lastSeenAt: device.lastSeenAt,
            primaryValue: primaryField?.numericValue ?? primaryField?.stringValue ?? null,
            alarmState: primaryField?.alarmState || 'NORMAL',
            fields: Object.entries(fieldMappings).map(([key, mapping]: [string, any]) => ({
              fieldKey: key,
              displayName: mapping.displayName,
              unit: mapping.unit,
              value: liveFields[key]?.numericValue ?? liveFields[key]?.stringValue ?? null,
              alarmState: liveFields[key]?.alarmState || 'NORMAL',
              receivedAt: liveFields[key]?.receivedAt,
            })),
          };
        });

        return {
          areaId: area.id,
          areaName: area.name,
          scope: area.scope,
          functionalSystem: area.functionalSystem,
          deviceCount: devices.length,
          alarmCount: devices.filter((d: any) => d.alarmState !== 'NORMAL').length,
          devices,
        };
        
      } else if (type === 'device') {
        const device = await prisma.device.findUnique({
          where: { id: parseInt(identifier) },
          include: {
            profile: { select: { fieldMappings: true, defaultThresholds: true } },
          },
        });

        if (!device) return null;

        const now = new Date();
        const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);
        const liveFields = device.liveFields as Record<string, any> || {};
        const fieldMappings = (device.profile?.fieldMappings || {}) as Record<string, any>;

        return {
          deviceId: device.id,
          name: device.name,
          category: device.category,
          isOnline: device.lastSeenAt ? device.lastSeenAt > fiveMinutesAgo : false,
          lastSeenAt: device.lastSeenAt,
          fields: Object.entries(fieldMappings).map(([key, mapping]: [string, any]) => ({
            fieldKey: key,
            displayName: mapping.displayName,
            unit: mapping.unit,
            dataType: mapping.dataType,
            value: liveFields[key]?.numericValue ?? liveFields[key]?.stringValue ?? null,
            rawValue: liveFields[key]?.rawValue,
            alarmState: liveFields[key]?.alarmState || 'NORMAL',
            receivedAt: liveFields[key]?.receivedAt,
          })),
        };
      }

      return null;
    } catch (error) {
      logger.error(`Snapshot error`, { type, identifier, error });
      return null;
    }
  }

  /**
   * ==============================================
   * EMIT METHODS — Called from event.processor.ts
   * ==============================================
   */

  /**
   * Emit telemetry event to all relevant rooms
   */
  emitTelemetry(
    deviceId: number, 
    areaId: number | null, 
    siteName: string | null, 
    data: {
      fieldKey: string;
      numericValue: number | null;
      rawValue: string;
      alarmState: string;
      receivedAt: string;
    }
  ): void {
    const payload = {
      deviceId,
      ...data,
      timestamp: new Date().toISOString(),
    };

    const rooms: string[] = [];
    
    // 1. Device room
    rooms.push(`device:${deviceId}`);
    
    // 2. Area room
    if (areaId) {
      rooms.push(`area:${areaId}`);
    }
    
    // 3. Site room
    if (siteName) {
      rooms.push(`site:${siteName}`);
    }

    // Emit to all rooms
    for (const room of rooms) {
      this.io.to(room).emit('device:telemetry', payload);
    }

    logger.debug(`📊 Telemetry emitted to ${rooms.join(', ')}`, {
      deviceId,
      fieldKey: data.fieldKey,
      value: data.numericValue,
    });
  }

  /**
   * Emit alarm event to all relevant rooms
   */
  emitAlarm(
    deviceId: number, 
    areaId: number | null, 
    siteName: string | null, 
    deviceName: string, 
    data: {
      fieldKey: string;
      alarmState: string;
      severity: 'WARNING' | 'CRITICAL';
      value: number | string | null;
      receivedAt: string;
    }
  ): void {
    const payload = {
      deviceId,
      deviceName,
      ...data,
      timestamp: new Date().toISOString(),
    };

    const rooms: string[] = [];
    
    // 1. Device room
    rooms.push(`device:${deviceId}`);
    
    // 2. Area room
    if (areaId) {
      rooms.push(`area:${areaId}`);
    }
    
    // 3. Site room
    if (siteName) {
      rooms.push(`site:${siteName}`);
    }

    // Emit to all rooms
    for (const room of rooms) {
      this.io.to(room).emit('device:alarm', payload);
    }

    logger.info(`🔔 Alarm emitted to ${rooms.join(', ')}`, {
      deviceId,
      deviceName,
      fieldKey: data.fieldKey,
      alarmState: data.alarmState,
    });
  }

  /**
   * Emit command result
   */
  emitCommandResult(deviceId: number, data: {
    commandId: string;
    status: string;
    acknowledgedAt?: string;
    failedAt?: string;
    errorMessage?: string;
  }): void {
    this.io.to(`device:${deviceId}`).emit('command:result', {
      ...data,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Get Socket.IO server instance
   */
  getIO(): SocketServer {
    return this.io;
  }

  /**
   * Get all rooms for debugging
   */
  async getRooms(): Promise<{ rooms: string[]; clients: number }> {
    const sockets = await this.io.fetchSockets();
    const roomSet = new Set<string>();
    
    for (const socket of sockets) {
      for (const room of socket.rooms) {
        if (room !== socket.id) {
          roomSet.add(room);
        }
      }
    }
    
    return {
      rooms: Array.from(roomSet),
      clients: sockets.length,
    };
  }

  /**
   * Get clients in a specific room
   */
  async getRoomClients(room: string): Promise<number> {
    const sockets = await this.io.in(room).fetchSockets();
    return sockets.length;
  }

  /**
   * Emit raw event to a specific room (for testing)
   */
  emitToRoom(room: string, event: string, data: any): void {
    this.io.to(room).emit(event, data);
    logger.debug(`Emitted to ${room}: ${event}`);
  }
}

// Singleton instance
let gatewayInstance: SocketGateway | null = null;

export function initSocketGateway(server: HttpServer): SocketGateway {
  if (!gatewayInstance) {
    gatewayInstance = new SocketGateway(server);
  }
  return gatewayInstance;
}

export function getSocketGateway(): SocketGateway {
  if (!gatewayInstance) {
    throw new Error('SocketGateway not initialized. Call initSocketGateway first.');
  }
  return gatewayInstance;
}