
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
} from 'react';

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  isOwner: boolean;
  createdAt: string;
  authProvider?: 'password' | 'google' | 'both';
  deviceLockEnabled?: boolean;
  isDeviceBound?: boolean;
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

interface ApiErrorResponse {
  error?: string;
}

const DEVICE_ID_KEY = 'studymath_device_id_v1';

function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);

    if (existing && existing.length >= 16) {
      return existing;
    }

    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);

    const id = Array.from(bytes, (b) =>
      b.toString(16).padStart(2, '0')
    ).join('');

    localStorage.setItem(DEVICE_ID_KEY, id);
    return id;
  } catch {
    return 'fallback-device-session';
  }
}

class ApiResponseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiResponseError';
  }
}

async function readApiJson<T>(res: Response): Promise<T> {
  const raw = await res.text();

  if (!raw.trim()) {
    throw new ApiResponseError(
      `API returned an empty response. HTTP ${res.status}.`
    );
  }

  try {
    return JSON.parse(raw) as T;
  } catch {
    const contentType =
      res.headers.get('content-type') || 'unknown content type';

    throw new ApiResponseError(
      `API returned non-JSON. HTTP ${res.status}. Content-Type: ${contentType}. Check API routing.`
    );
  }
}

function requestError(error: unknown, fallback: string): string {
  if (error instanceof ApiResponseError) {
    return error.message;
  }

  return fallback;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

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

  // Restore existing session
  useEffect(() => {
    let cancelled = false;

    fetch('/api/auth/me', {
      credentials: 'include',
      headers: {
        'X-Requested-With': 'StudyMath',
        'X-Device-Id': deviceIdRef.current,
      },
    })
      .then(async (res) => {
        if (!res.ok) {
          return { user: null };
        }

        return readApiJson<{ user?: AuthUser | null }>(res);
      })
      .then((data) => {
        if (!cancelled) {
          setUser(data.user || null);
        }
      })
      .catch((error) => {
        console.error('[Auth] Session restoration failed:', error);

        if (!cancelled) {
          setUser(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Sign up
  const signup = useCallback(
    async (payload: SignupPayload): Promise<AuthResult> => {
      try {
        const res = await fetch('/api/auth/signup', {
          method: 'POST',
          credentials: 'include',
          headers: authHeaders(),
          body: JSON.stringify({
            ...payload,
            deviceId: deviceIdRef.current,
          }),
        });

        const data = await readApiJson<
          { user?: AuthUser; token?: string } & ApiErrorResponse
        >(res);

        if (!res.ok || !data.user) {
          return {
            ok: false,
            error: data.error || `Could not create account. HTTP ${res.status}.`,
          };
        }

        if (data.token) {
          tokenRef.current = data.token;
        }

        setUser(data.user);

        return { ok: true };
      } catch (error) {
        console.error('[Auth] Signup failed:', error);

        return {
          ok: false,
          error: requestError(
            error,
            'Network error while creating account.'
          ),
        };
      }
    },
    [authHeaders]
  );

  // Sign in
  const login = useCallback(
    async (identifier: string, password: string): Promise<AuthResult> => {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          credentials: 'include',
          headers: authHeaders(),
          body: JSON.stringify({
            identifier,
            password,
            deviceId: deviceIdRef.current,
          }),
        });

        const data = await readApiJson<
          { user?: AuthUser; token?: string } & ApiErrorResponse
        >(res);

        if (!res.ok || !data.user) {
          return {
            ok: false,
            error: data.error || `Sign in failed. HTTP ${res.status}.`,
          };
        }

        if (data.token) {
          tokenRef.current = data.token;
        }

        setUser(data.user);

        return { ok: true };
      } catch (error) {
        console.error('[Auth] Login failed:', error);

        return {
          ok: false,
          error: requestError(
            error,
            'Network error while signing in.'
          ),
        };
      }
    },
    [authHeaders]
  );

  // Update profile
  const updateProfile = useCallback(
    async (payload: UpdateProfilePayload): Promise<AuthResult> => {
      try {
        const res = await fetch('/api/auth/profile', {
          method: 'PATCH',
          credentials: 'include',
          headers: authHeaders(),
          body: JSON.stringify(payload),
        });

        const data = await readApiJson<
          { user?: AuthUser } & ApiErrorResponse
        >(res);

        if (!res.ok || !data.user) {
          return {
            ok: false,
            error: data.error || `Could not update profile. HTTP ${res.status}.`,
          };
        }

        setUser(data.user);

        return { ok: true };
      } catch (error) {
        console.error('[Auth] Profile update failed:', error);

        return {
          ok: false,
          error: requestError(
            error,
            'Network error while saving profile.'
          ),
        };
      }
    },
    [authHeaders]
  );

  // Sign out
  const logout = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
      });
    } catch (error) {
      console.error('[Auth] Logout request failed:', error);
    }

    tokenRef.current = null;
    setUser(null);
  }, [authHeaders]);

  // Gilla authentication ticket
  const getGillaTicket = useCallback(async (): Promise<string | null> => {
    try {
      const res = await fetch('/api/auth/gilla-ticket', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
      });

      if (!res.ok) {
        return null;
      }

      const data = await readApiJson<{ ticket?: string | null }>(res);

      return data.ticket || null;
    } catch (error) {
      console.error('[Auth] Gilla ticket request failed:', error);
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

  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }

  return ctx;
}
