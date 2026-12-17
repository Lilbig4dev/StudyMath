import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  computeInitials,
  SERVER_COLORS,
  type DevscordAttachment,
  type DevscordChannel,
  type DevscordMessage,
  type DevscordServer,
  type DevscordUserSummary,
  type PresenceStatus,
  type ServerTemplate,
} from '../utils/devscordTypes.ts';
import { isOwnerUsername, sanitizeUsername, validateAvatarUrl } from '../utils/profileUtils.ts';

const MAX_MESSAGES_PER_CHANNEL = 350;
const MAX_ATTACHMENT_DATA_URL_LENGTH = 900_000;
const MAX_MESSAGE_LENGTH = 2000;
const MAX_CUSTOM_STATUS_LENGTH = 80;

interface PersistedDevscordState {
  version: number;
  servers: DevscordServer[];
  dmChannels: DevscordChannel[];
  messagesByChannel: Record<string, DevscordMessage[]>;
  users: Record<string, Omit<DevscordUserSummary, 'status'> & { preferredStatus?: PresenceStatus }>;
}

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
}

function makeInviteCode(): string {
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

export function sanitizeTextChannelName(raw: unknown): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-_]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  return cleaned || 'general';
}

export function sanitizeVoiceChannelName(raw: unknown): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .slice(0, 36);
  return cleaned || 'Voice Channel';
}

export function validateChatAttachmentUrl(raw: unknown): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return { ok: false, error: 'Attachment URL is empty.' };

  if (/^data:/i.test(trimmed)) {
    const allowedDataRe = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
    if (!allowedDataRe.test(trimmed)) {
      return { ok: false, error: 'Only PNG, JPG, WebP, or GIF image uploads are allowed.' };
    }
    if (trimmed.length > MAX_ATTACHMENT_DATA_URL_LENGTH) {
      return { ok: false, error: 'Uploaded image is too large (max ~650 KB).' };
    }
    return { ok: true, url: trimmed };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: 'Attachment links must use https://.' };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false, error: 'Invalid attachment URL.' };
  }
}

function buildDefaultState(): PersistedDevscordState {
  const now = Date.now();
  const mainServer: DevscordServer = {
    id: 'srv-studymath',
    name: 'StudyMath & LILBIG4DEVS',
    initials: 'SM',
    iconColor: '#5865F2',
    iconUrl: '',
    ownerKey: 'name:lilbig4dev',
    isPublic: true,
    inviteCodes: ['STUDYMATH', 'LILBIG4'],
    memberKeys: ['name:lilbig4dev'],
    createdAt: now,
    channels: [
      {
        id: 'ch-announcements',
        serverId: 'srv-studymath',
        name: 'announcements',
        kind: 'text',
        category: 'INFORMATION',
        topic: 'Updates for StudyMath, Gilla, and LILBIG4DEVS releases.',
        createdAt: now,
      },
      {
        id: 'ch-rules',
        serverId: 'srv-studymath',
        name: 'rules',
        kind: 'text',
        category: 'INFORMATION',
        topic: 'Be cool, respect players, and keep links clean.',
        createdAt: now,
      },
      {
        id: 'ch-general',
        serverId: 'srv-studymath',
        name: 'general',
        kind: 'text',
        category: 'TEXT CHANNELS',
        topic: 'Main Devscord chat — talk games, squads, and anything.',
        createdAt: now,
      },
      {
        id: 'ch-gilla-squad',
        serverId: 'srv-studymath',
        name: 'gilla-squad',
        kind: 'text',
        category: 'TEXT CHANNELS',
        topic: 'Share Gilla room codes, mods, and lobby invites.',
        createdAt: now,
      },
      {
        id: 'ch-media-links',
        serverId: 'srv-studymath',
        name: 'clips-and-media',
        kind: 'text',
        category: 'TEXT CHANNELS',
        topic: 'Drop screenshots, memes, and clips.',
        createdAt: now,
      },
      {
        id: 'vc-lounge',
        serverId: 'srv-studymath',
        name: 'Lounge VC',
        kind: 'voice',
        category: 'VOICE CHANNELS',
        topic: 'Hang out & talk live.',
        createdAt: now,
      },
      {
        id: 'vc-gaming',
        serverId: 'srv-studymath',
        name: 'Gaming VC',
        kind: 'voice',
        category: 'VOICE CHANNELS',
        topic: 'Squad voice chat & screen share.',
        createdAt: now,
      },
      {
        id: 'vc-afk',
        serverId: 'srv-studymath',
        name: 'Chill / AFK',
        kind: 'voice',
        category: 'VOICE CHANNELS',
        topic: 'Quiet room while playing.',
        createdAt: now,
      },
    ],
  };

  return {
    version: 1,
    servers: [mainServer],
    dmChannels: [],
    messagesByChannel: {},
    users: {
      'name:lilbig4dev': {
        userKey: 'name:lilbig4dev',
        username: 'LILBIG4DEV',
        avatarUrl: '',
        isOwner: true,
        customStatus: 'Server Owner',
        lastSeenAt: now,
        preferredStatus: 'online',
      },
    },
  };
}

