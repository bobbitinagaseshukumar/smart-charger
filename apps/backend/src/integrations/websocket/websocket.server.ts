import type http from 'node:http';
import { URL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { createUserScopedSupabaseClient, isSupabaseConfigured } from '../../config/supabase.js';
import { logger } from '../../config/logger.js';
import type { RealtimeOutboundEvent } from './websocket.events.js';
import { deviceAuthService } from '../../modules/device-cloud/services/device-auth.service.js';

export class SmartSwitchWebSocketGateway {
  private wss: WebSocketServer | null = null;
  private userSockets = new Map<string, Set<WebSocket>>();
  private deviceSockets = new Map<string, WebSocket>();
  private deviceMessageHandler: ((deviceId: string, raw: string) => Promise<void>) | null = null;
  private deviceConnectedHandler:
    | ((deviceId: string, ownerId: string | null, deviceIdentifier: string) => Promise<void>)
    | null = null;
  private deviceDisconnectedHandler:
    | ((deviceId: string, ownerId: string | null) => Promise<void>)
    | null = null;

  public onDeviceMessage(handler: (deviceId: string, raw: string) => Promise<void>) {
    this.deviceMessageHandler = handler;
  }

  public onDeviceConnected(
    handler: (deviceId: string, ownerId: string | null, deviceIdentifier: string) => Promise<void>
  ) {
    this.deviceConnectedHandler = handler;
  }

  public onDeviceDisconnected(handler: (deviceId: string, ownerId: string | null) => Promise<void>) {
    this.deviceDisconnectedHandler = handler;
  }

  public hasDeviceSocket(deviceId: string): boolean {
    const ws = this.deviceSockets.get(deviceId);
    return Boolean(ws && ws.readyState === WebSocket.OPEN);
  }

  public attach(server: http.Server): void {
    if (this.wss) return;
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 });

    server.on('upgrade', (req, socket, head) => {
      void this.handleUpgrade(req, socket, head);
    });
  }

  private async handleUpgrade(
    req: http.IncomingMessage,
    socket: import('node:stream').Duplex,
    head: Buffer
  ) {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const path = url.pathname;

      if (path === '/ws/client') {
        const token =
          url.searchParams.get('token') ??
          (req.headers.authorization?.startsWith('Bearer ')
            ? req.headers.authorization.slice(7).trim()
            : '');

        if (!token || !isSupabaseConfigured()) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }

        const client = createUserScopedSupabaseClient(token);
        const { data, error } = await client.auth.getUser(token);
        if (error || !data.user) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }

        const userId = data.user.id;
        this.wss?.handleUpgrade(req, socket, head, (ws) => {
          this.registerUserSocket(userId, ws);
        });
        return;
      }

      if (path === '/ws/device') {
        const deviceIdentifier = String(req.headers['x-device-id'] ?? '').trim();
        const timestamp = String(req.headers['x-device-timestamp'] ?? '').trim();
        const signature = String(req.headers['x-device-signature'] ?? '').trim();

        const tsMs = Number(timestamp);
        if (!isSupabaseConfigured()) {
          socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
          socket.destroy();
          return;
        }

        const authResult = await deviceAuthService.authenticateHandshake({
          deviceIdentifier,
          timestampMs: tsMs,
          signature,
        });

        if (!authResult.authenticated) {
          const status =
            authResult.reason === 'INVALID_TIMESTAMP' || authResult.reason === 'INVALID_SIGNATURE'
              ? '401 Unauthorized'
              : '403 Forbidden';
          socket.write(`HTTP/1.1 ${status}\r\n\r\n`);
          socket.destroy();
          return;
        }

        this.wss?.handleUpgrade(req, socket, head, (ws) => {
          this.registerDeviceSocket(
            authResult.deviceId,
            authResult.ownerId,
            authResult.deviceIdentifier,
            ws
          );
        });
        return;
      }

      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : 'ws_upgrade_err' }, 'WebSocket upgrade rejected');
      socket.destroy();
    }
  }

  private registerUserSocket(userId: string, ws: WebSocket) {
    let set = this.userSockets.get(userId);
    if (!set) {
      set = new Set();
      this.userSockets.set(userId, set);
    }
    set.add(ws);

    ws.on('close', () => {
      const current = this.userSockets.get(userId);
      current?.delete(ws);
      if (current && current.size === 0) {
        this.userSockets.delete(userId);
      }
    });
  }

  private registerDeviceSocket(
    deviceId: string,
    ownerId: string | null,
    deviceIdentifier: string,
    ws: WebSocket
  ) {
    const existing = this.deviceSockets.get(deviceId);
    if (existing && existing.readyState === WebSocket.OPEN) {
      existing.close(1000, 'Replaced by newer device session');
    }
    this.deviceSockets.set(deviceId, ws);

    if (this.deviceConnectedHandler) {
      void this.deviceConnectedHandler(deviceId, ownerId, deviceIdentifier);
    } else if (ownerId) {
      this.emitToUser(ownerId, {
        type: 'device.connected',
        deviceId,
        payload: { connection_type: 'wifi', connection_status: 'online' },
        timestamp: new Date().toISOString(),
      });
    }

    ws.on('message', (data) => {
      if (this.deviceMessageHandler) {
        void this.deviceMessageHandler(deviceId, data.toString('utf8'));
      }
    });

    ws.on('close', () => {
      if (this.deviceSockets.get(deviceId) === ws) {
        this.deviceSockets.delete(deviceId);
      }
      if (this.deviceDisconnectedHandler) {
        void this.deviceDisconnectedHandler(deviceId, ownerId);
      } else if (ownerId) {
        this.emitToUser(ownerId, {
          type: 'device.disconnected',
          deviceId,
          payload: { connection_status: 'offline' },
          timestamp: new Date().toISOString(),
        });
      }
    });
  }

  public emitToUser(userId: string, event: RealtimeOutboundEvent): void {
    const sockets = this.userSockets.get(userId);
    if (!sockets || sockets.size === 0) return;
    const serialized = JSON.stringify(event);
    for (const ws of sockets) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(serialized);
      }
    }
  }

  public sendToDevice(deviceId: string, envelope: Record<string, unknown>): boolean {
    const ws = this.deviceSockets.get(deviceId);
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    ws.send(JSON.stringify(envelope));
    return true;
  }

  public getMetrics() {
    return {
      connectedUsers: this.userSockets.size,
      connectedDevices: this.deviceSockets.size,
    };
  }

  public async close(): Promise<void> {
    if (!this.wss) return;
    for (const set of this.userSockets.values()) {
      for (const ws of set) ws.close(1001, 'Server shutting down');
    }
    for (const ws of this.deviceSockets.values()) {
      ws.close(1001, 'Server shutting down');
    }
    this.userSockets.clear();
    this.deviceSockets.clear();
    await new Promise<void>((resolve) => {
      this.wss?.close(() => resolve());
    });
    this.wss = null;
  }
}

export const websocketGateway = new SmartSwitchWebSocketGateway();
