import { Server as SocketServer, Socket } from 'socket.io';
import { Server as HttpServer } from 'http';
import { corsOptions } from '../config/cors';
import { prisma } from '../config/prisma';
import logger from '../common/utils/logger';
import { accessScopeResolver } from '../modules/rbac/access-scope-resolver';
import { userLocationMappingRepository } from '../modules/location/user-location-mapping.repository';

import { JwtService } from '../modules/identity/application/jwt.service';
import { permissionResolver } from '../modules/rbac/permission-resolver';
import type { AccessScope } from '../modules/rbac/access-scope-resolver';
import type { UserLocationContext } from '../modules/location/user-location-mapping.repository';

const SESSION_RECHECK_MS = 30_000;

interface RoomTarget {
  type: 'site' | 'area' | 'device';
  id: number;
}

interface SocketSession {
  token: string;
  expiresAt: number;
  subscriptions: Map<string, RoomTarget>;
}

function roomKey(target: RoomTarget): string {
  return target.type + ':' + target.id;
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
  private readonly sessions = new WeakMap<Socket, SocketSession>();
  private readonly jwtService = new JwtService();

  constructor(server: HttpServer, private readonly sessionRecheckMs = SESSION_RECHECK_MS) {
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

  private setupMiddleware(): void {
    this.io.use(async (socket, next) => {
      const token = socket.handshake.auth?.token || socket.handshake.query?.token;
      if (typeof token !== 'string' || !token) {
        next(new Error('UNAUTHORIZED: No token provided'));
        return;
      }
      try {
        const { user, expiresAt } = await this.validateSession(token);
        this.sessions.set(socket, { token, expiresAt, subscriptions: new Map() });
        socket.data.userId = user.id;
        next();
      } catch {
        next(new Error('UNAUTHORIZED: Authentication failed'));
      }
    });
  }

  private async validateSession(token: string) {
    const claims = this.jwtService.verifyAccessToken(token);
    if (!claims || typeof claims.sub !== 'string' || !claims.sub || !Number.isFinite(claims.exp)) {
      throw new Error('Invalid access token');
    }
    if (await this.jwtService.isTokenRevoked(token)) {
      throw new Error('Access token revoked');
    }

    const user = await userLocationMappingRepository.getUserLocationContext(claims.sub);
    if (!user || user.status !== 'ACTIVE' || user.deletedAt !== null) {
      throw new Error('Inactive account');
    }
    if (user.role !== 'SUPER_ADMIN') {
      const permissions = await permissionResolver.resolve(user.id);
      if (!permissions.some(code => code === 'device:read' || code === 'device:*' || code === '*')) {
        throw new Error('Missing device read permission');
      }
    }

    const expiresAt = Number(claims.exp) * 1000;
    if (Date.now() >= expiresAt) throw new Error('Access token expired');
    return { user, expiresAt };
  }

  private setupEventHandlers(): void {
    this.io.on('connection', socket => {
      const session = this.sessions.get(socket);
      if (!session) {
        socket.disconnect(true);
        return;
      }

      let checking = false;
      const check = setInterval(async () => {
        if (checking) return;
        checking = true;
        try {
          const { user } = await this.validateSession(session.token);
          if (session.subscriptions.size === 0) return;
          const scope = await this.resolveScope(user);
          for (const target of session.subscriptions.values()) {
            if (!await this.canSubscribe(user, scope, target)) {
              socket.disconnect(true);
              break;
            }
          }
        } catch {
          socket.disconnect(true);
        } finally {
          checking = false;
        }
      }, this.sessionRecheckMs).unref();
      const expiry = setTimeout(
        () => socket.disconnect(true),
        Math.min(Math.max(0, session.expiresAt - Date.now()), 2_147_483_647),
      ).unref();

      socket.on('subscribe', (payload: unknown) => this.handleSubscribe(socket, session, payload));
      socket.on('unsubscribe', (payload: unknown) => this.handleUnsubscribe(socket, session, payload));
      socket.on('getRooms', () => socket.emit('rooms', { rooms: [...session.subscriptions.keys()] }));
      socket.on('disconnect', () => {
        clearInterval(check);
        clearTimeout(expiry);
        this.sessions.delete(socket);
      });
      socket.on('error', error => {
        logger.error('Socket error', { socketId: socket.id, userId: socket.data.userId, error });
      });
    });
  }

  private getRoomName(payload: unknown): string | undefined {
    const room = typeof payload === 'string'
      ? payload
      : (payload as { room?: unknown } | null | undefined)?.room;
    return typeof room === 'string' && room.length > 0 ? room : undefined;
  }

  private async resolveScope(user: UserLocationContext): Promise<AccessScope | null> {
    if (user.role === 'SUPER_ADMIN') return null;
    const scope = await accessScopeResolver.resolve(user.id);
    if ((!user.companyId && !user.tenantId) || scope.all) {
      throw new Error('Invalid organization scope');
    }
    return scope;
  }

  private async resolveTarget(room: string, user: UserLocationContext, scope: AccessScope | null): Promise<RoomTarget | null> {
    const match = /^(site|area|device):(.+)$/.exec(room);
    if (!match) return null;

    const type = match[1] as RoomTarget['type'];
    const identifier = match[2];
    if (/^\d+$/.test(identifier)) {
      const id = Number(identifier);
      return id > 0 && id <= 2_147_483_647 ? { type, id } : null;
    }
    if (type !== 'site') return null;

    // Resolve display names inside the current organization. Ambiguous names require an ID.
    const sites = await prisma.site.findMany({
      where: {
        name: identifier,
        isActive: true,
        ...(scope && user.tenantId ? { tenantId: user.tenantId } : {}),
        ...(scope && user.companyId ? { tenant: { companyId: user.companyId } } : {}),
      },
      select: { id: true },
      take: 2,
    });
    return sites.length === 1 ? { type, id: sites[0].id } : null;
  }

  private async canSubscribe(user: UserLocationContext, scope: AccessScope | null, target: RoomTarget): Promise<boolean> {
    const tenantId = scope ? user.tenantId : null;
    const companyId = scope ? user.companyId : null;
    const allowsSite = (id: number) => !scope ||
      scope.operationalSiteIds === null || scope.operationalSiteIds.includes(id);

    if (target.type === 'device') {
      const device = await userLocationMappingRepository.getDeviceContext(target.id, tenantId, companyId);
      if (!device) return false;
      if (scope?.deviceIds != null) return scope.deviceIds.includes(device.id);
      return !scope || (device.siteId !== null && allowsSite(device.siteId));
    }

    // Site and area rooms carry data for every device inside them.
    if (scope && (scope.deviceIds !== null || scope.assetIds !== null)) return false;
    if (target.type === 'area') {
      const area = await userLocationMappingRepository.getPhysicalAreaContext(target.id, tenantId, companyId);
      return !!area && allowsSite(area.siteId);
    }
    if (!allowsSite(target.id)) return false;
    return !!await userLocationMappingRepository.getActiveSite(target.id, tenantId, companyId);
  }

  private async handleSubscribe(socket: Socket, session: SocketSession, payload: unknown): Promise<void> {
    const room = this.getRoomName(payload);
    if (!room) {
      socket.emit('error', { message: 'Invalid subscription payload' });
      return;
    }

    let user: UserLocationContext;
    try {
      ({ user } = await this.validateSession(session.token));
    } catch {
      socket.disconnect(true);
      return;
    }

    try {
      const scope = await this.resolveScope(user);
      const target = await this.resolveTarget(room, user, scope);
      if (!target || !await this.canSubscribe(user, scope, target)) {
        socket.emit('error', { message: 'Access denied' });
        return;
      }

      const snapshot = await this.getSnapshot(target, scope ? user : null);
      if (!socket.connected || Date.now() >= session.expiresAt) return;
      const previous = session.subscriptions.get(room);
      session.subscriptions.set(room, target);
      if (previous) this.leaveUnusedRoom(socket, session, previous);
      await socket.join(roomKey(target));
      if (!socket.connected || Date.now() >= session.expiresAt) {
        await socket.leave(roomKey(target));
        return;
      }

      socket.emit('subscribed', { room, timestamp: new Date().toISOString() });
      if (snapshot) socket.emit('snapshot', { room, data: snapshot });
    } catch (error) {
      logger.error('Socket subscription failed', { socketId: socket.id, error });
      socket.emit('error', { message: 'Failed to subscribe' });
    }
  }

  private handleUnsubscribe(socket: Socket, session: SocketSession, payload: unknown): void {
    const room = this.getRoomName(payload);
    if (!room) return;
    const target = session.subscriptions.get(room);
    session.subscriptions.delete(room);
    if (target) this.leaveUnusedRoom(socket, session, target);
    socket.emit('unsubscribed', { room, timestamp: new Date().toISOString() });
  }

  private leaveUnusedRoom(socket: Socket, session: SocketSession, target: RoomTarget): void {
    const key = roomKey(target);
    if (![...session.subscriptions.values()].some(subscription => roomKey(subscription) === key)) {
      void socket.leave(key);
    }
  }

  /**
   * Get snapshot for site, area, or device
   */
  private async getSnapshot({ type, id }: RoomTarget, owner: UserLocationContext | null): Promise<any> {
    const siteScope = {
      isActive: true,
      ...(owner?.tenantId ? { tenantId: owner.tenantId } : {}),
      ...(owner?.companyId ? { tenant: { companyId: owner.companyId } } : {}),
    };
    try {
      if (type === 'site') {
        const site = await prisma.site.findFirst({
          where: { id, ...siteScope },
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
          const fieldMappings = (device.profile?.fieldMappings || {}) as Record<string, any>;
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
          where: { id, isActive: true, site: siteScope },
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

        const devices = area.devices.filter(device => device.siteId === area.siteId).map((device: any) => {
          const liveFields = device.liveFields as Record<string, any> || {};
          const fieldMappings = (device.profile?.fieldMappings || {}) as Record<string, any>;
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
          where: { id, isActive: true, ...(owner ? { site: siteScope } : {}) },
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
      logger.error(`Snapshot error`, { type, id, error });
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
    siteId: number | null,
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
    if (siteId) {
      rooms.push(`site:${siteId}`);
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
    siteId: number | null,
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
    if (siteId) {
      rooms.push(`site:${siteId}`);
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

  /**
   * Disconnect clients and close Socket.IO within a time budget.
   */
  async close(timeoutMs = 5000): Promise<{ closed: boolean; timedOut: boolean }> {
    this.io.disconnectSockets(true);
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        new Promise<void>((resolve) => {
          this.io.close(() => resolve());
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Socket.IO close timed out after ${timeoutMs}ms`)), timeoutMs);
          timer.unref();
        }),
      ]);
      return { closed: true, timedOut: false };
    } catch {
      return { closed: false, timedOut: true };
    } finally {
      if (timer) clearTimeout(timer);
    }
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
