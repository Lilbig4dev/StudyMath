import React, { useState, useEffect } from 'react';
import { X, Upload, ShieldCheck, LogOut, User, Lock, Check, Image as ImageIcon } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
}

async function compressImageFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unsupported.'));
          return;
        }
        const scale = Math.max(size / img.width, size / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        const webp = canvas.toDataURL('image/webp', 0.82);
        resolve(webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const ProfileModal: React.FC<ProfileModalProps> = ({ isOpen, onClose }) => {
  const { user, updateProfile, logout } = useAuth();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [deviceLockEnabled, setDeviceLockEnabled] = useState(true);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (isOpen && user) {
      setUsername(user.username);
      setDisplayName(user.displayName);
      setAvatarUrl(user.avatarUrl);
      setDeviceLockEnabled(user.deviceLockEnabled);
      setCurrentPassword('');
      setNewPassword('');
      setError(null);
      setSavedNotice(false);
    }
  }, [isOpen, user]);

  if (!isOpen || !user) return null;

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      setAvatarUrl(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read image.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedNotice(false);
    setSaving(true);
    const res = await updateProfile({
      username: username.trim(),
      displayName: displayName.trim() || username.trim(),
      avatarUrl: avatarUrl.trim(),
      deviceLockEnabled,
      ...(newPassword ? { currentPassword, newPassword } : {}),
    });
    setSaving(false);
    if (res.ok) {
      setSavedNotice(true);
      setCurrentPassword('');
      setNewPassword('');
    } else {
      setError(res.error || 'Could not save profile.');
    }
  };

  const handleSignOut = async () => {
    await logout();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Account & Profile Settings"
    >
      <div className="w-full max-w-md bg-[#0d111a] border border-white/[0.1] rounded-2xl shadow-2xl overflow-hidden my-auto">
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <h2 className="text-lg font-extrabold text-white truncate">Your Profile</h2>
            {user.isOwner && (
              <span className="px-2 py-0.5 rounded-md bg-blue-500/20 border border-blue-400/40 text-[11px] font-extrabold text-blue-400">
                (OWNER)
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

        <form onSubmit={handleSave} className="p-6 space-y-4">
          {user.isOwner && (
            <div className="p-3 rounded-xl bg-blue-950/40 border border-blue-500/30 text-xs text-blue-200 space-y-1">
              <div className="font-bold text-blue-400 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" />
                <span>Gilla (OWNER) Active</span>
              </div>
              <p className="text-[11px] text-slate-300">
                In Gilla, your blue <strong className="text-blue-400">(OWNER)</strong> tag appears above your name and the full Owner Mod Menu works on PC (<strong>Right Shift / M / top-left button</strong>), Mobile (<strong>MENU / top-left button</strong>), and VR (<strong>Left Y button</strong>).
              </p>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-xs text-rose-200 font-medium">
              {error}
            </div>
          )}

          {savedNotice && (
            <div className="p-3 rounded-xl bg-emerald-950/50 border border-emerald-500/40 text-xs text-emerald-200 font-medium flex items-center gap-2">
              <Check className="w-4 h-4" />
              <span>Profile saved!</span>
            </div>
          )}

          {/* Avatar Editor */}
          <div className="flex items-center gap-3.5 p-3 rounded-xl bg-[#090b10] border border-white/[0.07]">
            <div className="w-14 h-14 rounded-full bg-indigo-600/20 border border-indigo-500/30 overflow-hidden flex items-center justify-center shrink-0">
              {avatarUrl ? (
                <img src={avatarUrl} alt={displayName || username} className="w-full h-full object-cover" />
              ) : (
                <User className="w-6 h-6 text-indigo-300" />
              )}
            </div>
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex items-center gap-2">
                <label className="px-2.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white cursor-pointer inline-flex items-center gap-1.5 transition-colors">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Change Photo</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleAvatarUpload}
                    className="hidden"
                  />
                </label>
                {avatarUrl && (
                  <button
                    type="button"
                    onClick={() => setAvatarUrl('')}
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
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder="Or paste https:// profile photo URL"
                  className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#111520] border border-white/[0.08] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">Username</label>
              <input
                type="text"
                required
                maxLength={24}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#111520] border border-white/[0.09] text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">Display Name</label>
              <input
                type="text"
                maxLength={32}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#111520] border border-white/[0.09] text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="text-xs text-slate-400">
            Signed in as <span className="text-slate-200 font-medium">{user.email}</span>
          </div>

          {/* Device Lock Status */}
          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#090b10] border border-white/[0.07] cursor-pointer">
            <input
              type="checkbox"
              checked={deviceLockEnabled}
              onChange={(e) => setDeviceLockEnabled(e.target.checked)}
              className="mt-0.5 rounded accent-indigo-600"
            />
            <span className="text-[11px] text-slate-300 leading-relaxed">
              <strong className="text-white">Device Lock {deviceLockEnabled ? '(Active on this device)' : '(Off)'}</strong> — prevents other devices from signing into this email.
            </span>
          </label>

          {/* Optional Password Update */}
          <div className="space-y-2 pt-1 border-t border-white/[0.07]">
            <p className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              <span>Change Password (optional)</span>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Current password"
                className="w-full h-9 px-3 rounded-lg bg-[#111520] border border-white/[0.08] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
              />
              <input
                type="password"
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password (6+ chars)"
                className="w-full h-9 px-3 rounded-lg bg-[#111520] border border-white/[0.08] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={handleSignOut}
              className="h-10 px-4 rounded-xl bg-white/[0.05] hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 border border-white/[0.08] text-xs font-bold flex items-center gap-1.5 transition-colors"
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
