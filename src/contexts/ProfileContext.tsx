import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  PROFILE_STORAGE_KEY,
  buildPlayerProfile,
  sanitizeUsername,
  validateAvatarUrl,
  type PlayerProfile,
} from '../utils/profileUtils';

interface SaveProfileResult {
  ok: boolean;
  error?: string;
}

interface ProfileContextValue {
  profile: PlayerProfile;
  saveProfile: (username: string, avatarUrl: string) => SaveProfileResult;
  clearProfile: () => void;
}

const ProfileContext = createContext<ProfileContextValue | null>(null);

function loadStoredProfile(): PlayerProfile {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return buildPlayerProfile('', '');
    const parsed = JSON.parse(raw) as { username?: unknown; avatarUrl?: unknown };
    return buildPlayerProfile(parsed.username, parsed.avatarUrl);
  } catch {
    return buildPlayerProfile('', '');
  }
}

export const ProfileProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [profile, setProfile] = useState<PlayerProfile>(() => loadStoredProfile());

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === PROFILE_STORAGE_KEY) {
        setProfile(loadStoredProfile());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const saveProfile = useCallback((usernameRaw: string, avatarRaw: string): SaveProfileResult => {
    const username = sanitizeUsername(usernameRaw);
    const avatarCheck = validateAvatarUrl(avatarRaw);
    if (!avatarCheck.ok) {
      return { ok: false, error: avatarCheck.error };
    }
    const next = buildPlayerProfile(username, avatarCheck.value);
    try {
      localStorage.setItem(
        PROFILE_STORAGE_KEY,
        JSON.stringify({ username: next.username, avatarUrl: next.avatarUrl })
      );
    } catch {
      return {
        ok: false,
        error: 'Could not save profile picture (storage full). Try a smaller photo.',
      };
    }
    setProfile(next);
    return { ok: true };
  }, []);

  const clearProfile = useCallback(() => {
    try {
      localStorage.removeItem(PROFILE_STORAGE_KEY);
    } catch {
      // ignore
    }
    setProfile(buildPlayerProfile('', ''));
  }, []);

  return (
    <ProfileContext.Provider value={{ profile, saveProfile, clearProfile }}>
      {children}
    </ProfileContext.Provider>
  );
};

export function useProfile(): ProfileContextValue {
  const ctx = useContext(ProfileContext);
  if (!ctx) throw new Error('useProfile must be used inside ProfileProvider');
  return ctx;
}
