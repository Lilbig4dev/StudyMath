import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  authProvider: 'password' | 'google' | 'both';
  deviceLockEnabled: boolean;
  isDeviceBound: boolean;
  isOwner: boolean;
  createdAt: string;
}

interface SignupPayload {
  email: string;
  password: string;
  username: string;
  displayName?: string;
  avatarUrl?: string;
  deviceLockEnabled?: boolean;
}

interface UpdateProfilePayload {
  username?: string;
  displayName?: string;
  avatarUrl?: string;
  deviceLockEnabled?: boolean;
  currentPassword?: string;
  newPassword?: string;
}

interface AuthResult {
  ok: boolean;
  error?: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  googleClientId: string;
  signup: (payload: SignupPayload) => Promise<AuthResult>;
  login: (identifier: string, password: string) => Promise<AuthResult>;
  loginWithGoogleCredential: (credential: string) => Promise<AuthResult>;
  updateProfile: (payload: UpdateProfilePayload) => Promise<AuthResult>;
  logout: () => Promise<void>;
  getGillaTicket: () => Promise<string | null>;
}

const DEVICE_ID_KEY = 'studymath_device_id_v1';

function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing && existing.length >= 16) return existing;
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    const id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(DEVICE_ID_KEY, id);
    return id;
  } catch {
    return 'fallback-device-session';
  }
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [googleClientId, setGoogleClientId] = useState('');
  const tokenRef = useRef<string | null>(null);
  const deviceIdRef = useRef<string>(getOrCreateDeviceId());

  const authHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'StudyMath',
      'X-Device-Id': deviceIdRef.current,
    };
    if (tokenRef.current) {
      headers.Authorization = `Bearer ${tokenRef.current}`;
    }
    return headers;
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch('/api/auth/me', {
        credentials: 'include',
        headers: { 'X-Device-Id': deviceIdRef.current },
      }).then((r) => (r.ok ? r.json() : { user: null })),
      fetch('/api/auth/config').then((r) => (r.ok ? r.json() : { googleClientId: '' })),
    ])
      .then(([meData, cfgData]) => {
        if (cancelled) return;
        setUser((meData as { user?: AuthUser | null }).user || null);
        setGoogleClientId(String((cfgData as { googleClientId?: string }).googleClientId || ''));
      })
      .catch(() => {
        if (!cancelled) setUser(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const signup = useCallback(
    async (payload: SignupPayload): Promise<AuthResult> => {
      try {
        const res = await fetch('/api/auth/signup', {
          method: 'POST',
          credentials: 'include',
          headers: authHeaders(),
          body: JSON.stringify({ ...payload, deviceId: deviceIdRef.current }),
        });
        const data = (await res.json()) as { user?: AuthUser; token?: string; error?: string };
        if (!res.ok || !data.user) {
          return { ok: false, error: data.error || 'Could not create account.' };
        }
        if (data.token) tokenRef.current = data.token;
        setUser(data.user);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Network error while creating account.' };
      }
    },
    [authHeaders]
  );

  const login = useCallback(
    async (identifier: string, password: string): Promise<AuthResult> => {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          credentials: 'include',
          headers: authHeaders(),
          body: JSON.stringify({ identifier, password, deviceId: deviceIdRef.current }),
        });
        const data = (await res.json()) as { user?: AuthUser; token?: string; error?: string };
        if (!res.ok || !data.user) {
          return { ok: false, error: data.error || 'Sign in failed.' };
        }
        if (data.token) tokenRef.current = data.token;
        setUser(data.user);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Network error while signing in.' };
      }
    },
    [authHeaders]
  );

  const loginWithGoogleCredential = useCallback(
    async (credential: string): Promise<AuthResult> => {
      try {
        const res = await fetch('/api/auth/google', {
          method: 'POST',
          credentials: 'include',
          headers: authHeaders(),
          body: JSON.stringify({ credential, deviceId: deviceIdRef.current }),
        });
        const data = (await res.json()) as { user?: AuthUser; token?: string; error?: string };
        if (!res.ok || !data.user) {
          return { ok: false, error: data.error || 'Google sign-in failed.' };
        }
        if (data.token) tokenRef.current = data.token;
        setUser(data.user);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Network error during Google sign-in.' };
      }
    },
    [authHeaders]
  );

  const updateProfile = useCallback(
    async (payload: UpdateProfilePayload): Promise<AuthResult> => {
      try {
        const res = await fetch('/api/auth/profile', {
          method: 'PATCH',
          credentials: 'include',
          headers: authHeaders(),
          body: JSON.stringify(payload),
        });
        const data = (await res.json()) as { user?: AuthUser; error?: string };
        if (!res.ok || !data.user) {
          return { ok: false, error: data.error || 'Could not update profile.' };
        }
        setUser(data.user);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Network error while saving profile.' };
      }
    },
    [authHeaders]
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
    }
    tokenRef.current = null;
    setUser(null);
  }, [authHeaders]);

  const getGillaTicket = useCallback(async (): Promise<string | null> => {
    try {
      const res = await fetch('/api/auth/gilla-ticket', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { ticket?: string | null };
      return data.ticket || null;
    } catch {
      return null;
    }
  }, [authHeaders]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        googleClientId,
        signup,
        login,
        loginWithGoogleCredential,
        updateProfile,
        logout,
        getGillaTicket,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
