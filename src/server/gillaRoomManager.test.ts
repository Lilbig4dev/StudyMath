import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  GillaRoomManager,
  MAX_PLAYERS_PER_ROOM,
  MMW_ARENA_ROOM,
  MMW_COUNTDOWN_MS,
  MMW_LOBBY_ROOM,
  MODE_ALL_VOTED_CAP_MS,
  MODE_OVER_MS,
  MODE_VOTE_MS,
  SPLASH_READY_MS,
  serializeMonsterMode,
  serializeSplashMode,
} from './gillaRoomManager.ts';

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

  it('keeps players in the same lobby while strictly excluding Main Room players from Be The Monster count and starting rounds when 2 enter', () => {
    const mgr = new GillaRoomManager();
    const p1 = mgr.allocatePlayerId();
    const p2 = mgr.allocatePlayerId();
    let t = 1_000_000;

    mgr.joinRoom(p1, '', { deviceId: 'd1', name: 'P1' }, t);
    mgr.joinRoom(p2, '', { deviceId: 'd2', name: 'P2' }, t);

    // p1 in Base (Main Room), p2 in Be The Monster -> enough MUST be false
    mgr.setPlayerArea(p1, 'base', t);
    mgr.setPlayerArea(p2, 'monster', t);
    const room = mgr.getPlayerRoom(p1)!;
    assert.equal(room.code, 'PUB1');

    let wire = serializeMonsterMode(room, t);
    assert.equal(wire.enough, false);
    assert.deepEqual(wire.who, [p2]);
    assert.equal(wire.votes.length, 4);

    // p1 walks into Be The Monster (still same lobby PUB1) -> enough becomes true
    mgr.setPlayerArea(p1, 'monster', t);
    wire = serializeMonsterMode(room, t);
    assert.equal(wire.enough, true);
    assert.deepEqual(wire.who, [p1, p2]);

    // First vote starts 20s countdown
    mgr.castVote(p1, 'monster', 2, t);
    wire = serializeMonsterMode(room, t);
    assert.equal(wire.voteLeft, MODE_VOTE_MS);
    assert.equal(wire.votes[2], 1);

    // Second vote (all in mode voted) caps countdown to 3s so the round starts fast
    mgr.castVote(p2, 'monster', 2, t);
    wire = serializeMonsterMode(room, t);
    assert.equal(wire.voteLeft, MODE_ALL_VOTED_CAP_MS);
    assert.equal(wire.votes[2], 2);

    // Advance past countdown -> phase 1 hunt begins + knives spawn payload
    t += MODE_ALL_VOTED_CAP_MS + 10;
    const events = mgr.tickRoomModes(t);
    assert.equal(events.length, 1);
    assert.equal(events[0].modeChanged, true);
    assert.ok(events[0].knivesPayload);

    wire = serializeMonsterMode(room, t);
    assert.equal(wire.phase, 1);
    assert.equal(wire.map, 2);
    assert.ok(wire.huntLeft > 0);
    assert.equal(wire.players[String(wire.monster)], 3);

    // Knife pickup + 5 stabs defeat monster -> phase 2 over -> resets to phase 0
    const apeId = wire.monster === p1 ? p2 : p1;
    const knife = mgr.takeMonsterKnife(apeId, 0);
    assert.ok(knife);
    for (let s = 1; s <= 5; s++) {
      const stab = mgr.stabMonster(apeId, wire.monster, t);
      assert.ok(stab);
      assert.equal(stab.n, s);
      assert.equal(stab.monsterDown, s === 5);
    }

    wire = serializeMonsterMode(room, t);
    assert.equal(wire.phase, 2);
    assert.equal(wire.winner, 2);

    t += MODE_OVER_MS + 10;
    mgr.tickRoomModes(t);
    wire = serializeMonsterMode(room, t);
    assert.equal(wire.phase, 0);
    assert.equal(wire.enough, true);
  });

  it("isolates Don't Splash from Base/Monster and runs full round lifecycle with generated spots and sinking platforms", () => {
    const mgr = new GillaRoomManager();
    const p1 = mgr.allocatePlayerId();
    const p2 = mgr.allocatePlayerId();
    const p3 = mgr.allocatePlayerId();
    let t = 2_000_000;

    mgr.joinRoom(p1, '', { deviceId: 'd1' }, t);
    mgr.joinRoom(p2, '', { deviceId: 'd2' }, t);
    mgr.joinRoom(p3, '', { deviceId: 'd3' }, t);

    // p1 in base, p2 in monster, p3 in splash -> nobody has enough yet
    mgr.setPlayerArea(p1, 'base', t);
    mgr.setPlayerArea(p2, 'monster', t);
    mgr.setPlayerArea(p3, 'splash', t);

    const room = mgr.getPlayerRoom(p1)!;
    assert.equal(serializeSplashMode(room, t).who.length >= 2, false);
    assert.deepEqual(serializeSplashMode(room, t).who, [p3]);
    assert.equal(serializeMonsterMode(room, t).enough, false);

    // p1 moves from base into splash -> 2 in splash, vote timer activates
    mgr.setPlayerArea(p1, 'splash', t);
    mgr.castVote(p1, 'splash', 1, t);
    let splashWire = serializeSplashMode(room, t);
    assert.deepEqual(splashWire.who, [p1, p3]);
    assert.equal(splashWire.voteLeft, MODE_VOTE_MS);

    mgr.castVote(p3, 'splash', 1, t);
    splashWire = serializeSplashMode(room, t);
    assert.equal(splashWire.voteLeft, MODE_ALL_VOTED_CAP_MS);

    t += MODE_ALL_VOTED_CAP_MS + 10;
    mgr.tickRoomModes(t);
    splashWire = serializeSplashMode(room, t);
    assert.equal(splashWire.phase, 1); // get ready
    assert.equal(splashWire.round, 1);
    assert.ok(splashWire.spots.length > 20);

    t += SPLASH_READY_MS + 10;
    mgr.tickRoomModes(t);
    splashWire = serializeSplashMode(room, t);
    assert.equal(splashWire.phase, 2); // racing
    assert.ok(splashWire.phaseLeft > 0);

    // p1 reaches finish, p3 falls in water -> p1 wins game (1 survivor -> phase 4)
    mgr.markSplashThrough(p1, t);
    mgr.markSplashDied(p3, t);
    splashWire = serializeSplashMode(room, t);
    assert.equal(splashWire.phase, 4);
    assert.equal(splashWire.states[String(p1)], 2);
    assert.equal(splashWire.states[String(p3)], 4);
  });

  it('pairs Mod Menu Wars players across rooms into MMWLOBBY and MMW1 and caches player lastState', () => {
    const mgr = new GillaRoomManager();
    const p1 = mgr.allocatePlayerId();
    const p2 = mgr.allocatePlayerId();
    let t = 3_000_000;

    mgr.joinRoom(p1, '', { deviceId: 'd1' }, t);
    mgr.joinRoom(p2, 'PRIV9', { deviceId: 'd2' }, t);

    const sampleState = { h: [1, 2, 3, 0, 0, 0, 1], l: [0, 0, 0, 0, 0, 0, 1], r: [0, 0, 0, 0, 0, 0, 1] };
    mgr.setPlayerState(p1, sampleState);
    assert.deepEqual(mgr.getPlayer(p1)?.lastState, sampleState);

    const j1 = mgr.joinMmwQueue(p1, t);
    assert.equal(j1.targetRoomCode, MMW_LOBBY_ROOM);
    const j2 = mgr.joinMmwQueue(p2, t);
    assert.equal(j2.targetRoomCode, MMW_LOBBY_ROOM);

    mgr.joinRoom(p1, MMW_LOBBY_ROOM, { deviceId: 'd1' }, t);
    mgr.joinRoom(p2, MMW_LOBBY_ROOM, { deviceId: 'd2' }, t);

    let state = mgr.serializeMmwFor(p1, t);
    assert.equal(state.phase, 0);
    assert.equal(state.you, true);
    assert.equal(state.startsLeft, MMW_COUNTDOWN_MS);

    t += MMW_COUNTDOWN_MS + 10;
    const tick = mgr.tickMmw(t);
    assert.deepEqual(tick.moveToArena.sort((a, b) => a - b), [p1, p2]);
    state = mgr.serializeMmwFor(p1, t);
    assert.equal(state.phase, 1);
    assert.equal(state.room, MMW_ARENA_ROOM);
    assert.equal(state.you, true);

    mgr.joinRoom(p1, MMW_ARENA_ROOM, { deviceId: 'd1' }, t);
    const leave = mgr.leaveMmwQueue(p1, t);
    assert.equal(leave.returnRoomCode, '');
  });
});
