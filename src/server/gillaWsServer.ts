import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GillaRoomManager,
  MAX_PLAYERS_PER_ROOM,
  MMW_ARENA_ROOM,
  createInitialRoomState,
  serializeMonsterMode,
  serializeSplashMode,
  type GillaPlayerProfile,
  type GillaRoom,
} from './gillaRoomManager.ts';
import { isOwnerUsername, sanitizeUsername } from '../utils/profileUtils.ts';

interface ClientMeta {
  playerId: number;
  deviceId: string;
  ws: WebSocket;
  smUsername: string;
  isOwner: boolean;
  verifiedTitle: string;
  isAlive: boolean;
}

export const DEFAULT_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun3.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const ROOM_BROADCAST_TYPES = new Set([
  'glass',
  'gore',
  'splash',
  'sink',
  'mon',
  'monKill',
  'doorBlow',
  'morph',
  'powers',
  'stain',
  'piece',
  'cut',
  'gunFire',
  'mako',
  'makoCaught',
  'cave',
  'm32',
  'toolDrop',
  'toolTake',
]);

const OWNER_ONLY_BROADCAST_TYPES = new Set([
  'ownerTool',
  'event',
]);

const OWNER_ONLY_TARGETED_TYPES = new Set([
  'noMods',
  'kick',
  'ban',
  'freeze',
  'tk',
]);

const TARGETED_OR_RELAY_TYPES = new Set([
  'grab',
  'drop',
  'rip',
  'tear',
  'hit',
  'gunHit',
  'stretch',
]);

function safeSend(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // ignore closed socket race
    }
  }
}

function serializePeer(p: GillaPlayerProfile) {
  return {
    id: p.id,
    name: p.name,
    color: p.color,
    lv: p.lv,
    cos: p.cos,
    title: p.title,
    mon: p.mon,
    morph: p.morph,
    inv: p.inv,
    giant: p.giant,
    muted: p.muted,
  };
}

