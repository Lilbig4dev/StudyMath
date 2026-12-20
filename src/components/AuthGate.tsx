import React, { useState } from 'react';
import {
  User,
  Upload,
  Image as ImageIcon,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  Loader2,
  LogIn,
  UserPlus,
} from 'lucide-react';
import { useProfile } from '../contexts/ProfileContext';
import { compressImageFileToDataUrl } from '../utils/avatarHelper';
import { OWNER_USERNAME } from '../utils/profileUtils';

interface AuthGateProps {
  onlineCount: number;
}

export const AuthGate: React.FC<AuthGateProps> = ({ onlineCount }) => {
  const { register, login, ownerClaimed, ownerEnvConfigured } = useProfile();
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      setAvatarUrl(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load image.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!username.trim()) {
      setError('Please enter a username.');
      return;
    }
    if (!password) {
      setError('Please enter a password.');
      return;
    }
    if (mode === 'register' && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const res =
        mode === 'register'
          ? await register(username, password, avatarUrl)
          : await login(username, password);
      if (!res.ok) {
        setError(res.error || 'Authentication failed.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const showFirstRunOwnerHint =
    mode === 'register' &&
    !ownerEnvConfigured &&
    !ownerClaimed &&
    username.trim().toUpperCase() === OWNER_USERNAME;

  return (
    <div className="min-h-screen bg-[#07090f] text-slate-100 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md space-y-5">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center space-y-2.5">
          <div className="w-12 h-12 rounded-2xl bg-[#050b14] border border-[#1793d1]/50 flex items-center justify-center p-2 shadow-lg">
            <img
              src="/assets/aistudio/IMG_1299_32f6bc48.png"
              alt="StudyMath"
              className="w-full h-full object-contain"
            />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              StudyMath
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              {mode === 'register'
                ? 'Create your account to enter the arcade.'
                : 'Sign in with your username and password.'}
            </p>
          </div>

          <div
            className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-950/40 border border-emerald-500/30 text-xs font-semibold text-emerald-300"
            data-testid="auth-online-count"
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>{onlineCount} online now</span>
          </div>
        </div>

        {/* Account Card */}
        <div className="bg-[#0e121c] border border-white/[0.1] rounded-2xl shadow-2xl overflow-hidden">
          {/* Mode Switch */}
          <div className="grid grid-cols-2 border-b border-white/[0.08] bg-[#0a0d14]">
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`h-11 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors border-b-2 ${
                mode === 'register'
                  ? 'border-indigo-500 text-white bg-white/[0.04]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Create Account</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`h-11 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors border-b-2 ${
                mode === 'login'
                  ? 'border-indigo-500 text-white bg-white/[0.04]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign In</span>
            </button>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="p-5 sm:p-6 space-y-4">
            {error && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-xs font-medium text-rose-200"
              >
                {error}
              </div>
            )}

            {/* Profile Picture Picker (shown prominently on Create Account) */}
            {mode === 'register' && (
              <div className="space-y-1.5">
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Profile Picture
                </label>
                <div className="flex items-center gap-3.5 p-3 rounded-xl bg-[#090b10] border border-white/[0.08]">
                  <div className="w-16 h-16 rounded-full bg-indigo-600/20 border border-indigo-400/35 overflow-hidden flex items-center justify-center shrink-0">
                    {avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt={username || 'Profile preview'}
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
                        placeholder="Or paste https:// image URL"
                        className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#111520] border border-white/[0.08] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Username */}
            <div className="space-y-1.5">
              <label
                htmlFor="auth-username"
                className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
              >
                Username
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-username"
                  type="text"
                  autoComplete="username"
                  maxLength={24}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Choose your username"
                  className="w-full h-11 pl-10 pr-3 rounded-xl bg-[#090b10] border border-white/[0.1] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            {/* Password */}
            <div className="space-y-1.5">
              <label
                htmlFor="auth-password"
                className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  maxLength={128}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'At least 6 characters' : 'Enter your password'}
                  className="w-full h-11 pl-10 pr-10 rounded-xl bg-[#090b10] border border-white/[0.1] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg text-slate-400 hover:text-white flex items-center justify-center"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {showFirstRunOwnerHint && (
              <div className="p-3 rounded-xl bg-blue-950/40 border border-blue-500/35 text-xs text-blue-200 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                <span>
                  First-run owner claim: creating <strong className="text-blue-300">{OWNER_USERNAME}</strong> sets and locks the owner password.
                </span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-lg"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{mode === 'register' ? 'Creating Account...' : 'Signing In...'}</span>
                </>
              ) : (
                <span>{mode === 'register' ? 'Create Account & Play' : 'Sign In'}</span>
              )}
            </button>
          </form>
        </div>

        <p className="text-center text-[11px] text-slate-500">
          Passwords are encrypted on the server and never stored in plain text.
        </p>
      </div>
    </div>
  );
};
