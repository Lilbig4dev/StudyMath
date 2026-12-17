import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Hash,
  Volume2,
  Plus,
  Compass,
  Users,
  Pin,
  Search,
  Send,
  Smile,
  ImagePlus,
  Mic,
  MicOff,
  Headphones,
  HeadphoneOff,
  PhoneOff,
  MonitorUp,
  Video,
  VideoOff,
  Settings,
  ChevronDown,
  ChevronRight,
  UserPlus,
  Trash2,
  Pencil,
  Reply,
  X,
  MessageSquare,
  Check,
  Menu,
  LogOut,
  Link2,
} from 'lucide-react';
import { useProfile } from '../contexts/ProfileContext';
import { useDevscordVoice } from '../hooks/useDevscordVoice';
import {
  QUICK_REACTIONS,
  type DevscordAttachment,
  type DevscordChannel,
  type DevscordMessage,
  type DevscordServer,
  type DevscordUserSummary,
  type DevscordVoiceParticipant,
  type PresenceStatus,
  type ServerTemplate,
} from '../utils/devscordTypes';
import {
  CreateChannelModal,
  CreateServerModal,
  InviteModal,
  JoinServerModal,
  NewDmModal,
  PinnedMessagesModal,
  ServerSettingsModal,
} from './DevscordModals';

const CLIENT_ID_KEY = 'studymath_devscord_cid_v1';
const STATUS_KEY = 'studymath_devscord_status_v1';
const CUSTOM_STATUS_KEY = 'studymath_devscord_custom_status_v1';

const EXTRA_EMOJIS = [
  '😀', '😂', '🥹', '😎', '🤯', '😭', '😤', '🤝',
  '👍', '👎', '❤️', '🔥', '💯', '🎉', '👀', '💀',
  '🎮', '🚀', '⚡', '👑', '💎', '🫡', '✅', '❌',
];

