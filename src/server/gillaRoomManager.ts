export const MAX_PLAYERS_PER_ROOM = 10;
export const PUBLIC_ROOM_PREFIX = 'PUB';

export const MONSTER_MAP_COUNT = 4;
export const SPLASH_MAP_COUNT = 3;
export const MODE_VOTE_MS = 20_000;
export const MODE_ALL_VOTED_CAP_MS = 3_000;
export const MONSTER_HUNT_MS = 120_000;
export const MODE_OVER_MS = 6_000;
export const SPLASH_READY_MS = 5_000;
export const SPLASH_RESULTS_MS = 3_500;
export const SPLASH_MAX_ROUNDS = 7;

export const MMW_LOBBY_ROOM = 'MMWLOBBY';
export const MMW_ARENA_ROOM = 'MMW1';
export const MMW_COUNTDOWN_MS = 5_000;
export const MMW_ROUND_MS = 180_000;
export const MMW_OVER_MS = 3_500;

export type GillaArea = 'base' | 'monster' | 'splash' | 'traitor' | '';

export interface GillaPlayerProfile {
  id: number;
  deviceId: string;
  name: string;
  color: string;
  lv: number;
  cos: string[];
  title: string;
  mon: string;
  morph: string;
  inv: boolean;
  giant: boolean;
  muted: boolean;
  area: GillaArea;
  lastState: unknown | null;
}

export interface GillaMonsterModeState {
  phase: 0 | 1 | 2;
  map: number;
  round: number;
  votes: number[];
  votesBy: Record<string, number>;
  monster: number;
  lastMonsterId: number;
  players: Record<string, number>; // 1=alive ape, 2=dead/caught, 3=monster
  winner: number; // 0=none, 1=monster, 2=apes
  turns: number[];
  voteEndsAt: number;
  huntEndsAt: number;
  overEndsAt: number;
  knifeSeed: number;
  knivesTaken: Record<number, number>;
  stabs: number;
}

export interface GillaSplashModeState {
  phase: 0 | 1 | 2 | 3 | 4;
  map: number;
  round: number;
  starts: number;
  votes: number[];
  votesBy: Record<string, number>;
  states: Record<string, number>; // 1=racing, 2=through, 3=timed out, 4=died
  voteEndsAt: number;
  phaseEndsAt: number;
  spots: Array<[number, number, number, number]>;
  layouts: number;
  sinkAt: Record<number, number>;
}

export interface GillaRoom {
  code: string;
  isPublic: boolean;
  players: Map<number, GillaPlayerProfile>;
  doors: Record<number, boolean>;
  createdAt: number;
  monster: GillaMonsterModeState;
  splash: GillaSplashModeState;
}

export interface GillaMonsterWireState {
  m: 'monster';
  phase: number;
  map: number;
  round: number;
  votes: number[];
  votesBy: Record<string, number>;
  enough: boolean;
  monster: number;
  players: Record<string, number>;
  winner: number;
  turns: number[];
  voteLeft: number;
  huntLeft: number;
  overLeft: number;
  who: number[];
}

export interface GillaSplashWireState {
  m: 'splash';
  phase: number;
  map: number;
  round: number;
  starts: number;
  votes: number[];
  votesBy: Record<string, number>;
  states: Record<string, number>;
  voteLeft: number;
  phaseLeft: number;
  spots: Array<[number, number, number, number]>;
  layouts: number;
  who: number[];
  sink?: Record<string, number>;
}

export interface GillaWelcomeState {
  doors: Record<number, boolean>;
  monster: GillaMonsterWireState;
  splash: GillaSplashWireState;
}

export interface GillaMmwWireState {
  t: 'mmw';
  phase: 0 | 1 | 2;
  queue: number[];
  players: number[];
  room: string;
  round: number;
  you: boolean;
  startsLeft: number;
  endsLeft: number;
}

export interface JoinRoomResult {
  ok: true;
  room: GillaRoom;
  player: GillaPlayerProfile;
  peers: GillaPlayerProfile[];
  previousRoom: { code: string; remainingPeerIds: number[] } | null;
}

export interface JoinRoomError {
  ok: false;
  error: string;
}

export interface RoomTickEvents {
  room: GillaRoom;
  modeChanged: boolean;
  knivesPayload?: { t: 'knives'; round: number; map: number; seed: number; taken: Record<number, number> };
}

export interface MmwTickResult {
  changed: boolean;
  moveToLobby: number[];
  moveToArena: number[];
  moveToPublic: number[];
}

// Pool rects from Gilla's GillaSplashDirector local coordinate frame (relative to [-150, 0, -60])
export const SPLASH_POOL_RECTS: Array<{ x: number; z: number; width: number; height: number; startX: number; endX: number }> = [
  { x: -42, z: 9.5, width: 84, height: 112, startX: 0, endX: 17 },
  { x: -25, z: 153.5, width: 84, height: 112, startX: 17, endX: 1 },
  { x: -41, z: 297.5, width: 84, height: 112, startX: 1, endX: 0 },
];

export function raceSecondsForRound(round: number): number {
  return Math.max(30, 58 - Math.max(0, round - 1) * 4);
}

