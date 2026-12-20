import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  OWNER_USERNAME,
  sanitizeUsername,
  validateAvatarUrl,
} from '../utils/profileUtils.ts';

export interface AuthUser {
  userKey: string;
  username: string;
  avatarUrl: string;
  isOwner: boolean;
  createdAt: number;
  lastLoginAt: number;
}

export interface OwnerUserView extends AuthUser {
  online: boolean;
  passwordUpdatedAt: number;
  passwordStatus: 'scrypt-hashed';
  activeSessions: number;
}

interface StoredUser {
  userKey: string;
  username: string;
  avatarUrl: string;
  passwordHash: string;
  passwordSalt: string;
  isOwner: boolean;
  createdAt: number;
  lastLoginAt: number;
  passwordUpdatedAt: number;
}

interface StoredSession {
  sessionId: string;
  userKey: string;
  createdAt: number;
  expiresAt: number;
}

export interface AuthStoreOptions {
  dataFilePath?: string;
  ownerPasswordEnv?: string;
  sessionSecret?: string;
  sessionTtlMs?: number;
}

const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const SCRYPT_KEY_LEN = 64;
const SCRYPT_PARAMS: crypto.ScryptOptions = { N: 16384, r: 8, p: 1 };
const MIN_PASSWORD_LEN = 6;
const MAX_PASSWORD_LEN = 128;
const MAX_USERS = 5000;

function scryptHash(password: string, saltHex: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, saltHex, SCRYPT_KEY_LEN, SCRYPT_PARAMS, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
}

