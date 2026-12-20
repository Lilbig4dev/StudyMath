import React, { useState, useEffect } from 'react';
import {
  X,
  Upload,
  ShieldCheck,
  User,
  Check,
  Image as ImageIcon,
  LogOut,
  Lock,
} from 'lucide-react';
import { useProfile } from '../contexts/ProfileContext';
import { compressImageFileToDataUrl } from '../utils/avatarHelper';

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenOwnerSecurity: () => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  isOpen,
  onClose,
  onOpenOwnerSecurity,
}) => {
  const { profile, ownerEnvConfigured, updateAccountProfile, logout } = useProfile();
  const [avatarUrl, setAvatarUrl] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setAvatarUrl(profile.avatarUrl);
    setCurrentPassword('');
    setNewPassword('');
    setError(null);
    setSavedNotice(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const canChangePassword = !(profile.isOwner && ownerEnvConfigured);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setSavedNotice(false);
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      setAvatarUrl(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load image.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedNotice(false);

    if (newPassword && newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword && !currentPassword) {
      setError('Enter your current password to set a new one.');
      return;
    }

    setSaving(true);
    try {
      const res = await updateAccountProfile({
        avatarUrl,
        ...(newPassword ? { currentPassword, newPassword } : {}),
      });
      if (res.ok) {
        setSavedNotice(true);
        setCurrentPassword('');
        setNewPassword('');
      } else {
        setError(res.error || 'Could not save profile.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    onClose();
    await logout();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Account Settings"
    >
      <div className="w-full max-w-md bg-[#0d111a] border border-white/[0.1] rounded-2xl shadow-2xl overflow-hidden my-auto">
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <h2 className="text-lg font-extrabold text-white truncate">Account Settings</h2>
            {profile.isOwner && (
              <span className="px-2 py-0.5 rounded-md bg-blue-500/20 border border-blue-400/40 text-[11px] font-extrabold text-blue-400">
                OWNER
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] text-slate-300 hover:text-white flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSave(e)} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-xs text-rose-200 font-medium">
              {error}
            </div>
          )}

          {savedNotice && (
            <div className="p-3 rounded-xl bg-emerald-950/50 border border-emerald-500/40 text-xs text-emerald-200 font-medium flex items-center gap-2">
              <Check className="w-4 h-4" />
              <span>Account updated!</span>
            </div>
          )}

          {/* Profile Picture */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-semibold text-slate-300">
              Profile Picture
            </label>
            <div className="flex items-center gap-3.5 p-3 rounded-xl bg-[#090b10] border border-white/[0.07]">
              <div className="w-16 h-16 rounded-full bg-indigo-600/20 border border-indigo-500/30 overflow-hidden flex items-center justify-center shrink-0">
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={profile.username || 'Profile picture'}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <User className="w-7 h-7 text-indigo-300" />
                )}
              </div>
              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex items-center gap-2">
                  <label className="px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white cursor-pointer inline-flex items-center gap-1.5 transition-colors">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload Photo</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={(e) => void handleAvatarUpload(e)}
                      className="hidden"
                    />
                  </label>
                  {avatarUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setAvatarUrl('');
                        setSavedNotice(false);
                      }}
                      className="text-[11px] text-slate-400 hover:text-rose-300"
                    >
                      Remove
                    </button>
                  )}
                </div>
                <div className="relative">
                  <ImageIcon className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="url"
                    value={avatarUrl.startsWith('data:') ? '' : avatarUrl}
                    onChange={(e) => {
                      setAvatarUrl(e.target.value);
                      setSavedNotice(false);
                    }}
                    placeholder="Or paste https:// image URL"
                    className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#111520] border border-white/[0.08] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Read-only verified username */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">
              Username
            </label>
            <div className="w-full h-10 px-3 rounded-lg bg-[#090b10] border border-white/[0.07] text-sm font-semibold text-white flex items-center justify-between">
              <span className="truncate">{profile.username}</span>
              <span className="text-[10px] font-medium text-slate-500 uppercase tracking-wider">Verified</span>
            </div>
          </div>

          {/* Optional password change */}
          {canChangePassword && (
            <div className="p-3.5 rounded-xl bg-[#090b10] border border-white/[0.07] space-y-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                <Lock className="w-3.5 h-3.5 text-slate-400" />
                <span>Change Password (Optional)</span>
              </div>
              <input
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  setSavedNotice(false);
                }}
                placeholder="Current password"
                className="w-full h-9 px-3 rounded-lg bg-[#111520] border border-white/[0.08] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
              />
              <input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  setSavedNotice(false);
                }}
                placeholder="New password (6+ characters)"
                className="w-full h-9 px-3 rounded-lg bg-[#111520] border border-white/[0.08] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>
          )}

          {/* Owner Security Panel trigger (only shown when server grants isOwner) */}
          {profile.isOwner && (
            <div className="p-3.5 rounded-xl bg-blue-950/40 border border-blue-500/35 space-y-2.5">
              <div className="font-bold text-xs text-blue-400 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" />
                <span>StudyMath Owner Access</span>
              </div>
              <p className="text-[11px] text-slate-300">
                Manage registered accounts, check live online status, reset passwords, or sign out sessions.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenOwnerSecurity();
                }}
                className="w-full h-9 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Open Owner Security Panel</span>
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="h-10 px-3.5 rounded-xl bg-white/[0.05] hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 border border-white/[0.08] text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>

            <button
              type="submit"
              disabled={saving}
              className="h-10 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-bold transition-colors shadow-sm"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
