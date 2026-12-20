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

const SESSION_TOKEN_STORAGE_KEY = 'studymath_session_token_v1';
const WINDOW_NAME_TOKEN_PREFIX = '__SM_TK__:';

function isValidTokenShape(val: unknown): val is string {
  return typeof val === 'string' && val.length >= 16 && val.length <= 512 && val.includes('.');
}

function readStoredSessionToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const ls = window.localStorage?.getItem(SESSION_TOKEN_STORAGE_KEY);
    if (isValidTokenShape(ls)) return ls;
  } catch {
    // ignore blocked localStorage
  }
  try {
    const ss = window.sessionStorage?.getItem(SESSION_TOKEN_STORAGE_KEY);
    if (isValidTokenShape(ss)) return ss;
  } catch {
    // ignore blocked sessionStorage
  }
  try {
    if (typeof window.name === 'string' && window.name.startsWith(WINDOW_NAME_TOKEN_PREFIX)) {
      const candidate = window.name.slice(WINDOW_NAME_TOKEN_PREFIX.length).split('\n')[0];
      if (isValidTokenShape(candidate)) return candidate;
    }
  } catch {
    // ignore
  }
  return null;
}

function writeStoredSessionToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (token) {
      window.localStorage?.setItem(SESSION_TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage?.removeItem(SESSION_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
  try {
    if (token) {
      window.sessionStorage?.setItem(SESSION_TOKEN_STORAGE_KEY, token);
    } else {
      window.sessionStorage?.removeItem(SESSION_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
  try {
    if (token) {
      window.name = `${WINDOW_NAME_TOKEN_PREFIX}${token}`;
    } else if (typeof window.name === 'string' && window.name.startsWith(WINDOW_NAME_TOKEN_PREFIX)) {
      window.name = '';
    }
  } catch {
    // ignore
  }
}

const EMPTY_PROFILE: PlayerProfile = {
  username: '',
  avatarUrl: '',
  isOwner: false,
};

export const ProfileProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<AuthAccount | null>(null);
  const [accessToken, setAccessTokenState] = useState<string | null>(() => readStoredSessionToken());
  const tokenRef = React.useRef<string | null>(accessToken);
  const [ownerClaimed, setOwnerClaimed] = useState(true);
  const [ownerEnvConfigured, setOwnerEnvConfigured] = useState(false);
  const [initialOnlineCount, setInitialOnlineCount] = useState(0);

  const applySessionToken = useCallback((nextToken: string | null) => {
    const normalized = isValidTokenShape(nextToken) ? nextToken : null;
    tokenRef.current = normalized;
    setAccessTokenState(normalized);
    writeStoredSessionToken(normalized);
  }, []);

  const authHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'StudyMath',
    };
    const tok = tokenRef.current || readStoredSessionToken();
    if (tok) {
      headers.Authorization = `Bearer ${tok}`;
    }
    return headers;
  }, []);

  const refreshSession = useCallback(async () => {
    const fetchMe = async () => {
      const headers: Record<string, string> = { 'X-Requested-With': 'StudyMath' };
      const tok = tokenRef.current || readStoredSessionToken();
      if (tok) headers.Authorization = `Bearer ${tok}`;
      return fetch('/api/auth/me', {
        credentials: 'include',
        headers,
        cache: 'no-store',
      });
    };

    try {
      let res = await fetchMe();
      // Retry once if server is momentarily restarting during a reload
      if (res.status >= 500) {
        await new Promise((r) => setTimeout(r, 350));
        res = await fetchMe();
      }
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          setUser(null);
          applySessionToken(null);
        }
        return;
      }
      const data = (await res.json()) as {
        authenticated?: boolean;
        user?: AuthAccount | null;
        token?: string | null;
        ownerClaimed?: boolean;
        ownerEnvConfigured?: boolean;
        onlineCount?: number;
      };
      if (data.authenticated && data.user) {
        setUser(data.user);
        if (isValidTokenShape(data.token)) {
          applySessionToken(data.token);
        }
      } else {
        setUser(null);
        applySessionToken(null);
      }
      setOwnerClaimed(Boolean(data.ownerClaimed));
      setOwnerEnvConfigured(Boolean(data.ownerEnvConfigured));
      if (typeof data.onlineCount === 'number') {
        setInitialOnlineCount(data.onlineCount);
      }
    } catch {
      // Transient offline / restart error: retry once before falling back
      try {
        await new Promise((r) => setTimeout(r, 400));
        const res2 = await fetchMe();
        if (res2.ok) {
          const data2 = (await res2.json()) as {
            authenticated?: boolean;
            user?: AuthAccount | null;
            token?: string | null;
            ownerClaimed?: boolean;
            ownerEnvConfigured?: boolean;
            onlineCount?: number;
          };
          if (data2.authenticated && data2.user) {
            setUser(data2.user);
            if (isValidTokenShape(data2.token)) applySessionToken(data2.token);
          } else {
            setUser(null);
            applySessionToken(null);
          }
          setOwnerClaimed(Boolean(data2.ownerClaimed));
          setOwnerEnvConfigured(Boolean(data2.ownerEnvConfigured));
          if (typeof data2.onlineCount === 'number') {
            setInitialOnlineCount(data2.onlineCount);
          }
          return;
        }
      } catch {
        // ignore second failure
      }
      setUser(null);
    } finally {
      setAuthReady(true);
    }
  }, [applySessionToken]);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  // Keep session state synchronized if user signs in or logs out in another tab
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== SESSION_TOKEN_STORAGE_KEY) return;
      if (isValidTokenShape(e.newValue)) {
        tokenRef.current = e.newValue;
        setAccessTokenState(e.newValue);
        void refreshSession();
      } else if (!e.newValue) {
        tokenRef.current = null;
        setAccessTokenState(null);
        setUser(null);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [refreshSession]);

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
        applySessionToken(typeof data.token === 'string' ? data.token : null);
        if (data.user.isOwner) setOwnerClaimed(true);
        if (typeof data.onlineCount === 'number') setInitialOnlineCount(data.onlineCount);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Network error while creating account.' };
      }
    },
    [applySessionToken]
  );

  const login = useCallback(
    async (username: string, password: string): Promise<ActionResult> => {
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
        applySessionToken(typeof data.token === 'string' ? data.token : null);
        if (data.user.isOwner) setOwnerClaimed(true);
        if (typeof data.onlineCount === 'number') setInitialOnlineCount(data.onlineCount);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Network error while signing in.' };
      }
    },
    [applySessionToken]
  );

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
      applySessionToken(null);
    }
  }, [applySessionToken, authHeaders]);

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
          applySessionToken(null);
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
    [applySessionToken, authHeaders]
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
