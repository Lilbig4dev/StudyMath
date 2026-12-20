import React, { useCallback, useEffect, useState } from 'react';
import {
  X,
  ShieldCheck,
  User,
  KeyRound,
  LogOut,
  Trash2,
  RefreshCw,
  Check,
  Lock,
} from 'lucide-react';
import { useProfile } from '../contexts/ProfileContext';

interface OwnerUserRow {
  userKey: string;
  username: string;
  avatarUrl: string;
  isOwner: boolean;
  createdAt: number;
  lastLoginAt: number;
  online: boolean;
  passwordUpdatedAt: number;
  passwordStatus: 'scrypt-hashed';
  activeSessions: number;
}

interface OwnerSecurityModalProps {
  isOpen: boolean;
  onClose: () => void;
  onlineCount: number;
}

function formatDate(ts: number): string {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export const OwnerSecurityModal: React.FC<OwnerSecurityModalProps> = ({
  isOpen,
  onClose,
  onlineCount,
}) => {
  const { authHeaders, profile } = useProfile();
  const [users, setUsers] = useState<OwnerUserRow[]>([]);
  const [ownerEnvConfigured, setOwnerEnvConfigured] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resetTarget, setResetTarget] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/owner/users', {
        credentials: 'include',
        headers: authHeaders(),
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as {
        users?: OwnerUserRow[];
        ownerEnvConfigured?: boolean;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Could not load accounts.');
        return;
      }
      setUsers(Array.isArray(data.users) ? data.users : []);
      setOwnerEnvConfigured(Boolean(data.ownerEnvConfigured));
    } catch {
      setError('Network error loading security panel.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    if (isOpen && profile.isOwner) {
      setNotice(null);
      setResetTarget(null);
      setResetPassword('');
      void loadUsers();
    }
  }, [isOpen, profile.isOwner, loadUsers]);

  if (!isOpen || !profile.isOwner) return null;

  const handleResetPassword = async (userKey: string, username: string) => {
    if (resetPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    setBusyKey(userKey);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/owner/users/${encodeURIComponent(userKey)}/reset-password`, {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify({ newPassword: resetPassword }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Could not reset password.');
        return;
      }
      setResetTarget(null);
      setResetPassword('');
      setNotice(`Password reset for ${username}. Existing sessions were signed out.`);
      await loadUsers();
    } catch {
      setError('Network error resetting password.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleKick = async (userKey: string, username: string) => {
    setBusyKey(userKey);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/owner/users/${encodeURIComponent(userKey)}/kick`, {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Could not sign out user.');
        return;
      }
      setNotice(`Signed out all sessions for ${username}.`);
      await loadUsers();
    } catch {
      setError('Network error signing out user.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDelete = async (userKey: string, username: string) => {
    setBusyKey(userKey);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/owner/users/${encodeURIComponent(userKey)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: authHeaders(),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Could not delete account.');
        return;
      }
      setNotice(`Deleted account ${username}.`);
      await loadUsers();
    } catch {
      setError('Network error deleting account.');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Owner Security Panel"
    >
      <div className="w-full max-w-3xl bg-[#0d111a] border border-white/[0.1] rounded-2xl shadow-2xl overflow-hidden my-auto">
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-500/15 border border-blue-400/35 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-blue-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-extrabold text-white truncate">Owner Security Panel</h2>
              <p className="text-xs text-slate-400">
                {users.length} {users.length === 1 ? 'account' : 'accounts'} · {onlineCount} online in real time
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadUsers()}
              disabled={loading}
              title="Refresh accounts"
              className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close security panel"
              className="w-9 h-9 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 sm:p-6 space-y-4 max-h-[75vh] overflow-y-auto">
          <div className="p-3.5 rounded-xl bg-blue-950/35 border border-blue-500/30 text-xs text-blue-200 flex items-start gap-2.5">
            <Lock className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p>
                Passwords are never stored or shown in plain text for security. Each account shows its masked encrypted status, live presence, and a Reset Password button.
              </p>
              {!ownerEnvConfigured && (
                <p className="text-blue-300/90">
                  Tip: Set <code className="font-mono text-[11px] bg-blue-950 px-1.5 py-0.5 rounded">OWNER_PASSWORD</code> in Settings → Secrets before sharing or moving hosts.
                </p>
              )}
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-xs font-medium text-rose-200">
              {error}
            </div>
          )}

          {notice && (
            <div className="p-3 rounded-xl bg-emerald-950/50 border border-emerald-500/40 text-xs font-medium text-emerald-200 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          <div className="space-y-2.5">
            {users.length === 0 && !loading ? (
              <div className="py-10 text-center text-xs text-slate-400">No registered accounts yet.</div>
            ) : (
              users.map((u) => {
                const isResetting = resetTarget === u.userKey;
                const busy = busyKey === u.userKey;
                return (
                  <div
                    key={u.userKey}
                    className="p-4 rounded-xl bg-[#090b10] border border-white/[0.08] space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="relative w-10 h-10 rounded-full bg-indigo-600/20 border border-indigo-400/30 overflow-hidden flex items-center justify-center shrink-0">
                          {u.avatarUrl ? (
                            <img src={u.avatarUrl} alt={u.username} className="w-full h-full object-cover" />
                          ) : (
                            <User className="w-5 h-5 text-indigo-300" />
                          )}
                          <span
                            title={u.online ? 'Online now' : 'Offline'}
                            className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-[#090b10] ${
                              u.online ? 'bg-emerald-400' : 'bg-slate-600'
                            }`}
                          />
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-white truncate">{u.username}</span>
                            {u.isOwner && (
                              <span className="px-1.5 py-0.5 rounded bg-blue-500/20 border border-blue-400/40 text-[10px] font-extrabold text-blue-400">
                                OWNER
                              </span>
                            )}
                            <span
                              className={`text-[11px] font-semibold ${
                                u.online ? 'text-emerald-400' : 'text-slate-500'
                              }`}
                            >
                              {u.online ? 'Online' : 'Offline'}
                            </span>
                          </div>

                          <div className="text-[11px] text-slate-400 flex items-center gap-x-3 gap-y-0.5 flex-wrap mt-0.5">
                            <span className="font-mono text-slate-300">Password: •••••••• (Encrypted)</span>
                            <span>Last login: {formatDate(u.lastLoginAt)}</span>
                            <span>Joined: {formatDate(u.createdAt)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                        {(!u.isOwner || !ownerEnvConfigured) && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setResetTarget(isResetting ? null : u.userKey);
                              setResetPassword('');
                              setError(null);
                            }}
                            className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-indigo-600/30 border border-white/[0.08] text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Reset Password</span>
                          </button>
                        )}

                        {!u.isOwner && (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleKick(u.userKey, u.username)}
                              title="Sign out all active sessions"
                              className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-amber-500/20 border border-white/[0.08] text-xs font-semibold text-slate-200 hover:text-amber-200 flex items-center gap-1.5 transition-colors"
                            >
                              <LogOut className="w-3.5 h-3.5" />
                              <span>Sign Out</span>
                            </button>

                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDelete(u.userKey, u.username)}
                              title="Delete account"
                              className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-rose-500/20 border border-white/[0.08] text-xs font-semibold text-slate-200 hover:text-rose-200 flex items-center gap-1.5 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {isResetting && (
                      <div className="pt-2 border-t border-white/[0.07] flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                        <input
                          type="password"
                          value={resetPassword}
                          onChange={(e) => setResetPassword(e.target.value)}
                          placeholder={`New password for ${u.username} (6+ chars)`}
                          className="flex-1 h-9 px-3 rounded-lg bg-[#111520] border border-white/[0.1] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleResetPassword(u.userKey, u.username)}
                          className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition-colors"
                        >
                          Save New Password
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setResetTarget(null);
                            setResetPassword('');
                          }}
                          className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 text-xs font-semibold"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