export function generateSplashSpots(round: number, mapIndex: number, seed: number): Array<[number, number, number, number]> {
  const pool = SPLASH_POOL_RECTS[(Math.max(1, round) - 1) % SPLASH_POOL_RECTS.length];
  let s = ((seed | 0) + round * 7919 + mapIndex * 104729) >>> 0 || 1;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  const spots: Array<[number, number, number, number]> = [];
  const zMin = pool.z + 6;
  const zMax = pool.z + pool.height - 6;
  const span = zMax - zMin;
  const steps = 15 + Math.min(round, 5);

  // Main guaranteed crossing chain across the pool (with safe keeper islands at key intervals)
  const lanes = [-1, 0, 1];
  for (const lane of lanes) {
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const baseCenter = pool.startX + (pool.endX - pool.startX) * t;
      const laneOffset = lane * (9 + rand() * 5);
      const jitterX = (rand() - 0.5) * 4.2;
      const x = Math.max(pool.x + 6, Math.min(pool.x + pool.width - 6, baseCenter + laneOffset + jitterX));
      const z = zMin + t * span + (rand() - 0.5) * 1.8;
      // Keeper (non-sinking) platforms appear in early/late spots or randomly; earlier rounds have bigger pads
      const isSafe = i === 0 || i === steps || i % 5 === 0;
      const kind = isSafe
        ? [17, 16, 15, 20][Math.floor(rand() * 4)] // splash_K30..K80 (non-sinking)
        : round <= 2
          ? [3, 4, 5, 7, 9][Math.floor(rand() * 5)] // larger S50..S80, R47, R58
          : [1, 2, 3, 6, 7, 11][Math.floor(rand() * 6)]; // tighter S30..S50, R35, R47, B8
      const yaw = Math.round((rand() - 0.5) * 30);
      spots.push([kind, Math.round(x * 100) / 100, Math.round(z * 100) / 100, yaw]);
    }
  }

  return spots;
}

export function sanitizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 12);
}

export function sanitizePlayerName(raw: unknown, fallbackId: number): string {
  if (typeof raw !== 'string') return `APE${fallbackId}`;
  const cleaned = raw.replace(/[^A-Za-z0-9 _-]/g, '').trim().slice(0, 16);
  return cleaned || `APE${fallbackId}`;
}

export function sanitizeColorHex(raw: unknown): string {
  if (typeof raw !== 'string') return '#3caaff';
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return `#${trimmed}`;
  return '#3caaff';
}

export function sanitizeCosmetics(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === 'string' && item.length <= 48)
    .slice(0, 16);
}

export function sanitizeArea(raw: unknown): GillaArea {
  if (raw === 'base' || raw === 'monster' || raw === 'splash' || raw === 'traitor') return raw;
  return '';
}

function createEmptyMonsterMode(): GillaMonsterModeState {
  return {
    phase: 0,
    map: -1,
    round: 0,
    votes: new Array(MONSTER_MAP_COUNT).fill(0),
    votesBy: {},
    monster: 0,
    lastMonsterId: 0,
    players: {},
    winner: 0,
    turns: [],
    voteEndsAt: 0,
    huntEndsAt: 0,
    overEndsAt: 0,
    knifeSeed: 1,
    knivesTaken: {},
    stabs: 0,
  };
}

function createEmptySplashMode(): GillaSplashModeState {
  return {
    phase: 0,
    map: -1,
    round: 0,
    starts: 0,
    votes: new Array(SPLASH_MAP_COUNT).fill(0),
    votesBy: {},
    states: {},
    voteEndsAt: 0,
    phaseEndsAt: 0,
    spots: [],
    layouts: 0,
    sinkAt: {},
  };
}

export function getAreaPlayerIds(room: GillaRoom, area: 'monster' | 'splash'): number[] {
  const ids: number[] = [];
  for (const player of room.players.values()) {
    if (player.area === area) ids.push(player.id);
  }
  ids.sort((a, b) => a - b);
  return ids;
}

export function serializeMonsterMode(room: GillaRoom, now = Date.now()): GillaMonsterWireState {
  const m = room.monster;
  const who = getAreaPlayerIds(room, 'monster');
  return {
    m: 'monster',
    phase: m.phase,
    map: m.map,
    round: m.round,
    votes: [...m.votes],
    votesBy: { ...m.votesBy },
    enough: who.length >= 2,
    monster: m.monster,
    players: { ...m.players },
    winner: m.winner,
    turns: [...m.turns],
    voteLeft: m.voteEndsAt > now ? Math.max(0, m.voteEndsAt - now) : 0,
    huntLeft: m.huntEndsAt > now ? Math.max(0, m.huntEndsAt - now) : 0,
    overLeft: m.overEndsAt > now ? Math.max(0, m.overEndsAt - now) : 0,
    who,
  };
}

export function serializeSplashMode(room: GillaRoom, now = Date.now()): GillaSplashWireState {
  const s = room.splash;
  const who = getAreaPlayerIds(room, 'splash');
  const sink: Record<string, number> = {};
  for (const [idx, startedAt] of Object.entries(s.sinkAt)) {
    const age = now - startedAt;
    if (age >= 0 && age <= 25_000) {
      sink[idx] = age;
    }
  }
  return {
    m: 'splash',
    phase: s.phase,
    map: s.map,
    round: s.round,
    starts: s.starts,
    votes: [...s.votes],
    votesBy: { ...s.votesBy },
    states: { ...s.states },
    voteLeft: s.voteEndsAt > now ? Math.max(0, s.voteEndsAt - now) : 0,
    phaseLeft: s.phaseEndsAt > now ? Math.max(0, s.phaseEndsAt - now) : 0,
    spots: s.spots,
    layouts: s.layouts,
    who,
    ...(Object.keys(sink).length > 0 ? { sink } : {}),
  };
}