function getOrCreateClientId(): string {
  try {
    const existing = localStorage.getItem(CLIENT_ID_KEY);
    if (existing) return existing;
    const id = `cid-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    localStorage.setItem(CLIENT_ID_KEY, id);
    return id;
  } catch {
    return `cid-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function statusDotClass(status: PresenceStatus): string {
  switch (status) {
    case 'online':
      return 'bg-emerald-500';
    case 'idle':
      return 'bg-amber-400';
    case 'dnd':
      return 'bg-rose-500';
    default:
      return 'bg-slate-500';
  }
}

function renderMessageText(text: string): React.ReactNode[] {
  const parts = text.split(/(https:\/\/[^\s<>"']+|@[a-zA-Z0-9_.-]+)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('https://')) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sky-400 hover:underline break-all"
        >
          {part}
        </a>
      );
    }
    if (part.startsWith('@') && part.length > 1) {
      return (
        <span
          key={idx}
          className="px-1 py-0.5 rounded bg-[#5865F2]/25 text-[#c9cdfb] font-semibold"
        >
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

async function compressImageFileToDataUrl(file: File): Promise<string> {
  if (file.type === 'image/gif' && file.size <= 600_000) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read GIF'));
      reader.readAsDataURL(file);
    });
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 1280;
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          const scale = maxSide / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unsupported'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const pngData = canvas.toDataURL('image/png');
        if (pngData.length <= 650_000) {
          resolve(pngData);
          return;
        }
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => reject(new Error('Invalid image file'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.readAsDataURL(file);
  });
}

const VideoFeedTile: React.FC<{
  stream: MediaStream | null;
  muted?: boolean;
  participant: DevscordVoiceParticipant;
}> = ({ stream, muted = false, participant }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
      videoRef.current.play().catch(() => {});
    }
  }, [stream]);

  return (
    <div
      className={`relative rounded-2xl bg-[#11141d] border overflow-hidden aspect-video flex flex-col items-center justify-center transition-all ${
        participant.speaking
          ? 'border-emerald-400 ring-2 ring-emerald-400/50'
          : 'border-white/[0.08]'
      }`}
    >
      {stream && (participant.videoOn || participant.screenSharing) ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={muted}
          className={`w-full h-full ${participant.screenSharing ? 'object-contain bg-black' : 'object-cover'}`}
        />
      ) : (
        <div className="flex flex-col items-center gap-2">
          <div
            className={`w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-indigo-600/30 border-2 overflow-hidden flex items-center justify-center text-xl font-extrabold text-white transition-all ${
              participant.speaking ? 'border-emerald-400 scale-105' : 'border-white/15'
            }`}
          >
            {participant.avatarUrl ? (
              <img src={participant.avatarUrl} alt={participant.username} className="w-full h-full object-cover" />
            ) : (
              participant.username.slice(0, 2).toUpperCase()
            )}
          </div>
        </div>
      )}

      <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none">
        <div className="px-2.5 py-1 rounded-md bg-black/70 backdrop-blur-sm flex items-center gap-1.5 max-w-[75%]">
          {participant.isOwner && (
            <span className="text-[10px] font-extrabold text-blue-400 shrink-0">(OWNER)</span>
          )}
          <span className="text-xs font-bold text-white truncate">{participant.username}</span>
        </div>

        <div className="flex items-center gap-1">
          {participant.screenSharing && (
            <span className="px-2 py-0.5 rounded bg-rose-600 text-[10px] font-extrabold text-white">
              LIVE
            </span>
          )}
          {participant.deafened ? (
            <div className="w-6 h-6 rounded-md bg-rose-500/80 flex items-center justify-center text-white">
              <HeadphoneOff className="w-3.5 h-3.5" />
            </div>
          ) : participant.muted ? (
            <div className="w-6 h-6 rounded-md bg-black/70 flex items-center justify-center text-rose-400">
              <MicOff className="w-3.5 h-3.5" />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};

interface DevscordHubProps {
  onOpenProfile: () => void;
}

export const DevscordHub: React.FC<DevscordHubProps> = ({ onOpenProfile }) => {
  const { profile } = useProfile();
  const clientId = useMemo(() => getOrCreateClientId(), []);

  const [wsConnected, setWsConnected] = useState(false);
  const [selfUserKey, setSelfUserKey] = useState('');
  const [selfSessionId, setSelfSessionId] = useState('');
  const [servers, setServers] = useState<DevscordServer[]>([]);
  const [publicServers, setPublicServers] = useState<DevscordServer[]>([]);
  const [dmChannels, setDmChannels] = useState<DevscordChannel[]>([]);
  const [users, setUsers] = useState<DevscordUserSummary[]>([]);
  const [voiceParticipants, setVoiceParticipants] = useState<DevscordVoiceParticipant[]>([]);
  const [iceServers, setIceServers] = useState<Array<{ urls: string }>>([]);

  // Navigation State
  const [viewMode, setViewMode] = useState<'server' | 'dm'>('server');
  const [selectedServerId, setSelectedServerId] = useState<string>('srv-studymath');
  const [selectedChannelId, setSelectedChannelId] = useState<string>('ch-general');
  const [selectedDmId, setSelectedDmId] = useState<string | null>(null);
  const [showVoiceStage, setShowVoiceStage] = useState(false);

  // Messages & Unread State
  const [messagesByChannel, setMessagesByChannel] = useState<Record<string, DevscordMessage[]>>({});
  const [unreadChannels, setUnreadChannels] = useState<Record<string, number>>({});
  const [typingByChannel, setTypingByChannel] = useState<Record<string, Record<string, { username: string; expiresAt: number }>>>({});

  // Presence & Custom Status
  const [presenceStatus, setPresenceStatus] = useState<PresenceStatus>(() => {
    try {
      const s = localStorage.getItem(STATUS_KEY);
      if (s === 'online' || s === 'idle' || s === 'dnd' || s === 'offline') return s;
    } catch {
      // ignore
    }
    return 'online';
  });
  const [customStatus, setCustomStatus] = useState<string>(() => {
    try {
      return localStorage.getItem(CUSTOM_STATUS_KEY) || '';
    } catch {
      return '';
    }
  });
  const [statusPopoverOpen, setStatusPopoverOpen] = useState(false);

  // Composer & Message Actions State
  const [composerText, setComposerText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<DevscordAttachment[]>([]);
  const [replyingTo, setReplyingTo] = useState<DevscordMessage | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [emojiMenuOpen, setEmojiMenuOpen] = useState(false);
  const [reactingMessageId, setReactingMessageId] = useState<string | null>(null);
  const [attachmentUrlInput, setAttachmentUrlInput] = useState('');
  const [attachmentMenuOpen, setAttachmentMenuOpen] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  // Layout & Dropdowns / Modals
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showMembers, setShowMembers] = useState(true);
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const [serverMenuOpen, setServerMenuOpen] = useState(false);
  const [memberPopoverUser, setMemberPopoverUser] = useState<DevscordUserSummary | null>(null);

  const [createServerOpen, setCreateServerOpen] = useState(false);
  const [joinServerOpen, setJoinServerOpen] = useState(false);
  const [createChannelOpen, setCreateChannelOpen] = useState<{ open: boolean; kind: 'text' | 'voice' }>({
    open: false,
    kind: 'text',
  });
  const [inviteOpen, setInviteOpen] = useState(false);
  const [serverSettingsOpen, setServerSettingsOpen] = useState(false);
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [newDmOpen, setNewDmOpen] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const activeFeedChannelRef = useRef<string>('ch-general');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const lastTypingSentRef = useRef<number>(0);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const voice = useDevscordVoice({
    selfSessionId,
    voiceParticipants,
    iceServers,
    sendWs,
  });
  const handleRtcRef = useRef(voice.handleRtcSignal);
  handleRtcRef.current = voice.handleRtcSignal;

  // Derived active server & channel
  const activeServer = useMemo(
    () => servers.find((s) => s.id === selectedServerId) || servers[0] || null,
    [servers, selectedServerId]
  );

  const activeChannel = useMemo(() => {
    if (viewMode === 'dm') {
      return dmChannels.find((d) => d.id === selectedDmId) || dmChannels[0] || null;
    }
    if (!activeServer) return null;
    return (
      activeServer.channels.find((c) => c.id === selectedChannelId) ||
      activeServer.channels.find((c) => c.kind === 'text') ||
      activeServer.channels[0] ||
      null
    );
  }, [viewMode, dmChannels, selectedDmId, activeServer, selectedChannelId]);

  const activeFeedChannelId = activeChannel?.id || '';
  activeFeedChannelRef.current = activeFeedChannelId;

  // Connect & maintain WebSocket session to /devscord-ws
  useEffect(() => {
    let closedByEffect = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let attempt = 0;

    const connect = () => {
      if (closedByEffect) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const qs = new URLSearchParams({
        cid: clientId,
        u: profile.username || '',
      });
      const ws = new WebSocket(`${proto}//${window.location.host}/devscord-ws?${qs.toString()}`);
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        setWsConnected(true);
        ws.send(
          JSON.stringify({
            t: 'hello',
            clientId,
            username: profile.username,
            avatarUrl: profile.avatarUrl,
            status: presenceStatus,
            customStatus,
          })
        );
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ t: 'ping', c: Date.now() }));
          }
        }, 25000);
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }
        const type = typeof msg.t === 'string' ? msg.t : '';

        switch (type) {
          case 'snapshot': {
            const nextServers = (msg.servers as DevscordServer[]) || [];
            setSelfUserKey(String(msg.selfUserKey || ''));
            setSelfSessionId(String(msg.sessionId || ''));
            setServers(nextServers);
            setPublicServers((msg.publicServers as DevscordServer[]) || []);
            setDmChannels((msg.dmChannels as DevscordChannel[]) || []);
            setUsers((msg.users as DevscordUserSummary[]) || []);
            setVoiceParticipants((msg.voiceParticipants as DevscordVoiceParticipant[]) || []);
            setIceServers((msg.iceServers as Array<{ urls: string }>) || []);

            // Fetch history for current active channel
            const targetId = activeFeedChannelRef.current || nextServers[0]?.channels.find((c) => c.kind === 'text')?.id;
            if (targetId) {
              ws.send(JSON.stringify({ t: 'history', channelId: targetId }));
            }
            break;
          }

          case 'presence': {
            setUsers((msg.users as DevscordUserSummary[]) || []);
            break;
          }

          case 'servers:sync': {
            setServers((msg.servers as DevscordServer[]) || []);
            setPublicServers((msg.publicServers as DevscordServer[]) || []);
            break;
          }

          case 'server:created':
          case 'server:joined': {
            const srv = msg.server as DevscordServer | undefined;
            if (srv) {
              setViewMode('server');
              setSelectedServerId(srv.id);
              const firstText = srv.channels.find((c) => c.kind === 'text') || srv.channels[0];
              if (firstText) {
                setSelectedChannelId(firstText.id);
                setShowVoiceStage(firstText.kind === 'voice');
              }
            }
            break;
          }

          case 'server:deleted': {
            setSelectedServerId('srv-studymath');
            setSelectedChannelId('ch-general');
            setShowVoiceStage(false);
            break;
          }

          case 'channel:created': {
            const ch = msg.channel as DevscordChannel | undefined;
            const srvId = String(msg.serverId || '');
            if (ch && srvId) {
              setViewMode('server');
              setSelectedServerId(srvId);
              if (ch.kind === 'text') {
                setSelectedChannelId(ch.id);
                setShowVoiceStage(false);
              }
            }
            break;
          }

          case 'dm:upsert': {
            const dm = msg.channel as DevscordChannel | undefined;
            if (dm) {
              setDmChannels((prev) => {
                const rest = prev.filter((d) => d.id !== dm.id);
                return [dm, ...rest];
              });
              if (msg.openForSender) {
                setViewMode('dm');
                setSelectedDmId(dm.id);
                setShowVoiceStage(false);
                ws.send(JSON.stringify({ t: 'history', channelId: dm.id }));
              }
            }
            break;
          }

          case 'history': {
            const cid = String(msg.channelId || '');
            const list = (msg.messages as DevscordMessage[]) || [];
            setMessagesByChannel((prev) => ({ ...prev, [cid]: list }));
            break;
          }

          case 'msg:new': {
            const cid = String(msg.channelId || '');
            const newMsg = msg.message as DevscordMessage | undefined;
            if (!cid || !newMsg) break;
            setMessagesByChannel((prev) => {
              const existing = prev[cid] || [];
              if (existing.some((m) => m.id === newMsg.id)) return prev;
              return { ...prev, [cid]: [...existing, newMsg] };
            });
            if (cid !== activeFeedChannelRef.current) {
              setUnreadChannels((prev) => ({ ...prev, [cid]: (prev[cid] || 0) + 1 }));
            }
            // Clear typing for that author
            setTypingByChannel((prev) => {
              const chMap = prev[cid];
              if (!chMap || !chMap[newMsg.authorKey]) return prev;
              const nextCh = { ...chMap };
              delete nextCh[newMsg.authorKey];
              return { ...prev, [cid]: nextCh };
            });
            break;
          }

          case 'msg:update': {
            const cid = String(msg.channelId || '');
            const updated = msg.message as DevscordMessage | undefined;
            if (!cid || !updated) break;
            setMessagesByChannel((prev) => {
              const existing = prev[cid] || [];
              return {
                ...prev,
                [cid]: existing.map((m) => (m.id === updated.id ? updated : m)),
              };
            });
            break;
          }

          case 'msg:delete': {
            const cid = String(msg.channelId || '');
            const mid = String(msg.messageId || '');
            setMessagesByChannel((prev) => {
              const existing = prev[cid] || [];
              return {
                ...prev,
                [cid]: existing.filter((m) => m.id !== mid),
              };
            });
            break;
          }

          case 'typing': {
            const cid = String(msg.channelId || '');
            const uKey = String(msg.userKey || '');
            const uname = String(msg.username || '');
            if (!cid || !uKey || !uname) break;
            setTypingByChannel((prev) => ({
              ...prev,
              [cid]: {
                ...(prev[cid] || {}),
                [uKey]: { username: uname, expiresAt: Date.now() + 3600 },
              },
            }));
            break;
          }

          case 'vc:sync': {
            setVoiceParticipants((msg.participants as DevscordVoiceParticipant[]) || []);
            break;
          }

          case 'vc:rtc': {
            const fromSessionId = String(msg.fromSessionId || '');
            const data = msg.data as Record<string, unknown> | undefined;
            if (fromSessionId && data) {
              handleRtcRef.current(fromSessionId, data);
            }
            break;
          }

          case 'error': {
            const err = String(msg.error || 'Action failed.');
            setBannerError(err);
            setTimeout(() => setBannerError(null), 4000);
            break;
          }
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        if (!closedByEffect) {
          const delay = Math.min(5000, 750 + attempt * 750);
          attempt += 1;
          reconnectTimer = setTimeout(connect, delay);
        }
      };
    };

    connect();

    return () => {
      closedByEffect = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [clientId]);

  // Sync profile or presence changes immediately over live WS
  useEffect(() => {
    if (!wsConnected) return;
    sendWs({
      t: 'hello',
      clientId,
      username: profile.username,
      avatarUrl: profile.avatarUrl,
      status: presenceStatus,
      customStatus,
    });
  }, [wsConnected, clientId, profile.username, profile.avatarUrl, presenceStatus, customStatus, sendWs]);

  // Fetch message history when switching text channel or DM
  useEffect(() => {
    if (!wsConnected || !activeFeedChannelId) return;
    if (activeChannel?.kind === 'voice') return;
    setUnreadChannels((prev) => {
      if (!prev[activeFeedChannelId]) return prev;
      const next = { ...prev };
      delete next[activeFeedChannelId];
      return next;
    });
    sendWs({ t: 'history', channelId: activeFeedChannelId });
    setReplyingTo(null);
    setEditingMessageId(null);
    setSearchQuery('');
  }, [wsConnected, activeFeedChannelId, activeChannel?.kind, sendWs]);

  // Prune expired typing indicators every second
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setTypingByChannel((prev) => {
        let changed = false;
        const next: typeof prev = {};
        for (const [cid, entries] of Object.entries(prev)) {
          const kept: Record<string, { username: string; expiresAt: number }> = {};
          for (const [uKey, val] of Object.entries(entries)) {
            if (val.expiresAt > now) {
              kept[uKey] = val;
            } else {
              changed = true;
            }
          }
          if (Object.keys(kept).length > 0) next[cid] = kept;
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const currentMessages = useMemo(() => {
    const raw = messagesByChannel[activeFeedChannelId] || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter(
      (m) =>
        m.content.toLowerCase().includes(q) ||
        m.authorName.toLowerCase().includes(q)
    );
  }, [messagesByChannel, activeFeedChannelId, searchQuery]);

  const pinnedMessages = useMemo(
    () => (messagesByChannel[activeFeedChannelId] || []).filter((m) => m.pinned),
    [messagesByChannel, activeFeedChannelId]
  );

  // Auto-scroll chat feed when new messages arrive
  useEffect(() => {
    if (activeChannel?.kind !== 'voice' && !showVoiceStage) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [currentMessages.length, activeFeedChannelId, activeChannel?.kind, showVoiceStage]);

  const canManageActiveServer = Boolean(
    activeServer &&
      (profile.isOwner || activeServer.ownerKey === selfUserKey)
  );

  const groupedServerCategories = useMemo(() => {
    if (!activeServer) return [];
    const map = new Map<string, DevscordChannel[]>();
    for (const ch of activeServer.channels) {
      const cat = ch.category || (ch.kind === 'voice' ? 'VOICE CHANNELS' : 'TEXT CHANNELS');
      const list = map.get(cat) || [];
      list.push(ch);
      map.set(cat, list);
    }
    return [...map.entries()];
  }, [activeServer]);

  const userMap = useMemo(() => {
    const map = new Map<string, DevscordUserSummary>();
    for (const u of users) map.set(u.userKey, u);
    return map;
  }, [users]);

  const selfDisplayName = profile.username || userMap.get(selfUserKey)?.username || 'Guest';

  const getDmPeer = useCallback(
    (dm: DevscordChannel): DevscordUserSummary | null => {
      const otherKey = dm.dmParticipantKeys?.find((k) => k !== selfUserKey);
      return otherKey ? userMap.get(otherKey) || null : null;
    },
    [selfUserKey, userMap]
  );

  const activeServerMembers = useMemo(() => {
    if (viewMode === 'dm' && activeChannel?.dmParticipantKeys) {
      return activeChannel.dmParticipantKeys
        .map((k) => userMap.get(k))
        .filter((u): u is DevscordUserSummary => Boolean(u));
    }
    if (!activeServer) return users;
    return users.filter(
      (u) => activeServer.isPublic || u.isOwner || activeServer.memberKeys.includes(u.userKey)
    );
  }, [viewMode, activeChannel, activeServer, users, userMap]);

  const ownerMembers = activeServerMembers.filter((u) => u.isOwner && u.status !== 'offline');
  const onlineMembers = activeServerMembers.filter((u) => !u.isOwner && u.status !== 'offline');
  const offlineMembers = activeServerMembers.filter((u) => u.status === 'offline');

  const activeVoiceChannelObj = useMemo(() => {
    if (!voice.activeVoiceChannelId) return null;
    for (const srv of servers) {
      const ch = srv.channels.find((c) => c.id === voice.activeVoiceChannelId);
      if (ch) return { server: srv, channel: ch };
    }
    return null;
  }, [servers, voice.activeVoiceChannelId]);

  const stageChannelId =
    activeChannel?.kind === 'voice' ? activeChannel.id : voice.activeVoiceChannelId || '';

  const stageParticipants = useMemo(
    () => voiceParticipants.filter((vp) => vp.channelId === stageChannelId),
    [voiceParticipants, stageChannelId]
  );

  const handleSendMessage = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeFeedChannelId || activeChannel?.kind === 'voice') return;
    const trimmed = composerText.trim();
    if (!trimmed && pendingAttachments.length === 0) return;

    const clientMsgId = `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    sendWs({
      t: 'msg:send',
      channelId: activeFeedChannelId,
      clientMsgId,
      content: trimmed,
      replyToId: replyingTo?.id || undefined,
      attachments: pendingAttachments,
    });
    setComposerText('');
    setPendingAttachments([]);
    setReplyingTo(null);
    setEmojiMenuOpen(false);
    setAttachmentMenuOpen(false);
  };

  const handleComposerChange = (val: string) => {
    setComposerText(val);
    const now = Date.now();
    if (val.trim() && activeFeedChannelId && now - lastTypingSentRef.current > 1800) {
      lastTypingSentRef.current = now;
      sendWs({ t: 'typing', channelId: activeFeedChannelId });
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
      setBannerError('Only PNG, JPG, WebP, or GIF images are supported.');
      return;
    }
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      setPendingAttachments((prev) => [
        ...prev.slice(0, 3),
        {
          id: `local-${Date.now()}`,
          url: dataUrl,
          name: file.name,
          kind: 'image',
        },
      ]);
      setAttachmentMenuOpen(false);
    } catch {
      setBannerError('Could not process that image file.');
    }
  };

  const handleAddAttachmentUrl = () => {
    const trimmed = attachmentUrlInput.trim();
    if (!trimmed.startsWith('https://')) {
      setBannerError('Image or attachment URL must start with https://');
      return;
    }
    setPendingAttachments((prev) => [
      ...prev.slice(0, 3),
      {
        id: `link-${Date.now()}`,
        url: trimmed,
        name: trimmed.split('/').pop() || 'Image',
        kind: 'image',
      },
    ]);
    setAttachmentUrlInput('');
    setAttachmentMenuOpen(false);
  };

  const handleSaveEdit = (messageId: string) => {
    const cleaned = editingText.trim();
    if (!cleaned || !activeFeedChannelId) return;
    sendWs({
      t: 'msg:edit',
      channelId: activeFeedChannelId,
      messageId,
      content: cleaned,
    });
    setEditingMessageId(null);
    setEditingText('');
  };

  const selectChannel = (ch: DevscordChannel) => {
    setViewMode('server');
    setSelectedChannelId(ch.id);
    setMobileNavOpen(false);
    if (ch.kind === 'voice') {
      setShowVoiceStage(true);
      voice.joinVoiceChannel(ch.id);
    } else {
      setShowVoiceStage(false);
    }
  };

  const openDmWithUser = (targetUserKey: string) => {
    if (!targetUserKey || targetUserKey === selfUserKey) return;
    sendWs({ t: 'dm:open', targetUserKey });
    setMemberPopoverUser(null);
    setMobileNavOpen(false);
  };

  const activeTypingUsers = Object.entries(typingByChannel[activeFeedChannelId] || {})
    .filter(([uKey]) => uKey !== selfUserKey)
    .map(([, val]) => val.username);

  const isViewingVoiceStage = showVoiceStage || activeChannel?.kind === 'voice';

  return (
    <div className="h-[calc(100dvh-4rem)] w-full bg-[#090b10] text-slate-100 flex overflow-hidden relative select-none sm:select-text">
      {/* Hidden image input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={handleFileUpload}
        className="hidden"
      />

      {/* Error Toast */}
      {(bannerError || voice.micWarning) && (
        <div className="fixed bottom-4 right-4 z-50 max-w-sm px-4 py-2.5 rounded-xl bg-[#181c28] border border-amber-500/40 shadow-2xl flex items-center gap-3 text-xs text-amber-200">
          <span className="flex-1">{bannerError || voice.micWarning}</span>
          <button
            type="button"
            onClick={() => {
              setBannerError(null);
              voice.setMicWarning(null);
            }}
            className="text-slate-400 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Mobile Backdrop */}
      {mobileNavOpen && (
        <div
          onClick={() => setMobileNavOpen(false)}
          className="fixed inset-0 top-16 z-30 bg-black/60 md:hidden"
        />
      )}

      {/* ==================================================================== */}
      {/* LEFT DRAWER WRAPPER: Server Rail + Channel Sidebar                   */}
      {/* ==================================================================== */}
      <div
        className={`${
          mobileNavOpen ? 'flex fixed inset-y-0 top-16 left-0 z-40' : 'hidden md:flex'
        } h-full shrink-0`}
      >
        {/* COLUMN 1: Server Rail (72px) */}
        <aside
          aria-label="Devscord servers"
          className="w-[70px] bg-[#0b0d14] border-r border-white/[0.06] flex flex-col items-center py-3 gap-2 overflow-y-auto shrink-0"
        >
          {/* DM Home Button */}
          <div className="relative flex items-center justify-center w-full">
            {viewMode === 'dm' && (
              <span className="absolute left-0 w-1 h-8 rounded-r-full bg-white" />
            )}
            <button
              type="button"
              onClick={() => {
                setViewMode('dm');
                setShowVoiceStage(false);
                if (!selectedDmId && dmChannels[0]) setSelectedDmId(dmChannels[0].id);
              }}
              title="Direct Messages"
              className={`w-12 h-12 flex items-center justify-center transition-all ${
                viewMode === 'dm'
                  ? 'rounded-2xl bg-[#5865F2] text-white'
                  : 'rounded-[24px] hover:rounded-2xl bg-[#181c28] hover:bg-[#5865F2] text-slate-300 hover:text-white'
              }`}
            >
              <MessageSquare className="w-5 h-5" />
            </button>
          </div>

          <div className="w-8 h-[2px] rounded-full bg-white/[0.08] my-0.5" />

          {/* Server List */}
          {servers.map((srv) => {
            const active = viewMode === 'server' && activeServer?.id === srv.id;
            const hasUnread = srv.channels.some((c) => (unreadChannels[c.id] || 0) > 0);
            return (
              <div key={srv.id} className="relative flex items-center justify-center w-full group">
                {active ? (
                  <span className="absolute left-0 w-1 h-9 rounded-r-full bg-white transition-all" />
                ) : hasUnread ? (
                  <span className="absolute left-0 w-1 h-2.5 rounded-r-full bg-white" />
                ) : null}

                <button
                  type="button"
                  onClick={() => {
                    setViewMode('server');
                    setSelectedServerId(srv.id);
                    const firstText = srv.channels.find((c) => c.kind === 'text') || srv.channels[0];
                    if (firstText) {
                      setSelectedChannelId(firstText.id);
                      setShowVoiceStage(firstText.kind === 'voice');
                    }
                  }}
                  title={srv.name}
                  style={{ backgroundColor: srv.iconUrl ? undefined : active ? srv.iconColor : '#181c28' }}
                  className={`w-12 h-12 flex items-center justify-center font-extrabold text-sm text-white overflow-hidden transition-all ${
                    active
                      ? 'rounded-2xl shadow-lg'
                      : 'rounded-[24px] hover:rounded-2xl hover:opacity-95'
                  }`}
                >
                  {srv.iconUrl ? (
                    <img src={srv.iconUrl} alt={srv.name} className="w-full h-full object-cover" />
                  ) : (
                    srv.initials
                  )}
                </button>
              </div>
            );
          })}

          {/* Create Server */}
          <button
            type="button"
            onClick={() => setCreateServerOpen(true)}
            title="Create a Server"
            aria-label="Create a Server"
            className="w-12 h-12 rounded-[24px] hover:rounded-2xl bg-[#181c28] hover:bg-emerald-600 text-emerald-400 hover:text-white flex items-center justify-center transition-all shrink-0"
          >
            <Plus className="w-5 h-5" />
          </button>

          {/* Explore / Join Invite */}
          <button
            type="button"
            onClick={() => setJoinServerOpen(true)}
            title="Join by Invite or Explore Servers"
            aria-label="Explore Servers"
            className="w-12 h-12 rounded-[24px] hover:rounded-2xl bg-[#181c28] hover:bg-emerald-600 text-emerald-400 hover:text-white flex items-center justify-center transition-all shrink-0"
          >
            <Compass className="w-5 h-5" />
          </button>
        </aside>

        {/* COLUMN 2: Channels / DM Sidebar (248px) */}
        <aside className="w-[248px] bg-[#11141d] border-r border-white/[0.06] flex flex-col shrink-0">
          {/* Header */}
          {viewMode === 'dm' ? (
            <div className="h-12 px-3.5 border-b border-white/[0.06] flex items-center justify-between shrink-0">
              <span className="text-sm font-extrabold text-white">Direct Messages</span>
              <button
                type="button"
                onClick={() => setNewDmOpen(true)}
                title="Start New DM"
                className="w-7 h-7 rounded-md hover:bg-white/[0.08] flex items-center justify-center text-slate-300 hover:text-white"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="relative h-12 px-3.5 border-b border-white/[0.06] flex items-center justify-between shrink-0">
              <button
                type="button"
                onClick={() => setServerMenuOpen((v) => !v)}
                className="flex-1 flex items-center justify-between gap-2 text-left py-1.5 rounded-md hover:bg-white/[0.04] px-1 -mx-1 transition-colors min-w-0"
              >
                <span className="text-sm font-extrabold text-white truncate">
                  {activeServer?.name || 'Devscord'}
                </span>
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
              </button>

              {serverMenuOpen && activeServer && (
                <div className="absolute top-12 left-2.5 right-2.5 z-40 rounded-xl bg-[#090b10] border border-white/[0.12] shadow-2xl p-1.5 space-y-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setServerMenuOpen(false);
                      setInviteOpen(true);
                    }}
                    className="w-full px-2.5 py-2 rounded-lg hover:bg-[#5865F2] text-indigo-300 hover:text-white font-semibold flex items-center justify-between"
                  >
                    <span>Invite People</span>
                    <UserPlus className="w-3.5 h-3.5" />
                  </button>

                  {canManageActiveServer && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setServerMenuOpen(false);
                          setCreateChannelOpen({ open: true, kind: 'text' });
                        }}
                        className="w-full px-2.5 py-2 rounded-lg hover:bg-white/[0.08] text-slate-200 font-semibold flex items-center justify-between"
                      >
                        <span>Create Channel</span>
                        <Plus className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setServerMenuOpen(false);
                          setServerSettingsOpen(true);
                        }}
                        className="w-full px-2.5 py-2 rounded-lg hover:bg-white/[0.08] text-slate-200 font-semibold flex items-center justify-between"
                      >
                        <span>Server Settings</span>
                        <Settings className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}

                  {activeServer.id !== 'srv-studymath' && activeServer.ownerKey !== selfUserKey && (
                    <button
                      type="button"
                      onClick={() => {
                        setServerMenuOpen(false);
                        sendWs({ t: 'server:leave', serverId: activeServer.id });
                        setSelectedServerId('srv-studymath');
                      }}
                      className="w-full px-2.5 py-2 rounded-lg hover:bg-rose-500/20 text-rose-400 font-semibold flex items-center justify-between"
                    >
                      <span>Leave Server</span>
                      <LogOut className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Channel / DM Scroll List */}
          <div className="flex-1 overflow-y-auto px-2 py-3 space-y-4">
            {viewMode === 'dm' ? (
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => setNewDmOpen(true)}
                  className="w-full px-2.5 py-2 rounded-lg bg-[#181c28] hover:bg-white/[0.08] border border-white/[0.06] text-xs font-semibold text-slate-200 flex items-center gap-2 mb-2"
                >
                  <UserPlus className="w-3.5 h-3.5 text-[#5865F2]" />
                  <span>Find / Start a DM</span>
                </button>

                {dmChannels.length === 0 ? (
                  <p className="px-2 py-4 text-xs text-slate-500 text-center">
                    No direct messages yet. Click a member or use Find / Start a DM.
                  </p>
                ) : (
                  dmChannels.map((dm) => {
                    const peer = getDmPeer(dm);
                    const active = activeChannel?.id === dm.id;
                    const unread = unreadChannels[dm.id] || 0;
                    const label = peer?.username || dm.name;
                    return (
                      <button
                        key={dm.id}
                        type="button"
                        onClick={() => {
                          setSelectedDmId(dm.id);
                          setShowVoiceStage(false);
                          setMobileNavOpen(false);
                        }}
                        className={`w-full px-2 py-1.5 rounded-lg flex items-center justify-between gap-2 transition-colors ${
                          active
                            ? 'bg-white/[0.1] text-white'
                            : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="relative w-7 h-7 rounded-full bg-indigo-600/30 flex items-center justify-center text-[11px] font-bold text-white shrink-0">
                            {peer?.avatarUrl ? (
                              <img src={peer.avatarUrl} alt={label} className="w-full h-full rounded-full object-cover" />
                            ) : (
                              label.slice(0, 2).toUpperCase()
                            )}
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#11141d] ${statusDotClass(
                                peer?.status || 'offline'
                              )}`}
                            />
                          </div>
                          <span className="text-xs font-semibold truncate">{label}</span>
                        </div>
                        {unread > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-[10px] font-mono font-bold text-white">
                            {unread}
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            ) : (
              groupedServerCategories.map(([cat, channels]) => {
                const collapsed = Boolean(collapsedCategories[cat]);
                const hasVoice = channels.some((c) => c.kind === 'voice');
                return (
                  <div key={cat} className="space-y-0.5">
                    <div className="flex items-center justify-between px-1 py-1">
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedCategories((prev) => ({ ...prev, [cat]: !prev[cat] }))
                        }
                        className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400 hover:text-slate-200"
                      >
                        {collapsed ? (
                          <ChevronRight className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                        <span>{cat}</span>
                      </button>

                      {canManageActiveServer && (
                        <button
                          type="button"
                          onClick={() =>
                            setCreateChannelOpen({ open: true, kind: hasVoice ? 'voice' : 'text' })
                          }
                          title={`Create channel in ${cat}`}
                          className="text-slate-400 hover:text-white"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {!collapsed &&
                      channels.map((ch) => {
                        const isSelected = activeChannel?.id === ch.id;
                        const isInThisVc = ch.kind === 'voice' && voice.activeVoiceChannelId === ch.id;
                        const vcUsers = ch.kind === 'voice' ? voiceParticipants.filter((vp) => vp.channelId === ch.id) : [];
                        const unread = unreadChannels[ch.id] || 0;

                        return (
                          <div key={ch.id} className="space-y-0.5">
                            <div
                              className={`group flex items-center justify-between rounded-lg px-2 py-1.5 cursor-pointer transition-colors ${
                                isSelected || isInThisVc
                                  ? 'bg-white/[0.1] text-white'
                                  : unread > 0
                                  ? 'text-white hover:bg-white/[0.05]'
                                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                              }`}
                              onClick={() => selectChannel(ch)}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {ch.kind === 'voice' ? (
                                  <Volume2
                                    className={`w-4 h-4 shrink-0 ${
                                      isInThisVc ? 'text-emerald-400' : 'text-slate-400'
                                    }`}
                                  />
                                ) : (
                                  <Hash className="w-4 h-4 text-slate-400 shrink-0" />
                                )}
                                <span
                                  className={`text-[13px] truncate ${
                                    isSelected || unread > 0 ? 'font-bold' : 'font-medium'
                                  }`}
                                >
                                  {ch.name}
                                </span>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                {unread > 0 && (
                                  <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-[10px] font-mono font-bold text-white">
                                    {unread}
                                  </span>
                                )}
                                {ch.kind === 'voice' && vcUsers.length > 0 && (
                                  <span className="text-[10px] font-mono text-slate-400 px-1">
                                    {vcUsers.length}
                                  </span>
                                )}
                                {canManageActiveServer && activeServer && activeServer.channels.filter((x) => x.kind === 'text').length > 1 && (
                                  <button
                                    type="button"
                                    title="Delete channel"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      sendWs({
                                        t: 'channel:delete',
                                        serverId: activeServer.id,
                                        channelId: ch.id,
                                      });
                                    }}
                                    className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-rose-400 p-0.5"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Live Voice Channel Participants nested directly beneath VC */}
                            {ch.kind === 'voice' && vcUsers.length > 0 && (
                              <div className="pl-6 pr-1 space-y-1 py-0.5">
                                {vcUsers.map((vp) => (
                                  <div
                                    key={vp.sessionId}
                                    className="flex items-center justify-between gap-2 px-1.5 py-1 rounded-md hover:bg-white/[0.04]"
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      <div
                                        className={`w-5 h-5 rounded-full overflow-hidden flex items-center justify-center text-[9px] font-bold bg-indigo-600/30 text-white shrink-0 ${
                                          vp.speaking ? 'ring-2 ring-emerald-400' : ''
                                        }`}
                                      >
                                        {vp.avatarUrl ? (
                                          <img src={vp.avatarUrl} alt={vp.username} className="w-full h-full object-cover" />
                                        ) : (
                                          vp.username.slice(0, 2).toUpperCase()
                                        )}
                                      </div>
                                      <span className="text-xs font-medium text-slate-200 truncate">
                                        {vp.username}
                                      </span>
                                      {vp.isOwner && (
                                        <span className="text-[9px] font-extrabold text-blue-400 shrink-0">
                                          (OWNER)
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      {vp.screenSharing && (
                                        <span className="px-1 py-0.2 rounded bg-rose-600 text-[8px] font-extrabold text-white">
                                          LIVE
                                        </span>
                                      )}
                                      {vp.deafened ? (
                                        <HeadphoneOff className="w-3 h-3 text-rose-400" />
                                      ) : vp.muted ? (
                                        <MicOff className="w-3 h-3 text-rose-400" />
                                      ) : null}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>
                );
              })
            )}
          </div>

          {/* Active Voice Connection Dock */}
          {voice.activeVoiceChannelId && activeVoiceChannelObj && (
            <div className="px-3 py-2.5 bg-[#0e1419] border-t border-emerald-500/20 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('server');
                    setSelectedServerId(activeVoiceChannelObj.server.id);
                    setSelectedChannelId(activeVoiceChannelObj.channel.id);
                    setShowVoiceStage(true);
                  }}
                  className="text-left min-w-0"
                >
                  <div className="flex items-center gap-1.5 text-emerald-400 text-xs font-extrabold">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    <span>Voice Connected</span>
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {activeVoiceChannelObj.channel.name} / {activeVoiceChannelObj.server.name}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={voice.leaveVoiceChannel}
                  title="Disconnect Voice"
                  className="w-8 h-8 rounded-lg bg-rose-500/15 hover:bg-rose-600 text-rose-300 hover:text-white flex items-center justify-center transition-colors shrink-0"
                >
                  <PhoneOff className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={voice.toggleCamera}
                  className={`h-7 rounded-md text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors ${
                    voice.videoOn
                      ? 'bg-[#5865F2] text-white'
                      : 'bg-white/[0.06] hover:bg-white/[0.12] text-slate-200'
                  }`}
                >
                  {voice.videoOn ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
                  <span>Video</span>
                </button>
                <button
                  type="button"
                  onClick={voice.toggleScreenShare}
                  className={`h-7 rounded-md text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors ${
                    voice.screenSharing
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white/[0.06] hover:bg-white/[0.12] text-slate-200'
                  }`}
                >
                  <MonitorUp className="w-3.5 h-3.5" />
                  <span>Screen</span>
                </button>
              </div>
            </div>
          )}

          {/* User Control Bar */}
          <div className="relative px-2.5 py-2 bg-[#0b0d14] border-t border-white/[0.06] flex items-center justify-between gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setStatusPopoverOpen((v) => !v)}
              className="flex items-center gap-2 min-w-0 p-1 rounded-lg hover:bg-white/[0.06] transition-colors flex-1 text-left"
            >
              <div
                className={`relative w-8 h-8 rounded-full bg-indigo-600/30 flex items-center justify-center text-xs font-extrabold text-white shrink-0 ${
                  voice.speaking ? 'ring-2 ring-emerald-400' : ''
                }`}
              >
                {profile.avatarUrl ? (
                  <img src={profile.avatarUrl} alt={selfDisplayName} className="w-full h-full rounded-full object-cover" />
                ) : (
                  selfDisplayName.slice(0, 2).toUpperCase()
                )}
                <span
                  className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#0b0d14] ${statusDotClass(
                    wsConnected ? presenceStatus : 'offline'
                  )}`}
                />
              </div>

              <div className="min-w-0 leading-tight">
                <div className="flex items-center gap-1">
                  <span className="text-xs font-bold text-white truncate">{selfDisplayName}</span>
                  {profile.isOwner && (
                    <span className="text-[9px] font-extrabold text-blue-400 shrink-0">(OWNER)</span>
                  )}
                </div>
                <div className="text-[10px] text-slate-400 truncate">
                  {customStatus || (wsConnected ? presenceStatus : 'Reconnecting...')}
                </div>
              </div>
            </button>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={voice.toggleMute}
                title={voice.muted ? 'Unmute Mic' : 'Mute Mic'}
                className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
                  voice.muted || voice.deafened
                    ? 'text-rose-400 bg-rose-500/10 hover:bg-rose-500/20'
                    : 'text-slate-300 hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                {voice.muted || voice.deafened ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={voice.toggleDeafen}
                title={voice.deafened ? 'Undeafen' : 'Deafen'}
                className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
                  voice.deafened
                    ? 'text-rose-400 bg-rose-500/10 hover:bg-rose-500/20'
                    : 'text-slate-300 hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                {voice.deafened ? <HeadphoneOff className="w-4 h-4" /> : <Headphones className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={onOpenProfile}
                title="Edit Username & Profile Picture"
                className="w-8 h-8 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.08] flex items-center justify-center transition-colors"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>

            {statusPopoverOpen && (
              <div className="absolute bottom-14 left-2 right-2 z-50 rounded-xl bg-[#090b10] border border-white/[0.12] shadow-2xl p-3 space-y-2.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Online Status
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'online', label: 'Online', dot: 'bg-emerald-500' },
                      { id: 'idle', label: 'Idle', dot: 'bg-amber-400' },
                      { id: 'dnd', label: 'Do Not Disturb', dot: 'bg-rose-500' },
                      { id: 'offline', label: 'Invisible', dot: 'bg-slate-500' },
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        setPresenceStatus(st.id);
                        localStorage.setItem(STATUS_KEY, st.id);
                        setStatusPopoverOpen(false);
                      }}
                      className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 ${
                        presenceStatus === st.id
                          ? 'bg-[#5865F2] text-white'
                          : 'bg-[#181c28] text-slate-300 hover:text-white'
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full ${st.dot}`} />
                      <span className="truncate">{st.label}</span>
                    </button>
                  ))}
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Custom Status
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={customStatus}
                    onChange={(e) => {
                      setCustomStatus(e.target.value);
                      localStorage.setItem(CUSTOM_STATUS_KEY, e.target.value);
                    }}
                    placeholder="Playing Gilla..."
                    className="w-full h-8 px-2.5 rounded-lg bg-[#11141d] border border-white/[0.1] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#5865F2]"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setStatusPopoverOpen(false);
                    onOpenProfile();
                  }}
                  className="w-full h-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-bold text-white"
                >
                  Edit Username & Avatar
                </button>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* ==================================================================== */}
      {/* COLUMN 3: MAIN CHAT OR VOICE STAGE                                   */}
      {/* ==================================================================== */}
      <section className="flex-1 bg-[#161923] flex flex-col min-w-0">
        {/* Top Channel Header */}
        <header className="h-12 px-3 sm:px-4 border-b border-white/[0.06] flex items-center justify-between gap-3 shrink-0 bg-[#161923]">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-label="Toggle channels menu"
              className="md:hidden w-8 h-8 rounded-lg hover:bg-white/[0.08] flex items-center justify-center text-slate-300"
            >
              <Menu className="w-4 h-4" />
            </button>

            {isViewingVoiceStage ? (
              <Volume2 className="w-5 h-5 text-emerald-400 shrink-0" />
            ) : activeChannel?.kind === 'dm' ? (
              <MessageSquare className="w-5 h-5 text-[#5865F2] shrink-0" />
            ) : (
              <Hash className="w-5 h-5 text-slate-400 shrink-0" />
            )}

            <h2 className="text-sm font-extrabold text-white truncate">
              {activeChannel
                ? activeChannel.kind === 'dm'
                  ? getDmPeer(activeChannel)?.username || activeChannel.name
                  : activeChannel.name
                : 'Select a channel'}
            </h2>

            {activeChannel?.topic && (
              <span className="hidden lg:inline text-xs text-slate-400 truncate border-l border-white/[0.1] pl-3 ml-1">
                {activeChannel.topic}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {!profile.username && (
              <button
                type="button"
                onClick={onOpenProfile}
                className="h-7 px-2.5 rounded-md bg-[#5865F2] hover:bg-[#4752C4] text-[11px] font-bold text-white whitespace-nowrap"
              >
                Set Username
              </button>
            )}

            {voice.activeVoiceChannelId && activeChannel?.kind !== 'voice' && (
              <button
                type="button"
                onClick={() => setShowVoiceStage((v) => !v)}
                className={`h-8 px-2.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                  showVoiceStage
                    ? 'bg-emerald-600 text-white'
                    : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300'
                }`}
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{showVoiceStage ? 'Back to Chat' : 'VC Stage'}</span>
              </button>
            )}

            {!isViewingVoiceStage && activeChannel && (
              <>
                <button
                  type="button"
                  onClick={() => setPinnedOpen(true)}
                  title="Pinned Messages"
                  className="h-8 px-2.5 rounded-lg hover:bg-white/[0.08] text-slate-300 hover:text-white flex items-center gap-1.5 text-xs font-semibold"
                >
                  <Pin className="w-4 h-4" />
                  {pinnedMessages.length > 0 && (
                    <span className="font-mono text-[11px]">{pinnedMessages.length}</span>
                  )}
                </button>

                <div className="relative hidden sm:block w-36 lg:w-48">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search chat"
                    className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#0b0d14] border border-white/[0.08] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#5865F2]"
                  />
                </div>
              </>
            )}

            <button
              type="button"
              onClick={() => setShowMembers((v) => !v)}
              title="Toggle Member List"
              className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
                showMembers ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              <Users className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Body: Voice Stage OR Message Feed */}
        {isViewingVoiceStage ? (
          <div className="flex-1 bg-[#0b0e15] flex flex-col justify-between p-4 sm:p-6 overflow-y-auto">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-lg font-extrabold text-white">
                  {activeVoiceChannelObj?.channel.name || activeChannel?.name || 'Voice Channel'}
                </h3>
                <p className="text-xs text-slate-400 font-mono tabular-nums">
                  {stageParticipants.length} connected in voice
                </p>
              </div>
              {activeChannel?.kind !== 'voice' && (
                <button
                  type="button"
                  onClick={() => setShowVoiceStage(false)}
                  className="h-8 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-xs font-bold text-white"
                >
                  Return to Text Chat
                </button>
              )}
            </div>

            {stageParticipants.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center gap-3 py-12">
                <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                  <Volume2 className="w-8 h-8" />
                </div>
                <div>
                  <p className="text-base font-extrabold text-white">Voice Channel Ready</p>
                  <p className="text-xs text-slate-400 mt-1">
                    Click Join Voice to start talking, sharing your screen, or turning on video.
                  </p>
                </div>
                {activeChannel && (
                  <button
                    type="button"
                    onClick={() => voice.joinVoiceChannel(activeChannel.id)}
                    className="h-10 px-6 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-bold text-white"
                  >
                    Join Voice
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 my-auto">
                {stageParticipants.map((p) => {
                  const isSelf = p.sessionId === selfSessionId;
                  const stream = isSelf ? voice.localVideoStream : voice.remoteVideoStreams[p.sessionId] || null;
                  return (
                    <VideoFeedTile
                      key={p.sessionId}
                      participant={p}
                      stream={stream}
                      muted={isSelf}
                    />
                  );
                })}
              </div>
            )}

            {/* Floating Bottom VC Dock */}
            <div className="pt-5 flex items-center justify-center gap-3 flex-wrap">
              <button
                type="button"
                onClick={voice.toggleMute}
                title={voice.muted ? 'Unmute' : 'Mute'}
                className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                  voice.muted || voice.deafened
                    ? 'bg-white text-slate-950'
                    : 'bg-[#181c28] hover:bg-white/[0.14] text-white border border-white/[0.1]'
                }`}
              >
                {voice.muted || voice.deafened ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>

              <button
                type="button"
                onClick={voice.toggleDeafen}
                title={voice.deafened ? 'Undeafen' : 'Deafen'}
                className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                  voice.deafened
                    ? 'bg-white text-slate-950'
                    : 'bg-[#181c28] hover:bg-white/[0.14] text-white border border-white/[0.1]'
                }`}
              >
                {voice.deafened ? <HeadphoneOff className="w-5 h-5" /> : <Headphones className="w-5 h-5" />}
              </button>

              <button
                type="button"
                onClick={voice.toggleCamera}
                title="Toggle Camera"
                className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                  voice.videoOn
                    ? 'bg-[#5865F2] text-white'
                    : 'bg-[#181c28] hover:bg-white/[0.14] text-white border border-white/[0.1]'
                }`}
              >
                {voice.videoOn ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
              </button>

              <button
                type="button"
                onClick={voice.toggleScreenShare}
                title="Share Screen"
                className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                  voice.screenSharing
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#181c28] hover:bg-white/[0.14] text-white border border-white/[0.1]'
                }`}
              >
                <MonitorUp className="w-5 h-5" />
              </button>

              {voice.activeVoiceChannelId ? (
                <button
                  type="button"
                  onClick={voice.leaveVoiceChannel}
                  title="Disconnect"
                  className="w-12 h-12 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center transition-colors"
                >
                  <PhoneOff className="w-5 h-5" />
                </button>
              ) : activeChannel ? (
                <button
                  type="button"
                  onClick={() => voice.joinVoiceChannel(activeChannel.id)}
                  className="h-12 px-5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-sm font-bold text-white"
                >
                  Join Voice
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <>
            {/* Message Scroll Feed */}
            <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-1">
              {activeChannel && (
                <div className="pb-5 mb-3 border-b border-white/[0.06]">
                  <div className="w-14 h-14 rounded-2xl bg-[#1f2433] border border-white/[0.08] flex items-center justify-center text-white mb-3">
                    {activeChannel.kind === 'dm' ? (
                      <MessageSquare className="w-7 h-7 text-[#5865F2]" />
                    ) : (
                      <Hash className="w-7 h-7 text-slate-300" />
                    )}
                  </div>
                  <h3 className="text-xl sm:text-2xl font-extrabold text-white">
                    {activeChannel.kind === 'dm'
                      ? getDmPeer(activeChannel)?.username || activeChannel.name
                      : `Welcome to #${activeChannel.name}!`}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-400 mt-1">
                    {activeChannel.kind === 'dm'
                      ? 'This is the start of your direct message history.'
                      : activeChannel.topic || `This is the start of the #${activeChannel.name} channel.`}
                  </p>
                </div>
              )}

              {viewMode === 'dm' && !activeChannel && (
                <div className="py-16 text-center space-y-3">
                  <p className="text-sm font-bold text-slate-200">Pick a friend or start a new DM</p>
                  <button
                    type="button"
                    onClick={() => setNewDmOpen(true)}
                    className="h-9 px-4 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] text-xs font-bold text-white"
                  >
                    New Direct Message
                  </button>
                </div>
              )}

              {currentMessages.map((msg, idx) => {
                const prev = idx > 0 ? currentMessages[idx - 1] : null;
                const compact =
                  Boolean(prev) &&
                  !msg.replyTo &&
                  prev!.authorKey === msg.authorKey &&
                  msg.createdAt - prev!.createdAt < 4 * 60 * 1000;

                const isOwn = msg.authorKey === selfUserKey;
                const canDelete = isOwn || canManageActiveServer;
                const canPin = isOwn || canManageActiveServer;

                return (
                  <div
                    key={msg.id}
                    className={`group relative rounded-lg px-2 py-1 hover:bg-white/[0.03] transition-colors ${
                      compact ? 'mt-0' : 'mt-3 pt-1.5'
                    } ${msg.pinned ? 'bg-amber-500/[0.05]' : ''}`}
                  >
                    {/* Reply Header */}
                    {msg.replyTo && (
                      <div className="flex items-center gap-2 ml-12 mb-1 px-2.5 py-1 rounded-md bg-white/[0.04] text-[11px] text-slate-400 max-w-xl">
                        <Reply className="w-3 h-3 text-slate-500 shrink-0" />
                        <span className="font-bold text-slate-200 shrink-0">
                          @{msg.replyTo.authorName}
                        </span>
                        <span className="truncate">{msg.replyTo.content}</span>
                      </div>
                    )}

                    <div className="flex items-start gap-3">
                      {compact ? (
                        <div className="w-10 shrink-0 text-[10px] font-mono text-slate-500 opacity-0 group-hover:opacity-100 text-right pt-1">
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-indigo-600/30 flex items-center justify-center text-xs font-extrabold text-white overflow-hidden shrink-0 mt-0.5">
                          {msg.authorAvatar ? (
                            <img src={msg.authorAvatar} alt={msg.authorName} className="w-full h-full object-cover" />
                          ) : (
                            msg.authorName.slice(0, 2).toUpperCase()
                          )}
                        </div>
                      )}

                      <div className="flex-1 min-w-0">
                        {!compact && (
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-white">{msg.authorName}</span>
                            {msg.authorIsOwner && (
                              <span className="text-[10px] font-extrabold text-blue-400 tracking-wide">
                                (OWNER)
                              </span>
                            )}
                            <span className="text-[11px] font-mono text-slate-500">
                              {new Date(msg.createdAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                            {msg.pinned && (
                              <span className="text-[10px] font-bold text-amber-400 flex items-center gap-0.5">
                                <Pin className="w-3 h-3" /> Pinned
                              </span>
                            )}
                          </div>
                        )}

                        {editingMessageId === msg.id ? (
                          <div className="mt-1 space-y-1.5 max-w-xl">
                            <input
                              type="text"
                              value={editingText}
                              onChange={(e) => setEditingText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveEdit(msg.id);
                                if (e.key === 'Escape') setEditingMessageId(null);
                              }}
                              className="w-full h-9 px-3 rounded-lg bg-[#0b0d14] border border-[#5865F2] text-sm text-white focus:outline-none"
                              autoFocus
                            />
                            <div className="flex items-center gap-2 text-[11px]">
                              <button
                                type="button"
                                onClick={() => handleSaveEdit(msg.id)}
                                className="text-emerald-400 font-bold hover:underline"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingMessageId(null)}
                                className="text-slate-400 hover:text-white"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          msg.content && (
                            <div className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                              {renderMessageText(msg.content)}
                              {msg.editedAt && (
                                <span className="ml-1.5 text-[10px] text-slate-500">(edited)</span>
                              )}
                            </div>
                          )
                        )}

                        {/* Attachments */}
                        {msg.attachments.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {msg.attachments.map((att) => (
                              <button
                                key={att.id}
                                type="button"
                                onClick={() => setLightboxUrl(att.url)}
                                className="rounded-xl overflow-hidden border border-white/[0.08] bg-[#0b0d14] max-w-xs sm:max-w-sm block"
                              >
                                <img
                                  src={att.url}
                                  alt={att.name}
                                  loading="lazy"
                                  className="max-h-72 w-auto object-contain"
                                />
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Reactions */}
                        {msg.reactions.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            {msg.reactions.map((r) => {
                              const reacted = r.userKeys.includes(selfUserKey);
                              return (
                                <button
                                  key={r.emoji}
                                  type="button"
                                  onClick={() =>
                                    sendWs({
                                      t: 'msg:react',
                                      channelId: activeFeedChannelId,
                                      messageId: msg.id,
                                      emoji: r.emoji,
                                    })
                                  }
                                  className={`h-6 px-2 rounded-md text-xs flex items-center gap-1 border transition-colors ${
                                    reacted
                                      ? 'bg-[#5865F2]/25 border-[#5865F2] text-white'
                                      : 'bg-[#11141d] border-white/[0.08] text-slate-300 hover:border-white/[0.2]'
                                  }`}
                                >
                                  <span>{r.emoji}</span>
                                  <span className="font-mono text-[11px] font-bold">
                                    {r.userKeys.length}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Hover Action Toolbar */}
                    <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity absolute -top-3 right-3 z-10 flex items-center gap-0.5 px-1 py-0.5 rounded-lg bg-[#0b0d14] border border-white/[0.12] shadow-lg">
                      {QUICK_REACTIONS.slice(0, 3).map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() =>
                            sendWs({
                              t: 'msg:react',
                              channelId: activeFeedChannelId,
                              messageId: msg.id,
                              emoji: em,
                            })
                          }
                          className="w-7 h-7 rounded hover:bg-white/[0.08] text-sm flex items-center justify-center"
                        >
                          {em}
                        </button>
                      ))}

                      <button
                        type="button"
                        title="More reactions"
                        onClick={() =>
                          setReactingMessageId((cur) => (cur === msg.id ? null : msg.id))
                        }
                        className="w-7 h-7 rounded hover:bg-white/[0.08] text-slate-300 hover:text-white flex items-center justify-center"
                      >
                        <Smile className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        title="Reply"
                        onClick={() => setReplyingTo(msg)}
                        className="w-7 h-7 rounded hover:bg-white/[0.08] text-slate-300 hover:text-white flex items-center justify-center"
                      >
                        <Reply className="w-3.5 h-3.5" />
                      </button>

                      {canPin && (
                        <button
                          type="button"
                          title={msg.pinned ? 'Unpin' : 'Pin'}
                          onClick={() =>
                            sendWs({
                              t: 'msg:pin',
                              channelId: activeFeedChannelId,
                              messageId: msg.id,
                            })
                          }
                          className={`w-7 h-7 rounded hover:bg-white/[0.08] flex items-center justify-center ${
                            msg.pinned ? 'text-amber-400' : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {isOwn && (
                        <button
                          type="button"
                          title="Edit"
                          onClick={() => {
                            setEditingMessageId(msg.id);
                            setEditingText(msg.content);
                          }}
                          className="w-7 h-7 rounded hover:bg-white/[0.08] text-slate-300 hover:text-white flex items-center justify-center"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {canDelete && (
                        <button
                          type="button"
                          title="Delete"
                          onClick={() =>
                            sendWs({
                              t: 'msg:delete',
                              channelId: activeFeedChannelId,
                              messageId: msg.id,
                            })
                          }
                          className="w-7 h-7 rounded hover:bg-rose-500/20 text-slate-300 hover:text-rose-400 flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {reactingMessageId === msg.id && (
                      <div className="absolute right-3 top-6 z-20 p-2 rounded-xl bg-[#090b10] border border-white/[0.12] shadow-2xl grid grid-cols-6 gap-1">
                        {EXTRA_EMOJIS.map((em) => (
                          <button
                            key={em}
                            type="button"
                            onClick={() => {
                              sendWs({
                                t: 'msg:react',
                                channelId: activeFeedChannelId,
                                messageId: msg.id,
                                emoji: em,
                              });
                              setReactingMessageId(null);
                            }}
                            className="w-8 h-8 rounded hover:bg-white/[0.1] text-base flex items-center justify-center"
                          >
                            {em}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              <div ref={messagesEndRef} />
            </div>

            {/* Typing Indicator */}
            <div className="h-5 px-4 text-[11px] text-slate-400 flex items-center">
              {activeTypingUsers.length > 0 && (
                <span>
                  <strong className="text-slate-200">{activeTypingUsers.join(', ')}</strong>{' '}
                  {activeTypingUsers.length === 1 ? 'is' : 'are'} typing...
                </span>
              )}
            </div>

            {/* Message Composer */}
            {activeChannel && (
              <div className="px-3 sm:px-4 pb-3 pt-1 shrink-0 relative">
                {replyingTo && (
                  <div className="px-3 py-1.5 rounded-t-xl bg-[#11141d] border border-b-0 border-white/[0.08] flex items-center justify-between text-xs text-slate-300">
                    <span>
                      Replying to <strong className="text-white">{replyingTo.authorName}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setReplyingTo(null)}
                      className="text-slate-400 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {pendingAttachments.length > 0 && (
                  <div className="px-3 py-2 bg-[#11141d] border border-b-0 border-white/[0.08] flex items-center gap-2 overflow-x-auto">
                    {pendingAttachments.map((att) => (
                      <div key={att.id} className="relative w-16 h-16 rounded-lg overflow-hidden border border-white/[0.1] shrink-0">
                        <img src={att.url} alt={att.name} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() =>
                            setPendingAttachments((prev) => prev.filter((a) => a.id !== att.id))
                          }
                          className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/80 text-white flex items-center justify-center"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Attachment Picker Popover */}
                {attachmentMenuOpen && (
                  <div className="absolute bottom-16 left-4 z-30 w-72 p-3 rounded-xl bg-[#090b10] border border-white/[0.12] shadow-2xl space-y-2.5">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full h-9 px-3 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] text-xs font-bold text-white flex items-center justify-center gap-2"
                    >
                      <ImagePlus className="w-4 h-4" />
                      <span>Upload Image File</span>
                    </button>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="url"
                        value={attachmentUrlInput}
                        onChange={(e) => setAttachmentUrlInput(e.target.value)}
                        placeholder="https:// image URL"
                        className="flex-1 h-8 px-2.5 rounded-lg bg-[#11141d] border border-white/[0.1] text-xs text-white placeholder:text-slate-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleAddAttachmentUrl}
                        className="h-8 px-2.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-xs font-bold text-white flex items-center gap-1"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        <span>Add</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Emoji Popover */}
                {emojiMenuOpen && (
                  <div className="absolute bottom-16 right-4 z-30 p-2.5 rounded-xl bg-[#090b10] border border-white/[0.12] shadow-2xl grid grid-cols-6 gap-1">
                    {EXTRA_EMOJIS.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => {
                          setComposerText((prev) => `${prev}${em}`);
                          setEmojiMenuOpen(false);
                        }}
                        className="w-8 h-8 rounded hover:bg-white/[0.1] text-base flex items-center justify-center"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={handleSendMessage}
                  className={`flex items-center gap-2 px-3 py-2 bg-[#1f2433] border border-white/[0.08] ${
                    replyingTo || pendingAttachments.length > 0 ? 'rounded-b-xl' : 'rounded-xl'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setAttachmentMenuOpen((v) => !v)}
                    title="Attach image or URL"
                    className="w-8 h-8 rounded-lg hover:bg-white/[0.08] text-slate-300 hover:text-white flex items-center justify-center shrink-0"
                  >
                    <ImagePlus className="w-4 h-4" />
                  </button>

                  <input
                    type="text"
                    value={composerText}
                    onChange={(e) => handleComposerChange(e.target.value)}
                    placeholder={
                      activeChannel.kind === 'dm'
                        ? `Message @${getDmPeer(activeChannel)?.username || activeChannel.name}`
                        : `Message #${activeChannel.name}`
                    }
                    className="flex-1 bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none min-w-0"
                  />

                  <button
                    type="button"
                    onClick={() => setEmojiMenuOpen((v) => !v)}
                    title="Emoji"
                    className="w-8 h-8 rounded-lg hover:bg-white/[0.08] text-slate-300 hover:text-white flex items-center justify-center shrink-0"
                  >
                    <Smile className="w-4 h-4" />
                  </button>

                  <button
                    type="submit"
                    aria-label="Send message"
                    className="h-8 px-3 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] text-white text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Send</span>
                  </button>
                </form>
              </div>
            )}
          </>
        )}
      </section>

      {/* ==================================================================== */}
      {/* COLUMN 4: MEMBERS SIDEBAR (232px)                                    */}
      {/* ==================================================================== */}
      {showMembers && (
        <aside className="hidden lg:flex w-[232px] bg-[#11141d] border-l border-white/[0.06] flex-col p-3 overflow-y-auto shrink-0 relative space-y-4">
          {[
            { label: `OWNER — ${ownerMembers.length}`, list: ownerMembers },
            { label: `ONLINE — ${onlineMembers.length}`, list: onlineMembers },
            { label: `OFFLINE — ${offlineMembers.length}`, list: offlineMembers },
          ]
            .filter((g) => g.list.length > 0)
            .map((group) => (
              <div key={group.label} className="space-y-1">
                <div className="px-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                  {group.label}
                </div>
                {group.list.map((u) => (
                  <button
                    key={u.userKey}
                    type="button"
                    onClick={() =>
                      setMemberPopoverUser((cur) => (cur?.userKey === u.userKey ? null : u))
                    }
                    className={`w-full px-2 py-1.5 rounded-lg hover:bg-white/[0.05] flex items-center gap-2.5 text-left transition-colors ${
                      u.status === 'offline' ? 'opacity-50 hover:opacity-90' : ''
                    }`}
                  >
                    <div className="relative w-8 h-8 rounded-full bg-indigo-600/30 flex items-center justify-center text-xs font-bold text-white shrink-0">
                      {u.avatarUrl ? (
                        <img src={u.avatarUrl} alt={u.username} className="w-full h-full rounded-full object-cover" />
                      ) : (
                        u.username.slice(0, 2).toUpperCase()
                      )}
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#11141d] ${statusDotClass(
                          u.status
                        )}`}
                      />
                    </div>
                    <div className="min-w-0 leading-tight">
                      <div className="flex items-center gap-1">
                        <span className="text-xs font-bold text-slate-100 truncate">{u.username}</span>
                        {u.isOwner && (
                          <span className="text-[9px] font-extrabold text-blue-400 shrink-0">
                            (OWNER)
                          </span>
                        )}
                      </div>
                      {u.customStatus && (
                        <div className="text-[10px] text-slate-400 truncate">{u.customStatus}</div>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            ))}

          {memberPopoverUser && (
            <div className="fixed bottom-4 right-4 lg:absolute lg:bottom-3 lg:left-2 lg:right-2 z-30 p-3 rounded-xl bg-[#090b10] border border-white/[0.12] shadow-2xl space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-indigo-600/30 overflow-hidden flex items-center justify-center text-xs font-bold text-white shrink-0">
                    {memberPopoverUser.avatarUrl ? (
                      <img src={memberPopoverUser.avatarUrl} alt={memberPopoverUser.username} className="w-full h-full object-cover" />
                    ) : (
                      memberPopoverUser.username.slice(0, 2).toUpperCase()
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <span className="text-xs font-extrabold text-white truncate">
                        {memberPopoverUser.username}
                      </span>
                      {memberPopoverUser.isOwner && (
                        <span className="text-[9px] font-extrabold text-blue-400">(OWNER)</span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-400 capitalize">
                      {memberPopoverUser.status}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMemberPopoverUser(null)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {memberPopoverUser.userKey !== selfUserKey && (
                <button
                  type="button"
                  onClick={() => openDmWithUser(memberPopoverUser.userKey)}
                  className="w-full h-8 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] text-xs font-bold text-white flex items-center justify-center gap-1.5"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Message @{memberPopoverUser.username}</span>
                </button>
              )}
            </div>
          )}
        </aside>
      )}

      {/* Lightbox for Chat Images */}
      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 right-4 w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="Full preview"
            className="max-w-full max-h-[88vh] rounded-xl object-contain"
          />
        </div>
      )}

      {/* Modals */}
      <CreateServerModal
        isOpen={createServerOpen}
        onClose={() => setCreateServerOpen(false)}
        onCreate={(input: {
          name: string;
          iconColor: string;
          iconUrl: string;
          isPublic: boolean;
          template: ServerTemplate;
        }) => sendWs({ t: 'server:create', ...input })}
      />

      <JoinServerModal
        isOpen={joinServerOpen}
        onClose={() => setJoinServerOpen(false)}
        publicServers={publicServers}
        joinedServerIds={new Set(servers.map((s) => s.id))}
        onJoinCode={(code) => sendWs({ t: 'server:join', code })}
      />

      <CreateChannelModal
        isOpen={createChannelOpen.open}
        defaultKind={createChannelOpen.kind}
        onClose={() => setCreateChannelOpen({ open: false, kind: 'text' })}
        onCreate={(input) => {
          if (!activeServer) return;
          sendWs({ t: 'channel:create', serverId: activeServer.id, ...input });
        }}
      />

      <InviteModal
        isOpen={inviteOpen}
        server={activeServer}
        onClose={() => setInviteOpen(false)}
        onGenerateInvite={(serverId) => sendWs({ t: 'server:invite', serverId })}
      />

      <ServerSettingsModal
        isOpen={serverSettingsOpen}
        server={activeServer}
        onClose={() => setServerSettingsOpen(false)}
        onSave={(serverId, patch) => sendWs({ t: 'server:update', serverId, ...patch })}
        onDelete={(serverId) => sendWs({ t: 'server:delete', serverId })}
      />

      <PinnedMessagesModal
        isOpen={pinnedOpen}
        channelName={activeChannel?.name || 'channel'}
        pinnedMessages={pinnedMessages}
        canUnpin={(msg) => msg.authorKey === selfUserKey || canManageActiveServer}
        onUnpin={(messageId) =>
          sendWs({ t: 'msg:pin', channelId: activeFeedChannelId, messageId })
        }
        onClose={() => setPinnedOpen(false)}
      />

      <NewDmModal
        isOpen={newDmOpen}
        users={users}
        selfUserKey={selfUserKey}
        onSelectUser={(targetKey) => openDmWithUser(targetKey)}
        onClose={() => setNewDmOpen(false)}
      />
    </div>
  );
};
