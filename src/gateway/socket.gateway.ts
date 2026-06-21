import { Server as SocketServer, Socket } from 'socket.io';
import { Server as HttpServer } from 'http';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import logger from '../common/utils/logger';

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
 * - On-request room creation (area and device rooms)
 * - Snapshot delivery on subscription
 * - Real-time telemetry and alarm events
 */
export class SocketGateway {
  private io: SocketServer;
  private userSiteCache: Map<string, number[]> = new Map(); // userId -> siteIds[]

  constructor(server: HttpServer) {
    this.io = new SocketServer(server, {
      cors: {
        origin: '*', // Configure appropriately for production
        credentials: true,
      },
      adapter: undefined, // Redis adapter will be set separately
    });

    this.setupMiddleware();
    this.setupEventHandlers();
    
    logger.info('Socket.IO gateway initialized');
  }

  /**
   * Set Redis adapter for multi-instance support
   */
  setRedisAdapter(redisAdapter: any): void {
    this.io.adapter(redisAdapter);
    logger.info('Socket.IO Redis adapter configured');
  }

  /**
   * Authentication middleware for Socket.IO
   * Verifies JWT before allowing connection
   */
  private setupMiddleware(): void {
    this.io.use(async (socket: Socket, next: (err?: Error) => void) => {
      try {
        // Extract token from handshake auth or query
        const token = socket.handshake.auth?.token || socket.handshake.query?.token;
        
        if (!token || typeof token !== 'string') {
          logger.warn(`Socket connection rejected: No token provided`, { socketId: socket.id });
          return next(new Error('UNAUTHORIZED: No token provided'));
        }

        // Verify JWT
        let payload: JwtPayload;
        try {
          payload = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
        } catch (err) {
          logger.warn(`Socket connection rejected: Invalid token`, { socketId: socket.id });
          return next(new Error('UNAUTHORIZED: Invalid token'));
        }

        // Validate required fields
        if (!payload.sub || !payload.username) {
          return next(new Error('UNAUTHORIZED: Invalid token payload'));
        }

        // Strip ROLE_ prefix from roles
        const roles = (payload.roles || []).map(role => 
          role.startsWith('ROLE_') ? role.substring(5) : role
        );

        // Attach user data to socket
        socket.data.userId = payload.sub;
        socket.data.userEmail = payload.username;
        socket.data.roles = roles;
        
        logger.debug(`Socket authenticated: ${payload.username} (${payload.sub})`, { socketId: socket.id });
        next();
        
      } catch (error) {
        logger.error(`Socket authentication error`, { socketId: socket.id, error });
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
      socket.on('unsubscribe', ({ room }: { room: string }) => {
        this.handleUnsubscribe(socket, room);
      });

      // Disconnect
      socket.on('disconnect', () => {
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
   * Validates user access before joining
   */
  private async handleSubscribe(socket: Socket, payload: any): Promise<void> {
    try {
      // Support both { room: 'site:Name' } object and plain 'site:Name' string
      const room = typeof payload === 'string' ? payload : payload?.room;
      
      logger.info(`Subscribe request: ${socket.id} -> ${room}`);

      if (!room || typeof room !== 'string') {
        socket.emit('error', { message: 'Invalid subscription payload. Expected { room: "..." } or "roomName"' });
        return;
      }

      // Parse room type and ID
      const match = room.match(/^(site|area|device):(.+)$/);
      if (!match) {
        socket.emit('error', { message: 'Invalid room format. Use "site:{name}", "area:{id}" or "device:{id}"' });
        return;
      }

      const [, type, id] = match;
      const userId = socket.data.userId;

      // Validate access based on room type
      let hasAccess = false;

      if (type === 'site') {
        // Load site by name and check access
        const site = await prisma.site.findFirst({
          where: { name: id },
          select: { id: true, name: true },
        });
        
        if (site) {
          hasAccess = await this.validateUserSiteAccess(userId, site.id);
        } else {
          socket.emit('error', { message: `Site ${id} not found` });
          return;
        }
        
      } else if (type === 'area') {
        // Load area and check site access
        const area = await prisma.area.findUnique({
          where: { id: Number(id) },
          select: { siteId: true, name: true, scope: true },
        });
        
        if (area) {
          hasAccess = await this.validateUserSiteAccess(userId, area.siteId);
        } else {
          socket.emit('error', { message: `Area ${id} not found` });
          return;
        }
        
      } else if (type === 'device') {
        // Load device and check site access
        const device = await prisma.device.findUnique({
          where: { id: Number(id) },
          select: { siteId: true, name: true, sochiotDeviceId: true },
        });
        
        if (device) {
          hasAccess = await this.validateUserSiteAccess(userId, device.siteId);
        } else {
          socket.emit('error', { message: `Device ${id} not found` });
          return;
        }
      }

      if (!hasAccess) {
        socket.emit('error', { message: 'Access denied to this resource' });
        logger.warn(`Access denied: ${userId} -> ${room}`);
        return;
      }

      // Join the room
      socket.join(room);
      socket.emit('subscribed', { room, timestamp: new Date().toISOString() });

      // Send snapshot immediately
      const snapshot = await this.getSnapshot(type, id);
      socket.emit('snapshot', { room, data: snapshot });

      logger.info(`Subscribed: ${userId} -> ${room}`);

    } catch (error) {
      logger.error(`Subscribe error: ${socket.id}`, { room, error });
      socket.emit('error', { message: 'Failed to subscribe to room' });
    }
  }

  /**
   * Handle unsubscription from a room
   */
  private handleUnsubscribe(socket: Socket, room: string): void {
    socket.leave(room);
    socket.emit('unsubscribed', { room, timestamp: new Date().toISOString() });
    logger.debug(`Unsubscribed: ${socket.data.userId} -> ${room}`);
  }

  /**
   * Validate user has access to a site
   * Caches siteIds per user to reduce database queries
   */
  private async validateUserSiteAccess(userId: string, siteId: number): Promise<boolean> {
    // Check cache first
    const cached = this.userSiteCache.get(userId);
    
    if (cached) {
      return cached.includes(siteId);
    }
    
    // Query sites accessible by this user
    // User has access to all sites where they are admin OR
    // Through role-based permissions (simplified - adjust based on your auth model)
    const sites = await prisma.site.findMany({
      where: { isActive: true },
      select: { id: true },
    });
    
    const userSites: number[] = sites.map((s: { id: number }) => s.id);
    this.userSiteCache.set(userId, userSites);
    
    // Clear cache after 5 minutes
    setTimeout(() => {
      this.userSiteCache.delete(userId);
    }, 5 * 60 * 1000);
    
    return userSites.includes(siteId);
  }

  /**
   * Get snapshot for site, area, or device
   */
  private async getSnapshot(type: string, id: string | number): Promise<any> {
    if (type === 'site') {
      const site = await prisma.site.findFirst({
        where: { name: String(id) },
        include: {
          devices: {
            where: { isActive: true },
            include: {
              profile: {
                select: { fieldMappings: true },
              },
            },
          },
        },
      });

      if (!site) return null;

      const now = new Date();
      const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);

      const devices = site.devices.map((device: { id: number; name: string; category: string; lastSeenAt: Date | null; liveFields: unknown; profile: { fieldMappings: unknown } }) => {
        const liveFields = device.liveFields as Record<string, any> || {};
        const fieldMappings = device.profile.fieldMappings as Record<string, any>;
        
        // Get primary field for display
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
        siteId: site.id,
        siteName: site.name,
        deviceCount: devices.length,
        alarmCount: devices.filter((d: { alarmState: string }) => d.alarmState !== 'NORMAL').length,
        devices,
      };
      
    } else if (type === 'area') {
      const area = await prisma.area.findUnique({
        where: { id: Number(id) },
        include: {
          devices: {
            where: { isActive: true },
            include: {
              profile: {
                select: { fieldMappings: true },
              },
            },
          },
        },
      });

      if (!area) return null;

      const now = new Date();
      const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);

      const devices = area.devices.map((device: { id: number; name: string; category: string; lastSeenAt: Date | null; liveFields: unknown; profile: { fieldMappings: unknown } }) => {
        const liveFields = device.liveFields as Record<string, any> || {};
        const fieldMappings = device.profile.fieldMappings as Record<string, any>;
        
        // Get primary field for display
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
        alarmCount: devices.filter((d: { alarmState: string }) => d.alarmState !== 'NORMAL').length,
        devices,
      };
      
    } else if (type === 'device') {
      const device = await prisma.device.findUnique({
        where: { id: Number(id) },
        include: {
          profile: {
            select: { fieldMappings: true, defaultThresholds: true },
          },
        },
      });

      if (!device) return null;

      const now = new Date();
      const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);
      const liveFields = device.liveFields as Record<string, any> || {};
      const fieldMappings = device.profile.fieldMappings as Record<string, any>;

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
  }

  /**
   * Emit telemetry event to rooms
   */
  emitTelemetry(deviceId: number, areaId: string | null, siteName: string | null, data: {
    fieldKey: string;
    numericValue: number | null;
    rawValue: string;
    alarmState: string;
    receivedAt: string;
  }): void {
    const payload = {
      deviceId,
      ...data,
      timestamp: new Date().toISOString(),
    };

    // Emit to device room
    this.io.to(`device:${deviceId}`).emit('device:telemetry', payload);
    
    // Emit to area room if area exists
    if (areaId) {
      this.io.to(`area:${areaId}`).emit('device:telemetry', payload);
    }
    
    // Emit to site room if site exists
    if (siteName) {
      this.io.to(`site:${siteName}`).emit('device:telemetry', payload);
    }
  }

  /**
   * Emit alarm event to rooms
   */
  emitAlarm(deviceId: number, areaId: string | null, siteName: string | null, deviceName: string, data: {
    fieldKey: string;
    alarmState: string;
    severity: 'WARNING' | 'CRITICAL';
    value: number | string | null;
    receivedAt: string;
  }): void {
    const payload = {
      deviceId,
      deviceName,
      ...data,
      timestamp: new Date().toISOString(),
    };

    // Emit to device room
    this.io.to(`device:${deviceId}`).emit('device:alarm', payload);
    
    // Emit to area room if area exists
    if (areaId) {
      this.io.to(`area:${areaId}`).emit('device:alarm', payload);
    }
    
    // Emit to site room if site exists
    if (siteName) {
      this.io.to(`site:${siteName}`).emit('device:alarm', payload);
    }
  }

  /**
   * Emit command result to device room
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

