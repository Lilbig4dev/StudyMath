import type { Server as HttpServer } from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { DevscordStore } from './devscordStore.ts';
import {
  makeUserKey,
  type DevscordVoiceParticipant,
  type PresenceStatus,
} from '../utils/devscordTypes.ts';
import { sanitizeUsername, validateAvatarUrl } from '../utils/profileUtils.ts';

export const DEFAULT_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun3.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

interface DevscordSession {
  sessionId: string;
  clientId: string;
  userKey: string;
  username: string;
  avatarUrl: string;
  isOwner: boolean;
  status: PresenceStatus;
  customStatus: string;
  ws: WebSocket;
}

function safeSend(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // ignore closed socket race
    }
  }
}

export function attachDevscordWebSocketServer(httpServer: HttpServer, store = new DevscordStore()) {
  const sessions = new Map<string, DevscordSession>();
  const voiceParticipants = new Map<string, DevscordVoiceParticipant>();

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 2 * 1024 * 1024,
  });

  const buildOnlineStatusMap = (): Map<string, PresenceStatus> => {
    const map = new Map<string, PresenceStatus>();
    const rank: Record<PresenceStatus, number> = {
      online: 3,
      idle: 2,
      dnd: 1,
      offline: 0,
    };
    for (const s of sessions.values()) {
      const prev = map.get(s.userKey);
      if (!prev || rank[s.status] > rank[prev]) {
        map.set(s.userKey, s.status);
      }
    }
    return map;
  };

  const broadcastPresence = () => {
    const users = store.getAllUsers(buildOnlineStatusMap());
    for (const s of sessions.values()) {
      safeSend(s.ws, { t: 'presence', users });
    }
  };

  const broadcastServersToAll = () => {
    for (const s of sessions.values()) {
      safeSend(s.ws, {
        t: 'servers:sync',
        servers: store.getServersForUser(s.userKey),
        publicServers: store.getPublicDirectoryServers(),
      });
    }
  };

  const broadcastVoiceSync = () => {
    const all = [...voiceParticipants.values()];
    for (const s of sessions.values()) {
      const allowed = all.filter((vp) => store.canAccessChannel(s.userKey, vp.channelId));
      safeSend(s.ws, { t: 'vc:sync', participants: allowed });
    }
  };

  const broadcastToChannel = (channelId: string, payload: unknown, excludeSessionId?: string) => {
    for (const s of sessions.values()) {
      if (excludeSessionId && s.sessionId === excludeSessionId) continue;
      if (store.canAccessChannel(s.userKey, channelId)) {
        safeSend(s.ws, payload);
      }
    }
  };

  const sendSnapshot = (session: DevscordSession) => {
    const onlineMap = buildOnlineStatusMap();
    const visibleVoice = [...voiceParticipants.values()].filter((vp) =>
      store.canAccessChannel(session.userKey, vp.channelId)
    );
    safeSend(session.ws, {
      t: 'snapshot',
      selfUserKey: session.userKey,
      sessionId: session.sessionId,
      servers: store.getServersForUser(session.userKey),
      publicServers: store.getPublicDirectoryServers(),
      dmChannels: store.getDmChannelsForUser(session.userKey),
      users: store.getAllUsers(onlineMap),
      voiceParticipants: visibleVoice,
      iceServers: DEFAULT_ICE_SERVERS,
    });
  };

  httpServer.on('upgrade', (req, socket, head) => {
    try {
      const parsed = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (parsed.pathname !== '/devscord-ws') {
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
    const initialClientId = parsed.searchParams.get('cid') || crypto.randomUUID().slice(0, 12);
    const initialUsername = sanitizeUsername(parsed.searchParams.get('u') || '');
    const initialKey = makeUserKey(initialUsername, initialClientId);

    const userRecord = store.upsertUser({
      userKey: initialKey,
      username: initialUsername,
    });

    const session: DevscordSession = {
      sessionId: crypto.randomUUID().slice(0, 12),
      clientId: initialClientId,
      userKey: userRecord.userKey,
      username: userRecord.username,
      avatarUrl: userRecord.avatarUrl,
      isOwner: userRecord.isOwner,
      status: userRecord.status === 'offline' ? 'online' : userRecord.status,
      customStatus: userRecord.customStatus,
      ws,
    };
    sessions.set(session.sessionId, session);

    sendSnapshot(session);
    broadcastPresence();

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
        case 'hello': {
          const clientId =
            typeof msg.clientId === 'string' && msg.clientId.trim()
              ? msg.clientId.trim().slice(0, 40)
              : session.clientId;
          const username = sanitizeUsername(msg.username);
          const avatarCheck = validateAvatarUrl(msg.avatarUrl);
          const avatarUrl = avatarCheck.ok ? avatarCheck.value : '';
          const reqStatus =
            msg.status === 'online' ||
            msg.status === 'idle' ||
            msg.status === 'dnd' ||
            msg.status === 'offline'
              ? (msg.status as PresenceStatus)
              : session.status;
          const customStatus = typeof msg.customStatus === 'string' ? msg.customStatus : undefined;

          const nextKey = makeUserKey(username, clientId);
          const updatedUser = store.upsertUser({
            userKey: nextKey,
            username,
            avatarUrl,
            preferredStatus: reqStatus,
            customStatus,
          });

          session.clientId = clientId;
          session.userKey = updatedUser.userKey;
          session.username = updatedUser.username;
          session.avatarUrl = updatedUser.avatarUrl;
          session.isOwner = updatedUser.isOwner;
          session.status = reqStatus;
          session.customStatus = updatedUser.customStatus;

          // Update active voice participant if in VC
          const vp = voiceParticipants.get(session.sessionId);
          if (vp) {
            vp.userKey = session.userKey;
            vp.username = session.username;
            vp.avatarUrl = session.avatarUrl;
            vp.isOwner = session.isOwner;
            broadcastVoiceSync();
          }

          sendSnapshot(session);
          broadcastPresence();
          break;
        }

        case 'ping': {
          safeSend(ws, { t: 'pong', c: msg.c });
          break;
        }

        case 'history': {
          const channelId = typeof msg.channelId === 'string' ? msg.channelId : '';
          if (!channelId || !store.canAccessChannel(session.userKey, channelId)) {
            safeSend(ws, { t: 'error', error: 'Channel not accessible.' });
            return;
          }
          safeSend(ws, {
            t: 'history',
            channelId,
            messages: store.getMessages(session.userKey, channelId),
          });
          break;
        }

        case 'msg:send': {
          const channelId = typeof msg.channelId === 'string' ? msg.channelId : '';
          const res = store.sendMessage(session.userKey, channelId, {
            clientMsgId: msg.clientMsgId,
            content: msg.content,
            replyToId: msg.replyToId,
            attachments: msg.attachments,
          });
          if (!res.ok) {
            safeSend(ws, { t: 'error', error: res.error });
            return;
          }
          if (res.channel.kind === 'dm') {
            for (const s of sessions.values()) {
              if (res.channel.dmParticipantKeys?.includes(s.userKey)) {
                safeSend(s.ws, {
                  t: 'dm:upsert',
                  channel: res.channel,
                });
              }
            }
          }
          broadcastToChannel(channelId, {
            t: 'msg:new',
            channelId,
            message: res.message,
          });
          break;
        }

        case 'msg:edit': {
          const channelId = typeof msg.channelId === 'string' ? msg.channelId : '';
          const messageId = typeof msg.messageId === 'string' ? msg.messageId : '';
          const res = store.editMessage(session.userKey, channelId, messageId, msg.content);
          if (!res.ok) {
            safeSend(ws, { t: 'error', error: res.error });
            return;
          }
          broadcastToChannel(channelId, {
            t: 'msg:update',
            channelId,
            message: res.message,
          });
          break;
        }

        case 'msg:delete': {
          const channelId = typeof msg.channelId === 'string' ? msg.channelId : '';
          const messageId = typeof msg.messageId === 'string' ? msg.messageId : '';
          const res = store.deleteMessage(session.userKey, channelId, messageId);
          if (!res.ok) {
            safeSend(ws, { t: 'error', error: res.error });
            return;
          }
          broadcastToChannel(channelId, {
            t: 'msg:delete',
            channelId: res.channelId,
            messageId: res.messageId,
          });
          break;
        }

        case 'msg:react': {
          const channelId = typeof msg.channelId === 'string' ? msg.channelId : '';
          const messageId = typeof msg.messageId === 'string' ? msg.messageId : '';
          const res = store.toggleReaction(session.userKey, channelId, messageId, msg.emoji);
          if (!res.ok) {
            safeSend(ws, { t: 'error', error: res.error });
            return;
          }
          broadcastToChannel(channelId, {
            t: 'msg:update',
            channelId,
            message: res.message,
          });
          break;
        }

        case 'msg:pin': {
          const channelId = typeof msg.channelId === 'string' ? msg.channelId : '';
          const messageId = typeof msg.messageId === 'string' ? msg.messageId : '';
          const res = store.togglePin(session.userKey, channelId, messageId);
          if (!res.ok) {
            safeSend(ws, { t: 'error', error: res.error });
            return;
          }
          broadcastToChannel(channelId, {
            t: 'msg:update',
            channelId,
            message: res.message,
          });
          break;
        }

        case 'typing': {
          const channelId = typeof msg.channelId === 'string' ? msg.channelId : '';
          if (!channelId || !store.canAccessChannel(session.userKey, channelId)) return;
          broadcastToChannel(
            channelId,
            {
              t: 'typing',
              channelId,
              userKey: session.userKey,
              username: session.username,
            },
            session.sessionId
          );
          break;
        }

        case 'server:create': {
          const res = store.createServer(session.userKey, {
            name: msg.name,
            iconColor: msg.iconColor,
            iconUrl: msg.iconUrl,
            isPublic: msg.isPublic,
            template: msg.template,
          });
          if (!res.ok) {
            safeSend(ws, { t: 'error', error: res.error });
            return;
          }
          broadcastServersToAll();
          safeSend(ws, { t: 'server:created', server: res.server });
          break;
        }

        case 'server:update': {
          const serverId = typeof msg.serverId === 'string' ? msg.serverId : '';
          const res = store.updateServer(session.userKey, serverId, {
            name: msg.name,
            iconColor: msg.iconColor,
            iconUrl: msg.iconUrl,
            isPublic: msg.isPublic,
          });
          if (!res.ok) {
            safeSend(ws, { t: 'error', error: res.error });
            return;
          }
          broadcastServersToAll();
          break;
        }

        case 'server:delete': {
          const serverId = typeof msg.serverId === 'string' ? msg.serverId : '';
          const res = store.deleteServer(session.userKey, serverId);
          if (!res.ok) {
            safeSend(ws, { t: 'error', error: res.error });
            return;
          }
          for (const [sid, vp] of voiceParticipants.entries()) {
            if (vp.serverId === serverId) {
              voiceParticipants.delete(sid);
            }
          }
          broadcastServersToAll();
          broadcastVoiceSync();
          safeSend(ws, { t: 'server:deleted', serverId });
          break;
        }

        case 'server:invite': {
          const serverId = typeof msg.serverId === 'string' ? msg.serverId : '';
          const res = store.createInvite(session.userKey, serverId);
          if (!res.ok) {
            safeSend(ws, { t: 'error', error: res.error });
            return;
          }
          broadcastServersToAll();
          safeSend(ws, { t: 'server:invited', serverId, code: res.code });
          break;
        }

        case 'server:join': {
          const codeOrId = typeof msg.code === 'string' ? msg.code : '';
          const res = store.joinByInviteOrId(session.userKey, codeOrId);
          if (!res.ok) {
            safeSend(ws, { t: 'error', error: res.error });
            return;
          }
          broadcastServersToAll();
          safeSend(ws, { t: 'server:joined', server: res.server });
          break;
        }

        case 'server:leave': {
          const serverId = typeof msg.serverId === 'string' ? msg.serverId : '';
          const res = store.leaveServer(session.userKey, serverId);
          if (!res.ok) {
            safeSend(ws, { t: 'error', error: res.error });
            return;
          }
          const vp = voiceParticipants.get(session.sessionId);
          if (vp && vp.serverId === serverId) {
            voiceParticipants.delete(session.sessionId);
            broadcastVoiceSync();
          }
          broadcastServersToAll();
          break;
        }

        case 'channel:create': {
          const serverId = typeof msg.serverId === 'string' ? msg.serverId : '';
          const res = store.createChannel(session.userKey, serverId, {
            name: msg.name,
            kind: msg.kind,
            category: msg.category,
            topic: msg.topic,
          });
          if (!res.ok) {
            safeSend(ws, { t: 'error', error: res.error });
            return;
          }
          broadcastServersToAll();
          safeSend(ws, { t: 'channel:created', serverId, channel: res.channel });
          break;
        }

        case 'channel:update': {
          const serverId = typeof msg.serverId === 'string' ? msg.serverId : '';
          const channelId = typeof msg.channelId === 'string' ? msg.channelId : '';
          const res = store.updateChannel(session.userKey, serverId, channelId, {
            name: msg.name,
            topic: msg.topic,
          });
          if (!res.ok) {
            safeSend(ws, { t: 'error', error: res.error });
            return;
          }
          broadcastServersToAll();
          break;
        }

        case 'channel:delete': {
          const serverId = typeof msg.serverId === 'string' ? msg.serverId : '';
          const channelId = typeof msg.channelId === 'string' ? msg.channelId : '';
          const res = store.deleteChannel(session.userKey, serverId, channelId);
          if (!res.ok) {
            safeSend(ws, { t: 'error', error: res.error });
            return;
          }
          for (const [sid, vp] of voiceParticipants.entries()) {
            if (vp.channelId === channelId) {
              voiceParticipants.delete(sid);
            }
          }
          broadcastServersToAll();
          broadcastVoiceSync();
          break;
        }

        case 'dm:open': {
          const targetUserKey = typeof msg.targetUserKey === 'string' ? msg.targetUserKey : '';
          const res = store.openOrCreateDm(session.userKey, targetUserKey);
          if (!res.ok) {
            safeSend(ws, { t: 'error', error: res.error });
            return;
          }
          for (const s of sessions.values()) {
            if (res.channel.dmParticipantKeys?.includes(s.userKey)) {
              safeSend(s.ws, {
                t: 'dm:upsert',
                channel: res.channel,
                openForSender: s.sessionId === session.sessionId,
              });
            }
          }
          break;
        }

        case 'vc:join': {
          const channelId = typeof msg.channelId === 'string' ? msg.channelId : '';
          const loc = store.findChannelLocation(channelId);
          if (!loc || loc.kind !== 'server' || loc.channel.kind !== 'voice') {
            safeSend(ws, { t: 'error', error: 'Voice channel not found.' });
            return;
          }
          if (!store.canAccessChannel(session.userKey, channelId)) {
            safeSend(ws, { t: 'error', error: 'You cannot join this voice channel.' });
            return;
          }

          voiceParticipants.set(session.sessionId, {
            sessionId: session.sessionId,
            userKey: session.userKey,
            username: session.username,
            avatarUrl: session.avatarUrl,
            isOwner: session.isOwner,
            serverId: loc.server.id,
            channelId: loc.channel.id,
            muted: Boolean(msg.muted),
            deafened: Boolean(msg.deafened),
            speaking: false,
            videoOn: Boolean(msg.videoOn),
            screenSharing: Boolean(msg.screenSharing),
            joinedAt: Date.now(),
          });
          broadcastVoiceSync();
          break;
        }

        case 'vc:leave': {
          if (voiceParticipants.delete(session.sessionId)) {
            broadcastVoiceSync();
          }
          break;
        }

        case 'vc:state': {
          const vp = voiceParticipants.get(session.sessionId);
          if (!vp) return;
          if (typeof msg.muted === 'boolean') vp.muted = msg.muted;
          if (typeof msg.deafened === 'boolean') vp.deafened = msg.deafened;
          if (typeof msg.speaking === 'boolean') vp.speaking = msg.speaking;
          if (typeof msg.videoOn === 'boolean') vp.videoOn = msg.videoOn;
          if (typeof msg.screenSharing === 'boolean') vp.screenSharing = msg.screenSharing;
          broadcastVoiceSync();
          break;
        }

        case 'vc:rtc': {
          const toSessionId = typeof msg.toSessionId === 'string' ? msg.toSessionId : '';
          if (!toSessionId || !msg.data || typeof msg.data !== 'object') return;
          const selfVp = voiceParticipants.get(session.sessionId);
          const targetVp = voiceParticipants.get(toSessionId);
          if (!selfVp || !targetVp || selfVp.channelId !== targetVp.channelId) return;
          const targetSession = sessions.get(toSessionId);
          if (targetSession) {
            safeSend(targetSession.ws, {
              t: 'vc:rtc',
              fromSessionId: session.sessionId,
              data: msg.data,
            });
          }
          break;
        }
      }
    });

    ws.on('close', () => {
      sessions.delete(session.sessionId);
      if (voiceParticipants.delete(session.sessionId)) {
        broadcastVoiceSync();
      }
      broadcastPresence();
    });
  });

  return {
    store,
    getOnlineCount: () => sessions.size,
  };
}
