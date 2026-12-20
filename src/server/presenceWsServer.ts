import type { Server as HttpServer } from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import type { AuthStore } from './authStore.ts';

interface PresenceClient {
  socketId: string;
  visitorKey: string;
  userKey: string | null;
  ws: WebSocket;
  alive: boolean;
}

export interface PresenceController {
  getOnlineCount: () => number;
  getOnlineUserKeys: () => Set<string>;
  close: () => void;
}

function safeSend(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // ignore closed socket race
    }
  }
}

function readCookieToken(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

/**
 * Pure presence counting helper exported for unit testing.
 * Deduplicates multiple tabs opened by the same authenticated user or visitor clientId.
 */
export function computeDistinctOnlineCount(visitorKeys: Iterable<string>): number {
  const unique = new Set<string>();
  for (const key of visitorKeys) {
    if (key) unique.add(key);
  }
  return unique.size;
}

/**
 * Attaches a real-time WebSocket presence tracker at /presence-ws.
 * Tracks strictly real connected sockets — zero simulated counts or timers.
 */
export function attachPresenceWebSocketServer(
  httpServer: HttpServer,
  authStore: AuthStore,
  sessionCookieName = 'studymath_session'
): PresenceController {
  const clients = new Map<string, PresenceClient>();
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 16 * 1024,
  });

  const getOnlineCount = () =>
    computeDistinctOnlineCount([...clients.values()].map((c) => c.visitorKey));

  const getOnlineUserKeys = () => {
    const set = new Set<string>();
    for (const c of clients.values()) {
      if (c.userKey) set.add(c.userKey);
    }
    return set;
  };

  const broadcastCount = () => {
    const payload = {
      type: 'presence:count',
      onlineCount: getOnlineCount(),
    };
    for (const c of clients.values()) {
      safeSend(c.ws, payload);
    }
  };

  // Detect stale/dropped TCP connections cleanly (protocol heartbeat only, never fakes users)
  const heartbeat = setInterval(() => {
    let changed = false;
    for (const [id, c] of clients.entries()) {
      if (!c.alive) {
        clients.delete(id);
        changed = true;
        try {
          c.ws.terminate();
        } catch {
          // ignore
        }
        continue;
      }
      c.alive = false;
      try {
        c.ws.ping();
      } catch {
        // ignore
      }
    }
    if (changed) broadcastCount();
  }, 30_000);
  heartbeat.unref?.();

  httpServer.on('upgrade', (req, socket, head) => {
    try {
      const parsed = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (parsed.pathname !== '/presence-ws') {
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws, req) => {
    const parsed = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const socketId = crypto.randomBytes(10).toString('hex');
    const cookieToken = readCookieToken(req.headers.cookie, sessionCookieName);
    const cookieUser = authStore.verifySession(cookieToken);

    const rawCid = (parsed.searchParams.get('cid') || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
    const initialVisitorKey = cookieUser
      ? `u:${cookieUser.userKey}`
      : rawCid
        ? `c:${rawCid}`
        : `s:${socketId}`;

    const client: PresenceClient = {
      socketId,
      visitorKey: initialVisitorKey,
      userKey: cookieUser ? cookieUser.userKey : null,
      ws,
      alive: true,
    };
    clients.set(socketId, client);
    broadcastCount();

    ws.on('pong', () => {
      client.alive = true;
    });

    ws.on('message', (raw) => {
      let msg: { type?: unknown; token?: unknown; clientId?: unknown };
      try {
        msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'ping') {
        safeSend(ws, { type: 'pong' });
        return;
      }

      if (msg.type === 'identify') {
        const token = typeof msg.token === 'string' ? msg.token : cookieToken;
        const verified = authStore.verifySession(token);
        const cid =
          typeof msg.clientId === 'string'
            ? msg.clientId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40)
            : '';

        const prevKey = client.visitorKey;
        if (verified) {
          client.userKey = verified.userKey;
          client.visitorKey = `u:${verified.userKey}`;
        } else {
          client.userKey = null;
          client.visitorKey = cid ? `c:${cid}` : `s:${client.socketId}`;
        }

        if (client.visitorKey !== prevKey) {
          broadcastCount();
        } else {
          safeSend(ws, { type: 'presence:count', onlineCount: getOnlineCount() });
        }
      }
    });

    ws.on('close', () => {
      if (clients.delete(socketId)) {
        broadcastCount();
      }
    });

    ws.on('error', () => {
      if (clients.delete(socketId)) {
        broadcastCount();
      }
    });
  });

  return {
    getOnlineCount,
    getOnlineUserKeys,
    close: () => {
      clearInterval(heartbeat);
      for (const c of clients.values()) {
        try {
          c.ws.close();
        } catch {
          // ignore
        }
      }
      clients.clear();
      wss.close();
    },
  };
}