export function attachGillaWebSocketServer(httpServer: HttpServer) {
  const manager = new GillaRoomManager();
  const clients = new Map<number, ClientMeta>();

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 64 * 1024,
  });

  const broadcastToRoom = (roomPlayerIds: Iterable<number>, excludeId: number, payload: unknown) => {
    for (const peerId of roomPlayerIds) {
      if (peerId === excludeId) continue;
      const peer = clients.get(peerId);
      if (peer) safeSend(peer.ws, payload);
    }
  };

  const broadcastRoomModes = (room: GillaRoom, which: 'monster' | 'splash' | 'both' = 'both', now = Date.now()) => {
    const peerIds = [...room.players.keys()];
    if (peerIds.length === 0) return;
    if (which === 'monster' || which === 'both') {
      const wire = { t: 'mode', ...serializeMonsterMode(room, now) };
      broadcastToRoom(peerIds, -1, wire);
    }
    if (which === 'splash' || which === 'both') {
      const wire = { t: 'mode', ...serializeSplashMode(room, now) };
      broadcastToRoom(peerIds, -1, wire);
    }
  };

  const broadcastMmwState = (now = Date.now()) => {
    for (const client of clients.values()) {
      safeSend(client.ws, manager.serializeMmwFor(client.playerId, now));
    }
  };

  const broadcastPongSummary = () => {
    const summary = {
      t: 'pong',
      online: Math.max(clients.size, manager.getTotalOnlineCount()),
      rooms: manager.getPublicRoomList(),
      max: MAX_PLAYERS_PER_ROOM,
    };
    for (const client of clients.values()) {
      safeSend(client.ws, summary);
    }
  };

  const syncOwnerStatus = (client: ClientMeta, playerNameHint?: string, forceBroadcast = false) => {
    const currentPlayer = manager.getPlayer(client.playerId);
    const activeName =
      playerNameHint !== undefined
        ? playerNameHint.trim()
        : currentPlayer?.name || '';
    const nextOwner = isOwnerUsername(client.smUsername) || isOwnerUsername(activeName);
    const nextTitle = nextOwner ? '(OWNER)' : '';
    const changed = client.isOwner !== nextOwner || client.verifiedTitle !== nextTitle;

    client.isOwner = nextOwner;
    client.verifiedTitle = nextTitle;

    if (changed || forceBroadcast) {
      safeSend(client.ws, {
        t: 'owner',
        on: client.isOwner,
        role: client.isOwner ? 'owner' : '',
        title: client.verifiedTitle,
        displayName: client.smUsername || '',
      });
    }

    const room = manager.getPlayerRoom(client.playerId);
    const updated = manager.updatePlayerProfile(client.playerId, {
      title: client.verifiedTitle,
      ...(client.smUsername ? { name: client.smUsername } : {}),
    });

    if (room && updated && (changed || forceBroadcast)) {
      broadcastToRoom(room.players.keys(), client.playerId, {
        t: 'profile',
        id: client.playerId,
        name: updated.name,
        color: updated.color,
        lv: updated.lv,
        cos: updated.cos,
        title: updated.title,
        mon: updated.mon,
      });
    }
  };

  const handleJoinOrSwitchRoom = (
    client: ClientMeta,
    requestedRoom: unknown,
    profileData?: {
      name?: unknown;
      color?: unknown;
      lv?: unknown;
      cos?: unknown;
      mon?: unknown;
    }
  ) => {
    const incomingName = typeof profileData?.name === 'string' ? profileData.name : '';
    const isOwner = isOwnerUsername(client.smUsername) || isOwnerUsername(incomingName);
    client.isOwner = isOwner;
    client.verifiedTitle = isOwner ? '(OWNER)' : '';

    const now = Date.now();
    const result = manager.joinRoom(
      client.playerId,
      requestedRoom,
      {
        deviceId: client.deviceId,
        ...profileData,
        ...(client.smUsername && !incomingName ? { name: client.smUsername } : {}),
        title: client.verifiedTitle,
      },
      now
    );

    if (!result.ok) {
      safeSend(client.ws, { t: 'error', msg: result.error });
      return;
    }

    if (result.previousRoom) {
      broadcastToRoom(result.previousRoom.remainingPeerIds, client.playerId, {
        t: 'leave',
        id: client.playerId,
      });
      if (result.previousRoom.remainingPeerIds.length > 0) {
        const oldRoom = manager.getPlayerRoom(result.previousRoom.remainingPeerIds[0]);
        if (oldRoom) {
          broadcastRoomModes(oldRoom, 'both', now);
          broadcastToRoom(oldRoom.players.keys(), -1, {
            t: 'monOwner',
            owners: manager.getMonsterOwners(oldRoom),
          });
        }
      }
    }

    const peerIds = [...result.room.players.keys()];
    const owners = manager.getMonsterOwners(result.room);

    // Notify existing peers in the room that this player joined
    broadcastToRoom(peerIds, client.playerId, {
      t: 'join',
      ...serializePeer(result.player),
    });
    if (result.player.lastState) {
      broadcastToRoom(peerIds, client.playerId, {
        t: 'state',
        id: client.playerId,
        s: result.player.lastState,
      });
    }

    // Send authoritative welcome state (including live monster & splash mode states) to the joining player
    safeSend(client.ws, {
      t: 'welcome',
      id: result.player.id,
      room: result.room.code,
      isPublic: result.room.isPublic,
      iceServers: DEFAULT_ICE_SERVERS,
      peers: result.peers.map(serializePeer),
      owners,
      state: createInitialRoomState(result.room, now),
    });

    // Replay peers' latest cached transforms immediately so players appear right away
    for (const peer of result.peers) {
      if (peer.lastState) {
        safeSend(client.ws, {
          t: 'state',
          id: peer.id,
          s: peer.lastState,
        });
      }
    }

    // Also broadcast updated mode state (who list / counts) to peers already inside the room
    broadcastRoomModes(result.room, 'both', now);

    safeSend(client.ws, {
      t: 'owner',
      on: client.isOwner,
      role: client.isOwner ? 'owner' : '',
      title: client.verifiedTitle,
      displayName: client.smUsername || '',
    });

    safeSend(client.ws, manager.serializeMmwFor(client.playerId, now));

    // Push fresh public room list & online count immediately
    broadcastPongSummary();
  };

  // Mode round timers tick every 400ms
  const modeTickTimer = setInterval(() => {
    const now = Date.now();
    const roomEvents = manager.tickRoomModes(now);
    for (const ev of roomEvents) {
      if (ev.knivesPayload) {
        broadcastToRoom(ev.room.players.keys(), -1, ev.knivesPayload);
      }
      if (ev.modeChanged) {
        broadcastRoomModes(ev.room, 'both', now);
      }
    }

    const mmwResult = manager.tickMmw(now);
    for (const pid of mmwResult.moveToArena) {
      const c = clients.get(pid);
      if (c) handleJoinOrSwitchRoom(c, MMW_ARENA_ROOM);
    }
    for (const pid of mmwResult.moveToPublic) {
      const c = clients.get(pid);
      if (c) handleJoinOrSwitchRoom(c, '');
    }
    if (mmwResult.changed) {
      broadcastMmwState(now);
    }
  }, 400);

  // WebSocket heartbeat to clean up dead mobile/tab sockets promptly
  const heartbeatTimer = setInterval(() => {
    for (const client of clients.values()) {
      if (!client.isAlive) {
        try {
          client.ws.terminate();
        } catch {
          // ignore
        }
        continue;
      }
      client.isAlive = false;
      try {
        client.ws.ping();
      } catch {
        // ignore
      }
    }
  }, 20_000);

  httpServer.on('close', () => {
    clearInterval(modeTickTimer);
    clearInterval(heartbeatTimer);
  });

  httpServer.on('upgrade', (req, socket, head) => {
    try {
      const parsed = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (parsed.pathname !== '/ws') {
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
    const deviceId = parsed.searchParams.get('d') || '';
    const initialUsername = sanitizeUsername(parsed.searchParams.get('u') || '');
    const initialOwner = isOwnerUsername(initialUsername);
    const playerId = manager.allocatePlayerId();
    const client: ClientMeta = {
      playerId,
      deviceId,
      ws,
      smUsername: initialUsername,
      isOwner: initialOwner,
      verifiedTitle: initialOwner ? '(OWNER)' : '',
      isAlive: true,
    };
    clients.set(playerId, client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    // Send account handshake so Gilla initializes local save state cleanly
    const account = manager.getOrCreateAccount(deviceId);
    safeSend(ws, {
      t: 'account',
      id: account.accountId,
      data: account.data,
    });

    // Send initial online & public rooms list
    safeSend(ws, {
      t: 'pong',
      online: Math.max(clients.size, manager.getTotalOnlineCount()),
      rooms: manager.getPublicRoomList(),
      max: MAX_PLAYERS_PER_ROOM,
    });

    ws.on('message', (raw) => {
      client.isAlive = true;
      let msg: Record<string, unknown>;
      try {
        const text = typeof raw === 'string' ? raw : raw.toString('utf8');
        const parsedMsg = JSON.parse(text);
        if (!parsedMsg || typeof parsedMsg !== 'object' || Array.isArray(parsedMsg)) return;
        msg = parsedMsg as Record<string, unknown>;
      } catch {
        return;
      }

      const type = typeof msg.t === 'string' ? msg.t : '';
      if (!type) return;

      switch (type) {
        case 'smProfile': {
          client.smUsername = sanitizeUsername(msg.username);
          syncOwnerStatus(client, client.smUsername, true);
          break;
        }

        case 'hello': {
          handleJoinOrSwitchRoom(client, msg.room, {
            name: msg.name,
            color: msg.color,
            lv: msg.lv,
            cos: msg.cos,
            mon: msg.mon,
          });
          break;
        }

        case 'room': {
          handleJoinOrSwitchRoom(client, msg.room);
          break;
        }

        case 'ping': {
          safeSend(ws, {
            t: 'pong',
            c: msg.c,
            online: Math.max(clients.size, manager.getTotalOnlineCount()),
            rooms: manager.getPublicRoomList(),
            max: MAX_PLAYERS_PER_ROOM,
          });
          break;
        }

        case 'state': {
          if (!msg.s || typeof msg.s !== 'object') return;
          const room = manager.setPlayerState(playerId, msg.s);
          if (!room) return;
          broadcastToRoom(room.players.keys(), playerId, {
            t: 'state',
            id: playerId,
            s: msg.s,
          });
          break;
        }

        case 'area': {
          const res = manager.setPlayerArea(playerId, msg.a);
          if (res && res.changed) {
            broadcastRoomModes(res.room, 'both');
          }
          break;
        }

        case 'vote': {
          const res = manager.castVote(playerId, msg.m, msg.map);
          if (res && res.modeChanged) {
            broadcastRoomModes(res.room, res.modeChanged);
          }
          break;
        }

        case 'dead': {
          const res = manager.markMonsterPlayerDead(playerId);
          if (res && res.modeChanged) {
            broadcastRoomModes(res.room, 'monster');
          }
          break;
        }

        case 'knifeTake': {
          const taken = manager.takeMonsterKnife(playerId, msg.k);
          if (taken) {
            broadcastToRoom(taken.room.players.keys(), -1, {
              t: 'knife',
              k: taken.k,
              by: taken.by,
            });
          }
          break;
        }

        case 'stab': {
          const res = manager.stabMonster(playerId, msg.id);
          if (res) {
            broadcastToRoom(res.room.players.keys(), -1, {
              t: 'stabbed',
              id: res.targetId,
              by: playerId,
              n: res.n,
              at: msg.at,
            });
            if (res.monsterDown) {
              broadcastToRoom(res.room.players.keys(), -1, {
                t: 'monsterDown',
                id: res.targetId,
              });
              broadcastRoomModes(res.room, 'monster');
            }
          }
          break;
        }

        case 'through': {
          const res = manager.markSplashThrough(playerId);
          if (res && res.changed) {
            broadcastRoomModes(res.room, 'splash');
          }
          break;
        }

        case 'died': {
          const res = manager.markSplashDied(playerId);
          if (res && res.changed) {
            broadcastRoomModes(res.room, 'splash');
          }
          break;
        }

        case 'stood': {
          const res = manager.markSplashPlatformStood(playerId, msg.i);
          if (res) {
            broadcastToRoom(res.room.players.keys(), -1, {
              t: 'sink',
              i: res.index,
              age: 0,
            });
          }
          break;
        }

        case 'mmwJoin': {
          const res = manager.joinMmwQueue(playerId);
          if (res.targetRoomCode) {
            handleJoinOrSwitchRoom(client, res.targetRoomCode);
          }
          if (res.changed) {
            broadcastMmwState();
          }
          break;
        }

        case 'mmwLeave': {
          const res = manager.leaveMmwQueue(playerId);
          if (res.returnRoomCode !== null) {
            handleJoinOrSwitchRoom(client, res.returnRoomCode);
          }
          if (res.changed) {
            broadcastMmwState();
          }
          break;
        }

        case 'profile': {
          const nextOwner = isOwnerUsername(client.smUsername) || isOwnerUsername(msg.name);
          const ownerChanged = client.isOwner !== nextOwner;
          client.isOwner = nextOwner;
          client.verifiedTitle = nextOwner ? '(OWNER)' : '';

          const updated = manager.updatePlayerProfile(playerId, {
            name: msg.name,
            color: msg.color,
            lv: msg.lv,
            cos: msg.cos,
            mon: msg.mon,
            title: client.verifiedTitle,
          });
          if (ownerChanged) {
            safeSend(client.ws, {
              t: 'owner',
              on: client.isOwner,
              role: client.isOwner ? 'owner' : '',
              title: client.verifiedTitle,
              displayName: client.smUsername || '',
            });
          }
          const room = manager.getPlayerRoom(playerId);
          if (updated && room) {
            broadcastToRoom(room.players.keys(), playerId, {
              t: 'profile',
              id: playerId,
              name: updated.name,
              color: updated.color,
              lv: updated.lv,
              cos: updated.cos,
              title: updated.title,
              mon: updated.mon,
            });
          }
          break;
        }

        case 'mute': {
          const player = manager.getPlayer(playerId);
          const room = manager.getPlayerRoom(playerId);
          if (player && room) {
            player.muted = Boolean(msg.muted);
            broadcastToRoom(room.players.keys(), playerId, {
              t: 'mute',
              id: playerId,
              muted: player.muted,
            });
          }
          break;
        }

        case 'door': {
          const idx = Number(msg.i);
          const open = Boolean(msg.open);
          const room = manager.setDoorState(playerId, idx, open);
          if (room) {
            broadcastToRoom(room.players.keys(), playerId, {
              t: 'door',
              i: idx,
              open,
            });
          }
          break;
        }

        case 'rtc': {
          const targetId = Number(msg.to);
          const room = manager.getPlayerRoom(playerId);
          if (!room || !room.players.has(targetId) || !msg.data || typeof msg.data !== 'object') return;
          const targetClient = clients.get(targetId);
          if (targetClient) {
            safeSend(targetClient.ws, {
              t: 'rtc',
              from: playerId,
              data: msg.data,
            });
          }
          break;
        }

        case 'save': {
          manager.saveAccountData(deviceId, msg.data);
          break;
        }

        default: {
          const room = manager.getPlayerRoom(playerId);
          if (!room) return;
          if (OWNER_ONLY_BROADCAST_TYPES.has(type)) {
            if (!client.isOwner) return;
            broadcastToRoom(room.players.keys(), playerId, { ...msg, id: playerId });
          } else if (OWNER_ONLY_TARGETED_TYPES.has(type)) {
            if (!client.isOwner) return;
            const targetId = Number(msg.to ?? msg.id);
            if (Number.isFinite(targetId) && room.players.has(targetId)) {
              const targetClient = clients.get(targetId);
              if (targetClient) {
                safeSend(targetClient.ws, { ...msg, from: playerId, by: playerId });
              }
            } else {
              broadcastToRoom(room.players.keys(), playerId, { ...msg, from: playerId, by: playerId });
            }
          } else if (ROOM_BROADCAST_TYPES.has(type)) {
            const payload = { ...msg, id: playerId };
            if (type === 'morph' && typeof msg.k === 'string') {
              const p = manager.getPlayer(playerId);
              if (p) p.morph = msg.k;
            }
            if (type === 'powers') {
              const p = manager.getPlayer(playerId);
              if (p) {
                p.inv = Boolean(msg.inv);
                p.giant = Boolean(msg.giant);
              }
            }
            broadcastToRoom(room.players.keys(), playerId, payload);
          } else if (TARGETED_OR_RELAY_TYPES.has(type)) {
            broadcastToRoom(room.players.keys(), playerId, {
              ...msg,
              by: playerId,
              from: playerId,
            });
          }
          break;
        }
      }
    });

    ws.on('close', () => {
      clients.delete(playerId);
      const now = Date.now();
      const left = manager.leaveRoom(playerId, now);
      if (left) {
        broadcastToRoom(left.remainingPeerIds, playerId, {
          t: 'leave',
          id: playerId,
        });
        const remainingRoom =
          left.remainingPeerIds.length > 0
            ? manager.getPlayerRoom(left.remainingPeerIds[0])
            : null;
        if (remainingRoom) {
          broadcastToRoom(remainingRoom.players.keys(), -1, {
            t: 'monOwner',
            owners: manager.getMonsterOwners(remainingRoom),
          });
          broadcastRoomModes(remainingRoom, 'both', now);
        }
      }
      broadcastMmwState(now);
      broadcastPongSummary();
    });
  });

  return {
    getStatus: () => ({
      ok: true,
      online: Math.max(clients.size, manager.getTotalOnlineCount()),
      rooms: manager.getPublicRoomList(),
      max: MAX_PLAYERS_PER_ROOM,
    }),
  };
}