export function createInitialRoomState(roomOrDoors: GillaRoom | Record<number, boolean>, now = Date.now()): GillaWelcomeState {
  if ('code' in roomOrDoors && 'players' in roomOrDoors) {
    return {
      doors: { ...roomOrDoors.doors },
      monster: serializeMonsterMode(roomOrDoors, now),
      splash: serializeSplashMode(roomOrDoors, now),
    };
  }
  return {
    doors: { ...roomOrDoors },
    monster: {
      m: 'monster',
      phase: 0,
      map: -1,
      round: 0,
      votes: new Array(MONSTER_MAP_COUNT).fill(0),
      votesBy: {},
      enough: false,
      monster: 0,
      players: {},
      winner: 0,
      turns: [],
      voteLeft: 0,
      huntLeft: 0,
      overLeft: 0,
      who: [],
    },
    splash: {
      m: 'splash',
      phase: 0,
      map: -1,
      round: 0,
      starts: 0,
      votes: new Array(SPLASH_MAP_COUNT).fill(0),
      votesBy: {},
      states: {},
      voteLeft: 0,
      phaseLeft: 0,
      spots: [],
      layouts: 0,
      who: [],
    },
  };
}

function pickWinningMap(votes: number[], votesBy: Record<string, number>, mapCount: number): number {
  let maxVotes = -1;
  let best: number[] = [];
  for (let i = 0; i < mapCount; i++) {
    const count = votes[i] || 0;
    if (count > maxVotes) {
      maxVotes = count;
      best = [i];
    } else if (count === maxVotes) {
      best.push(i);
    }
  }
  if (best.length === 0) return 0;
  if (best.length === 1) return best[0];
  // Tie-break deterministically using first matching vote or random among tied
  const votedOrder = Object.values(votesBy);
  const tiedFirst = votedOrder.find((m) => best.includes(m));
  return tiedFirst !== undefined ? tiedFirst : best[0];
}

/**
 * Server-authoritative room, player & game-mode manager for Gilla multiplayer.
 * - Players stay in their chosen lobby (PUB1, PUB2, or private room code) so friends always stay together.
 * - Be The Monster & Don't Splash strictly isolate participation (`who` & `enough`) by each player's active `area`
 *   so players standing in the Main Room (`base`) are never counted toward another mode's 2-player gate.
 * - Mod Menu Wars (`mmw`) pairs players across rooms into MMWLOBBY -> MMW1.
 */
export class GillaRoomManager {
  private nextPlayerId = 1;
  private rooms = new Map<string, GillaRoom>();
  private playerToRoom = new Map<number, string>();
  private deviceAccounts = new Map<string, { accountId: number; data: Record<string, unknown> }>();
  private nextAccountId = 1001;

  private mmw = {
    phase: 0 as 0 | 1 | 2,
    queue: new Set<number>(),
    players: new Set<number>(),
    returnRoom: new Map<number, string>(),
    round: 0,
    startsAt: 0,
    endsAt: 0,
    overEndsAt: 0,
  };

  allocatePlayerId(): number {
    return this.nextPlayerId++;
  }

  getOrCreateAccount(deviceId: string): { accountId: number; data: Record<string, unknown> } {
    const cleanId = deviceId && /^[a-zA-Z0-9_-]{4,64}$/.test(deviceId) ? deviceId : `anon_${this.nextAccountId}`;
    let entry = this.deviceAccounts.get(cleanId);
    if (!entry) {
      if (this.deviceAccounts.size >= 2000) {
        const oldest = this.deviceAccounts.keys().next().value;
        if (oldest) this.deviceAccounts.delete(oldest);
      }
      entry = { accountId: this.nextAccountId++, data: {} };
      this.deviceAccounts.set(cleanId, entry);
    }
    return entry;
  }

