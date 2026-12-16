import React from 'react';
import {
  Gamepad2,
  Film,
  Music,
  Volume2,
  Wrench,
  EyeOff,
  ShieldAlert,
  Layers,
  LogIn,
  User,
} from 'lucide-react';
import type { AuthUser } from '../contexts/AuthContext';

export type ActiveTab = 'games' | 'movies' | 'music' | 'soundboard' | 'tools';

interface NavbarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  panicKey: string;
  onOpenCloak: () => void;
  onTriggerPanic: () => void;
  user: AuthUser | null;
  onOpenAuth: (mode: 'login' | 'signup') => void;
  onOpenProfile: () => void;
}

const NAV_ITEMS: { id: ActiveTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'games', label: 'Games', icon: Gamepad2 },
  { id: 'movies', label: 'Movies & TV', icon: Film },
  { id: 'music', label: 'Music', icon: Music },
  { id: 'soundboard', label: 'Soundboard', icon: Volume2 },
  { id: 'tools', label: 'Web Tools', icon: Wrench },
];

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  onSelectTab,
  panicKey,
  onOpenCloak,
  onTriggerPanic,
  user,
  onOpenAuth,
  onOpenProfile,
}) => {
  return (
    <header className="sticky top-0 z-40 h-16 bg-[#090b10]/90 backdrop-blur-md border-b border-white/[0.07]">
      <div className="max-w-[1440px] mx-auto h-full px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4">
        {/* Zone 1: Brand Wordmark */}
        <button
          onClick={() => onSelectTab('games')}
          className="flex items-center gap-2 text-left shrink-0 group focus:outline-none"
        >
          <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center text-white shadow-sm group-hover:bg-indigo-500 transition-colors">
            <Layers className="w-4 h-4" />
          </div>
          <span className="text-[16px] sm:text-[17px] font-extrabold tracking-tight text-white">
            StudyMath
          </span>
        </button>

        {/* Zone 2: Single-line Navigation */}
        <nav aria-label="Primary navigation" className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                onClick={() => onSelectTab(id)}
                className={`relative px-2.5 sm:px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap flex items-center gap-1.5 sm:gap-2 transition-colors ${
                  active
                    ? 'text-white bg-white/[0.08]'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? 'text-indigo-400' : 'text-slate-500'}`} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Account + Cloak + Primary Panic Action */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={onOpenProfile}
              title={`Account: ${user.displayName} (@${user.username})`}
              className="h-9 pl-1.5 pr-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.09] flex items-center gap-2 transition-colors max-w-[175px]"
            >
              <div className="w-6 h-6 rounded-full bg-indigo-600/30 border border-indigo-400/40 overflow-hidden flex items-center justify-center shrink-0">
                {user.avatarUrl ? (
                  <img src={user.avatarUrl} alt={user.displayName} className="w-full h-full object-cover" />
                ) : (
                  <User className="w-3.5 h-3.5 text-indigo-300" />
                )}
              </div>
              <div className="hidden md:flex flex-col items-start min-w-0 leading-none">
                {user.isOwner && (
                  <span className="text-[9px] font-extrabold text-blue-400 tracking-wide">(OWNER)</span>
                )}
                <span className="text-xs font-bold text-white truncate max-w-[110px]">
                  {user.displayName}
                </span>
              </div>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              title="Sign In or Create Account"
              className="h-9 px-2.5 sm:px-3 rounded-lg text-xs font-bold text-white bg-white/[0.07] hover:bg-white/[0.13] border border-white/[0.1] flex items-center gap-1.5 transition-colors"
            >
              <LogIn className="w-3.5 h-3.5 text-indigo-400" />
              <span className="hidden sm:inline">Sign In</span>
            </button>
          )}

          <button
            onClick={onOpenCloak}
            title="Tab Cloak & Disguise Settings"
            className="h-9 px-2.5 sm:px-3 rounded-lg text-xs font-semibold text-slate-300 hover:text-white bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] flex items-center gap-1.5 transition-colors"
          >
            <EyeOff className="w-3.5 h-3.5 text-slate-400" />
            <span className="hidden lg:inline">Cloak</span>
          </button>

          <button
            onClick={onTriggerPanic}
            title={`Instant Panic Disguise (Press ${panicKey.toUpperCase()})`}
            className="h-9 px-2.5 sm:px-3.5 rounded-lg text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 flex items-center gap-1.5 sm:gap-2 transition-colors shadow-sm"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Panic</span>
            <kbd className="px-1.5 py-0.5 rounded bg-indigo-950/70 text-[10px] font-mono text-indigo-200 uppercase">
              {panicKey}
            </kbd>
          </button>
        </div>
      </div>
    </header>
  );
};
