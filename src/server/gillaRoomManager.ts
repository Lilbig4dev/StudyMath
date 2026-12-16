export const MAX_PLAYERS_PER_ROOM = 10;
export const PUBLIC_ROOM_PREFIX = 'PUB';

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
}

export interface GillaRoom {
  code: string;
  isPublic: boolean;
  players: Map<number, GillaPlayerProfile>;
  doors: Record<number, boolean>;
  createdAt: number;
}

export interface GillaWelcomeState {
  doors: Record<number, boolean>;
  monster: {
    m: 'monster';
    phase: number;
    map: number;
    round: number;
    votes: number[];
    votesBy: Record<string, number>;
    enough: boolean;
    monster: number;
    players: Record<string, unknown>;
    winner: number;
    turns: unknown[];
    voteLeft: number;
    huntLeft: number;
    overLeft: number;
    who: number[];
  };
  splash: {
    m: 'splash';
    phase: number;
    map: number;
    round: number;
    starts: number;
    votes: number[];
    votesBy: Record<string, number>;
    states: Record<string, unknown>;
    voteLeft: number;
    phaseLeft: number;
    spots: unknown[];
    layouts: number;
    who: number[];
  };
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

export function createInitialRoomState(doors: Record<number, boolean>): GillaWelcomeState {
  return {
    doors: { ...doors },
    monster: {
      m: 'monster',
      phase: 0,
      map: -1,
      round: 0,
      votes: [0, 0, 0],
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
      votes: [0, 0, 0],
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
    };
    this.rooms.set(code, room);
    return room;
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
    }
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

    let previousRoom: { code: string; remainingPeerIds: number[] } | null = null;
    if (currentRoomCode && currentRoomCode !== targetRoom.code) {
      const oldRoom = this.rooms.get(currentRoomCode);
      if (oldRoom) {
        oldRoom.players.delete(playerId);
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
    };

    const peers = [...targetRoom.players.values()].filter((p) => p.id !== playerId);
    targetRoom.players.set(playerId, player);
    this.playerToRoom.set(playerId, targetRoom.code);

    return {
      ok: true,
      room: targetRoom,
      player,
      peers,
      previousRoom,
    };
  }

  leaveRoom(playerId: number): { roomCode: string; remainingPeerIds: number[] } | null {
    const roomCode = this.playerToRoom.get(playerId);
    if (!roomCode) return null;
    this.playerToRoom.delete(playerId);

    const room = this.rooms.get(roomCode);
    if (!room) return null;

    room.players.delete(playerId);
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
