import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  isOwner: boolean;
  createdAt: string;
}

interface SignupPayload {
  email: string;
  password: string;
  username: string;
  displayName?: string;
  avatarUrl?: string;
}

interface UpdateProfilePayload {
  username?: string;
  displayName?: string;
  avatarUrl?: string;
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
  signup: (payload: SignupPayload) => Promise<AuthResult>;
  login: (identifier: string, password: string) => Promise<AuthResult>;
  updateProfile: (payload: UpdateProfilePayload) => Promise<AuthResult>;
  logout: () => Promise<void>;
  getGillaTicket: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const tokenRef = useRef<string | null>(null);

  const authHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'StudyMath',
    };
    if (tokenRef.current) {
      headers.Authorization = `Bearer ${tokenRef.current}`;
    }
    return headers;
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/me', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : { user: null }))
      .then((meData) => {
        if (!cancelled) {
          setUser((meData as { user?: AuthUser | null }).user || null);
        }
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
          body: JSON.stringify(payload),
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
          body: JSON.stringify({ identifier, password }),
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
        signup,
        login,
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
