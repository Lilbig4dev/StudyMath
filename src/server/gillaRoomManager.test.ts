import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GillaRoomManager, MAX_PLAYERS_PER_ROOM } from './gillaRoomManager.ts';

describe('GillaRoomManager', () => {
  it('auto-joins players into the same public room when room code is empty', () => {
    const mgr = new GillaRoomManager();
    const p1 = mgr.allocatePlayerId();
    const p2 = mgr.allocatePlayerId();

    const r1 = mgr.joinRoom(p1, '', { deviceId: 'dev1', name: 'Alpha', color: '#ff0000' });
    assert.equal(r1.ok, true);
    if (!r1.ok) return;
    assert.equal(r1.room.code, 'PUB1');
    assert.equal(r1.room.isPublic, true);
    assert.equal(r1.peers.length, 0);

    const r2 = mgr.joinRoom(p2, '', { deviceId: 'dev2', name: 'Beta', color: '#00ff00' });
    assert.equal(r2.ok, true);
    if (!r2.ok) return;
    assert.equal(r2.room.code, 'PUB1');
    assert.equal(r2.room.isPublic, true);
    assert.equal(r2.peers.length, 1);
    assert.equal(r2.peers[0].name, 'Alpha');

    assert.deepEqual(mgr.getPublicRoomList(), [['PUB1', 2]]);
    assert.equal(mgr.getTotalOnlineCount(), 2);
  });

  it('creates private rooms that stay hidden from the public room list and allows friends to join by code', () => {
    const mgr = new GillaRoomManager();
    const p1 = mgr.allocatePlayerId();
    const p2 = mgr.allocatePlayerId();

    const pub = mgr.joinRoom(p1, '', { deviceId: 'dev1', name: 'Host' });
    assert.equal(pub.ok, true);

    const priv1 = mgr.joinRoom(p1, 'squad99', { deviceId: 'dev1', name: 'Host' });
    assert.equal(priv1.ok, true);
    if (!priv1.ok) return;
    assert.equal(priv1.room.code, 'SQUAD99');
    assert.equal(priv1.room.isPublic, false);
    assert.deepEqual(mgr.getPublicRoomList(), []);

    const priv2 = mgr.joinRoom(p2, 'SQUAD99', { deviceId: 'dev2', name: 'Friend' });
    assert.equal(priv2.ok, true);
    if (!priv2.ok) return;
    assert.equal(priv2.room.code, 'SQUAD99');
    assert.equal(priv2.room.isPublic, false);
    assert.equal(priv2.peers.length, 1);
    assert.equal(priv2.peers[0].name, 'Host');
    assert.deepEqual(mgr.getPublicRoomList(), []);
  });

  it('spills over into PUB2 once PUB1 reaches room capacity', () => {
    const mgr = new GillaRoomManager();
    for (let i = 0; i < MAX_PLAYERS_PER_ROOM; i++) {
      const id = mgr.allocatePlayerId();
      const res = mgr.joinRoom(id, '', { deviceId: `d${i}` });
      assert.equal(res.ok, true);
      if (res.ok) assert.equal(res.room.code, 'PUB1');
    }

    const overflowId = mgr.allocatePlayerId();
    const overflow = mgr.joinRoom(overflowId, '', { deviceId: 'd_overflow' });
    assert.equal(overflow.ok, true);
    if (!overflow.ok) return;
    assert.equal(overflow.room.code, 'PUB2');
    assert.equal(overflow.room.isPublic, true);

    assert.deepEqual(mgr.getPublicRoomList(), [
      ['PUB1', MAX_PLAYERS_PER_ROOM],
      ['PUB2', 1],
    ]);
  });

  it('switches cleanly from private back to public and cleans up empty rooms', () => {
    const mgr = new GillaRoomManager();
    const p1 = mgr.allocatePlayerId();
    const p2 = mgr.allocatePlayerId();

    mgr.joinRoom(p1, 'SECRET', { deviceId: 'd1' });
    mgr.joinRoom(p2, '', { deviceId: 'd2' });

    const backToPub = mgr.joinRoom(p1, '', { deviceId: 'd1' });
    assert.equal(backToPub.ok, true);
    if (!backToPub.ok) return;
    assert.equal(backToPub.room.code, 'PUB1');
    assert.equal(backToPub.previousRoom?.code, 'SECRET');
    assert.deepEqual(mgr.getPublicRoomList(), [['PUB1', 2]]);

    mgr.leaveRoom(p1);
    mgr.leaveRoom(p2);
    assert.deepEqual(mgr.getPublicRoomList(), []);
    assert.equal(mgr.getTotalOnlineCount(), 0);
  });
});
