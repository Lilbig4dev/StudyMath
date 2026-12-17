import React, { useState, useEffect } from 'react';
import {
  X,
  Hash,
  Volume2,
  Copy,
  Check,
  RefreshCw,
  Trash2,
  Pin,
  Users,
  Compass,
  Link2,
  Shield,
  MessageSquare,
} from 'lucide-react';
import {
  SERVER_COLORS,
  type DevscordMessage,
  type DevscordServer,
  type DevscordUserSummary,
  type ServerTemplate,
} from '../utils/devscordTypes';

/* -------------------------------------------------------------------------- */
/* 1. Create Server Modal                                                     */
/* -------------------------------------------------------------------------- */
interface CreateServerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreate: (input: {
    name: string;
    iconColor: string;
    iconUrl: string;
    isPublic: boolean;
    template: ServerTemplate;
  }) => void;
}

export const CreateServerModal: React.FC<CreateServerModalProps> = ({
  isOpen,
  onClose,
  onCreate,
}) => {
  const [name, setName] = useState('');
  const [template, setTemplate] = useState<ServerTemplate>('community');
  const [iconColor, setIconColor] = useState<string>(SERVER_COLORS[0]);
  const [iconUrl, setIconUrl] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setName('');
      setTemplate('community');
      setIconColor(SERVER_COLORS[0]);
      setIconUrl('');
      setIsPublic(true);
      setError(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError('Server name must be at least 2 characters.');
      return;
    }
    onCreate({ name: name.trim(), iconColor, iconUrl: iconUrl.trim(), isPublic, template });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#11141d] border border-white/[0.1] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-white">Create a Server</h2>
            <p className="text-xs text-slate-400">Your server gets text channels, voice rooms, and an invite code.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-lg hover:bg-white/[0.08] flex items-center justify-center text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">
              {error}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Template
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'community', label: 'Community' },
                  { id: 'gaming', label: 'Gaming' },
                  { id: 'study', label: 'Study' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTemplate(t.id)}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold border transition-colors ${
                    template === t.id
                      ? 'bg-[#5865F2] border-[#5865F2] text-white'
                      : 'bg-[#181c28] border-white/[0.08] text-slate-300 hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="create-srv-name" className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Server Name
            </label>
            <input
              id="create-srv-name"
              type="text"
              maxLength={48}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Gilla Legends"
              className="w-full h-10 px-3 rounded-lg bg-[#090b10] border border-white/[0.1] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#5865F2]"
              autoFocus
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Badge Color
            </label>
            <div className="flex items-center gap-2 flex-wrap">
              {SERVER_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setIconColor(color)}
                  style={{ backgroundColor: color }}
                  aria-label={`Color ${color}`}
                  className={`w-7 h-7 rounded-full transition-transform ${
                    iconColor === color ? 'ring-2 ring-white ring-offset-2 ring-offset-[#11141d] scale-110' : 'opacity-80 hover:opacity-100'
                  }`}
                />
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="create-srv-icon" className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Server Icon URL (Optional)
            </label>
            <input
              id="create-srv-icon"
              type="url"
              value={iconUrl}
              onChange={(e) => setIconUrl(e.target.value)}
              placeholder="https://example.com/icon.png"
              className="w-full h-9 px-3 rounded-lg bg-[#090b10] border border-white/[0.1] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#5865F2]"
            />
          </div>

          <label className="flex items-center justify-between px-3 py-2.5 rounded-lg bg-[#181c28] border border-white/[0.06] cursor-pointer">
            <div>
              <span className="text-xs font-bold text-white block">Public Server</span>
              <span className="text-[11px] text-slate-400">Let anyone in StudyMath find and join</span>
            </div>
            <input
              type="checkbox"
              checked={isPublic}
              onChange={(e) => setIsPublic(e.target.checked)}
              className="w-4 h-4 accent-[#5865F2]"
            />
          </label>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-lg text-xs font-semibold text-slate-300 hover:text-white hover:bg-white/[0.06]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-9 px-5 rounded-lg text-xs font-bold bg-[#5865F2] hover:bg-[#4752C4] text-white transition-colors"
            >
              Create Server
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 2. Join by Invite / Explore Public Servers Modal                           */
/* -------------------------------------------------------------------------- */
interface JoinServerModalProps {
  isOpen: boolean;
  onClose: () => void;
  publicServers: DevscordServer[];
  joinedServerIds: Set<string>;
  onJoinCode: (codeOrServerId: string) => void;
}

export const JoinServerModal: React.FC<JoinServerModalProps> = ({
  isOpen,
  onClose,
  publicServers,
  joinedServerIds,
  onJoinCode,
}) => {
  const [code, setCode] = useState('');

  useEffect(() => {
    if (isOpen) setCode('');
  }, [isOpen]);

  if (!isOpen) return null;

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = code.trim();
    if (!cleaned) return;
    onJoinCode(cleaned);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-[#11141d] border border-white/[0.1] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Compass className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="text-lg font-extrabold text-white">Join or Explore Servers</h2>
              <p className="text-xs text-slate-400">Enter an invite code or jump into a public server.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-lg hover:bg-white/[0.08] flex items-center justify-center text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          <form onSubmit={handleJoinSubmit} className="flex gap-2">
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Enter invite code (e.g. STUDYMATH or A4B12F)"
              className="flex-1 h-10 px-3 rounded-lg bg-[#090b10] border border-white/[0.1] text-sm font-mono uppercase text-white placeholder:text-slate-500 placeholder:normal-case placeholder:font-sans focus:outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              className="h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white shrink-0"
            >
              Join Invite
            </button>
          </form>

          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Public Servers ({publicServers.length})
            </div>
            <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
              {publicServers.map((srv) => {
                const already = joinedServerIds.has(srv.id);
                return (
                  <div
                    key={srv.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#181c28] border border-white/[0.06]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        style={{ backgroundColor: srv.iconColor }}
                        className="w-10 h-10 rounded-xl flex items-center justify-center text-xs font-extrabold text-white shrink-0 overflow-hidden"
                      >
                        {srv.iconUrl ? (
                          <img src={srv.iconUrl} alt={srv.name} className="w-full h-full object-cover" />
                        ) : (
                          srv.initials
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-white truncate">{srv.name}</div>
                        <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                          {srv.channels.length} channels · {srv.memberKeys.length} members
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onJoinCode(srv.id);
                        onClose();
                      }}
                      className={`h-8 px-3 rounded-lg text-xs font-bold shrink-0 ${
                        already
                          ? 'bg-white/[0.08] hover:bg-white/[0.14] text-slate-200'
                          : 'bg-[#5865F2] hover:bg-[#4752C4] text-white'
                      }`}
                    >
                      {already ? 'Open' : 'Join'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 3. Create Channel Modal                                                    */
/* -------------------------------------------------------------------------- */
interface CreateChannelModalProps {
  isOpen: boolean;
  defaultKind?: 'text' | 'voice';
  onClose: () => void;
  onCreate: (input: { name: string; kind: 'text' | 'voice'; category: string; topic: string }) => void;
}

export const CreateChannelModal: React.FC<CreateChannelModalProps> = ({
  isOpen,
  defaultKind = 'text',
  onClose,
  onCreate,
}) => {
  const [kind, setKind] = useState<'text' | 'voice'>(defaultKind);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [topic, setTopic] = useState('');

  useEffect(() => {
    if (isOpen) {
      setKind(defaultKind);
      setName('');
      setCategory(defaultKind === 'voice' ? 'VOICE CHANNELS' : 'TEXT CHANNELS');
      setTopic('');
    }
  }, [isOpen, defaultKind]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onCreate({
      name: name.trim(),
      kind,
      category: category.trim() || (kind === 'voice' ? 'VOICE CHANNELS' : 'TEXT CHANNELS'),
      topic: topic.trim(),
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#11141d] border border-white/[0.1] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-white">Create Channel</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-lg hover:bg-white/[0.08] flex items-center justify-center text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Channel Type
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setKind('text');
                  if (category === 'VOICE CHANNELS') setCategory('TEXT CHANNELS');
                }}
                className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition-colors ${
                  kind === 'text'
                    ? 'bg-[#5865F2]/20 border-[#5865F2] text-white'
                    : 'bg-[#181c28] border-white/[0.08] text-slate-300'
                }`}
              >
                <Hash className="w-4 h-4 text-slate-300" />
                <div>
                  <div className="text-xs font-bold">Text</div>
                  <div className="text-[10px] text-slate-400">Chat, images & pins</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setKind('voice');
                  if (category === 'TEXT CHANNELS') setCategory('VOICE CHANNELS');
                }}
                className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition-colors ${
                  kind === 'voice'
                    ? 'bg-[#5865F2]/20 border-[#5865F2] text-white'
                    : 'bg-[#181c28] border-white/[0.08] text-slate-300'
                }`}
              >
                <Volume2 className="w-4 h-4 text-slate-300" />
                <div>
                  <div className="text-xs font-bold">Voice</div>
                  <div className="text-[10px] text-slate-400">Live VC & screen share</div>
                </div>
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="create-ch-name" className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Channel Name
            </label>
            <input
              id="create-ch-name"
              type="text"
              maxLength={36}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={kind === 'voice' ? 'Squad VC' : 'new-channel'}
              className="w-full h-10 px-3 rounded-lg bg-[#090b10] border border-white/[0.1] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#5865F2]"
              autoFocus
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                Category
              </label>
              <input
                type="text"
                maxLength={32}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="TEXT CHANNELS"
                className="w-full h-9 px-3 rounded-lg bg-[#090b10] border border-white/[0.1] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#5865F2]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                Topic (Optional)
              </label>
              <input
                type="text"
                maxLength={140}
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="Channel description..."
                className="w-full h-9 px-3 rounded-lg bg-[#090b10] border border-white/[0.1] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#5865F2]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-lg text-xs font-semibold text-slate-300 hover:text-white hover:bg-white/[0.06]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-9 px-5 rounded-lg text-xs font-bold bg-[#5865F2] hover:bg-[#4752C4] text-white"
            >
              Create Channel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 4. Invite Modal                                                            */
/* -------------------------------------------------------------------------- */
interface InviteModalProps {
  isOpen: boolean;
  server: DevscordServer | null;
  onClose: () => void;
  onGenerateInvite: (serverId: string) => void;
}

export const InviteModal: React.FC<InviteModalProps> = ({
  isOpen,
  server,
  onClose,
  onGenerateInvite,
}) => {
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  if (!isOpen || !server) return null;

  const latestCode = server.inviteCodes[0] || '';

  const copyCode = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#11141d] border border-white/[0.1] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div>
            <h2 className="text-base font-extrabold text-white">Invite Friends to {server.name}</h2>
            <p className="text-xs text-slate-400">Share any invite code below inside Join / Explore.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-lg hover:bg-white/[0.08] flex items-center justify-center text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {latestCode && (
            <div className="flex items-center gap-2 p-2 rounded-xl bg-[#090b10] border border-white/[0.1]">
              <Link2 className="w-4 h-4 text-[#5865F2] ml-2 shrink-0" />
              <span className="flex-1 text-sm font-mono font-bold tracking-wider text-white">
                {latestCode}
              </span>
              <button
                type="button"
                onClick={() => copyCode(latestCode)}
                className="h-8 px-3 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] text-xs font-bold text-white flex items-center gap-1.5"
              >
                {copiedCode === latestCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCode === latestCode ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          )}

          {server.inviteCodes.length > 1 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Active Codes
              </div>
              <div className="flex flex-wrap gap-1.5">
                {server.inviteCodes.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => copyCode(c)}
                    className="px-2.5 py-1 rounded-md bg-[#181c28] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-mono text-slate-200 flex items-center gap-1.5"
                  >
                    <span>{c}</span>
                    {copiedCode === c ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3 text-slate-500" />}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => onGenerateInvite(server.id)}
              className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-white flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>New Code</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-lg text-xs font-semibold text-slate-300 hover:text-white"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 5. Server Settings Modal                                                   */
/* -------------------------------------------------------------------------- */
interface ServerSettingsModalProps {
  isOpen: boolean;
  server: DevscordServer | null;
  onClose: () => void;
  onSave: (serverId: string, patch: { name: string; iconColor: string; iconUrl: string; isPublic: boolean }) => void;
  onDelete: (serverId: string) => void;
}

export const ServerSettingsModal: React.FC<ServerSettingsModalProps> = ({
  isOpen,
  server,
  onClose,
  onSave,
  onDelete,
}) => {
  const [name, setName] = useState('');
  const [iconColor, setIconColor] = useState<string>(SERVER_COLORS[0]);
  const [iconUrl, setIconUrl] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (isOpen && server) {
      setName(server.name);
      setIconColor(server.iconColor);
      setIconUrl(server.iconUrl);
      setIsPublic(server.isPublic);
      setConfirmDelete(false);
    }
  }, [isOpen, server]);

  if (!isOpen || !server) return null;

  const isMainServer = server.id === 'srv-studymath';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return;
    onSave(server.id, {
      name: name.trim(),
      iconColor,
      iconUrl: iconUrl.trim(),
      isPublic,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#11141d] border border-white/[0.1] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#5865F2]" />
            <h2 className="text-base font-extrabold text-white">Server Settings</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-lg hover:bg-white/[0.08] flex items-center justify-center text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Server Name
            </label>
            <input
              type="text"
              maxLength={48}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#090b10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#5865F2]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Color
            </label>
            <div className="flex items-center gap-2 flex-wrap">
              {SERVER_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setIconColor(color)}
                  style={{ backgroundColor: color }}
                  className={`w-7 h-7 rounded-full ${
                    iconColor === color ? 'ring-2 ring-white ring-offset-2 ring-offset-[#11141d]' : 'opacity-75'
                  }`}
                />
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Icon URL
            </label>
            <input
              type="url"
              value={iconUrl}
              onChange={(e) => setIconUrl(e.target.value)}
              placeholder="https://..."
              className="w-full h-9 px-3 rounded-lg bg-[#090b10] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-[#5865F2]"
            />
          </div>

          <label className="flex items-center justify-between px-3 py-2.5 rounded-lg bg-[#181c28] border border-white/[0.06] cursor-pointer">
            <span className="text-xs font-bold text-white">Publicly Listed Server</span>
            <input
              type="checkbox"
              checked={isPublic}
              onChange={(e) => setIsPublic(e.target.checked)}
              className="w-4 h-4 accent-[#5865F2]"
            />
          </label>

          {!isMainServer && (
            <div className="pt-2 border-t border-white/[0.08]">
              {!confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="text-xs font-bold text-rose-400 hover:text-rose-300 flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Server</span>
                </button>
              ) : (
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-rose-950/40 border border-rose-500/30">
                  <span className="text-xs text-rose-200 font-semibold">Delete permanently?</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="text-xs text-slate-300 hover:text-white px-2 py-1"
                    >
                      No
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onDelete(server.id);
                        onClose();
                      }}
                      className="px-3 py-1 rounded bg-rose-600 hover:bg-rose-500 text-xs font-bold text-white"
                    >
                      Yes, Delete
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-lg text-xs font-semibold text-slate-300 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-9 px-5 rounded-lg text-xs font-bold bg-[#5865F2] hover:bg-[#4752C4] text-white"
            >
              Save Changes
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 6. Pinned Messages Modal                                                   */
/* -------------------------------------------------------------------------- */
interface PinnedMessagesModalProps {
  isOpen: boolean;
  channelName: string;
  pinnedMessages: DevscordMessage[];
  canUnpin: (msg: DevscordMessage) => boolean;
  onUnpin: (messageId: string) => void;
  onClose: () => void;
}

export const PinnedMessagesModal: React.FC<PinnedMessagesModalProps> = ({
  isOpen,
  channelName,
  pinnedMessages,
  canUnpin,
  onUnpin,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-[#11141d] border border-white/[0.1] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Pin className="w-4 h-4 text-amber-400" />
            <h2 className="text-base font-extrabold text-white">Pinned in #{channelName}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-lg hover:bg-white/[0.08] flex items-center justify-center text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 max-h-[65vh] overflow-y-auto space-y-2.5">
          {pinnedMessages.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No pinned messages yet. Hover any message and click the pin icon to save it here.
            </div>
          ) : (
            pinnedMessages.map((msg) => (
              <div
                key={msg.id}
                className="p-3 rounded-xl bg-[#181c28] border border-white/[0.07] space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-white">{msg.authorName}</span>
                    {msg.authorIsOwner && (
                      <span className="text-[10px] font-extrabold text-blue-400">(OWNER)</span>
                    )}
                    <span className="text-[10px] font-mono text-slate-500">
                      {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  {canUnpin(msg) && (
                    <button
                      type="button"
                      onClick={() => onUnpin(msg.id)}
                      className="text-[11px] font-semibold text-slate-400 hover:text-rose-300"
                    >
                      Unpin
                    </button>
                  )}
                </div>
                {msg.content && <p className="text-xs text-slate-200 whitespace-pre-wrap">{msg.content}</p>}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 7. New DM Picker Modal                                                     */
/* -------------------------------------------------------------------------- */
interface NewDmModalProps {
  isOpen: boolean;
  users: DevscordUserSummary[];
  selfUserKey: string;
  onSelectUser: (targetUserKey: string) => void;
  onClose: () => void;
}

export const NewDmModal: React.FC<NewDmModalProps> = ({
  isOpen,
  users,
  selfUserKey,
  onSelectUser,
  onClose,
}) => {
  const [filter, setFilter] = useState('');

  useEffect(() => {
    if (isOpen) setFilter('');
  }, [isOpen]);

  if (!isOpen) return null;

  const list = users.filter(
    (u) =>
      u.userKey !== selfUserKey &&
      u.username.toLowerCase().includes(filter.trim().toLowerCase())
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl bg-[#11141d] border border-white/[0.1] shadow-2xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#5865F2]" />
            <h2 className="text-sm font-extrabold text-white">Start Direct Message</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-7 h-7 rounded-lg hover:bg-white/[0.08] flex items-center justify-center text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Search username..."
            className="w-full h-9 px-3 rounded-lg bg-[#090b10] border border-white/[0.1] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#5865F2]"
            autoFocus
          />

          <div className="max-h-60 overflow-y-auto space-y-1">
            {list.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">
                No other users online or registered yet.
              </p>
            ) : (
              list.map((u) => (
                <button
                  key={u.userKey}
                  type="button"
                  onClick={() => {
                    onSelectUser(u.userKey);
                    onClose();
                  }}
                  className="w-full px-3 py-2 rounded-lg hover:bg-white/[0.06] flex items-center justify-between text-left transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="relative w-7 h-7 rounded-full bg-indigo-600/30 flex items-center justify-center text-xs font-bold text-white overflow-hidden shrink-0">
                      {u.avatarUrl ? (
                        <img src={u.avatarUrl} alt={u.username} className="w-full h-full object-cover" />
                      ) : (
                        u.username.slice(0, 2).toUpperCase()
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-white truncate">{u.username}</span>
                        {u.isOwner && (
                          <span className="text-[9px] font-extrabold text-blue-400">(OWNER)</span>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-400 capitalize">{u.status}</span>
                    </div>
                  </div>
                  <MessageSquare className="w-3.5 h-3.5 text-slate-400" />
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