function buildTemplateChannels(serverId: string, template: ServerTemplate, now: number): DevscordChannel[] {
  if (template === 'gaming') {
    return [
      {
        id: makeId('ch'),
        serverId,
        name: 'lobby-chat',
        kind: 'text',
        category: 'TEXT CHANNELS',
        topic: 'Drop game invites and room codes.',
        createdAt: now,
      },
      {
        id: makeId('ch'),
        serverId,
        name: 'clips',
        kind: 'text',
        category: 'TEXT CHANNELS',
        topic: 'Share highlights and screenshots.',
        createdAt: now,
      },
      {
        id: makeId('vc'),
        serverId,
        name: 'Squad VC 1',
        kind: 'voice',
        category: 'VOICE CHANNELS',
        topic: '',
        createdAt: now,
      },
      {
        id: makeId('vc'),
        serverId,
        name: 'Squad VC 2',
        kind: 'voice',
        category: 'VOICE CHANNELS',
        topic: '',
        createdAt: now,
      },
    ];
  }

  if (template === 'study') {
    return [
      {
        id: makeId('ch'),
        serverId,
        name: 'general',
        kind: 'text',
        category: 'STUDY ROOM',
        topic: 'Notes, questions, and discussion.',
        createdAt: now,
      },
      {
        id: makeId('ch'),
        serverId,
        name: 'resources',
        kind: 'text',
        category: 'STUDY ROOM',
        topic: 'Helpful links and tools.',
        createdAt: now,
      },
      {
        id: makeId('vc'),
        serverId,
        name: 'Focus Voice',
        kind: 'voice',
        category: 'VOICE CHANNELS',
        topic: '',
        createdAt: now,
      },
    ];
  }

  return [
    {
      id: makeId('ch'),
      serverId,
      name: 'general',
      kind: 'text',
      category: 'TEXT CHANNELS',
      topic: 'Welcome! Chat with everyone here.',
      createdAt: now,
    },
    {
      id: makeId('ch'),
      serverId,
      name: 'off-topic',
      kind: 'text',
      category: 'TEXT CHANNELS',
      topic: 'Random memes and late-night thoughts.',
      createdAt: now,
    },
    {
      id: makeId('vc'),
      serverId,
      name: 'General Voice',
      kind: 'voice',
      category: 'VOICE CHANNELS',
      topic: '',
      createdAt: now,
    },
  ];
}

export class DevscordStore {
  private readonly storagePath: string;
  private state: PersistedDevscordState;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(storagePath = path.resolve(process.cwd(), 'data', 'devscord.json')) {
    this.storagePath = storagePath;
    this.state = this.loadFromDisk();
  }

