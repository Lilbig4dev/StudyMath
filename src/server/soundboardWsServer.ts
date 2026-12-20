import type http from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { normalizeSoundboardResult, type SoundboardApiItem } from './soundboardApi.ts';
import type { CustomSoundPublic } from './soundboardStore.ts';

const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

export interface SoundboardWsHub {
  broadcastCustomAdded: (sound: CustomSoundPublic) => void;
  broadcastCustomDeleted: (id: string) => void;
  broadcastCustomTap: (id: string, taps: number) => void;
  close: () => void;
}

export function attachSoundboardWebSocketServer(httpServer: http.Server): SoundboardWsHub {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 32 * 1024,
  });

  const knownUpstreamRecentIds = new Set<number>();
  let seededUpstream = false;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let polling = false;

  const broadcast = (payload: unknown) => {
    const raw = JSON.stringify(payload);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        try {
          client.send(raw);
        } catch {
          // ignore
        }
      }
    }
  };

  const pollUpstreamRecent = async () => {
    if (polling || wss.clients.size === 0) return;
    polling = true;
    try {
      const upstream = await fetch('https://online-soundboard.com/api/action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': UA,
        },
        body: new URLSearchParams({
          action: 'get-video-data',
          filter: 'recent',
        }).toString(),
        signal: AbortSignal.timeout(10_000),
      });
      if (!upstream.ok) return;

      const parsed = (await upstream.json()) as { result?: unknown };
      const items: SoundboardApiItem[] = normalizeSoundboardResult(parsed.result);
      if (items.length === 0) return;

      if (!seededUpstream) {
        for (const item of items) {
          knownUpstreamRecentIds.add(item.id);
        }
        seededUpstream = true;
        return;
      }

      const fresh: SoundboardApiItem[] = [];
      for (const item of items) {
        if (!knownUpstreamRecentIds.has(item.id)) {
          fresh.push(item);
          knownUpstreamRecentIds.add(item.id);
        }
      }

      // Keep set bounded to latest 1000 IDs
      if (knownUpstreamRecentIds.size > 1000) {
        const dropCount = knownUpstreamRecentIds.size - 1000;
        let dropped = 0;
        for (const id of knownUpstreamRecentIds) {
          knownUpstreamRecentIds.delete(id);
          if (++dropped >= dropCount) break;
        }
      }

      if (fresh.length > 0 && wss.clients.size > 0) {
        broadcast({
          type: 'soundboard:upstream_new',
          sounds: fresh,
        });
      }
    } catch {
      // Transient upstream timeout/error; next tick retries cleanly
    } finally {
      polling = false;
    }
  };

  const ensurePollingStarted = () => {
    if (pollTimer) return;
    void pollUpstreamRecent();
    pollTimer = setInterval(() => {
      if (wss.clients.size === 0) {
        if (pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
        seededUpstream = false;
        knownUpstreamRecentIds.clear();
        return;
      }
      void pollUpstreamRecent();
    }, 10_000);
  };

  httpServer.on('upgrade', (req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    const pathname = (req.url || '/').split('?')[0];
    if (pathname !== '/soundboard-ws') return;

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws) => {
    ensurePollingStarted();
    ws.send(JSON.stringify({ type: 'soundboard:connected' }));
  });

  const keepAlive = setInterval(() => {
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        try {
          client.ping();
        } catch {
          // ignore
        }
      }
    }
  }, 25_000);

  return {
    broadcastCustomAdded(sound) {
      broadcast({ type: 'soundboard:custom_added', sound });
    },
    broadcastCustomDeleted(id) {
      broadcast({ type: 'soundboard:custom_deleted', id });
    },
    broadcastCustomTap(id, taps) {
      broadcast({ type: 'soundboard:custom_tap', id, taps });
    },
    close() {
      clearInterval(keepAlive);
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      wss.close();
    },
  };
}
