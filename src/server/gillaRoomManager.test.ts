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

  it('keeps players in the same room while strictly isolating game modes from Main Room players', () => {
    const mgr = new GillaRoomManager();
    const t0 = 10_000;
    const p1 = mgr.allocatePlayerId();
    const p2 = mgr.allocatePlayerId();

    const j1 = mgr.joinRoom(p1, 'SQUAD99', { deviceId: 'dev1', name: 'P1' }, t0);
    const j2 = mgr.joinRoom(p2, 'SQUAD99', { deviceId: 'dev2', name: 'P2' }, t0 + 10);
    assert.equal(j1.ok && j2.ok, true);
    if (!j1.ok || !j2.ok) return;
    assert.equal(j1.room.code, 'SQUAD99');
    assert.equal(j2.room.code, 'SQUAD99');
    assert.equal(j2.peers.length, 1);
    assert.equal(j2.peers[0].id, p1);
    assert.equal(j1.room.monster.enough, false);

    // P1 steps into Be The Monster while P2 stays in Main Room (base):
    // Both stay in SQUAD99, but P2 in base does NOT count toward Monster -> enough=false
    const a1 = mgr.setPlayerArea(p1, 'monster', t0 + 20);
    assert.ok(a1);
    assert.equal(a1.room.code, 'SQUAD99');
    assert.equal(a1.room.monster.enough, false);
    assert.deepEqual(a1.room.monster.who, [p1]);

    // P2 stays in Main Room base -> still NOT counted
    mgr.setPlayerArea(p2, 'base', t0 + 25);
    assert.equal(mgr.getPlayerRoom(p2)?.code, 'SQUAD99');
    assert.equal(a1.room.monster.enough, false);

    // P2 also enters Be The Monster -> now 2 players inside monster -> enough=true!
    const a2 = mgr.setPlayerArea(p2, 'monster', t0 + 30);
    assert.ok(a2);
    assert.equal(a2.room.code, 'SQUAD99');
    assert.equal(a2.room.monster.enough, true);
    assert.deepEqual(a2.room.monster.who, [p1, p2]);

    // Voting starts countdown and launches Monster hunt
    const v1 = mgr.castVote(p1, 'monster', 1, t0 + 100);
    assert.ok(v1?.changed);
    assert.ok(v1.room.monster.voteEndsAt > t0 + 100);

    const tickStart = mgr.tickRoomModes(v1.room, v1.room.monster.voteEndsAt + 1);
    assert.equal(tickStart.monsterUpdated, true);
    assert.ok(tickStart.knivesStarted);
    assert.equal(v1.room.monster.phase, 1);
    assert.equal(v1.room.monster.map, 1);
    assert.deepEqual(Object.values(v1.room.monster.players).sort(), [1, 3]);

    // Ape gets caught -> monster wins (winner=1, phase=2)
    const apeId = Number(Object.entries(v1.room.monster.players).find(([, r]) => r === 1)?.[0]);
    const deadRes = mgr.markMonsterPlayerDead(apeId, t0 + 30_000);
    assert.ok(deadRes?.changed);
    assert.equal(v1.room.monster.phase, 2);
    assert.equal(v1.room.monster.winner, 1);

    // Walking back to Base keeps player in SQUAD99, but clears them from monster mode
    const back = mgr.setPlayerArea(p1, 'base', t0 + 35_000);
    assert.ok(back);
    assert.equal(back.room.code, 'SQUAD99');
    assert.equal(back.room.monster.enough, false);
    assert.deepEqual(back.room.monster.who, [p2]);
  });

  it('runs Don\'t Splash with players in the same room while excluding Main Room players', () => {
    const mgr = new GillaRoomManager();
    const t0 = 50_000;
    const p1 = mgr.allocatePlayerId();
    const p2 = mgr.allocatePlayerId();
    const p3 = mgr.allocatePlayerId();

    const j1 = mgr.joinRoom(p1, 'PUB1', { deviceId: 'd1' }, t0);
    const j2 = mgr.joinRoom(p2, 'PUB1', { deviceId: 'd2' }, t0 + 10);
    const j3 = mgr.joinRoom(p3, 'PUB1', { deviceId: 'd3' }, t0 + 15); // p3 stays in Main Room
    assert.equal(j1.ok && j2.ok && j3.ok, true);
    if (!j1.ok || !j2.ok || !j3.ok) return;

    mgr.setPlayerArea(p1, 'splash', t0 + 20);
    const s2 = mgr.setPlayerArea(p2, 'splash', t0 + 30);
    assert.ok(s2);
    assert.equal(s2.room.code, 'PUB1');

    assert.deepEqual(s2.room.splash.who, [p1, p2]); // p3 in Main Room (base) is excluded

    const sv1 = mgr.castVote(p1, 'splash', 0, t0 + 100);
    assert.ok(sv1?.changed);
    const sv2 = mgr.castVote(p2, 'splash', 2, t0 + 150);
    assert.ok(sv2?.changed);

    const readyTick = mgr.tickRoomModes(s2.room, s2.room.splash.voteEndsAt + 1);
    assert.equal(readyTick.splashUpdated, true);
    assert.equal(s2.room.splash.phase, 1);
    assert.ok(s2.room.splash.spots.length > 10);
    assert.equal(s2.room.splash.states[String(p1)], 1);
    assert.equal(s2.room.splash.states[String(p2)], 1);
    assert.equal(s2.room.splash.states[String(p3)], undefined);

    const raceTick = mgr.tickRoomModes(s2.room, s2.room.splash.phaseEndsAt + 1);
    assert.equal(raceTick.splashUpdated, true);
    assert.equal(s2.room.splash.phase, 2);

    mgr.markSplashThrough(p1, t0 + 10_000);
    mgr.markSplashDied(p2, t0 + 10_500);
    assert.equal(s2.room.splash.phase, 3);
  });

  it('pairs any 2 players across different rooms in dedicated Mod Menu Wars server', () => {
    const mgr = new GillaRoomManager();
    const t0 = 100_000;
    const p1 = mgr.allocatePlayerId();
    const p2 = mgr.allocatePlayerId();

    mgr.joinRoom(p1, 'PUB1', { deviceId: 'd1' }, t0);
    mgr.joinRoom(p2, 'SECRET', { deviceId: 'd2' }, t0);

    const q1 = mgr.joinMmwQueue(p1, t0 + 10);
    assert.equal(q1.moveToRoom, 'MMWLOBBY');
    assert.equal(mgr.serializeMmwForPlayer(p1, t0 + 10).startsLeft, 0);

    const q2 = mgr.joinMmwQueue(p2, t0 + 20);
    assert.equal(q2.moveToRoom, 'MMWLOBBY');
    assert.ok(mgr.serializeMmwForPlayer(p2, t0 + 20).startsLeft > 0);

    const tick = mgr.tickMmw(t0 + 6000);
    assert.equal(tick.changed, true);
    assert.deepEqual(tick.launchPlayerIds, [p1, p2]);
    assert.equal(tick.launchRoom, 'MMW1');
    assert.equal(mgr.serializeMmwForPlayer(p1, t0 + 6000).you, true);
  });

  it('caches each player transform state so newly joining peers see existing players immediately', () => {
    const mgr = new GillaRoomManager();
    const p1 = mgr.allocatePlayerId();
    const p2 = mgr.allocatePlayerId();

    mgr.joinRoom(p1, 'PUB1', { deviceId: 'd1', name: 'First' });
    const sampleState = { h: [1, 2, 3, 0, 0, 0, 1], l: [0, 1, 0, 0, 0, 0, 1], r: [0, 1, 0, 0, 0, 0, 1] };
    mgr.setPlayerState(p1, sampleState);

    const joinRes = mgr.joinRoom(p2, 'PUB1', { deviceId: 'd2', name: 'Second' });
    assert.equal(joinRes.ok, true);
    if (!joinRes.ok) return;
    assert.equal(joinRes.peers.length, 1);
    assert.deepEqual(joinRes.peers[0].lastState, sampleState);
  });
});
