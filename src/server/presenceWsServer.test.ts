import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket } from 'ws';
import { AuthStore } from './authStore.ts';
import {
  attachPresenceWebSocketServer,
  computeDistinctOnlineCount,
} from './presenceWsServer.ts';

function waitForCount(ws: WebSocket, expected: number, timeoutMs = 2500): Promise<number> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for onlineCount=${expected}`)), timeoutMs);
    const handler = (raw: WebSocket.RawData) => {
      try {
        const msg = JSON.parse(raw.toString('utf8')) as { type?: string; onlineCount?: number };
        if (msg.type === 'presence:count' && msg.onlineCount === expected) {
          clearTimeout(timer);
          ws.off('message', handler);
          resolve(msg.onlineCount);
        }
      } catch {
        // ignore
      }
    };
    ws.on('message', handler);
  });
}

describe('presenceWsServer', () => {
  it('deduplicates multiple tabs from the same user or visitor', () => {
    assert.equal(computeDistinctOnlineCount([]), 0);
    assert.equal(computeDistinctOnlineCount(['u:alice', 'u:alice']), 1);
    assert.equal(computeDistinctOnlineCount(['u:alice', 'u:bob', 'c:guest1']), 3);
  });

  it('broadcasts exact live online count on connect, identify, and disconnect', async () => {
    const server = http.createServer();
    const authStore = new AuthStore({ dataFilePath: '', ownerPasswordEnv: '' });
    const reg = await authStore.register({ username: 'Alice', password: 'password-123' });
    assert.equal(reg.ok, true);
    if (!reg.ok) return;

    const presence = attachPresenceWebSocketServer(server, authStore);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const url = `ws://127.0.0.1:${addr.port}/presence-ws`;

    const ws1 = new WebSocket(`${url}?cid=tabA`);
    assert.equal(await waitForCount(ws1, 1), 1);

    const ws2 = new WebSocket(`${url}?cid=tabB`);
    assert.equal(await waitForCount(ws1, 2), 2);
    assert.equal(presence.getOnlineCount(), 2);

    // Both identify as Alice -> deduplicated to 1 online user
    const pOne = waitForCount(ws1, 1);
    ws1.send(JSON.stringify({ type: 'identify', token: reg.token }));
    ws2.send(JSON.stringify({ type: 'identify', token: reg.token }));
    assert.equal(await pOne, 1);
    assert.equal(presence.getOnlineUserKeys().has('alice'), true);

    ws1.close();
    ws2.close();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(presence.getOnlineCount(), 0);

    presence.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
});
