import { useEffect, useRef, useState } from 'react';

function getOrCreateClientId(): string {
  const key = 'studymath_presence_cid';
  try {
    const existing = sessionStorage.getItem(key);
    if (existing && /^[a-zA-Z0-9_-]{8,40}$/.test(existing)) return existing;
    const next = `v_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
    sessionStorage.setItem(key, next);
    return next;
  } catch {
    return `v_${Math.random().toString(36).slice(2, 12)}`;
  }
}

/**
 * Connects to the real-time WebSocket presence server (/presence-ws).
 * Strictly tracks real connected users — zero simulated counts or fake bots.
 */
export function useOnlinePresence(accessToken: string | null, initialCount = 0): number {
  const [onlineCount, setOnlineCount] = useState<number>(initialCount);
  const wsRef = useRef<WebSocket | null>(null);
  const tokenRef = useRef<string | null>(accessToken);
  tokenRef.current = accessToken;

  useEffect(() => {
    if (initialCount > 0) {
      setOnlineCount((prev) => (prev === 0 ? initialCount : prev));
    }
  }, [initialCount]);

  useEffect(() => {
    const clientId = getOrCreateClientId();
    let closed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const connect = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/presence-ws?cid=${encodeURIComponent(clientId)}`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        if (tokenRef.current) {
          ws.send(JSON.stringify({ type: 'identify', token: tokenRef.current, clientId }));
        } else {
          ws.send(JSON.stringify({ type: 'identify', clientId }));
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data || '')) as {
            type?: string;
            onlineCount?: number;
          };
          if (msg.type === 'presence:count' && typeof msg.onlineCount === 'number') {
            setOnlineCount(Math.max(0, msg.onlineCount));
          }
        } catch {
          // ignore malformed packet
        }
      };

      ws.onclose = () => {
        if (wsRef.current === ws) wsRef.current = null;
        if (!closed) {
          const delay = Math.min(10_000, 1000 * Math.pow(1.6, attempt++));
          reconnectTimer = setTimeout(connect, delay);
        }
      };

      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          // ignore
        }
      };
    };

    connect();

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      try {
        wsRef.current?.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    };
  }, []);

  // Re-identify socket whenever login/logout changes without reconnecting
  useEffect(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      const clientId = getOrCreateClientId();
      ws.send(JSON.stringify({ type: 'identify', token: accessToken || undefined, clientId }));
    }
  }, [accessToken]);

  return onlineCount;
}