  private loadFromDisk(): PersistedDevscordState {
    try {
      if (fs.existsSync(this.storagePath)) {
        const raw = fs.readFileSync(this.storagePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PersistedDevscordState>;
        if (parsed && Array.isArray(parsed.servers) && parsed.servers.length > 0) {
          return {
            version: 1,
            servers: parsed.servers,
            dmChannels: Array.isArray(parsed.dmChannels) ? parsed.dmChannels : [],
            messagesByChannel:
              parsed.messagesByChannel && typeof parsed.messagesByChannel === 'object'
                ? parsed.messagesByChannel
                : {},
            users:
              parsed.users && typeof parsed.users === 'object' ? parsed.users : buildDefaultState().users,
          };
        }
      }
    } catch {
      // Fallback to default seed if corrupted or unreadable
    }
    const fresh = buildDefaultState();
    this.writeNow(fresh);
    return fresh;
  }

  private writeNow(stateToSave: PersistedDevscordState = this.state): void {
    try {
      const dir = path.dirname(this.storagePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmpPath = `${this.storagePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(stateToSave, null, 2), 'utf8');
      fs.renameSync(tmpPath, this.storagePath);
    } catch {
      // Ignore transient disk write failures
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.writeNow();
    }, 150);
  }

  public flushSync(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.writeNow();
  }

  public upsertUser(input: {
    userKey: string;
    username: string;
    avatarUrl?: string;
    customStatus?: string;
    preferredStatus?: PresenceStatus;
  }): DevscordUserSummary {
    const cleanName = sanitizeUsername(input.username) || `Guest-${input.userKey.slice(-4).toUpperCase()}`;
    const avatarCheck = validateAvatarUrl(input.avatarUrl || '');
    const safeAvatar = avatarCheck.ok ? avatarCheck.value : '';
    const isOwner = isOwnerUsername(cleanName);
    const existing = this.state.users[input.userKey];
    const now = Date.now();

    const customStatus =
      typeof input.customStatus === 'string'
        ? input.customStatus.trim().replace(/[\u0000-\u001F\u007F]/g, '').slice(0, MAX_CUSTOM_STATUS_LENGTH)
        : existing?.customStatus || (isOwner ? 'Owner' : '');

    const preferredStatus: PresenceStatus =
      input.preferredStatus && ['online', 'idle', 'dnd', 'offline'].includes(input.preferredStatus)
        ? input.preferredStatus
        : existing?.preferredStatus || 'online';

    this.state.users[input.userKey] = {
      userKey: input.userKey,
      username: cleanName,
      avatarUrl: safeAvatar || existing?.avatarUrl || '',
      isOwner,
      customStatus,
      lastSeenAt: now,
      preferredStatus,
    };

    // Auto-join user to default StudyMath server so everyone shares the main hub
    const mainServer = this.state.servers.find((s) => s.id === 'srv-studymath') || this.state.servers[0];
    if (mainServer && !mainServer.memberKeys.includes(input.userKey)) {
      mainServer.memberKeys.push(input.userKey);
    }

    this.scheduleSave();

    return {
      userKey: input.userKey,
      username: cleanName,
      avatarUrl: safeAvatar || existing?.avatarUrl || '',
      isOwner,
      status: preferredStatus === 'offline' ? 'offline' : preferredStatus,
      customStatus,
      lastSeenAt: now,
    };
  }

  public getUser(userKey: string): DevscordUserSummary | null {
    const u = this.state.users[userKey];
    if (!u) return null;
    return {
      userKey: u.userKey,
      username: u.username,
      avatarUrl: u.avatarUrl,
      isOwner: u.isOwner,
      status: u.preferredStatus || 'online',
      customStatus: u.customStatus,
      lastSeenAt: u.lastSeenAt,
    };
  }

  public getAllUsers(onlineStatusMap?: Map<string, PresenceStatus>): DevscordUserSummary[] {
    return Object.values(this.state.users)
      .map((u) => {
        const liveStatus = onlineStatusMap?.get(u.userKey);
        const status: PresenceStatus = liveStatus || 'offline';
        return {
          userKey: u.userKey,
          username: u.username,
          avatarUrl: u.avatarUrl,
          isOwner: u.isOwner,
          status,
          customStatus: u.customStatus,
          lastSeenAt: u.lastSeenAt,
        };
      })
      .sort((a, b) => {
        if (a.isOwner !== b.isOwner) return a.isOwner ? -1 : 1;
        const aOnline = a.status !== 'offline' ? 1 : 0;
        const bOnline = b.status !== 'offline' ? 1 : 0;
        if (aOnline !== bOnline) return bOnline - aOnline;
        return a.username.localeCompare(b.username);
      });
  }

  public getServersForUser(userKey: string): DevscordServer[] {
    const isGlobalOwner = Boolean(this.state.users[userKey]?.isOwner);
    return this.state.servers.filter(
      (srv) => srv.isPublic || isGlobalOwner || srv.memberKeys.includes(userKey)
    );
  }

  public getPublicDirectoryServers(): DevscordServer[] {
    return this.state.servers.filter((s) => s.isPublic);
  }

  public getServerById(serverId: string): DevscordServer | null {
    return this.state.servers.find((s) => s.id === serverId) || null;
  }

  public getDmChannelsForUser(userKey: string): DevscordChannel[] {
    return this.state.dmChannels
      .filter((dm) => dm.dmParticipantKeys?.includes(userKey))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  public findChannelLocation(channelId: string):
    | { kind: 'server'; server: DevscordServer; channel: DevscordChannel }
    | { kind: 'dm'; channel: DevscordChannel }
    | null {
    for (const srv of this.state.servers) {
      const ch = srv.channels.find((c) => c.id === channelId);
      if (ch) return { kind: 'server', server: srv, channel: ch };
    }
    const dm = this.state.dmChannels.find((d) => d.id === channelId);
    if (dm) return { kind: 'dm', channel: dm };
    return null;
  }

  public canAccessChannel(userKey: string, channelId: string): boolean {
    const loc = this.findChannelLocation(channelId);
    if (!loc) return false;
    const isGlobalOwner = Boolean(this.state.users[userKey]?.isOwner);
    if (loc.kind === 'dm') {
      return Boolean(loc.channel.dmParticipantKeys?.includes(userKey));
    }
    return loc.server.isPublic || isGlobalOwner || loc.server.memberKeys.includes(userKey);
  }

  public canManageServer(userKey: string, server: DevscordServer): boolean {
    const isGlobalOwner = Boolean(this.state.users[userKey]?.isOwner);
    return isGlobalOwner || server.ownerKey === userKey;
  }

  public createServer(
    userKey: string,
    input: {
      name: unknown;
      iconColor?: unknown;
      iconUrl?: unknown;
      isPublic?: unknown;
      template?: unknown;
    }
  ): { ok: true; server: DevscordServer } | { ok: false; error: string } {
    const name = String(input.name || '')
      .trim()
      .replace(/[\u0000-\u001F\u007F]/g, '')
      .slice(0, 48);
    if (name.length < 2) {
      return { ok: false, error: 'Server name must be at least 2 characters.' };
    }

    const colorStr = String(input.iconColor || '');
    const iconColor = (SERVER_COLORS as readonly string[]).includes(colorStr)
      ? colorStr
      : SERVER_COLORS[0];

    let iconUrl = '';
    if (typeof input.iconUrl === 'string' && input.iconUrl.trim()) {
      const check = validateAvatarUrl(input.iconUrl);
      if (!check.ok) return { ok: false, error: check.error };
      iconUrl = check.value;
    }

    const template: ServerTemplate =
      input.template === 'gaming' || input.template === 'study' ? input.template : 'community';

    const now = Date.now();
    const serverId = makeId('srv');
    const server: DevscordServer = {
      id: serverId,
      name,
      initials: computeInitials(name),
      iconColor,
      iconUrl,
      ownerKey: userKey,
      isPublic: input.isPublic !== false,
      inviteCodes: [makeInviteCode()],
      memberKeys: [userKey],
      channels: buildTemplateChannels(serverId, template, now),
      createdAt: now,
    };

    this.state.servers.push(server);
    this.scheduleSave();
    return { ok: true, server };
  }

  public updateServer(
    userKey: string,
    serverId: string,
    patch: { name?: unknown; iconColor?: unknown; iconUrl?: unknown; isPublic?: unknown }
  ): { ok: true; server: DevscordServer } | { ok: false; error: string } {
    const server = this.getServerById(serverId);
    if (!server) return { ok: false, error: 'Server not found.' };
    if (!this.canManageServer(userKey, server)) {
      return { ok: false, error: 'Only the server owner can edit server settings.' };
    }

    if (typeof patch.name === 'string') {
      const cleaned = patch.name
        .trim()
        .replace(/[\u0000-\u001F\u007F]/g, '')
        .slice(0, 48);
      if (cleaned.length < 2) return { ok: false, error: 'Server name too short.' };
      server.name = cleaned;
      server.initials = computeInitials(cleaned);
    }

    if (typeof patch.iconColor === 'string' && (SERVER_COLORS as readonly string[]).includes(patch.iconColor)) {
      server.iconColor = patch.iconColor;
    }

    if (typeof patch.iconUrl === 'string') {
      if (!patch.iconUrl.trim()) {
        server.iconUrl = '';
      } else {
        const check = validateAvatarUrl(patch.iconUrl);
        if (!check.ok) return { ok: false, error: check.error };
        server.iconUrl = check.value;
      }
    }

    if (typeof patch.isPublic === 'boolean') {
      server.isPublic = patch.isPublic;
    }

    this.scheduleSave();
    return { ok: true, server };
  }

  public deleteServer(
    userKey: string,
    serverId: string
  ): { ok: true; removedChannelIds: string[] } | { ok: false; error: string } {
    if (serverId === 'srv-studymath') {
      return { ok: false, error: 'The main StudyMath community server cannot be deleted.' };
    }
    const idx = this.state.servers.findIndex((s) => s.id === serverId);
    if (idx === -1) return { ok: false, error: 'Server not found.' };
    const server = this.state.servers[idx];
    if (!this.canManageServer(userKey, server)) {
      return { ok: false, error: 'Only the server owner can delete this server.' };
    }

    const removedChannelIds = server.channels.map((c) => c.id);
    for (const cid of removedChannelIds) {
      delete this.state.messagesByChannel[cid];
    }
    this.state.servers.splice(idx, 1);
    this.scheduleSave();
    return { ok: true, removedChannelIds };
  }

  public createInvite(
    userKey: string,
    serverId: string
  ): { ok: true; code: string; server: DevscordServer } | { ok: false; error: string } {
    const server = this.getServerById(serverId);
    if (!server) return { ok: false, error: 'Server not found.' };
    const isGlobalOwner = Boolean(this.state.users[userKey]?.isOwner);
    if (!server.isPublic && !isGlobalOwner && !server.memberKeys.includes(userKey)) {
      return { ok: false, error: 'Join this server before creating an invite.' };
    }
    const code = makeInviteCode();
    server.inviteCodes = [code, ...server.inviteCodes].slice(0, 8);
    this.scheduleSave();
    return { ok: true, code, server };
  }

  public joinByInviteOrId(
    userKey: string,
    codeOrServerId: string
  ): { ok: true; server: DevscordServer } | { ok: false; error: string } {
    const trimmed = String(codeOrServerId || '').trim();
    if (!trimmed) return { ok: false, error: 'Enter a valid invite code.' };
    const upper = trimmed.toUpperCase();

    const matched = this.state.servers.find(
      (s) => s.id === trimmed || (s.isPublic && s.id === trimmed) || s.inviteCodes.includes(upper)
    );
    if (!matched) {
      return { ok: false, error: 'Invite code is invalid or expired.' };
    }

    if (!matched.memberKeys.includes(userKey)) {
      matched.memberKeys.push(userKey);
      this.scheduleSave();
    }
    return { ok: true, server: matched };
  }

  public leaveServer(
    userKey: string,
    serverId: string
  ): { ok: true; server: DevscordServer } | { ok: false; error: string } {
    if (serverId === 'srv-studymath') {
      return { ok: false, error: 'You cannot leave the main StudyMath server.' };
    }
    const server = this.getServerById(serverId);
    if (!server) return { ok: false, error: 'Server not found.' };
    if (server.ownerKey === userKey) {
      return { ok: false, error: 'Server owners must delete the server instead of leaving.' };
    }
    server.memberKeys = server.memberKeys.filter((k) => k !== userKey);
    this.scheduleSave();
    return { ok: true, server };
  }

  public createChannel(
    userKey: string,
    serverId: string,
    input: { name: unknown; kind: unknown; category?: unknown; topic?: unknown }
  ): { ok: true; channel: DevscordChannel; server: DevscordServer } | { ok: false; error: string } {
    const server = this.getServerById(serverId);
    if (!server) return { ok: false, error: 'Server not found.' };
    if (!this.canManageServer(userKey, server)) {
      return { ok: false, error: 'Only the server owner can create channels.' };
    }

    const kind: 'text' | 'voice' = input.kind === 'voice' ? 'voice' : 'text';
    const name = kind === 'voice' ? sanitizeVoiceChannelName(input.name) : sanitizeTextChannelName(input.name);
    const defaultCat = kind === 'voice' ? 'VOICE CHANNELS' : 'TEXT CHANNELS';
    const category =
      String(input.category || defaultCat)
        .trim()
        .replace(/[\u0000-\u001F\u007F]/g, '')
        .toUpperCase()
        .slice(0, 32) || defaultCat;
    const topic = String(input.topic || '')
      .trim()
      .replace(/[\u0000-\u001F\u007F]/g, '')
      .slice(0, 140);

    const channel: DevscordChannel = {
      id: makeId(kind === 'voice' ? 'vc' : 'ch'),
      serverId,
      name,
      kind,
      category,
      topic,
      createdAt: Date.now(),
    };

    server.channels.push(channel);
    this.scheduleSave();
    return { ok: true, channel, server };
  }

  public updateChannel(
    userKey: string,
    serverId: string,
    channelId: string,
    patch: { name?: unknown; topic?: unknown }
  ): { ok: true; channel: DevscordChannel; server: DevscordServer } | { ok: false; error: string } {
    const server = this.getServerById(serverId);
    if (!server) return { ok: false, error: 'Server not found.' };
    if (!this.canManageServer(userKey, server)) {
      return { ok: false, error: 'Only the server owner can update channels.' };
    }

    const channel = server.channels.find((c) => c.id === channelId);
    if (!channel) return { ok: false, error: 'Channel not found.' };

    if (typeof patch.name === 'string') {
      channel.name =
        channel.kind === 'voice'
          ? sanitizeVoiceChannelName(patch.name)
          : sanitizeTextChannelName(patch.name);
    }
    if (typeof patch.topic === 'string') {
      channel.topic = patch.topic
        .trim()
        .replace(/[\u0000-\u001F\u007F]/g, '')
        .slice(0, 140);
    }
    this.scheduleSave();
    return { ok: true, channel, server };
  }

  public deleteChannel(
    userKey: string,
    serverId: string,
    channelId: string
  ): { ok: true; server: DevscordServer; deletedChannelId: string } | { ok: false; error: string } {
    const server = this.getServerById(serverId);
    if (!server) return { ok: false, error: 'Server not found.' };
    if (!this.canManageServer(userKey, server)) {
      return { ok: false, error: 'Only the server owner can delete channels.' };
    }
    const target = server.channels.find((c) => c.id === channelId);
    if (!target) return { ok: false, error: 'Channel not found.' };

    const remainingText = server.channels.filter((c) => c.kind === 'text' && c.id !== channelId);
    if (target.kind === 'text' && remainingText.length === 0) {
      return { ok: false, error: 'A server must keep at least one text channel.' };
    }

    server.channels = server.channels.filter((c) => c.id !== channelId);
    delete this.state.messagesByChannel[channelId];
    this.scheduleSave();
    return { ok: true, server, deletedChannelId: channelId };
  }

  public openOrCreateDm(
    userKey: string,
    targetUserKey: string
  ): { ok: true; channel: DevscordChannel } | { ok: false; error: string } {
    if (!targetUserKey || targetUserKey === userKey) {
      return { ok: false, error: 'Pick another player to start a Direct Message.' };
    }
    const targetUser = this.state.users[targetUserKey];
    if (!targetUser) {
      return { ok: false, error: 'User not found.' };
    }

    const sortedPair = [userKey, targetUserKey].sort();
    const existing = this.state.dmChannels.find(
      (dm) =>
        dm.dmParticipantKeys &&
        dm.dmParticipantKeys.length === 2 &&
        dm.dmParticipantKeys[0] === sortedPair[0] &&
        dm.dmParticipantKeys[1] === sortedPair[1]
    );
    if (existing) {
      return { ok: true, channel: existing };
    }

    const dmChannel: DevscordChannel = {
      id: makeId('dm'),
      serverId: null,
      name: targetUser.username,
      kind: 'dm',
      category: 'DIRECT MESSAGES',
      topic: `Direct message with ${targetUser.username}`,
      createdAt: Date.now(),
      dmParticipantKeys: sortedPair,
    };

    this.state.dmChannels.push(dmChannel);
    this.scheduleSave();
    return { ok: true, channel: dmChannel };
  }

  public getMessages(userKey: string, channelId: string): DevscordMessage[] {
    if (!this.canAccessChannel(userKey, channelId)) return [];
    return [...(this.state.messagesByChannel[channelId] || [])];
  }

  public sendMessage(
    userKey: string,
    channelId: string,
    input: {
      clientMsgId?: unknown;
      content?: unknown;
      replyToId?: unknown;
      attachments?: unknown;
    }
  ): { ok: true; message: DevscordMessage; channel: DevscordChannel } | { ok: false; error: string } {
    if (!this.canAccessChannel(userKey, channelId)) {
      return { ok: false, error: 'You do not have access to this channel.' };
    }
    const loc = this.findChannelLocation(channelId);
    if (!loc) return { ok: false, error: 'Channel not found.' };
    if (loc.channel.kind === 'voice') {
      return { ok: false, error: 'Voice channels do not store text history directly.' };
    }

    const author = this.state.users[userKey];
    if (!author) return { ok: false, error: 'Unknown user session.' };

    const content = String(input.content || '')
      .replace(/\r\n/g, '\n')
      .trim()
      .slice(0, MAX_MESSAGE_LENGTH);

    const validatedAttachments: DevscordAttachment[] = [];
    if (Array.isArray(input.attachments)) {
      for (const rawAtt of input.attachments.slice(0, 4)) {
        if (!rawAtt || typeof rawAtt !== 'object') continue;
        const att = rawAtt as { url?: unknown; name?: unknown; kind?: unknown };
        const check = validateChatAttachmentUrl(att.url);
        if (!check.ok) {
          return { ok: false, error: check.error };
        }
        validatedAttachments.push({
          id: makeId('att'),
          url: check.url,
          name:
            String(att.name || 'image')
              .trim()
              .replace(/[\u0000-\u001F\u007F]/g, '')
              .slice(0, 64) || 'attachment',
          kind: att.kind === 'link' ? 'link' : 'image',
        });
      }
    }

    if (!content && validatedAttachments.length === 0) {
      return { ok: false, error: 'Message cannot be empty.' };
    }

    const existingList = this.state.messagesByChannel[channelId] || [];

    // Idempotency guard if client resends same clientMsgId
    const clientMsgId = typeof input.clientMsgId === 'string' ? input.clientMsgId.trim() : '';
    if (clientMsgId) {
      const dup = existingList.find((m) => m.id === clientMsgId);
      if (dup) return { ok: true, message: dup, channel: loc.channel };
    }

    let replyTo: DevscordMessage['replyTo'] = null;
    if (typeof input.replyToId === 'string' && input.replyToId.trim()) {
      const targetMsg = existingList.find((m) => m.id === input.replyToId);
      if (targetMsg) {
        replyTo = {
          id: targetMsg.id,
          authorKey: targetMsg.authorKey,
          authorName: targetMsg.authorName,
          content: targetMsg.content.slice(0, 140) || '[Attachment]',
        };
      }
    }

    const message: DevscordMessage = {
      id: clientMsgId && /^msg-[a-zA-Z0-9_-]{4,40}$/.test(clientMsgId) ? clientMsgId : makeId('msg'),
      channelId,
      authorKey: author.userKey,
      authorName: author.username,
      authorAvatar: author.avatarUrl,
      authorIsOwner: author.isOwner,
      content,
      attachments: validatedAttachments,
      replyTo,
      reactions: [],
      pinned: false,
      createdAt: Date.now(),
      editedAt: null,
    };

    const nextList = [...existingList, message];
    if (nextList.length > MAX_MESSAGES_PER_CHANNEL) {
      // Preserve pinned messages when trimming old messages
      const pinned = nextList.filter((m) => m.pinned);
      const unpinned = nextList.filter((m) => !m.pinned);
      const keepUnpinned = unpinned.slice(-Math.max(50, MAX_MESSAGES_PER_CHANNEL - pinned.length));
      this.state.messagesByChannel[channelId] = [...pinned, ...keepUnpinned].sort(
        (a, b) => a.createdAt - b.createdAt
      );
    } else {
      this.state.messagesByChannel[channelId] = nextList;
    }

    this.scheduleSave();
    return { ok: true, message, channel: loc.channel };
  }

  public editMessage(
    userKey: string,
    channelId: string,
    messageId: string,
    newContentRaw: unknown
  ): { ok: true; message: DevscordMessage } | { ok: false; error: string } {
    if (!this.canAccessChannel(userKey, channelId)) {
      return { ok: false, error: 'Access denied.' };
    }
    const list = this.state.messagesByChannel[channelId] || [];
    const msg = list.find((m) => m.id === messageId);
    if (!msg) return { ok: false, error: 'Message not found.' };
    if (msg.authorKey !== userKey) {
      return { ok: false, error: 'You can only edit your own messages.' };
    }

    const content = String(newContentRaw || '')
      .replace(/\r\n/g, '\n')
      .trim()
      .slice(0, MAX_MESSAGE_LENGTH);
    if (!content && msg.attachments.length === 0) {
      return { ok: false, error: 'Message cannot be empty.' };
    }

    msg.content = content;
    msg.editedAt = Date.now();
    this.scheduleSave();
    return { ok: true, message: msg };
  }

  public deleteMessage(
    userKey: string,
    channelId: string,
    messageId: string
  ): { ok: true; messageId: string; channelId: string } | { ok: false; error: string } {
    const loc = this.findChannelLocation(channelId);
    if (!loc || !this.canAccessChannel(userKey, channelId)) {
      return { ok: false, error: 'Access denied.' };
    }
    const list = this.state.messagesByChannel[channelId] || [];
    const msg = list.find((m) => m.id === messageId);
    if (!msg) return { ok: false, error: 'Message not found.' };

    const canModerate =
      loc.kind === 'server' ? this.canManageServer(userKey, loc.server) : Boolean(this.state.users[userKey]?.isOwner);

    if (msg.authorKey !== userKey && !canModerate) {
      return { ok: false, error: 'Permission denied.' };
    }

    this.state.messagesByChannel[channelId] = list.filter((m) => m.id !== messageId);
    this.scheduleSave();
    return { ok: true, messageId, channelId };
  }

  public toggleReaction(
    userKey: string,
    channelId: string,
    messageId: string,
    emojiRaw: unknown
  ): { ok: true; message: DevscordMessage } | { ok: false; error: string } {
    if (!this.canAccessChannel(userKey, channelId)) {
      return { ok: false, error: 'Access denied.' };
    }
    const emoji = String(emojiRaw || '')
      .trim()
      .slice(0, 12);
    if (!emoji) return { ok: false, error: 'Invalid emoji.' };

    const list = this.state.messagesByChannel[channelId] || [];
    const msg = list.find((m) => m.id === messageId);
    if (!msg) return { ok: false, error: 'Message not found.' };

    const existing = msg.reactions.find((r) => r.emoji === emoji);
    if (existing) {
      if (existing.userKeys.includes(userKey)) {
        existing.userKeys = existing.userKeys.filter((k) => k !== userKey);
        if (existing.userKeys.length === 0) {
          msg.reactions = msg.reactions.filter((r) => r.emoji !== emoji);
        }
      } else {
        existing.userKeys.push(userKey);
      }
    } else {
      msg.reactions.push({ emoji, userKeys: [userKey] });
    }

    this.scheduleSave();
    return { ok: true, message: msg };
  }

  public togglePin(
    userKey: string,
    channelId: string,
    messageId: string
  ): { ok: true; message: DevscordMessage } | { ok: false; error: string } {
    const loc = this.findChannelLocation(channelId);
    if (!loc || !this.canAccessChannel(userKey, channelId)) {
      return { ok: false, error: 'Access denied.' };
    }

    if (loc.kind === 'server' && !this.canManageServer(userKey, loc.server)) {
      // Allow server members in default/created servers or restrict? Let's allow owner OR message author for convenience, or server owner.
      const list = this.state.messagesByChannel[channelId] || [];
      const targetMsg = list.find((m) => m.id === messageId);
      if (!targetMsg || targetMsg.authorKey !== userKey) {
        return { ok: false, error: 'Only server owners or the message author can pin messages.' };
      }
    }

    const list = this.state.messagesByChannel[channelId] || [];
    const msg = list.find((m) => m.id === messageId);
    if (!msg) return { ok: false, error: 'Message not found.' };

    msg.pinned = !msg.pinned;
    this.scheduleSave();
    return { ok: true, message: msg };
  }
}
