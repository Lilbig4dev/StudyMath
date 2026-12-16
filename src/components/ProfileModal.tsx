import React, { useState, useEffect } from 'react';
import { X, Upload, ShieldCheck, User, Check, Image as ImageIcon, Trash2 } from 'lucide-react';
import { useProfile } from '../contexts/ProfileContext';
import { isOwnerUsername } from '../utils/profileUtils';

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
  const { profile, saveProfile, clearProfile } = useProfile();
  const [username, setUsername] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setUsername(profile.username);
    setAvatarUrl(profile.avatarUrl);
    setError(null);
    setSavedNotice(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const ownerActive = isOwnerUsername(username);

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

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedNotice(false);
    const res = saveProfile(username, avatarUrl);
    if (res.ok) {
      setSavedNotice(true);
    } else {
      setError(res.error || 'Could not save profile.');
    }
  };

  const handleClear = () => {
    clearProfile();
    setUsername('');
    setAvatarUrl('');
    setError(null);
    setSavedNotice(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Player Profile"
    >
      <div className="w-full max-w-md bg-[#0d111a] border border-white/[0.1] rounded-2xl shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <h2 className="text-lg font-extrabold text-white truncate">Player Profile</h2>
            {ownerActive && (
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

          {/* Profile Picture (PFP) */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-semibold text-slate-300">
              Profile Picture
            </label>
            <div className="flex items-center gap-3.5 p-3 rounded-xl bg-[#090b10] border border-white/[0.07]">
              <div className="w-16 h-16 rounded-full bg-indigo-600/20 border border-indigo-500/30 overflow-hidden flex items-center justify-center shrink-0">
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={username || 'Profile picture'}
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
                      onChange={handleAvatarUpload}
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

          {/* Username */}
          <div>
            <label htmlFor="profile-username-input" className="block text-[11px] font-semibold text-slate-300 mb-1">
              Username
            </label>
            <input
              id="profile-username-input"
              type="text"
              maxLength={24}
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                setSavedNotice(false);
              }}
              placeholder="Enter any username..."
              className="w-full h-10 px-3 rounded-lg bg-[#111520] border border-white/[0.09] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>

          {ownerActive && (
            <div className="p-3 rounded-xl bg-blue-950/40 border border-blue-500/30 text-xs text-blue-200 space-y-1">
              <div className="font-bold text-blue-400 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" />
                <span>Gilla (OWNER) Active</span>
              </div>
              <p className="text-[11px] text-slate-300">
                Your blue <strong className="text-blue-400">(OWNER)</strong> tag appears above your name in Gilla, and the full Owner Mod Menu works on PC (<strong>Right Shift / M / top-left button</strong>), Mobile (<strong>top-left button</strong>), and VR (<strong>Left Y button</strong>).
              </p>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            {(profile.username || profile.avatarUrl) ? (
              <button
                type="button"
                onClick={handleClear}
                className="h-10 px-3.5 rounded-xl bg-white/[0.05] hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 border border-white/[0.08] text-xs font-bold flex items-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            ) : (
              <div />
            )}

            <button
              type="submit"
              className="h-10 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition-colors shadow-sm"
            >
              Save Profile
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
