import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import type { PlayerProfile } from '../utils/profileUtils';

export interface AuthAccount {
  userKey: string;
  username: string;
  avatarUrl: string;
  isOwner: boolean;
  createdAt: number;
  lastLoginAt: number;
}

interface ActionResult {
  ok: boolean;
  error?: string;
}

interface ProfileContextValue {
  authReady: boolean;
  authenticated: boolean;
  user: AuthAccount | null;
  profile: PlayerProfile;
  accessToken: string | null;
  ownerClaimed: boolean;
  ownerEnvConfigured: boolean;
  initialOnlineCount: number;
  authHeaders: () => Record<string, string>;
  register: (username: string, password: string, avatarUrl: string) => Promise<ActionResult>;
  login: (username: string, password: string) => Promise<ActionResult>;
  logout: () => Promise<void>;
  updateAccountProfile: (updates: {
    avatarUrl?: string;
    currentPassword?: string;
    newPassword?: string;
  }) => Promise<ActionResult>;
  refreshSession: () => Promise<void>;
}

const ProfileContext = createContext<ProfileContextValue | null>(null);

const EMPTY_PROFILE: PlayerProfile = {
  username: '',
  avatarUrl: '',
  isOwner: false,
};

export const ProfileProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<AuthAccount | null>(null);
  // Session token kept strictly in React memory (never persisted in localStorage/sessionStorage)
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [ownerClaimed, setOwnerClaimed] = useState(true);
  const [ownerEnvConfigured, setOwnerEnvConfigured] = useState(false);
  const [initialOnlineCount, setInitialOnlineCount] = useState(0);

  const authHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'StudyMath',
    };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }
    return headers;
  }, [accessToken]);

  const refreshSession = useCallback(async () => {
    try {
      const headers: Record<string, string> = { 'X-Requested-With': 'StudyMath' };
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
      const res = await fetch('/api/auth/me', {
        credentials: 'include',
        headers,
        cache: 'no-store',
      });
      if (!res.ok) {
        setUser(null);
        return;
      }
      const data = (await res.json()) as {
        authenticated?: boolean;
        user?: AuthAccount | null;
        ownerClaimed?: boolean;
        ownerEnvConfigured?: boolean;
        onlineCount?: number;
      };
      setUser(data.authenticated && data.user ? data.user : null);
      if (!data.authenticated) setAccessToken(null);
      setOwnerClaimed(Boolean(data.ownerClaimed));
      setOwnerEnvConfigured(Boolean(data.ownerEnvConfigured));
      if (typeof data.onlineCount === 'number') {
        setInitialOnlineCount(data.onlineCount);
      }
    } catch {
      setUser(null);
    } finally {
      setAuthReady(true);
    }
  }, [accessToken]);

  useEffect(() => {
    void refreshSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const register = useCallback(
    async (username: string, password: string, avatarUrl: string): Promise<ActionResult> => {
      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'StudyMath',
          },
          body: JSON.stringify({ username, password, avatarUrl }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          user?: AuthAccount;
          token?: string;
          error?: string;
          onlineCount?: number;
        };
        if (!res.ok || !data.user) {
          return { ok: false, error: data.error || 'Could not create account.' };
        }
        setUser(data.user);
        setAccessToken(typeof data.token === 'string' ? data.token : null);
        if (data.user.isOwner) setOwnerClaimed(true);
        if (typeof data.onlineCount === 'number') setInitialOnlineCount(data.onlineCount);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Network error while creating account.' };
      }
    },
    []
  );

  const login = useCallback(async (username: string, password: string): Promise<ActionResult> => {
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'StudyMath',
        },
        body: JSON.stringify({ username, password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        user?: AuthAccount;
        token?: string;
        error?: string;
        onlineCount?: number;
      };
      if (!res.ok || !data.user) {
        return { ok: false, error: data.error || 'Invalid username or password.' };
      }
      setUser(data.user);
      setAccessToken(typeof data.token === 'string' ? data.token : null);
      if (data.user.isOwner) setOwnerClaimed(true);
      if (typeof data.onlineCount === 'number') setInitialOnlineCount(data.onlineCount);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error while signing in.' };
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
      });
    } catch {
      // ignore
    } finally {
      setUser(null);
      setAccessToken(null);
    }
  }, [authHeaders]);

  const updateAccountProfile = useCallback(
    async (updates: {
      avatarUrl?: string;
      currentPassword?: string;
      newPassword?: string;
    }): Promise<ActionResult> => {
      try {
        const res = await fetch('/api/auth/profile', {
          method: 'PATCH',
          credentials: 'include',
          headers: authHeaders(),
          body: JSON.stringify(updates),
        });
        const data = (await res.json().catch(() => ({}))) as {
          user?: AuthAccount;
          error?: string;
        };
        if (res.status === 401) {
          setUser(null);
          setAccessToken(null);
          return { ok: false, error: data.error || 'Your session expired. Please sign in again.' };
        }
        if (!res.ok || !data.user) {
          return { ok: false, error: data.error || 'Could not update profile.' };
        }
        setUser(data.user);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Network error while updating profile.' };
      }
    },
    [authHeaders]
  );

  // Derived strictly from server-verified account state
  const profile = useMemo<PlayerProfile>(
    () =>
      user
        ? {
            username: user.username,
            avatarUrl: user.avatarUrl,
            isOwner: user.isOwner,
          }
        : EMPTY_PROFILE,
    [user]
  );

  return (
    <ProfileContext.Provider
      value={{
        authReady,
        authenticated: Boolean(user),
        user,
        profile,
        accessToken,
        ownerClaimed,
        ownerEnvConfigured,
        initialOnlineCount,
        authHeaders,
        register,
        login,
        logout,
        updateAccountProfile,
        refreshSession,
      }}
    >
      {children}
    </ProfileContext.Provider>
  );
};

export function useProfile(): ProfileContextValue {
  const ctx = useContext(ProfileContext);
  if (!ctx) throw new Error('useProfile must be used inside ProfileProvider');
  return ctx;
}
