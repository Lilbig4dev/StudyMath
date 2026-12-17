export type PresenceStatus = 'online' | 'idle' | 'dnd' | 'offline';
export type ChannelKind = 'text' | 'voice' | 'dm';
export type ServerTemplate = 'community' | 'gaming' | 'study';

export interface DevscordUserSummary {
  userKey: string;
  username: string;
  avatarUrl: string;
  isOwner: boolean;
  status: PresenceStatus;
  customStatus: string;
  lastSeenAt: number;
}

export interface DevscordChannel {
  id: string;
  serverId: string | null; // null for DM
  name: string;
  kind: ChannelKind;
  category: string;
  topic: string;
  createdAt: number;
  dmParticipantKeys?: string[];
}

export interface DevscordAttachment {
  id: string;
  url: string;
  name: string;
  kind: 'image' | 'link';
}

export interface DevscordReaction {
  emoji: string;
  userKeys: string[];
}

export interface DevscordReplySnapshot {
  id: string;
  authorKey: string;
  authorName: string;
  content: string;
}

export interface DevscordMessage {
  id: string;
  channelId: string;
  authorKey: string;
  authorName: string;
  authorAvatar: string;
  authorIsOwner: boolean;
  content: string;
  attachments: DevscordAttachment[];
  replyTo: DevscordReplySnapshot | null;
  reactions: DevscordReaction[];
  pinned: boolean;
  createdAt: number;
  editedAt: number | null;
}

export interface DevscordServer {
  id: string;
  name: string;
  initials: string;
  iconColor: string;
  iconUrl: string;
  ownerKey: string;
  isPublic: boolean;
  inviteCodes: string[];
  memberKeys: string[];
  channels: DevscordChannel[];
  createdAt: number;
}

export interface DevscordVoiceParticipant {
  sessionId: string;
  userKey: string;
  username: string;
  avatarUrl: string;
  isOwner: boolean;
  serverId: string;
  channelId: string;
  muted: boolean;
  deafened: boolean;
  speaking: boolean;
  videoOn: boolean;
  screenSharing: boolean;
  joinedAt: number;
}

export interface DevscordSnapshot {
  selfUserKey: string;
  sessionId: string;
  servers: DevscordServer[];
  dmChannels: DevscordChannel[];
  users: DevscordUserSummary[];
  voiceParticipants: DevscordVoiceParticipant[];
  iceServers: Array<{ urls: string }>;
}

export const SERVER_COLORS = [
  '#5865F2',
  '#4F46E5',
  '#0EA5E9',
  '#10B981',
  '#F59E0B',
  '#EC4899',
  '#EF4444',
  '#8B5CF6',
] as const;

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '🔥', '👀', '🎉', '💀', '💯'] as const;

export function makeUserKey(username: string, clientId: string): string {
  const trimmed = username.trim();
  if (trimmed) {
    return `name:${trimmed.toLowerCase()}`;
  }
  const cleanGuest = clientId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'anon';
  return `guest:${cleanGuest}`;
}

export function computeInitials(name: string): string {
  const words = name
    .trim()
    .split(/[\s&_-]+/)
    .filter(Boolean);
  if (words.length === 0) return 'DS';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase();
}
