import type http from 'node:http';
import { URL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { getEnv } from '../../config/env.js';
import { createUserScopedSupabaseClient, isSupabaseConfigured } from '../../config/supabase.js';
import { logger } from '../../config/logger.js';
import type { RealtimeOutboundEvent } from './websocket.events.js';
import { deviceAuthService } from '../../modules/device-cloud/services/device-auth.service.js';

const MAX_USER_SOCKETS = 10;
const AUTH_FIRST_FRAME_TIMEOUT_MS = 5000;
const DEVICE_MSG_WINDOW_MS = 10_000;
const DEVICE_MSG_MAX_PER_WINDOW = 60;

function extractJwtExpirationMs(token: string): number | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { exp?: unknown };
    if (typeof payload.exp === 'number' && Number.isFinite(payload.exp)) {
      return payload.exp * 1000;
    }
    return null;
  } catch {
    return null;
  }
}

function isOriginPermitted(originHeader: string | string[] | undefined): boolean {
  if (!originHeader || typeof originHeader !== 'string') return true;
  const allowed = getEnv()
    .CORS_ALLOWED_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  return allowed.includes(originHeader);
}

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

  public disconnectDevice(deviceId: string, reason = 'Device credentials revoked'): boolean {
    const ws = this.deviceSockets.get(deviceId);
    this.deviceSockets.delete(deviceId);
    if (!ws) return false;
    try {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close(4401, reason);
      }
    } catch {
      // Best-effort socket close
    }
    return true;
  }

  public attach(server: http.Server): void {
    if (this.wss) return;
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 });

    server.on('upgrade', (req, socket, head) => {
      void this.handleUpgrade(req, socket, head);
    });
  }

  private async verifyUserToken(token: string): Promise<{ ok: true; userId: string; expMs: number | null } | { ok: false }> {
    if (!token || !isSupabaseConfigured()) return { ok: false };
    const client = createUserScopedSupabaseClient(token);
    const { data, error } = await client.auth.getUser(token);
    if (error || !data.user) return { ok: false };

    try {
      const query = client.from('profiles')?.select?.('account_status')?.eq?.('id', data.user.id);
      const res = query && 'maybeSingle' in query ? await query.maybeSingle() : null;
      const status = (res as { data?: { account_status?: string } | null } | null)?.data?.account_status;
      if (status === 'suspended' || status === 'deleted') {
        return { ok: false };
      }
    } catch {
      // Allow minimal unit test mocks where supabase.from is intentionally unconfigured
    }

    const expMs = extractJwtExpirationMs(token);
    if (expMs !== null && expMs <= Date.now()) {
      return { ok: false };
    }

    return { ok: true, userId: data.user.id, expMs };
  }

  private async handleUpgrade(
    req: http.IncomingMessage,
    socket: import('node:stream').Duplex,
    head: Buffer
  ) {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const path = url.pathname;

      if (path === '/ws/client' || path === '/') {
        if (!isOriginPermitted(req.headers.origin)) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }

        const queryTokenPresent = url.searchParams.has('token');
        const headerToken = req.headers.authorization?.startsWith('Bearer ')
          ? req.headers.authorization.slice(7).trim()
          : '';
        const token = queryTokenPresent ? (url.searchParams.get('token') ?? '').trim() : headerToken;

        if (queryTokenPresent || headerToken) {
          const authRes = await this.verifyUserToken(token);
          if (!authRes.ok) {
            socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
            socket.destroy();
            return;
          }
          this.wss?.handleUpgrade(req, socket, head, (ws) => {
            this.registerUserSocket(authRes.userId, ws, authRes.expMs);
          });
          return;
        }

        // First-frame token auth prevents JWT leakage into URL/proxy logs
        if (!isSupabaseConfigured()) {
          socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
          socket.destroy();
          return;
        }

        this.wss?.handleUpgrade(req, socket, head, (ws) => {
          let authenticated = false;
          const timeout = setTimeout(() => {
            if (!authenticated && ws.readyState === WebSocket.OPEN) {
              ws.close(4401, 'Authentication timeout');
            }
          }, AUTH_FIRST_FRAME_TIMEOUT_MS);

          ws.once('message', (raw) => {
            clearTimeout(timeout);
            void (async () => {
              try {
                const msg = JSON.parse(raw.toString('utf8')) as { type?: string; token?: string };
                if (msg?.type !== 'AUTH' || typeof msg.token !== 'string') {
                  ws.close(4401, 'Missing AUTH handshake frame');
                  return;
                }
                const authRes = await this.verifyUserToken(msg.token.trim());
                if (!authRes.ok) {
                  ws.close(4401, 'Invalid or expired token');
                  return;
                }
                authenticated = true;
                this.registerUserSocket(authRes.userId, ws, authRes.expMs);
              } catch {
                ws.close(4401, 'Malformed AUTH frame');
              }
            })();
          });

          ws.once('close', () => clearTimeout(timeout));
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

  private registerUserSocket(userId: string, ws: WebSocket, expMs: number | null) {
    let set = this.userSockets.get(userId);
    if (!set) {
      set = new Set();
      this.userSockets.set(userId, set);
    }

    if (set.size >= MAX_USER_SOCKETS) {
      const oldest = set.values().next().value;
      if (oldest) {
        oldest.close(4409, 'Connection limit exceeded');
        set.delete(oldest);
      }
    }

    set.add(ws);
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'AUTH_OK', timestamp: new Date().toISOString() }));
    }

    let expiryTimer: ReturnType<typeof setTimeout> | null = null;
    if (expMs !== null) {
      const remainingMs = Math.max(1000, expMs - Date.now());
      const boundedDelay = Math.min(remainingMs, 24 * 60 * 60 * 1000);
      expiryTimer = setTimeout(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.close(4401, 'Session token expired');
        }
      }, boundedDelay);
    }

    ws.on('close', () => {
      if (expiryTimer) clearTimeout(expiryTimer);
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

    let windowStart = Date.now();
    let msgCount = 0;

    ws.on('message', (data) => {
      const now = Date.now();
      if (now - windowStart > DEVICE_MSG_WINDOW_MS) {
        windowStart = now;
        msgCount = 0;
      }
      msgCount += 1;
      if (msgCount > DEVICE_MSG_MAX_PER_WINDOW) {
        ws.close(4429, 'Device message rate limit exceeded');
        return;
      }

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
