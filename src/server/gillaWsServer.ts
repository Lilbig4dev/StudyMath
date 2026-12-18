import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GillaRoomManager,
  MAX_PLAYERS_PER_ROOM,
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
  'stab',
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

  const broadcastRoomModes = (room: GillaRoom, opts: { monster?: boolean; splash?: boolean }) => {
    const now = Date.now();
    if (opts.monster) {
      broadcastToRoom(room.players.keys(), -1, { t: 'mode', ...serializeMonsterMode(room, now) });
    }
    if (opts.splash) {
      broadcastToRoom(room.players.keys(), -1, { t: 'mode', ...serializeSplashMode(room, now) });
    }
  };

  const broadcastMmwState = (extraIds: number[] = []) => {
    const now = Date.now();
    const recipients = new Set<number>([...manager.getMmwRecipientIds(), ...extraIds]);
    for (const id of recipients) {
      const peer = clients.get(id);
      if (peer) {
        safeSend(peer.ws, manager.serializeMmwForPlayer(id, now));
      }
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

    const result = manager.joinRoom(client.playerId, requestedRoom, {
      deviceId: client.deviceId,
      ...profileData,
      ...(client.smUsername && !incomingName ? { name: client.smUsername } : {}),
      title: client.verifiedTitle,
    });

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
        broadcastRoomModes(result.previousRoom.remainingRoom, { monster: true, splash: true });
      }
    }

    const peerIds = [...result.room.players.keys()];
    const owners = manager.getMonsterOwners(result.room);

    // Notify existing peers in the room that this player joined
    broadcastToRoom(peerIds, client.playerId, {
      t: 'join',
      ...serializePeer(result.player),
    });

    // Send authoritative welcome state to the joining player
    safeSend(client.ws, {
      t: 'welcome',
      id: result.player.id,
      room: result.room.code,
      isPublic: result.room.isPublic,
      iceServers: DEFAULT_ICE_SERVERS,
      peers: result.peers.map(serializePeer),
      owners,
      state: createInitialRoomState(result.room),
    });

    // Replay latest peer transforms immediately so peers appear on frame 0 without waiting
    for (const peer of result.peers) {
      if (peer.lastState) {
        safeSend(client.ws, { t: 'state', id: peer.id, s: peer.lastState });
      }
    }
    if (result.player.lastState) {
      broadcastToRoom(peerIds, client.playerId, {
        t: 'state',
        id: client.playerId,
        s: result.player.lastState,
      });
    }

    // Sync updated player counts & mode states (`enough`, `who`) to everyone in the room
    broadcastRoomModes(result.room, { monster: true, splash: true });

    safeSend(client.ws, {
      t: 'owner',
      on: client.isOwner,
      role: client.isOwner ? 'owner' : '',
      title: client.verifiedTitle,
      displayName: client.smUsername || '',
    });

    // Push fresh public room list & online count immediately
    broadcastPongSummary();
  };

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
    };
    clients.set(playerId, client);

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
          const room = manager.getPlayerRoom(playerId);
          if (!room || !msg.s || typeof msg.s !== 'object') return;
          manager.setPlayerState(playerId, msg.s as Record<string, unknown>);
          broadcastToRoom(room.players.keys(), playerId, {
            t: 'state',
            id: playerId,
            s: msg.s,
          });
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

        case 'area': {
          const updated = manager.setPlayerArea(playerId, msg.a);
          if (updated && (updated.monsterChanged || updated.splashChanged)) {
            broadcastRoomModes(updated.room, {
              monster: updated.monsterChanged,
              splash: updated.splashChanged,
            });
          }
          break;
        }

        case 'vote': {
          const res = manager.castVote(playerId, msg.m, msg.map);
          if (res?.changed) {
            broadcastRoomModes(res.room, {
              monster: res.mode === 'monster',
              splash: res.mode === 'splash',
            });
          }
          break;
        }

        case 'dead': {
          const res = manager.markMonsterPlayerDead(playerId);
          if (res?.changed) {
            broadcastRoomModes(res.room, { monster: true });
          }
          break;
        }

        case 'knifeTake': {
          const taken = manager.takeMonsterKnife(playerId, msg.k);
          if (taken) {
            broadcastToRoom(taken.room.players.keys(), -1, {
              t: 'knife',
              k: taken.knifeIndex,
              by: taken.ownerId,
            });
          }
          break;
        }

        case 'stab': {
          const res = manager.stabMonster(playerId, msg.id);
          if (res) {
            broadcastToRoom(res.room.players.keys(), -1, {
              t: 'stabbed',
              id: res.monsterId,
              by: playerId,
              n: res.stabs,
              at: Array.isArray(msg.at) ? msg.at : undefined,
            });
            if (res.monsterDown) {
              broadcastToRoom(res.room.players.keys(), -1, {
                t: 'monsterDown',
                id: res.monsterId,
              });
              broadcastRoomModes(res.room, { monster: true });
            }
          }
          break;
        }

        case 'through': {
          const res = manager.markSplashThrough(playerId);
          if (res?.changed) {
            broadcastRoomModes(res.room, { splash: true });
          }
          break;
        }

        case 'died': {
          const res = manager.markSplashDied(playerId);
          if (res?.changed) {
            broadcastRoomModes(res.room, { splash: true });
          }
          break;
        }

        case 'stood': {
          const res = manager.markSplashPlatformStood(playerId, msg.i);
          if (res) {
            broadcastToRoom(res.room.players.keys(), -1, {
              t: 'sink',
              i: res.platIndex,
              age: 0,
            });
          }
          break;
        }

        case 'mmwJoin': {
          const res = manager.joinMmwQueue(playerId);
          handleJoinOrSwitchRoom(client, res.moveToRoom);
          broadcastMmwState();
          break;
        }

        case 'mmwLeave': {
          const res = manager.leaveMmwQueue(playerId);
          if (res.moveToPublic) {
            handleJoinOrSwitchRoom(client, '');
          }
          broadcastMmwState([playerId]);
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
                safeSend(targetClient.ws, { ...msg, from: playerId });
              }
            } else {
              broadcastToRoom(room.players.keys(), playerId, { ...msg, from: playerId });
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
      const mmwLeft = manager.leaveMmwQueue(playerId);
      const left = manager.leaveRoom(playerId);
      if (left) {
        broadcastToRoom(left.remainingPeerIds, playerId, {
          t: 'leave',
          id: playerId,
        });
        if (left.remainingRoom) {
          broadcastToRoom(left.remainingRoom.players.keys(), -1, {
            t: 'monOwner',
            owners: manager.getMonsterOwners(left.remainingRoom),
          });
          broadcastRoomModes(left.remainingRoom, { monster: true, splash: true });
        }
      }
      if (mmwLeft.moveToPublic) {
        broadcastMmwState();
      }
      broadcastPongSummary();
    });
  });

  const tickTimer = setInterval(() => {
    const now = Date.now();
    for (const room of manager.getAllRooms()) {
      const tick = manager.tickRoomModes(room, now);
      if (tick.monsterUpdated || tick.splashUpdated) {
        broadcastRoomModes(room, {
          monster: tick.monsterUpdated,
          splash: tick.splashUpdated,
        });
      }
      if (tick.knivesStarted) {
        broadcastToRoom(room.players.keys(), -1, {
          t: 'knives',
          round: tick.knivesStarted.round,
          map: tick.knivesStarted.map,
          seed: tick.knivesStarted.seed,
          taken: tick.knivesStarted.taken,
        });
      }
    }

    const mmwTick = manager.tickMmw(now);
    if (mmwTick.launchPlayerIds.length > 0 && mmwTick.launchRoom) {
      for (const id of mmwTick.launchPlayerIds) {
        const peer = clients.get(id);
        if (peer) handleJoinOrSwitchRoom(peer, mmwTick.launchRoom);
      }
      broadcastMmwState(mmwTick.launchPlayerIds);
    } else if (mmwTick.returnToPublicIds.length > 0) {
      for (const id of mmwTick.returnToPublicIds) {
        const peer = clients.get(id);
        if (peer) handleJoinOrSwitchRoom(peer, '');
      }
      broadcastMmwState(mmwTick.returnToPublicIds);
    } else if (mmwTick.changed) {
      broadcastMmwState();
    }
  }, 400);
  tickTimer.unref();

  const wsHeartbeat = setInterval(() => {
    for (const client of clients.values()) {
      if (client.ws.readyState === WebSocket.OPEN) {
        try {
          client.ws.ping();
        } catch {
          // ignore
        }
      }
    }
  }, 20_000);
  wsHeartbeat.unref();

  return {
    getStatus: () => ({
      ok: true,
      online: Math.max(clients.size, manager.getTotalOnlineCount()),
      rooms: manager.getPublicRoomList(),
      max: MAX_PLAYERS_PER_ROOM,
    }),
  };
}
