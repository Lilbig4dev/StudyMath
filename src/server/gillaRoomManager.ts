export const MAX_PLAYERS_PER_ROOM = 10;
export const PUBLIC_ROOM_PREFIX = 'PUB';

export type GillaArea = '' | 'base' | 'monster' | 'splash' | 'traitor';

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
}

export interface GillaMonsterModeState {
  phase: 0 | 1 | 2;
  map: number;
  round: number;
  votes: [number, number, number, number];
  votesBy: Record<string, number>;
  enough: boolean;
  monster: number;
  players: Record<string, number>;
  winner: number;
  turns: number[];
  voteEndsAt: number;
  huntEndsAt: number;
  overEndsAt: number;
  who: number[];
  knifeSeed: number;
  knivesTaken: Record<number, number>;
  monsterStabs: number;
  lastStabAt: number;
}

export interface GillaSplashModeState {
  phase: 0 | 1 | 2 | 3 | 4;
  map: number;
  round: number;
  starts: number;
  votes: [number, number, number];
  votesBy: Record<string, number>;
  states: Record<string, number>;
  voteEndsAt: number;
  phaseEndsAt: number;
  spots: Array<[number, number, number, number]>;
  layouts: number;
  who: number[];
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
  phase: number;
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
  previousRoom: { code: string; remainingPeerIds: number[]; remainingRoom: GillaRoom } | null;
}

export interface JoinRoomError {
  ok: false;
  error: string;
}

export const MONSTER_MAP_COUNT = 4;
export const SPLASH_MAP_COUNT = 3;
export const VOTE_DURATION_MS = 20_000;
export const ALL_VOTED_CAP_MS = 3_000;
export const MONSTER_HUNT_MS = 120_000;
export const MODE_OVER_MS = 6_000;
export const SPLASH_READY_MS = 5_000;
export const SPLASH_ROUND_OVER_MS = 4_000;
export const MMW_COUNTDOWN_MS = 5_000;
export const MMW_ROUND_MS = 180_000;