function timingSafeEqualString(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hb = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function normalizeUserKey(usernameRaw: unknown): string {
  return sanitizeUsername(usernameRaw).toLowerCase();
}

export function isValidAccountUsername(username: string): boolean {
  return username.length >= 2 && username.length <= 24;
}

export function validatePassword(
  passwordRaw: unknown
): { ok: true; value: string } | { ok: false; error: string } {
  const password = typeof passwordRaw === 'string' ? passwordRaw : '';
  if (!password.trim() || password.length < MIN_PASSWORD_LEN) {
    return {
      ok: false,
      error: `Password must be at least ${MIN_PASSWORD_LEN} characters.`,
    };
  }
  if (password.length > MAX_PASSWORD_LEN) {
    return {
      ok: false,
      error: `Password must be at most ${MAX_PASSWORD_LEN} characters.`,
    };
  }
  return { ok: true, value: password };
}

function toPublicUser(u: StoredUser): AuthUser {
  return {
    userKey: u.userKey,
    username: u.username,
    avatarUrl: u.avatarUrl,
    isOwner: u.isOwner,
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt,
  };
}

export class AuthStore {
  private readonly filePath: string | null;
  private readonly sessionsFilePath: string | null;
  private readonly ownerPasswordEnv: string;
  private sessionSecret: Buffer;
  private readonly sessionTtlMs: number;
  private readonly users = new Map<string, StoredUser>();
  private readonly sessions = new Map<string, StoredSession>();

  constructor(options: AuthStoreOptions = {}) {
    this.filePath =
      options.dataFilePath === undefined
        ? path.resolve(process.cwd(), 'data', 'users.json')
        : options.dataFilePath || null;
    this.sessionsFilePath = this.filePath
      ? path.join(path.dirname(this.filePath), `${path.basename(this.filePath, '.json')}-sessions.json`)
      : null;
    this.ownerPasswordEnv = String(
      options.ownerPasswordEnv ?? process.env.OWNER_PASSWORD ?? ''
    ).trim();
    const rawSecret = String(options.sessionSecret ?? process.env.SESSION_SECRET ?? '').trim();
    this.sessionSecret = rawSecret
      ? crypto.createHash('sha256').update(rawSecret, 'utf8').digest()
      : crypto.randomBytes(32);
    this.sessionTtlMs = options.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;
    this.loadFromDisk();
    this.loadSessionsFromDisk(Boolean(rawSecret));
  }

  private loadFromDisk(): void {
    if (!this.filePath) return;
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as { users?: StoredUser[] };
      if (!Array.isArray(parsed.users)) return;
      for (const u of parsed.users) {
        if (
          u &&
          typeof u.userKey === 'string' &&
          typeof u.username === 'string' &&
          typeof u.passwordHash === 'string' &&
          typeof u.passwordSalt === 'string'
        ) {
          this.users.set(u.userKey, {
            userKey: u.userKey,
            username: u.username,
            avatarUrl: typeof u.avatarUrl === 'string' ? u.avatarUrl : '',
            passwordHash: u.passwordHash,
            passwordSalt: u.passwordSalt,
            isOwner: Boolean(u.isOwner),
            createdAt: Number(u.createdAt) || Date.now(),
            lastLoginAt: Number(u.lastLoginAt) || Date.now(),
            passwordUpdatedAt: Number(u.passwordUpdatedAt) || Number(u.createdAt) || Date.now(),
          });
        }
      }
    } catch {
      // ignore corrupted/missing file on boot
    }
  }

  private loadSessionsFromDisk(hasEnvSecret: boolean): void {
    if (!this.sessionsFilePath) return;
    try {
      if (!fs.existsSync(this.sessionsFilePath)) return;
      const raw = fs.readFileSync(this.sessionsFilePath, 'utf8');
      const parsed = JSON.parse(raw) as { secretHex?: string; sessions?: StoredSession[] };
      if (!hasEnvSecret && typeof parsed.secretHex === 'string' && /^[a-f0-9]{64}$/i.test(parsed.secretHex)) {
        this.sessionSecret = Buffer.from(parsed.secretHex, 'hex');
      }
      if (Array.isArray(parsed.sessions)) {
        const now = Date.now();
        for (const s of parsed.sessions) {
          if (
            s &&
            typeof s.sessionId === 'string' &&
            typeof s.userKey === 'string' &&
            Number(s.expiresAt) > now &&
            this.users.has(s.userKey)
          ) {
            this.sessions.set(s.sessionId, {
              sessionId: s.sessionId,
              userKey: s.userKey,
              createdAt: Number(s.createdAt) || now,
              expiresAt: Number(s.expiresAt),
            });
          }
        }
      }
    } catch {
      // ignore missing/corrupted sessions file
    }
  }

  private persistSessionsToDisk(): void {
    if (!this.sessionsFilePath) return;
    try {
      const dir = path.dirname(this.sessionsFilePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${this.sessionsFilePath}.${process.pid}.${Date.now()}.tmp`;
      const payload = JSON.stringify({
        secretHex: this.sessionSecret.toString('hex'),
        sessions: [...this.sessions.values()],
      });
      fs.writeFileSync(tmp, payload, { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, this.sessionsFilePath);
    } catch {
      // non-fatal if filesystem is read-only
    }
  }

  private persistToDisk(): void {
    if (!this.filePath) return;
    try {
      const dir = path.dirname(this.filePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
      const payload = JSON.stringify({ users: [...this.users.values()] }, null, 2);
      fs.writeFileSync(tmp, payload, { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, this.filePath);
    } catch {
      // non-fatal if filesystem is read-only
    }
  }

  private signSession(sessionId: string, userKey: string, expiresAt: number): string {
    const mac = crypto
      .createHmac('sha256', this.sessionSecret)
      .update(`${sessionId}.${userKey}.${expiresAt}`)
      .digest('base64url');
    return `${sessionId}.${expiresAt}.${mac}`;
  }

  private issueSession(userKey: string): string {
    const now = Date.now();
    this.pruneExpiredSessions(now);
    const sessionId = crypto.randomBytes(18).toString('base64url');
    const expiresAt = now + this.sessionTtlMs;
    this.sessions.set(sessionId, {
      sessionId,
      userKey,
      createdAt: now,
      expiresAt,
    });
    this.persistSessionsToDisk();
    return this.signSession(sessionId, userKey, expiresAt);
  }

  private pruneExpiredSessions(now = Date.now()): void {
    for (const [sid, s] of this.sessions.entries()) {
      if (s.expiresAt <= now) {
        this.sessions.delete(sid);
      }
    }
  }

  private isOwnerHandle(username: string): boolean {
    return username.toUpperCase() === OWNER_USERNAME;
  }

  isOwnerEnvConfigured(): boolean {
    return this.ownerPasswordEnv.length > 0;
  }

  isOwnerClaimed(): boolean {
    for (const u of this.users.values()) {
      if (u.isOwner) return true;
    }
    return false;
  }

  private async verifyStoredPassword(user: StoredUser, password: string): Promise<boolean> {
    try {
      const expected = Buffer.from(user.passwordHash, 'hex');
      const actual = await scryptHash(password, user.passwordSalt);
      if (expected.length !== actual.length) return false;
      return crypto.timingSafeEqual(expected, actual);
    } catch {
      return false;
    }
  }

  async register(input: {
    username: unknown;
    password: unknown;
    avatarUrl?: unknown;
  }): Promise<{ ok: true; user: AuthUser; token: string } | { ok: false; error: string; status: number }> {
    const username = sanitizeUsername(input.username);
    if (!isValidAccountUsername(username)) {
      return { ok: false, error: 'Username must be between 2 and 24 characters.', status: 400 };
    }
    const pwCheck = validatePassword(input.password);
    if (!pwCheck.ok) {
      return { ok: false, error: pwCheck.error, status: 400 };
    }
    const avatarCheck = validateAvatarUrl(input.avatarUrl ?? '');
    if (!avatarCheck.ok) {
      return { ok: false, error: avatarCheck.error, status: 400 };
    }

    const userKey = normalizeUserKey(username);
    const wantsOwner = this.isOwnerHandle(username);

    if (wantsOwner && this.isOwnerEnvConfigured()) {
      if (!timingSafeEqualString(pwCheck.value, this.ownerPasswordEnv)) {
        return {
          ok: false,
          error: 'That username is reserved. Enter the owner password to sign in.',
          status: 403,
        };
      }
      // Match env password -> create or update owner record and log them in
      const existing = this.users.get(userKey);
      const now = Date.now();
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = (await scryptHash(pwCheck.value, salt)).toString('hex');
      const record: StoredUser = {
        userKey,
        username: OWNER_USERNAME,
        avatarUrl: avatarCheck.value || existing?.avatarUrl || '',
        passwordHash: hash,
        passwordSalt: salt,
        isOwner: true,
        createdAt: existing?.createdAt ?? now,
        lastLoginAt: now,
        passwordUpdatedAt: now,
      };
      this.users.set(userKey, record);
      this.persistToDisk();
      const token = this.issueSession(userKey);
      return { ok: true, user: toPublicUser(record), token };
    }

    if (this.users.has(userKey)) {
      return { ok: false, error: 'That username is already taken.', status: 409 };
    }

    if (this.users.size >= MAX_USERS) {
      return { ok: false, error: 'Account limit reached on this server.', status: 503 };
    }

    // First-run owner claim when OWNER_PASSWORD env var is not configured
    const grantOwner = wantsOwner && !this.isOwnerClaimed();
    const now = Date.now();
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = (await scryptHash(pwCheck.value, salt)).toString('hex');

    const record: StoredUser = {
      userKey,
      username: grantOwner ? OWNER_USERNAME : username,
      avatarUrl: avatarCheck.value,
      passwordHash: hash,
      passwordSalt: salt,
      isOwner: grantOwner,
      createdAt: now,
      lastLoginAt: now,
      passwordUpdatedAt: now,
    };

    this.users.set(userKey, record);
    this.persistToDisk();
    const token = this.issueSession(userKey);
    return { ok: true, user: toPublicUser(record), token };
  }

  async login(input: {
    username: unknown;
    password: unknown;
  }): Promise<{ ok: true; user: AuthUser; token: string } | { ok: false; error: string; status: number }> {
    const username = sanitizeUsername(input.username);
    const password = typeof input.password === 'string' ? input.password : '';
    if (!username || !password) {
      return { ok: false, error: 'Enter both your username and password.', status: 400 };
    }

    const userKey = normalizeUserKey(username);
    const wantsOwner = this.isOwnerHandle(username);

    // If OWNER_PASSWORD env var is configured, it always governs LILBIG4DEV
    if (wantsOwner && this.isOwnerEnvConfigured()) {
      if (!timingSafeEqualString(password, this.ownerPasswordEnv)) {
        return { ok: false, error: 'Invalid username or password.', status: 401 };
      }
      const existing = this.users.get(userKey);
      const now = Date.now();
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = (await scryptHash(password, salt)).toString('hex');
      const record: StoredUser = {
        userKey,
        username: OWNER_USERNAME,
        avatarUrl: existing?.avatarUrl || '',
        passwordHash: hash,
        passwordSalt: salt,
        isOwner: true,
        createdAt: existing?.createdAt ?? now,
        lastLoginAt: now,
        passwordUpdatedAt: existing?.passwordUpdatedAt ?? now,
      };
      this.users.set(userKey, record);
      this.persistToDisk();
      const token = this.issueSession(userKey);
      return { ok: true, user: toPublicUser(record), token };
    }

    const existing = this.users.get(userKey);
    if (!existing) {
      return { ok: false, error: 'Invalid username or password.', status: 401 };
    }

    const match = await this.verifyStoredPassword(existing, password);
    if (!match) {
      return { ok: false, error: 'Invalid username or password.', status: 401 };
    }

    existing.lastLoginAt = Date.now();
    this.persistToDisk();
    const token = this.issueSession(userKey);
    return { ok: true, user: toPublicUser(existing), token };
  }

  verifySession(token: string | null | undefined): AuthUser | null {
    if (!token || typeof token !== 'string') return null;
    const parts = token.trim().split('.');
    if (parts.length !== 3) return null;
    const [sessionId, expStr, providedMac] = parts;
    const exp = Number(expStr);
    if (!sessionId || !Number.isFinite(exp) || exp <= Date.now()) {
      this.sessions.delete(sessionId);
      return null;
    }

    const session = this.sessions.get(sessionId);
    if (!session || session.expiresAt !== exp) return null;

    const expectedMac = crypto
      .createHmac('sha256', this.sessionSecret)
      .update(`${sessionId}.${session.userKey}.${exp}`)
      .digest('base64url');
    if (!timingSafeEqualString(providedMac, expectedMac)) return null;

    const user = this.users.get(session.userKey);
    if (!user) {
      this.sessions.delete(sessionId);
      return null;
    }

    return toPublicUser(user);
  }

  revokeSession(token: string | null | undefined): void {
    if (!token || typeof token !== 'string') return;
    const sessionId = token.trim().split('.')[0];
    if (sessionId && this.sessions.delete(sessionId)) {
      this.persistSessionsToDisk();
    }
  }

  revokeUserSessions(userKey: string): number {
    const key = normalizeUserKey(userKey);
    let count = 0;
    for (const [sid, s] of this.sessions.entries()) {
      if (s.userKey === key) {
        this.sessions.delete(sid);
        count++;
      }
    }
    if (count > 0) this.persistSessionsToDisk();
    return count;
  }

  private countActiveSessions(userKey: string): number {
    const now = Date.now();
    let count = 0;
    for (const s of this.sessions.values()) {
      if (s.userKey === userKey && s.expiresAt > now) count++;
    }
    return count;
  }

  async updateProfile(
    userKeyRaw: string,
    updates: { avatarUrl?: unknown; currentPassword?: unknown; newPassword?: unknown }
  ): Promise<{ ok: true; user: AuthUser } | { ok: false; error: string; status: number }> {
    const user = this.users.get(normalizeUserKey(userKeyRaw));
    if (!user) {
      return { ok: false, error: 'Account not found.', status: 404 };
    }

    if (updates.avatarUrl !== undefined) {
      const avatarCheck = validateAvatarUrl(updates.avatarUrl);
      if (!avatarCheck.ok) {
        return { ok: false, error: avatarCheck.error, status: 400 };
      }
      user.avatarUrl = avatarCheck.value;
    }

    if (updates.newPassword !== undefined && String(updates.newPassword).length > 0) {
      if (user.isOwner && this.isOwnerEnvConfigured()) {
        return {
          ok: false,
          error: 'Owner password is managed by the OWNER_PASSWORD secret.',
          status: 403,
        };
      }
      const curPw = typeof updates.currentPassword === 'string' ? updates.currentPassword : '';
      const validCur = await this.verifyStoredPassword(user, curPw);
      if (!validCur) {
        return { ok: false, error: 'Current password is incorrect.', status: 401 };
      }
      const pwCheck = validatePassword(updates.newPassword);
      if (!pwCheck.ok) {
        return { ok: false, error: pwCheck.error, status: 400 };
      }
      const salt = crypto.randomBytes(16).toString('hex');
      user.passwordSalt = salt;
      user.passwordHash = (await scryptHash(pwCheck.value, salt)).toString('hex');
      user.passwordUpdatedAt = Date.now();
    }

    this.persistToDisk();
    return { ok: true, user: toPublicUser(user) };
  }

  listUsersForOwner(onlineUserKeys: Set<string>): OwnerUserView[] {
    this.pruneExpiredSessions();
    return [...this.users.values()]
      .sort((a, b) => {
        if (a.isOwner !== b.isOwner) return a.isOwner ? -1 : 1;
        return b.lastLoginAt - a.lastLoginAt;
      })
      .map((u) => ({
        userKey: u.userKey,
        username: u.username,
        avatarUrl: u.avatarUrl,
        isOwner: u.isOwner,
        createdAt: u.createdAt,
        lastLoginAt: u.lastLoginAt,
        online: onlineUserKeys.has(u.userKey),
        passwordUpdatedAt: u.passwordUpdatedAt,
        passwordStatus: 'scrypt-hashed',
        activeSessions: this.countActiveSessions(u.userKey),
      }));
  }

  async resetUserPasswordByOwner(
    targetUserKeyRaw: string,
    newPasswordRaw: unknown
  ): Promise<{ ok: true; user: AuthUser } | { ok: false; error: string; status: number }> {
    const key = normalizeUserKey(targetUserKeyRaw);
    const user = this.users.get(key);
    if (!user) {
      return { ok: false, error: 'Account not found.', status: 404 };
    }
    if (user.isOwner && this.isOwnerEnvConfigured()) {
      return {
        ok: false,
        error: 'Update OWNER_PASSWORD in Secrets to change the owner password.',
        status: 403,
      };
    }
    const pwCheck = validatePassword(newPasswordRaw);
    if (!pwCheck.ok) {
      return { ok: false, error: pwCheck.error, status: 400 };
    }
    const salt = crypto.randomBytes(16).toString('hex');
    user.passwordSalt = salt;
    user.passwordHash = (await scryptHash(pwCheck.value, salt)).toString('hex');
    user.passwordUpdatedAt = Date.now();
    this.revokeUserSessions(key);
    this.persistToDisk();
    return { ok: true, user: toPublicUser(user) };
  }

  deleteUserByOwner(
    targetUserKeyRaw: string
  ): { ok: true } | { ok: false; error: string; status: number } {
    const key = normalizeUserKey(targetUserKeyRaw);
    const user = this.users.get(key);
    if (!user) {
      return { ok: false, error: 'Account not found.', status: 404 };
    }
    if (user.isOwner) {
      return { ok: false, error: 'The owner account cannot be deleted.', status: 403 };
    }
    this.users.delete(key);
    this.revokeUserSessions(key);
    this.persistToDisk();
    return { ok: true };
  }
}