  saveAccountData(deviceId: string, incoming: unknown): void {
    if (!deviceId || !incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return;
    const account = this.getOrCreateAccount(deviceId);
    const entries = Object.entries(incoming as Record<string, unknown>).slice(0, 64);
    for (const [k, v] of entries) {
      if (/^gilla\.[a-zA-Z0-9_.-]{1,40}$/.test(k)) {
        const serialized = JSON.stringify(v);
        if (serialized && serialized.length <= 8192) {
          account.data[k] = v;
        }
      }
    }
  }

  private isPublicRoomCode(code: string): boolean {
    return /^PUB\d{1,3}$/.test(code);
  }

  private pickOrCreatePublicRoom(): GillaRoom {
    const publicRooms = [...this.rooms.values()]
      .filter((r) => r.isPublic && r.players.size < MAX_PLAYERS_PER_ROOM)
      .sort((a, b) => b.players.size - a.players.size || a.code.localeCompare(b.code));

    if (publicRooms.length > 0) {
      return publicRooms[0];
    }

    let num = 1;
    while (this.rooms.has(`${PUBLIC_ROOM_PREFIX}${num}`)) {
      num++;
    }
    const code = `${PUBLIC_ROOM_PREFIX}${num}`;
    const room: GillaRoom = {
      code,
      isPublic: true,
      players: new Map(),
      doors: {},
      createdAt: Date.now(),
      monster: createEmptyMonsterMode(),
      splash: createEmptySplashMode(),
    };
    this.rooms.set(code, room);
    return room;
  }

  private getOrCreateNamedRoom(code: string): GillaRoom {
    const existing = this.rooms.get(code);
    if (existing) return existing;

    const isPublic = this.isPublicRoomCode(code);
    const room: GillaRoom = {
      code,
      isPublic,
      players: new Map(),
      doors: {},
      createdAt: Date.now(),
      monster: createEmptyMonsterMode(),
      splash: createEmptySplashMode(),
    };
    this.rooms.set(code, room);
    return room;
  }

  getAllRooms(): GillaRoom[] {
    return [...this.rooms.values()];
  }

  joinRoom(
    playerId: number,
    requestedCodeRaw: unknown,
    profileInput: {
      deviceId: string;
      name?: unknown;
      color?: unknown;
      lv?: unknown;
      cos?: unknown;
      mon?: unknown;
      title?: string;
    },
    now = Date.now()
  ): JoinRoomResult | JoinRoomError {
    const requestedCode = sanitizeRoomCode(requestedCodeRaw);
    const currentRoomCode = this.playerToRoom.get(playerId);
    const existingPlayer = currentRoomCode
      ? this.rooms.get(currentRoomCode)?.players.get(playerId)
      : undefined;

    let targetRoom: GillaRoom;
    if (!requestedCode) {
      if (currentRoomCode) {
        const cur = this.rooms.get(currentRoomCode);
        if (cur && cur.isPublic) {
          targetRoom = cur;
        } else {
          targetRoom = this.pickOrCreatePublicRoom();
        }
      } else {
        targetRoom = this.pickOrCreatePublicRoom();
      }
    } else {
      targetRoom = this.getOrCreateNamedRoom(requestedCode);
    }

    if (!targetRoom.players.has(playerId) && targetRoom.players.size >= MAX_PLAYERS_PER_ROOM) {
      return { ok: false, error: 'ROOM IS FULL' };
    }

    let previousRoom: { code: string; remainingPeerIds: number[] } | null = null;
    if (currentRoomCode && currentRoomCode !== targetRoom.code) {
      const oldRoom = this.rooms.get(currentRoomCode);
      if (oldRoom) {
        oldRoom.players.delete(playerId);
        this.handlePlayerRemovedFromRoomModes(oldRoom, playerId, now);
        const remainingPeerIds = [...oldRoom.players.keys()];
        previousRoom = { code: oldRoom.code, remainingPeerIds };
        if (oldRoom.players.size === 0) {
          this.rooms.delete(oldRoom.code);
        }
      }
    }

    const player: GillaPlayerProfile = {
      id: playerId,
      deviceId: profileInput.deviceId || existingPlayer?.deviceId || '',
      name:
        profileInput.name !== undefined
          ? sanitizePlayerName(profileInput.name, playerId)
          : existingPlayer?.name || `APE${playerId}`,
      color:
        profileInput.color !== undefined
          ? sanitizeColorHex(profileInput.color)
          : existingPlayer?.color || '#3caaff',
      lv:
        typeof profileInput.lv === 'number' && Number.isFinite(profileInput.lv)
          ? Math.max(1, Math.min(999, Math.floor(profileInput.lv)))
          : existingPlayer?.lv || 1,
      cos:
        profileInput.cos !== undefined
          ? sanitizeCosmetics(profileInput.cos)
          : existingPlayer?.cos || [],
      title: profileInput.title !== undefined ? profileInput.title : existingPlayer?.title || '',
      mon:
        typeof profileInput.mon === 'string' && profileInput.mon.length <= 24
          ? profileInput.mon
          : existingPlayer?.mon || 'Grinner',
      morph: existingPlayer?.morph || '',
      inv: existingPlayer?.inv || false,
      giant: existingPlayer?.giant || false,
      muted: existingPlayer?.muted || false,
      area: currentRoomCode === targetRoom.code && existingPlayer ? existingPlayer.area : '',
      lastState: currentRoomCode === targetRoom.code && existingPlayer ? existingPlayer.lastState : null,
    };

    const peers = [...targetRoom.players.values()].filter((p) => p.id !== playerId);
    targetRoom.players.set(playerId, player);
    this.playerToRoom.set(playerId, targetRoom.code);
    this.recomputeRoomModes(targetRoom, now);

    return {
      ok: true,
      room: targetRoom,
      player,
      peers,
      previousRoom,
    };
  }

  leaveRoom(playerId: number, now = Date.now()): { roomCode: string; remainingPeerIds: number[] } | null {
    this.mmw.queue.delete(playerId);
    this.mmw.players.delete(playerId);
    this.mmw.returnRoom.delete(playerId);

    const roomCode = this.playerToRoom.get(playerId);
    if (!roomCode) return null;
    this.playerToRoom.delete(playerId);

    const room = this.rooms.get(roomCode);
    if (!room) return null;

    room.players.delete(playerId);
    this.handlePlayerRemovedFromRoomModes(room, playerId, now);
    const remainingPeerIds = [...room.players.keys()];
    if (room.players.size === 0) {
      this.rooms.delete(roomCode);
    }

    return { roomCode, remainingPeerIds };
  }

  getPlayerRoom(playerId: number): GillaRoom | null {
    const code = this.playerToRoom.get(playerId);
    if (!code) return null;
    return this.rooms.get(code) || null;
  }

  getPlayer(playerId: number): GillaPlayerProfile | null {
    const room = this.getPlayerRoom(playerId);
    return room?.players.get(playerId) || null;
  }

  setPlayerState(playerId: number, state: unknown): GillaRoom | null {
    const room = this.getPlayerRoom(playerId);
    if (!room) return null;
    const player = room.players.get(playerId);
    if (!player) return null;
    player.lastState = state;
    return room;
  }

  updatePlayerProfile(
    playerId: number,
    patch: { name?: unknown; color?: unknown; lv?: unknown; cos?: unknown; mon?: unknown; title?: string }
  ): GillaPlayerProfile | null {
    const player = this.getPlayer(playerId);
    if (!player) return null;
    if (patch.name !== undefined) player.name = sanitizePlayerName(patch.name, playerId);
    if (patch.color !== undefined) player.color = sanitizeColorHex(patch.color);
    if (typeof patch.lv === 'number' && Number.isFinite(patch.lv)) {
      player.lv = Math.max(1, Math.min(999, Math.floor(patch.lv)));
    }
    if (patch.cos !== undefined) player.cos = sanitizeCosmetics(patch.cos);
    if (typeof patch.mon === 'string' && patch.mon.length <= 24) player.mon = patch.mon;
    if (patch.title !== undefined) player.title = patch.title;
    return player;
  }

  setDoorState(playerId: number, doorIndex: number, open: boolean): GillaRoom | null {
    const room = this.getPlayerRoom(playerId);
    if (!room || !Number.isInteger(doorIndex) || doorIndex < 0 || doorIndex > 500) return null;
    room.doors[doorIndex] = Boolean(open);
    return room;
  }

  // ---------------------------------------------------------------------------
  // Game Mode State Machines (Be The Monster + Don't Splash)
  // ---------------------------------------------------------------------------

  private handlePlayerRemovedFromRoomModes(room: GillaRoom, playerId: number, now: number): void {
    const key = String(playerId);
    const m = room.monster;
    delete m.votesBy[key];
    if (m.phase === 1) {
      if (m.monster === playerId) {
        m.players[key] = 2;
        this.finishMonsterHunt(room, 2, now);
      } else if (m.players[key] === 1) {
        m.players[key] = 2;
        this.checkMonsterHuntEnd(room, now);
      }
    }

    const s = room.splash;
    delete s.votesBy[key];
    if (s.phase === 1 || s.phase === 2) {
      if (s.states[key] === 1) {
        s.states[key] = 4;
        this.checkSplashRaceEnd(room, now);
      }
    }

    this.recomputeRoomModes(room, now);
  }

  private recomputeRoomModes(room: GillaRoom, now: number): boolean {
    let changed = false;

    // 1. Monster voting tally + 2-player gate (strictly area === 'monster')
    const monsterWho = new Set(getAreaPlayerIds(room, 'monster'));
    const m = room.monster;
    if (m.phase === 0) {
      const nextVotes = new Array(MONSTER_MAP_COUNT).fill(0);
      for (const [uid, mapIdx] of Object.entries(m.votesBy)) {
        if (!monsterWho.has(Number(uid)) || mapIdx < 0 || mapIdx >= MONSTER_MAP_COUNT) {
          delete m.votesBy[uid];
          changed = true;
        } else {
          nextVotes[mapIdx]++;
        }
      }
      if (JSON.stringify(nextVotes) !== JSON.stringify(m.votes)) {
        m.votes = nextVotes;
        changed = true;
      }
      const hasVotes = Object.keys(m.votesBy).length > 0;
      const enough = monsterWho.size >= 2;
      if (!enough || !hasVotes) {
        if (m.voteEndsAt !== 0) {
          m.voteEndsAt = 0;
          changed = true;
        }
      } else {
        if (m.voteEndsAt === 0) {
          m.voteEndsAt = now + MODE_VOTE_MS;
          changed = true;
        }
        const allVoted = [...monsterWho].every((id) => m.votesBy[String(id)] !== undefined);
        if (allVoted && m.voteEndsAt > now + MODE_ALL_VOTED_CAP_MS) {
          m.voteEndsAt = now + MODE_ALL_VOTED_CAP_MS;
          changed = true;
        }
      }
    }

    // 2. Splash voting tally + 2-player gate (strictly area === 'splash')
    const splashWho = new Set(getAreaPlayerIds(room, 'splash'));
    const s = room.splash;
    if (s.phase === 0) {
      const nextVotes = new Array(SPLASH_MAP_COUNT).fill(0);
      for (const [uid, mapIdx] of Object.entries(s.votesBy)) {
        if (!splashWho.has(Number(uid)) || mapIdx < 0 || mapIdx >= SPLASH_MAP_COUNT) {
          delete s.votesBy[uid];
          changed = true;
        } else {
          nextVotes[mapIdx]++;
        }
      }
      if (JSON.stringify(nextVotes) !== JSON.stringify(s.votes)) {
        s.votes = nextVotes;
        changed = true;
      }
      const hasVotes = Object.keys(s.votesBy).length > 0;
      const enough = splashWho.size >= 2;
      if (!enough || !hasVotes) {
        if (s.voteEndsAt !== 0) {
          s.voteEndsAt = 0;
          changed = true;
        }
      } else {
        if (s.voteEndsAt === 0) {
          s.voteEndsAt = now + MODE_VOTE_MS;
          changed = true;
        }
        const allVoted = [...splashWho].every((id) => s.votesBy[String(id)] !== undefined);
        if (allVoted && s.voteEndsAt > now + MODE_ALL_VOTED_CAP_MS) {
          s.voteEndsAt = now + MODE_ALL_VOTED_CAP_MS;
          changed = true;
        }
      }
    }

    return changed;
  }

  setPlayerArea(playerId: number, rawArea: unknown, now = Date.now()): { room: GillaRoom; changed: boolean } | null {
    const room = this.getPlayerRoom(playerId);
    if (!room) return null;
    const player = room.players.get(playerId);
    if (!player) return null;
    const nextArea = sanitizeArea(rawArea);
    if (player.area === nextArea) return { room, changed: false };
    player.area = nextArea;
    this.recomputeRoomModes(room, now);
    return { room, changed: true };
  }

  castVote(playerId: number, modeRaw: unknown, mapRaw: unknown, now = Date.now()): { room: GillaRoom; modeChanged: 'monster' | 'splash' | null } | null {
    const room = this.getPlayerRoom(playerId);
    if (!room) return null;
    const player = room.players.get(playerId);
    if (!player) return null;

    const mapIdx = Number(mapRaw);
    if (!Number.isInteger(mapIdx) || mapIdx < 0) return null;

    if (modeRaw === 'monster' && mapIdx < MONSTER_MAP_COUNT) {
      if (room.monster.phase !== 0) return null;
      // Ensure player is tracked in monster area if voting from monster lobby
      if (player.area !== 'monster') player.area = 'monster';
      room.monster.votesBy[String(playerId)] = mapIdx;
      this.recomputeRoomModes(room, now);
      return { room, modeChanged: 'monster' };
    }

    if (modeRaw === 'splash' && mapIdx < SPLASH_MAP_COUNT) {
      if (room.splash.phase !== 0) return null;
      if (player.area !== 'splash') player.area = 'splash';
      room.splash.votesBy[String(playerId)] = mapIdx;
      this.recomputeRoomModes(room, now);
      return { room, modeChanged: 'splash' };
    }

    return null;
  }

  private startMonsterHunt(room: GillaRoom, now: number): { t: 'knives'; round: number; map: number; seed: number; taken: Record<number, number> } | null {
    const who = getAreaPlayerIds(room, 'monster');
    if (who.length < 2) {
      room.monster.voteEndsAt = 0;
      room.monster.votesBy = {};
      room.monster.votes = new Array(MONSTER_MAP_COUNT).fill(0);
      return null;
    }

    const m = room.monster;
    const winningMap = pickWinningMap(m.votes, m.votesBy, MONSTER_MAP_COUNT);
    const candidates = who.filter((id) => id !== m.lastMonsterId);
    const pool = candidates.length > 0 ? candidates : who;
    const monsterId = pool[m.round % pool.length];

    m.phase = 1;
    m.map = winningMap;
    m.round += 1;
    m.monster = monsterId;
    m.lastMonsterId = monsterId;
    m.winner = 0;
    m.players = {};
    for (const id of who) {
      m.players[String(id)] = id === monsterId ? 3 : 1;
    }
    m.turns = [...m.turns.slice(-7), monsterId];
    m.voteEndsAt = 0;
    m.huntEndsAt = now + MONSTER_HUNT_MS;
    m.overEndsAt = 0;
    m.knivesTaken = {};
    m.stabs = 0;
    m.knifeSeed = ((m.knifeSeed * 1664525 + 1013904223 + now) >>> 0) || 1337;

    return {
      t: 'knives',
      round: m.round,
      map: m.map,
      seed: m.knifeSeed,
      taken: {},
    };
  }

  private finishMonsterHunt(room: GillaRoom, winner: 1 | 2, now: number): void {
    const m = room.monster;
    if (m.phase !== 1) return;
    m.phase = 2;
    m.winner = winner;
    m.huntEndsAt = 0;
    m.overEndsAt = now + MODE_OVER_MS;
  }

  private checkMonsterHuntEnd(room: GillaRoom, now: number): boolean {
    const m = room.monster;
    if (m.phase !== 1) return false;
    const aliveApes = Object.values(m.players).filter((role) => role === 1).length;
    if (aliveApes === 0) {
      this.finishMonsterHunt(room, 1, now);
      return true;
    }
    return false;
  }

  markMonsterPlayerDead(playerId: number, now = Date.now()): { room: GillaRoom; modeChanged: boolean } | null {
    const room = this.getPlayerRoom(playerId);
    if (!room) return null;
    const m = room.monster;
    if (m.phase !== 1) return { room, modeChanged: false };
    const key = String(playerId);
    if (m.players[key] === 1) {
      m.players[key] = 2;
      this.checkMonsterHuntEnd(room, now);
      return { room, modeChanged: true };
    }
    if (m.monster === playerId) {
      m.players[key] = 2;
      this.finishMonsterHunt(room, 2, now);
      return { room, modeChanged: true };
    }
    return { room, modeChanged: false };
  }

  takeMonsterKnife(playerId: number, knifeIndexRaw: unknown): { room: GillaRoom; k: number; by: number } | null {
    const room = this.getPlayerRoom(playerId);
    if (!room || room.monster.phase !== 1) return null;
    const k = Number(knifeIndexRaw);
    if (!Number.isInteger(k) || k < 0 || k > 64) return null;
    if (room.monster.knivesTaken[k] !== undefined) return null;
    room.monster.knivesTaken[k] = playerId;
    return { room, k, by: playerId };
  }

  stabMonster(
    byPlayerId: number,
    targetIdRaw: unknown,
    now = Date.now()
  ): { room: GillaRoom; targetId: number; n: number; monsterDown: boolean } | null {
    const room = this.getPlayerRoom(byPlayerId);
    if (!room || room.monster.phase !== 1) return null;
    const m = room.monster;
    const targetId = Number(targetIdRaw) || m.monster;
    if (!m.monster || targetId !== m.monster || byPlayerId === m.monster) return null;
    m.stabs += 1;
    const monsterDown = m.stabs >= 5;
    if (monsterDown) {
      m.players[String(m.monster)] = 2;
      this.finishMonsterHunt(room, 2, now);
    }
    return { room, targetId: m.monster, n: m.stabs, monsterDown };
  }

  private startSplashRound(room: GillaRoom, round: number, mapIndex: number, now: number): void {
    const s = room.splash;
    const aliveIds = round === 1
      ? getAreaPlayerIds(room, 'splash')
      : Object.entries(s.states)
          .filter(([, st]) => st === 1 || st === 2)
          .map(([id]) => Number(id))
          .filter((id) => room.players.has(id));

    if (aliveIds.length === 0) {
      this.resetSplashToVote(room, now);
      return;
    }

    s.phase = 1;
    s.map = mapIndex;
    s.round = round;
    s.starts += 1;
    s.voteEndsAt = 0;
    s.phaseEndsAt = now + SPLASH_READY_MS;
    s.states = {};
    for (const id of aliveIds) {
      s.states[String(id)] = 1;
    }
    s.sinkAt = {};
    s.layouts += 1;
    s.spots = generateSplashSpots(round, mapIndex, room.createdAt + s.layouts * 97);
  }

  private resetSplashToVote(room: GillaRoom, now: number): void {
    room.splash.phase = 0;
    room.splash.map = -1;
    room.splash.round = 0;
    room.splash.votes = new Array(SPLASH_MAP_COUNT).fill(0);
    room.splash.votesBy = {};
    room.splash.states = {};
    room.splash.voteEndsAt = 0;
    room.splash.phaseEndsAt = 0;
    room.splash.spots = [];
    room.splash.sinkAt = {};
    this.recomputeRoomModes(room, now);
  }

  private finishSplashRace(room: GillaRoom, now: number): void {
    const s = room.splash;
    for (const [id, st] of Object.entries(s.states)) {
      if (st === 1) s.states[id] = 3; // timed out
    }
    const survivors = Object.values(s.states).filter((st) => st === 2).length;
    if (survivors <= 1 || s.round >= SPLASH_MAX_ROUNDS) {
      s.phase = 4; // game over
      s.phaseEndsAt = now + MODE_OVER_MS;
    } else {
      s.phase = 3; // round results -> next round
      s.phaseEndsAt = now + SPLASH_RESULTS_MS;
    }
  }

  private checkSplashRaceEnd(room: GillaRoom, now: number): boolean {
    const s = room.splash;
    if (s.phase !== 2) return false;
    const anyStillRacing = Object.values(s.states).some((st) => st === 1);
    if (!anyStillRacing) {
      this.finishSplashRace(room, now);
      return true;
    }
    return false;
  }

  markSplashThrough(playerId: number, now = Date.now()): { room: GillaRoom; changed: boolean } | null {
    const room = this.getPlayerRoom(playerId);
    if (!room) return null;
    const s = room.splash;
    if (s.phase !== 2) return { room, changed: false };
    const key = String(playerId);
    if (s.states[key] === 1) {
      s.states[key] = 2;
      this.checkSplashRaceEnd(room, now);
      return { room, changed: true };
    }
    return { room, changed: false };
  }

  markSplashDied(playerId: number, now = Date.now()): { room: GillaRoom; changed: boolean } | null {
    const room = this.getPlayerRoom(playerId);
    if (!room) return null;
    const s = room.splash;
    if (s.phase !== 1 && s.phase !== 2) return { room, changed: false };
    const key = String(playerId);
    if (s.states[key] === 1) {
      s.states[key] = 4;
      if (s.phase === 2) {
        this.checkSplashRaceEnd(room, now);
      }
      return { room, changed: true };
    }
    return { room, changed: false };
  }

  markSplashPlatformStood(playerId: number, platformIdxRaw: unknown, now = Date.now()): { room: GillaRoom; index: number } | null {
    const room = this.getPlayerRoom(playerId);
    if (!room) return null;
    const s = room.splash;
    if (s.phase !== 2 || s.round <= 1) return null;
    const idx = Number(platformIdxRaw);
    if (!Number.isInteger(idx) || idx < 0 || idx > 500) return null;
    if (s.sinkAt[idx] !== undefined && now - s.sinkAt[idx] < 12_000) return null;
    s.sinkAt[idx] = now;
    return { room, index: idx };
  }

  tickRoomModes(now = Date.now()): RoomTickEvents[] {
    const events: RoomTickEvents[] = [];
    for (const room of this.rooms.values()) {
      let modeChanged = false;
      let knivesPayload: RoomTickEvents['knivesPayload'];

      // Monster mode transitions
      const m = room.monster;
      if (m.phase === 0 && m.voteEndsAt > 0 && now >= m.voteEndsAt) {
        const knives = this.startMonsterHunt(room, now);
        modeChanged = true;
        if (knives) knivesPayload = knives;
      } else if (m.phase === 1 && m.huntEndsAt > 0 && now >= m.huntEndsAt) {
        this.finishMonsterHunt(room, 2, now);
        modeChanged = true;
      } else if (m.phase === 2 && m.overEndsAt > 0 && now >= m.overEndsAt) {
        m.phase = 0;
        m.map = -1;
        m.votes = new Array(MONSTER_MAP_COUNT).fill(0);
        m.votesBy = {};
        m.monster = 0;
        m.players = {};
        m.winner = 0;
        m.voteEndsAt = 0;
        m.huntEndsAt = 0;
        m.overEndsAt = 0;
        m.knivesTaken = {};
        m.stabs = 0;
        this.recomputeRoomModes(room, now);
        modeChanged = true;
      }

      // Splash mode transitions
      const s = room.splash;
      if (s.phase === 0 && s.voteEndsAt > 0 && now >= s.voteEndsAt) {
        const who = getAreaPlayerIds(room, 'splash');
        if (who.length >= 2) {
          const winningMap = pickWinningMap(s.votes, s.votesBy, SPLASH_MAP_COUNT);
          this.startSplashRound(room, 1, winningMap, now);
        } else {
          s.voteEndsAt = 0;
          s.votes = new Array(SPLASH_MAP_COUNT).fill(0);
          s.votesBy = {};
        }
        modeChanged = true;
      } else if (s.phase === 1 && s.phaseEndsAt > 0 && now >= s.phaseEndsAt) {
        s.phase = 2;
        s.phaseEndsAt = now + raceSecondsForRound(s.round) * 1000;
        modeChanged = true;
      } else if (s.phase === 2 && s.phaseEndsAt > 0 && now >= s.phaseEndsAt) {
        this.finishSplashRace(room, now);
        modeChanged = true;
      } else if (s.phase === 3 && s.phaseEndsAt > 0 && now >= s.phaseEndsAt) {
        this.startSplashRound(room, s.round + 1, s.map < 0 ? 0 : s.map, now);
        modeChanged = true;
      } else if (s.phase === 4 && s.phaseEndsAt > 0 && now >= s.phaseEndsAt) {
        this.resetSplashToVote(room, now);
        modeChanged = true;
      }

      if (modeChanged || knivesPayload) {
        events.push({ room, modeChanged, knivesPayload });
      }
    }
    return events;
  }

  // ---------------------------------------------------------------------------
  // Mod Menu Wars (Global cross-room pod queue -> MMWLOBBY -> MMW1)
  // ---------------------------------------------------------------------------

  serializeMmwFor(playerId: number, now = Date.now()): GillaMmwWireState {
    const queue = [...this.mmw.queue];
    const players = [...this.mmw.players];
    const inQueue = this.mmw.queue.has(playerId);
    const inRound = this.mmw.players.has(playerId);
    return {
      t: 'mmw',
      phase: this.mmw.phase,
      queue,
      players,
      room: MMW_ARENA_ROOM,
      round: this.mmw.round,
      you: this.mmw.phase === 1 ? inRound : inQueue,
      startsLeft: this.mmw.phase === 0 && this.mmw.startsAt > now ? this.mmw.startsAt - now : 0,
      endsLeft: this.mmw.phase === 1 && this.mmw.endsAt > now ? this.mmw.endsAt - now : 0,
    };
  }

  joinMmwQueue(playerId: number, now = Date.now()): { targetRoomCode: string | null; changed: boolean } {
    if (this.mmw.phase === 1 && this.mmw.players.has(playerId)) {
      return { targetRoomCode: MMW_ARENA_ROOM, changed: false };
    }
    const curRoom = this.getPlayerRoom(playerId);
    if (curRoom && curRoom.code !== MMW_LOBBY_ROOM && curRoom.code !== MMW_ARENA_ROOM) {
      this.mmw.returnRoom.set(playerId, curRoom.isPublic ? '' : curRoom.code);
    }
    this.mmw.queue.add(playerId);
    if (this.mmw.phase === 0 && this.mmw.queue.size >= 2 && this.mmw.startsAt === 0) {
      this.mmw.startsAt = now + MMW_COUNTDOWN_MS;
    }
    return {
      targetRoomCode: curRoom?.code === MMW_LOBBY_ROOM ? null : MMW_LOBBY_ROOM,
      changed: true,
    };
  }

  leaveMmwQueue(playerId: number, now = Date.now()): { returnRoomCode: string | null; changed: boolean } {
    const wasInQueue = this.mmw.queue.delete(playerId);
    const wasInRound = this.mmw.players.delete(playerId);
    const savedReturn = this.mmw.returnRoom.get(playerId) ?? '';
    this.mmw.returnRoom.delete(playerId);

    if (this.mmw.phase === 0 && this.mmw.queue.size < 2) {
      this.mmw.startsAt = 0;
    } else if (this.mmw.phase === 1 && this.mmw.players.size < 2) {
      this.mmw.phase = 2;
      this.mmw.endsAt = 0;
      this.mmw.overEndsAt = now + MMW_OVER_MS;
    }

    const curRoom = this.getPlayerRoom(playerId);
    const shouldReturn = curRoom?.code === MMW_LOBBY_ROOM || curRoom?.code === MMW_ARENA_ROOM;
    return {
      returnRoomCode: shouldReturn ? savedReturn : null,
      changed: wasInQueue || wasInRound || shouldReturn,
    };
  }

  tickMmw(now = Date.now()): MmwTickResult {
    const result: MmwTickResult = {
      changed: false,
      moveToLobby: [],
      moveToArena: [],
      moveToPublic: [],
    };

    if (this.mmw.phase === 0 && this.mmw.startsAt > 0 && now >= this.mmw.startsAt) {
      if (this.mmw.queue.size >= 2) {
        this.mmw.phase = 1;
        this.mmw.round += 1;
        this.mmw.players = new Set(this.mmw.queue);
        this.mmw.queue.clear();
        this.mmw.startsAt = 0;
        this.mmw.endsAt = now + MMW_ROUND_MS;
        result.moveToArena = [...this.mmw.players];
        result.changed = true;
      } else {
        this.mmw.startsAt = 0;
        result.changed = true;
      }
    } else if (this.mmw.phase === 1 && (this.mmw.players.size < 2 || (this.mmw.endsAt > 0 && now >= this.mmw.endsAt))) {
      this.mmw.phase = 2;
      this.mmw.endsAt = 0;
      this.mmw.overEndsAt = now + MMW_OVER_MS;
      result.changed = true;
    } else if (this.mmw.phase === 2 && this.mmw.overEndsAt > 0 && now >= this.mmw.overEndsAt) {
      this.mmw.phase = 0;
      this.mmw.overEndsAt = 0;
      result.moveToPublic = [...this.mmw.players];
      this.mmw.players.clear();
      if (this.mmw.queue.size >= 2) {
        this.mmw.startsAt = now + MMW_COUNTDOWN_MS;
      }
      result.changed = true;
    }

    return result;
  }

  /**
   * Returns public rooms sorted busiest-first as [code, playerCount] tuples,
   * matching Gilla's GillaOS terminal `osRooms` format. Private & internal MMW rooms are hidden.
   */
  getPublicRoomList(): Array<[string, number]> {
    return [...this.rooms.values()]
      .filter((r) => r.isPublic && r.players.size > 0)
      .sort((a, b) => b.players.size - a.players.size || a.code.localeCompare(b.code))
      .map((r) => [r.code, r.players.size]);
  }

  getTotalOnlineCount(): number {
    let total = 0;
    for (const room of this.rooms.values()) {
      total += room.players.size;
    }
    return total;
  }

  getMonsterOwners(room: GillaRoom): Record<number, number> {
    const firstPeerId = [...room.players.keys()].sort((a, b) => a - b)[0];
    if (!firstPeerId) return {};
    const owners: Record<number, number> = {};
    for (let i = 0; i < 8; i++) {
      owners[i] = firstPeerId;
    }
    return owners;
  }
}