export function sanitizeArea(raw: unknown): GillaArea {
  if (raw === 'base' || raw === 'monster' || raw === 'splash' || raw === 'traitor') return raw;
  return '';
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

export function createMonsterModeState(): GillaMonsterModeState {
  return {
    phase: 0,
    map: -1,
    round: 0,
    votes: [0, 0, 0, 0],
    votesBy: {},
    enough: false,
    monster: 0,
    players: {},
    winner: 0,
    turns: [],
    voteEndsAt: 0,
    huntEndsAt: 0,
    overEndsAt: 0,
    who: [],
    knifeSeed: 0,
    knivesTaken: {},
    monsterStabs: 0,
    lastStabAt: 0,
  };
}

export function createSplashModeState(): GillaSplashModeState {
  return {
    phase: 0,
    map: -1,
    round: 0,
    starts: 0,
    votes: [0, 0, 0],
    votesBy: {},
    states: {},
    voteEndsAt: 0,
    phaseEndsAt: 0,
    spots: [],
    layouts: 0,
    who: [],
    sinkAt: {},
  };
}

export function serializeMonsterMode(room: GillaRoom, now = Date.now()): GillaMonsterWireState {
  const m = room.monster;
  return {
    m: 'monster',
    phase: m.phase,
    map: m.map,
    round: m.round,
    votes: [...m.votes],
    votesBy: { ...m.votesBy },
    enough: m.enough,
    monster: m.monster,
    players: { ...m.players },
    winner: m.winner,
    turns: [...m.turns],
    voteLeft: m.voteEndsAt > now ? m.voteEndsAt - now : 0,
    huntLeft: m.huntEndsAt > now ? m.huntEndsAt - now : 0,
    overLeft: m.overEndsAt > now ? m.overEndsAt - now : 0,
    who: [...m.who],
  };
}

export function serializeSplashMode(room: GillaRoom, now = Date.now()): GillaSplashWireState {
  const s = room.splash;
  const sink: Record<string, number> = {};
  for (const [k, at] of Object.entries(s.sinkAt)) {
    const age = Math.max(0, now - at);
    if (age < 15_000) sink[k] = age;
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
    voteLeft: s.voteEndsAt > now ? s.voteEndsAt - now : 0,
    phaseLeft: s.phaseEndsAt > now ? s.phaseEndsAt - now : 0,
    spots: s.spots.map((spot) => [...spot] as [number, number, number, number]),
    layouts: s.layouts,
    who: [...s.who],
    ...(Object.keys(sink).length > 0 ? { sink } : {}),
  };
}

export function createInitialRoomState(room: GillaRoom, now = Date.now()): GillaWelcomeState {
  return {
    doors: { ...room.doors },
    monster: serializeMonsterMode(room, now),
    splash: serializeSplashMode(room, now),
  };
}

const SPLASH_POOL_RECTS = [
  { x: -42, zStart: 9.5, width: 84, length: 112, startX: 0 },
  { x: -25, zStart: 153.5, width: 84, length: 112, startX: 17 },
  { x: -41, zStart: 297.5, width: 84, length: 112, startX: 1 },
];

export function raceSecondsForRound(round: number): number {
  return Math.max(40, 90 - 10 * Math.max(round - 1, 0));
}

export function generateSplashSpots(
  mapIdx: number,
  levelIndex: number,
  seed: number
): Array<[number, number, number, number]> {
  const pool = SPLASH_POOL_RECTS[levelIndex % SPLASH_POOL_RECTS.length];
  let rng = (seed >>> 0) || 1;
  const nextRand = () => {
    rng = (rng * 1664525 + 1013904223) >>> 0;
    return rng / 4294967296;
  };

  // kindModels indices from map.json:
  // 0..5: S20..S80, 6..9: R35..R58, 10..13: B6..B12, 14..20: K30..K80 (non-sinking), 21..27: L/KL
  const narrowKinds = [0, 1, 10, 11, 6, 8];
  const bigKinds = [3, 4, 5, 12, 13, 7, 9];
  const mixedKinds = [1, 2, 3, 6, 7, 10, 11, 12];
  const checkpointKinds = [14, 15, 16, 17];
  const poolKinds = mapIdx === 1 ? narrowKinds : mapIdx === 2 ? bigKinds : mixedKinds;

  const spots: Array<[number, number, number, number]> = [];
  const lanes = [-1, 0, 1];
  const zMin = pool.zStart + 5;
  const zMax = pool.zStart + pool.length - 5;
  const stepZ = mapIdx === 1 ? 6.8 : 7.5;
  let row = 0;

  for (let z = zMin; z <= zMax; z += stepZ) {
    const isCheckpointRow = row > 0 && row % 5 === 0;
    for (const lane of lanes) {
      if (row > 0 && lane !== 0 && nextRand() < 0.3) continue;
      const laneOffset = lane * (mapIdx === 1 ? 9 : 11);
      const jitterX = (nextRand() - 0.5) * 4.5;
      const x = Math.max(
        pool.x + 8,
        Math.min(pool.x + pool.width - 8, pool.startX + laneOffset + jitterX)
      );
      const kindList = isCheckpointRow ? checkpointKinds : poolKinds;
      const kind = kindList[Math.floor(nextRand() * kindList.length)];
      const yaw = Math.round((nextRand() - 0.5) * 40);
      spots.push([kind, Math.round(x * 100) / 100, Math.round(z * 100) / 100, yaw]);
    }
    row++;
  }
  return spots;
}

/**
 * Server-authoritative room & player manager for Gilla multiplayer.
 * Supports:
 * - Auto-joining the busiest available public room (PUB1, PUB2, ...) when code is empty
 * - Joining any specific public room by code (PUB1, PUB2, ...)
 * - Creating/joining private rooms using any custom room code (hidden from public room list)
 */
export class GillaRoomManager {
  private nextPlayerId = 1;
  private rooms = new Map<string, GillaRoom>();
  private playerToRoom = new Map<number, string>();
  private deviceAccounts = new Map<string, { accountId: number; data: Record<string, unknown> }>();
  private nextAccountId = 1001;
  private mmwPhase: 0 | 1 | 2 = 0;
  private mmwRound = 0;
  private mmwRoom = '';
  private mmwQueue: number[] = [];
  private mmwPlayers: number[] = [];
  private mmwStartsAt = 0;
  private mmwEndsAt = 0;
  private mmwOverEndsAt = 0;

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

  private isAutoModeRoutedRoom(code: string): boolean {
    return /^(PUB|MONSTER|SPLASH)\d{1,3}$/.test(code);
  }

  pickOrCreatePoolRoomCode(prefix: 'PUB' | 'MONSTER' | 'SPLASH'): string {
    const pattern = new RegExp(`^${prefix}\\d{1,3}$`);
    const existing = [...this.rooms.values()]
      .filter((r) => pattern.test(r.code) && r.players.size < MAX_PLAYERS_PER_ROOM)
      .sort((a, b) => b.players.size - a.players.size || a.code.localeCompare(b.code));

    if (existing.length > 0) {
      return existing[0].code;
    }

    let num = 1;
    while (this.rooms.has(`${prefix}${num}`)) {
      num++;
    }
    return `${prefix}${num}`;
  }

  private pickOrCreatePublicRoom(): GillaRoom {
    const code = this.pickOrCreatePoolRoomCode(PUBLIC_ROOM_PREFIX);
    return this.getOrCreateNamedRoom(code);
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
      monster: createMonsterModeState(),
      splash: createSplashModeState(),
    };
    this.rooms.set(code, room);
    return room;
  }

  getAllRooms(): GillaRoom[] {
    return [...this.rooms.values()];
  }

  private recomputeVotes<N extends number>(
    votesBy: Record<string, number>,
    validPlayerIds: Set<number>,
    mapCount: N
  ): number[] {
    const counts = new Array(mapCount).fill(0);
    for (const [idStr, mapIdx] of Object.entries(votesBy)) {
      const id = Number(idStr);
      if (!validPlayerIds.has(id) || !Number.isInteger(mapIdx) || mapIdx < 0 || mapIdx >= mapCount) {
        delete votesBy[idStr];
        continue;
      }
      counts[mapIdx]++;
    }
    return counts;
  }

  private pickWinningMap(votes: number[]): number {
    let bestCount = -1;
    let bestIndices: number[] = [];
    for (let i = 0; i < votes.length; i++) {
      if (votes[i] > bestCount) {
        bestCount = votes[i];
        bestIndices = [i];
      } else if (votes[i] === bestCount) {
        bestIndices.push(i);
      }
    }
    if (bestCount <= 0 || bestIndices.length === 0) return 0;
    return bestIndices[Math.floor(Math.random() * bestIndices.length)];
  }

  private pickMonsterId(room: GillaRoom, participants: number[]): number {
    if (participants.length === 0) return 0;
    const m = room.monster;
    let pool = participants.filter((id) => !m.turns.includes(id) && id !== m.monster);
    if (pool.length === 0) {
      m.turns = [];
      pool = participants.filter((id) => id !== m.monster);
    }
    if (pool.length === 0) {
      pool = [...participants];
    }
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    m.turns.push(chosen);
    return chosen;
  }

  /**
   * Keeps the Main Room (`PUB*`) strictly non-mode: only players inside dedicated mode servers
   * (`MONSTER*`, `SPLASH*`) or explicitly inside that mode's area within a private room are counted.
   */
  recomputeRoomModes(room: GillaRoom, now = Date.now()): { monsterChanged: boolean; splashChanged: boolean } {
    const isMainPub = /^PUB\d{1,3}$/.test(room.code);
    const isMonsterServer = /^MONSTER\d{1,3}$/.test(room.code);
    const isSplashServer = /^SPLASH\d{1,3}$/.test(room.code);

    const monsterIds = isMainPub || isSplashServer
      ? []
      : isMonsterServer
        ? [...room.players.keys()].sort((a, b) => a - b)
        : [...room.players.values()].filter((p) => p.area === 'monster').map((p) => p.id).sort((a, b) => a - b);

    const splashIds = isMainPub || isMonsterServer
      ? []
      : isSplashServer
        ? [...room.players.keys()].sort((a, b) => a - b)
        : [...room.players.values()].filter((p) => p.area === 'splash').map((p) => p.id).sort((a, b) => a - b);

    const monsterSet = new Set(monsterIds);
    const splashSet = new Set(splashIds);
    let monsterChanged = false;
    let splashChanged = false;

    const m = room.monster;
    const prevMonsterWho = m.who.join(',');
    const prevMonsterEnough = m.enough;
    m.who = monsterIds;
    m.enough = monsterIds.length >= 2;

    if (m.phase === 0) {
      const prevVotes = m.votes.join(',');
      m.votes = this.recomputeVotes(m.votesBy, monsterSet, MONSTER_MAP_COUNT) as [number, number, number, number];
      if (!m.enough) {
        if (m.voteEndsAt !== 0) {
          m.voteEndsAt = 0;
          monsterChanged = true;
        }
      } else if (Object.keys(m.votesBy).length > 0 && m.voteEndsAt === 0) {
        m.voteEndsAt = now + VOTE_DURATION_MS;
        if (monsterIds.every((id) => m.votesBy[String(id)] !== undefined)) {
          m.voteEndsAt = Math.min(m.voteEndsAt, now + ALL_VOTED_CAP_MS);
        }
        monsterChanged = true;
      } else if (m.voteEndsAt > 0 && monsterIds.every((id) => m.votesBy[String(id)] !== undefined)) {
        const capped = Math.min(m.voteEndsAt, now + ALL_VOTED_CAP_MS);
        if (capped !== m.voteEndsAt) {
          m.voteEndsAt = capped;
          monsterChanged = true;
        }
      }
      if (m.votes.join(',') !== prevVotes) monsterChanged = true;
    } else if (m.phase === 1) {
      for (const idStr of Object.keys(m.players)) {
        if (!room.players.has(Number(idStr))) {
          delete m.players[idStr];
          monsterChanged = true;
        }
      }
      const aliveApes = Object.values(m.players).filter((v) => v === 1).length;
      if (!room.players.has(m.monster)) {
        m.phase = 2;
        m.winner = 2;
        m.huntEndsAt = 0;
        m.overEndsAt = now + MODE_OVER_MS;
        monsterChanged = true;
      } else if (aliveApes === 0) {
        m.phase = 2;
        m.winner = 1;
        m.huntEndsAt = 0;
        m.overEndsAt = now + MODE_OVER_MS;
        monsterChanged = true;
      }
    }

    if (m.who.join(',') !== prevMonsterWho || m.enough !== prevMonsterEnough) {
      monsterChanged = true;
    }

    const s = room.splash;
    const prevSplashWho = s.who.join(',');
    s.who = splashIds;
    if (s.phase === 0) {
      const prevVotes = s.votes.join(',');
      s.votes = this.recomputeVotes(s.votesBy, splashSet, SPLASH_MAP_COUNT) as [number, number, number];
      if (splashIds.length === 0) {
        if (s.voteEndsAt !== 0) {
          s.voteEndsAt = 0;
          splashChanged = true;
        }
      } else if (Object.keys(s.votesBy).length > 0 && s.voteEndsAt === 0) {
        s.voteEndsAt = now + VOTE_DURATION_MS;
        if (splashIds.every((id) => s.votesBy[String(id)] !== undefined)) {
          s.voteEndsAt = Math.min(s.voteEndsAt, now + ALL_VOTED_CAP_MS);
        }
        splashChanged = true;
      } else if (s.voteEndsAt > 0 && splashIds.every((id) => s.votesBy[String(id)] !== undefined)) {
        const capped = Math.min(s.voteEndsAt, now + ALL_VOTED_CAP_MS);
        if (capped !== s.voteEndsAt) {
          s.voteEndsAt = capped;
          splashChanged = true;
        }
      }
      if (s.votes.join(',') !== prevVotes) splashChanged = true;
    } else if (s.phase === 1 || s.phase === 2) {
      for (const idStr of Object.keys(s.states)) {
        if (!room.players.has(Number(idStr))) {
          delete s.states[idStr];
          splashChanged = true;
        }
      }
      const racingCount = Object.values(s.states).filter((v) => v === 1).length;
      if (s.phase === 2 && racingCount === 0 && Object.keys(s.states).length > 0) {
        s.phase = 3;
        s.phaseEndsAt = now + SPLASH_ROUND_OVER_MS;
        splashChanged = true;
      }
    }

    if (s.who.join(',') !== prevSplashWho) {
      splashChanged = true;
    }

    return { monsterChanged, splashChanged };
  }

  setPlayerArea(
    playerId: number,
    areaRaw: unknown,
    now = Date.now()
  ): {
    room: GillaRoom;
    monsterChanged: boolean;
    splashChanged: boolean;
    switchToCode: string | null;
  } | null {
    const room = this.getPlayerRoom(playerId);
    const player = room?.players.get(playerId);
    if (!room || !player) return null;
    const nextArea = sanitizeArea(areaRaw);
    player.area = nextArea;

    if (this.isAutoModeRoutedRoom(room.code)) {
      if (nextArea === 'monster' && !/^MONSTER\d{1,3}$/.test(room.code)) {
        return {
          room,
          monsterChanged: false,
          splashChanged: false,
          switchToCode: this.pickOrCreatePoolRoomCode('MONSTER'),
        };
      }
      if (nextArea === 'splash' && !/^SPLASH\d{1,3}$/.test(room.code)) {
        return {
          room,
          monsterChanged: false,
          splashChanged: false,
          switchToCode: this.pickOrCreatePoolRoomCode('SPLASH'),
        };
      }
      if ((nextArea === 'base' || nextArea === '') && !/^PUB\d{1,3}$/.test(room.code)) {
        return {
          room,
          monsterChanged: false,
          splashChanged: false,
          switchToCode: this.pickOrCreatePoolRoomCode('PUB'),
        };
      }
    }

    const changes = this.recomputeRoomModes(room, now);
    return { room, ...changes, switchToCode: null };
  }

  castVote(
    playerId: number,
    modeRaw: unknown,
    mapRaw: unknown,
    now = Date.now()
  ): { room: GillaRoom; mode: 'monster' | 'splash'; changed: boolean } | null {
    const room = this.getPlayerRoom(playerId);
    if (!room) return null;
    const mapIdx = Number(mapRaw);
    if (!Number.isInteger(mapIdx) || mapIdx < 0) return null;

    this.recomputeRoomModes(room, now);

    if (modeRaw === 'monster') {
      const m = room.monster;
      if (m.phase !== 0 || mapIdx >= MONSTER_MAP_COUNT || !m.who.includes(playerId)) return null;
      const validIds = new Set(m.who);
      m.votesBy[String(playerId)] = mapIdx;
      m.votes = this.recomputeVotes(m.votesBy, validIds, MONSTER_MAP_COUNT) as [number, number, number, number];
      m.enough = m.who.length >= 2;

      if (m.enough) {
        if (m.voteEndsAt === 0) m.voteEndsAt = now + VOTE_DURATION_MS;
        if (m.who.every((id) => m.votesBy[String(id)] !== undefined)) {
          m.voteEndsAt = Math.min(m.voteEndsAt, now + ALL_VOTED_CAP_MS);
        }
      } else {
        m.voteEndsAt = 0;
      }
      return { room, mode: 'monster', changed: true };
    }

    if (modeRaw === 'splash') {
      const s = room.splash;
      if (s.phase !== 0 || mapIdx >= SPLASH_MAP_COUNT || !s.who.includes(playerId)) return null;
      const validIds = new Set(s.who);
      s.votesBy[String(playerId)] = mapIdx;
      s.votes = this.recomputeVotes(s.votesBy, validIds, SPLASH_MAP_COUNT) as [number, number, number];

      if (s.voteEndsAt === 0) s.voteEndsAt = now + VOTE_DURATION_MS;
      if (s.who.length > 0 && s.who.every((id) => s.votesBy[String(id)] !== undefined)) {
        s.voteEndsAt = Math.min(s.voteEndsAt, now + ALL_VOTED_CAP_MS);
      }
      return { room, mode: 'splash', changed: true };
    }

    return null;
  }

  markMonsterPlayerDead(
    playerId: number,
    now = Date.now()
  ): { room: GillaRoom; changed: boolean } | null {
    const room = this.getPlayerRoom(playerId);
    if (!room) return null;
    const m = room.monster;
    if (m.phase !== 1 || m.players[String(playerId)] !== 1) return null;

    m.players[String(playerId)] = 2;
    const aliveApes = Object.values(m.players).filter((v) => v === 1).length;
    if (aliveApes === 0) {
      m.phase = 2;
      m.winner = 1;
      m.huntEndsAt = 0;
      m.overEndsAt = now + MODE_OVER_MS;
    }
    return { room, changed: true };
  }

  takeMonsterKnife(
    playerId: number,
    knifeIndexRaw: unknown
  ): { room: GillaRoom; knifeIndex: number; ownerId: number } | null {
    const room = this.getPlayerRoom(playerId);
    if (!room) return null;
    const m = room.monster;
    const k = Number(knifeIndexRaw);
    if (m.phase !== 1 || m.players[String(playerId)] !== 1) return null;
    if (!Number.isInteger(k) || k < 0 || k >= 6) return null;
    if (m.knivesTaken[k]) return null;
    for (const holder of Object.values(m.knivesTaken)) {
      if (holder === playerId) return null;
    }
    m.knivesTaken[k] = playerId;
    return { room, knifeIndex: k, ownerId: playerId };
  }

  stabMonster(
    playerId: number,
    targetIdRaw: unknown,
    now = Date.now()
  ): { room: GillaRoom; stabs: number; monsterDown: boolean; monsterId: number } | null {
    const room = this.getPlayerRoom(playerId);
    if (!room) return null;
    const m = room.monster;
    const targetId = Number(targetIdRaw);
    if (m.phase !== 1 || m.players[String(playerId)] !== 1 || targetId !== m.monster) return null;
    const hasKnife = Object.values(m.knivesTaken).some((holder) => holder === playerId);
    if (!hasKnife) return null;
    if (now - m.lastStabAt < 350) return null;

    m.lastStabAt = now;
    m.monsterStabs += 1;
    const monsterDown = m.monsterStabs >= 5;
    if (monsterDown) {
      m.phase = 2;
      m.winner = 2;
      m.huntEndsAt = 0;
      m.overEndsAt = now + MODE_OVER_MS;
    }
    return { room, stabs: m.monsterStabs, monsterDown, monsterId: m.monster };
  }

  markSplashThrough(playerId: number, now = Date.now()): { room: GillaRoom; changed: boolean } | null {
    const room = this.getPlayerRoom(playerId);
    if (!room) return null;
    const s = room.splash;
    if (s.phase !== 2 || s.states[String(playerId)] !== 1) return null;

    s.states[String(playerId)] = 2;
    const racingLeft = Object.values(s.states).filter((v) => v === 1).length;
    if (racingLeft === 0) {
      s.phase = 3;
      s.phaseEndsAt = now + SPLASH_ROUND_OVER_MS;
    }
    return { room, changed: true };
  }

  markSplashDied(playerId: number, now = Date.now()): { room: GillaRoom; changed: boolean } | null {
    const room = this.getPlayerRoom(playerId);
    if (!room) return null;
    const s = room.splash;
    if (s.phase !== 2 || s.states[String(playerId)] !== 1) return null;

    s.states[String(playerId)] = 4;
    const racingLeft = Object.values(s.states).filter((v) => v === 1).length;
    if (racingLeft === 0) {
      s.phase = 3;
      s.phaseEndsAt = now + SPLASH_ROUND_OVER_MS;
    }
    return { room, changed: true };
  }

  markSplashPlatformStood(
    playerId: number,
    platIndexRaw: unknown,
    now = Date.now()
  ): { room: GillaRoom; platIndex: number } | null {
    const room = this.getPlayerRoom(playerId);
    if (!room) return null;
    const s = room.splash;
    const i = Number(platIndexRaw);
    if (s.phase !== 2 || s.round <= 1 || !Number.isInteger(i) || i < 0 || i >= 500) return null;
    if (s.sinkAt[i] !== undefined) return null;
    s.sinkAt[i] = now;
    return { room, platIndex: i };
  }

  tickRoomModes(
    room: GillaRoom,
    now = Date.now()
  ): {
    monsterUpdated: boolean;
    splashUpdated: boolean;
    knivesStarted: { round: number; map: number; seed: number; taken: Record<number, number> } | null;
  } {
    let monsterUpdated = false;
    let splashUpdated = false;
    let knivesStarted: { round: number; map: number; seed: number; taken: Record<number, number> } | null = null;

    const m = room.monster;
    if (m.phase === 0) {
      if (m.enough && m.voteEndsAt > 0 && now >= m.voteEndsAt) {
        const participants = [...m.who];
        if (participants.length >= 2) {
          m.phase = 1;
          m.round += 1;
          m.map = this.pickWinningMap(m.votes);
          m.monster = this.pickMonsterId(room, participants);
          m.players = {};
          for (const id of participants) {
            m.players[String(id)] = id === m.monster ? 3 : 1;
          }
          m.winner = 0;
          m.voteEndsAt = 0;
          m.huntEndsAt = now + MONSTER_HUNT_MS;
          m.overEndsAt = 0;
          m.knifeSeed = ((now ^ (m.round * 2654435761)) >>> 0) || 1;
          m.knivesTaken = {};
          m.monsterStabs = 0;
          m.lastStabAt = 0;
          knivesStarted = { round: m.round, map: m.map, seed: m.knifeSeed, taken: {} };
          monsterUpdated = true;
        } else {
          m.voteEndsAt = 0;
          monsterUpdated = true;
        }
      }
    } else if (m.phase === 1) {
      if (m.huntEndsAt > 0 && now >= m.huntEndsAt) {
        m.phase = 2;
        m.winner = 2;
        m.huntEndsAt = 0;
        m.overEndsAt = now + MODE_OVER_MS;
        monsterUpdated = true;
      }
    } else if (m.phase === 2) {
      if (m.overEndsAt > 0 && now >= m.overEndsAt) {
        m.phase = 0;
        m.map = -1;
        m.votes = [0, 0, 0, 0];
        m.votesBy = {};
        m.players = {};
        m.winner = 0;
        m.voteEndsAt = 0;
        m.huntEndsAt = 0;
        m.overEndsAt = 0;
        m.knivesTaken = {};
        m.monsterStabs = 0;
        this.recomputeRoomModes(room, now);
        monsterUpdated = true;
      }
    }

    const s = room.splash;
    if (s.phase === 0) {
      if (s.voteEndsAt > 0 && now >= s.voteEndsAt && s.who.length > 0) {
        const participants = [...s.who];
        s.phase = 1;
        s.map = this.pickWinningMap(s.votes);
        s.round = 1;
        s.starts += 1;
        s.layouts += 1;
        s.voteEndsAt = 0;
        s.phaseEndsAt = now + SPLASH_READY_MS;
        s.sinkAt = {};
        s.states = {};
        for (const id of participants) {
          s.states[String(id)] = 1;
        }
        s.spots = generateSplashSpots(s.map, 0, (now ^ (s.layouts * 1337)) >>> 0);
        splashUpdated = true;
      }
    } else if (s.phase === 1) {
      if (s.phaseEndsAt > 0 && now >= s.phaseEndsAt) {
        s.phase = 2;
        s.phaseEndsAt = now + raceSecondsForRound(s.round) * 1000;
        splashUpdated = true;
      }
    } else if (s.phase === 2) {
      if (s.phaseEndsAt > 0 && now >= s.phaseEndsAt) {
        for (const [idStr, st] of Object.entries(s.states)) {
          if (st === 1) s.states[idStr] = 3;
        }
        s.phase = 3;
        s.phaseEndsAt = now + SPLASH_ROUND_OVER_MS;
        splashUpdated = true;
      }
    } else if (s.phase === 3) {
      if (s.phaseEndsAt > 0 && now >= s.phaseEndsAt) {
        const entries = Object.entries(s.states);
        const throughIds = entries.filter(([, st]) => st === 2).map(([id]) => id);
        const starterCount = entries.filter(([, st]) => st === 1 || st === 2 || st === 3 || st === 4).length;
        const gameOver = s.round >= 7 || throughIds.length === 0 || (starterCount >= 2 && throughIds.length === 1);
        if (gameOver) {
          s.phase = 4;
          s.phaseEndsAt = now + MODE_OVER_MS;
        } else {
          s.phase = 1;
          s.round += 1;
          s.starts += 1;
          s.layouts += 1;
          s.sinkAt = {};
          for (const [idStr, st] of entries) {
            if (st === 2) s.states[idStr] = 1;
            else if (st === 1) s.states[idStr] = 3;
          }
          s.spots = generateSplashSpots(s.map, (s.round - 1) % 3, (now ^ (s.layouts * 1337)) >>> 0);
          s.phaseEndsAt = now + SPLASH_READY_MS;
        }
        splashUpdated = true;
      }
    } else if (s.phase === 4) {
      if (s.phaseEndsAt > 0 && now >= s.phaseEndsAt) {
        s.phase = 0;
        s.map = -1;
        s.round = 0;
        s.votes = [0, 0, 0];
        s.votesBy = {};
        s.states = {};
        s.voteEndsAt = 0;
        s.phaseEndsAt = 0;
        s.spots = [];
        s.sinkAt = {};
        this.recomputeRoomModes(room, now);
        splashUpdated = true;
      }
    }

    return { monsterUpdated, splashUpdated, knivesStarted };
  }

  // ---- Mod Menu Wars (global queue across ALL rooms)
  joinMmwQueue(playerId: number, now = Date.now()): { moveToRoom: string } {
    if (!this.mmwQueue.includes(playerId)) {
      this.mmwQueue.push(playerId);
    }
    if (this.mmwPhase === 0 && this.mmwQueue.length >= 2 && this.mmwStartsAt === 0) {
      this.mmwStartsAt = now + MMW_COUNTDOWN_MS;
    }
    return { moveToRoom: 'MMWLOBBY' };
  }

  leaveMmwQueue(playerId: number, now = Date.now()): { moveToPublic: boolean } {
    const wasInQueue = this.mmwQueue.includes(playerId);
    const wasInMatch = this.mmwPlayers.includes(playerId);
    this.mmwQueue = this.mmwQueue.filter((id) => id !== playerId);
    this.mmwPlayers = this.mmwPlayers.filter((id) => id !== playerId);

    if (this.mmwPhase === 0 && this.mmwQueue.length < 2) {
      this.mmwStartsAt = 0;
    }
    if (this.mmwPhase === 1 && this.mmwPlayers.length < 2) {
      this.mmwPhase = 2;
      this.mmwEndsAt = 0;
      this.mmwOverEndsAt = now + 1000;
    }

    const room = this.getPlayerRoom(playerId);
    const inMmwRoom = room?.code === 'MMWLOBBY' || (this.mmwRoom !== '' && room?.code === this.mmwRoom);
    return { moveToPublic: wasInQueue || wasInMatch || Boolean(inMmwRoom) };
  }

  tickMmw(now = Date.now()): {
    changed: boolean;
    launchPlayerIds: number[];
    launchRoom: string;
    returnToPublicIds: number[];
  } {
    let changed = false;
    let launchPlayerIds: number[] = [];
    let launchRoom = '';
    let returnToPublicIds: number[] = [];

    if (this.mmwPhase === 0) {
      if (this.mmwQueue.length >= 2 && this.mmwStartsAt === 0) {
        this.mmwStartsAt = now + MMW_COUNTDOWN_MS;
        changed = true;
      } else if (this.mmwQueue.length >= 2 && this.mmwStartsAt > 0 && now >= this.mmwStartsAt) {
        this.mmwRound += 1;
        this.mmwPhase = 1;
        this.mmwRoom = `MMW${this.mmwRound}`;
        this.mmwPlayers = [...this.mmwQueue];
        this.mmwQueue = [];
        this.mmwStartsAt = 0;
        this.mmwEndsAt = now + MMW_ROUND_MS;
        launchPlayerIds = [...this.mmwPlayers];
        launchRoom = this.mmwRoom;
        changed = true;
      }
    } else if (this.mmwPhase === 1) {
      if ((this.mmwEndsAt > 0 && now >= this.mmwEndsAt) || this.mmwPlayers.length === 0) {
        this.mmwPhase = 2;
        this.mmwEndsAt = 0;
        this.mmwOverEndsAt = now + 1000;
        returnToPublicIds = [...this.mmwPlayers];
        this.mmwPlayers = [];
        changed = true;
      }
    } else if (this.mmwPhase === 2) {
      if (now >= this.mmwOverEndsAt) {
        this.mmwPhase = 0;
        this.mmwRoom = '';
        this.mmwOverEndsAt = 0;
        if (this.mmwQueue.length >= 2) {
          this.mmwStartsAt = now + MMW_COUNTDOWN_MS;
        }
        changed = true;
      }
    }

    return { changed, launchPlayerIds, launchRoom, returnToPublicIds };
  }

  getMmwRecipientIds(): number[] {
    const ids = new Set<number>([...this.mmwQueue, ...this.mmwPlayers]);
    for (const room of this.rooms.values()) {
      if (room.code === 'MMWLOBBY' || (this.mmwRoom && room.code === this.mmwRoom)) {
        for (const id of room.players.keys()) ids.add(id);
      }
    }
    return [...ids];
  }

  serializeMmwForPlayer(playerId: number, now = Date.now()): GillaMmwWireState {
    return {
      t: 'mmw',
      phase: this.mmwPhase,
      queue: [...this.mmwQueue],
      players: [...this.mmwPlayers],
      room: this.mmwRoom,
      round: this.mmwRound,
      you: this.mmwPlayers.includes(playerId),
      startsLeft: this.mmwStartsAt > now ? this.mmwStartsAt - now : 0,
      endsLeft: this.mmwEndsAt > now ? this.mmwEndsAt - now : 0,
    };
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
      // Empty room code -> automatically join the busiest available public server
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

    // Check capacity unless player is already in this exact room
    if (!targetRoom.players.has(playerId) && targetRoom.players.size >= MAX_PLAYERS_PER_ROOM) {
      return { ok: false, error: 'ROOM IS FULL' };
    }

    let previousRoom: { code: string; remainingPeerIds: number[]; remainingRoom: GillaRoom } | null = null;
    if (currentRoomCode && currentRoomCode !== targetRoom.code) {
      const oldRoom = this.rooms.get(currentRoomCode);
      if (oldRoom) {
        oldRoom.players.delete(playerId);
        const remainingPeerIds = [...oldRoom.players.keys()];
        previousRoom = { code: oldRoom.code, remainingPeerIds, remainingRoom: oldRoom };
        if (oldRoom.players.size === 0) {
          this.rooms.delete(oldRoom.code);
        } else {
          this.recomputeRoomModes(oldRoom, now);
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
      area: existingPlayer?.area || '',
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

  leaveRoom(
    playerId: number,
    now = Date.now()
  ): { roomCode: string; remainingPeerIds: number[]; remainingRoom: GillaRoom | null } | null {
    const roomCode = this.playerToRoom.get(playerId);
    if (!roomCode) return null;
    this.playerToRoom.delete(playerId);

    const room = this.rooms.get(roomCode);
    if (!room) return null;

    room.players.delete(playerId);
    const remainingPeerIds = [...room.players.keys()];
    if (room.players.size === 0) {
      this.rooms.delete(roomCode);
      return { roomCode, remainingPeerIds, remainingRoom: null };
    }

    this.recomputeRoomModes(room, now);
    return { roomCode, remainingPeerIds, remainingRoom: room };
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

  /**
   * Returns public rooms sorted busiest-first as [code, playerCount] tuples,
   * matching Gilla's GillaOS terminal `osRooms` format. Private rooms are never exposed.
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
