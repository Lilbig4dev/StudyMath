import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const OWNER_EMAIL = 'tonyenhert1@gmail.com';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const GILLA_TICKET_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_AVATAR_DATA_URL_LEN = 240_000; // ~180 KB binary image

export interface StoredAccount {
  id: string;
  email: string;
  username: string;
  usernameLower: string;
  displayName: string;
  avatarUrl: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredSession {
  tokenHash: string;
  userId: string;
  expiresAt: number;
}

export interface PublicAccount {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  isOwner: boolean;
  createdAt: string;
}

interface StoreFileShape {
  version: number;
  accounts: StoredAccount[];
  sessions: StoredSession[];
}

export interface GillaTicketPayload {
  userId: string;
  email: string;
  username: string;
  displayName: string;
  isOwner: boolean;
  expiresAt: number;
}

export function normalizeEmail(raw: unknown): string {
  return String(raw ?? '').trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return email.length >= 3 && email.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/**
 * Allows virtually any user-chosen username while stripping invisible control characters
 * and bounding length cleanly.
 */
export function sanitizeUsername(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 24);
}

export function sanitizeDisplayName(raw: unknown, fallback: string): string {
  const cleaned = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 32);
  return cleaned || fallback;
}

/**
 * Strictly validates avatar URLs:
 * - empty string (clear avatar)
 * - safe base64 PNG/JPEG/WebP/GIF data URL up to ~180 KB
 * - safe HTTPS URL (blocks javascript:, data:text/html, data:image/svg+xml, non-HTTPS)
 */
export function validateAvatarUrl(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const val = String(raw ?? '').trim();
  if (!val) return { ok: true, value: '' };

  if (val.startsWith('data:')) {
    if (val.length > MAX_AVATAR_DATA_URL_LEN) {
      return { ok: false, error: 'Profile picture is too large. Please choose a smaller image.' };
    }
    if (!/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(val)) {
      return { ok: false, error: 'Profile picture must be a PNG, JPG, WebP, or GIF image.' };
    }
    return { ok: true, value: val };
  }

  if (val.length > 1000) {
    return { ok: false, error: 'Profile picture URL is too long.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(val);
  } catch {
    return { ok: false, error: 'Profile picture must be a valid https:// URL or uploaded image.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Profile picture URL must use https://.' };
  }

  return { ok: true, value: parsed.toString() };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hexHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function hashOpaqueToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function toPublicAccount(acc: StoredAccount): PublicAccount {
  return {
    id: acc.id,
    email: acc.email,
    username: acc.username,
    displayName: acc.displayName,
    avatarUrl: acc.avatarUrl,
    isOwner: acc.email === OWNER_EMAIL,
    createdAt: acc.createdAt,
  };
}

export class AccountStore {
  private readonly filePath: string;
  private accounts = new Map<string, StoredAccount>();
  private sessions = new Map<string, StoredSession>();
  private gillaTickets = new Map<string, GillaTicketPayload>();

  constructor(filePath?: string) {
    this.filePath = filePath || path.resolve(process.cwd(), 'data', 'accounts.json');
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoreFileShape>;
      const now = Date.now();
      if (Array.isArray(parsed.accounts)) {
        for (const acc of parsed.accounts) {
          if (acc && typeof acc.id === 'string' && typeof acc.email === 'string' && typeof acc.passwordHash === 'string') {
            this.accounts.set(acc.id, {
              id: acc.id,
              email: normalizeEmail(acc.email),
              username: acc.username,
              usernameLower: acc.usernameLower || sanitizeUsername(acc.username).toLowerCase(),
              displayName: acc.displayName || acc.username,
              avatarUrl: acc.avatarUrl || '',
              passwordHash: acc.passwordHash,
              createdAt: acc.createdAt || new Date().toISOString(),
              updatedAt: acc.updatedAt || new Date().toISOString(),
            });
          }
        }
      }
      if (Array.isArray(parsed.sessions)) {
        for (const sess of parsed.sessions) {
          if (sess && typeof sess.tokenHash === 'string' && sess.expiresAt > now) {
            this.sessions.set(sess.tokenHash, {
              tokenHash: sess.tokenHash,
              userId: sess.userId,
              expiresAt: sess.expiresAt,
            });
          }
        }
      }
    } catch {
      // start fresh if file is missing or unreadable
    }
  }

  private persist(): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const now = Date.now();
    for (const [key, sess] of this.sessions.entries()) {
      if (sess.expiresAt <= now) this.sessions.delete(key);
    }
    const payload: StoreFileShape = {
      version: 2,
      accounts: [...this.accounts.values()],
      sessions: [...this.sessions.values()],
    };
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), { mode: 0o600 });
    fs.renameSync(tmpPath, this.filePath);
  }

  private findByEmail(email: string): StoredAccount | undefined {
    const target = normalizeEmail(email);
    for (const acc of this.accounts.values()) {
      if (acc.email === target) return acc;
    }
    return undefined;
  }

  private findByUsername(username: string): StoredAccount | undefined {
    const target = sanitizeUsername(username).toLowerCase();
    if (!target) return undefined;
    for (const acc of this.accounts.values()) {
      if (acc.usernameLower === target) return acc;
    }
    return undefined;
  }

  private issueSession(account: StoredAccount): string {
    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashOpaqueToken(token);
    this.sessions.set(tokenHash, {
      tokenHash,
      userId: account.id,
      expiresAt: Date.now() + SESSION_TTL_MS,
    });
    this.persist();
    return token;
  }

  signup(input: {
    email: unknown;
    password: unknown;
    username: unknown;
    displayName?: unknown;
    avatarUrl?: unknown;
  }): { ok: true; user: PublicAccount; token: string } | { ok: false; status: number; error: string } {
    const email = normalizeEmail(input.email);
    if (!isValidEmail(email)) {
      return { ok: false, status: 400, error: 'Please enter a valid email address.' };
    }

    const password = String(input.password ?? '');
    if (password.length < 6 || password.length > 128) {
      return { ok: false, status: 400, error: 'Password must be between 6 and 128 characters.' };
    }

    const username = sanitizeUsername(input.username);
    if (!username) {
      return { ok: false, status: 400, error: 'Please enter a username.' };
    }

    if (this.findByEmail(email)) {
      return { ok: false, status: 409, error: 'An account with this email already exists. Please sign in instead.' };
    }

    if (this.findByUsername(username)) {
      return { ok: false, status: 409, error: 'That username is already taken. Try another one!' };
    }

    const avatarCheck = validateAvatarUrl(input.avatarUrl);
    if (!avatarCheck.ok) {
      return { ok: false, status: 400, error: avatarCheck.error };
    }

    const nowIso = new Date().toISOString();
    const displayName = sanitizeDisplayName(input.displayName, username);

    const account: StoredAccount = {
      id: crypto.randomUUID(),
      email,
      username,
      usernameLower: username.toLowerCase(),
      displayName,
      avatarUrl: avatarCheck.value,
      passwordHash: hashPassword(password),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.accounts.set(account.id, account);
    const token = this.issueSession(account);
    return { ok: true, user: toPublicAccount(account), token };
  }

  login(input: {
    identifier: unknown;
    password: unknown;
  }): { ok: true; user: PublicAccount; token: string } | { ok: false; status: number; error: string } {
    const rawId = String(input.identifier ?? '').trim();
    const password = String(input.password ?? '');

    if (!rawId || !password) {
      return { ok: false, status: 400, error: 'Please enter your email/username and password.' };
    }

    const account = rawId.includes('@') ? this.findByEmail(rawId) : this.findByUsername(rawId);
    if (!account || !verifyPassword(password, account.passwordHash)) {
      return { ok: false, status: 401, error: 'Invalid email/username or password.' };
    }

    const token = this.issueSession(account);
    return { ok: true, user: toPublicAccount(account), token };
  }

  getAccountBySessionToken(token: string | null | undefined): StoredAccount | null {
    if (!token) return null;
    const tokenHash = hashOpaqueToken(token);
    const session = this.sessions.get(tokenHash);
    if (!session || session.expiresAt <= Date.now()) {
      if (session) {
        this.sessions.delete(tokenHash);
        this.persist();
      }
      return null;
    }
    return this.accounts.get(session.userId) || null;
  }

  updateProfile(
    userId: string,
    input: {
      username?: unknown;
      displayName?: unknown;
      avatarUrl?: unknown;
      currentPassword?: unknown;
      newPassword?: unknown;
    }
  ): { ok: true; user: PublicAccount } | { ok: false; status: number; error: string } {
    const account = this.accounts.get(userId);
    if (!account) return { ok: false, status: 404, error: 'Account not found.' };

    if (input.username !== undefined) {
      const nextUsername = sanitizeUsername(input.username);
      if (!nextUsername) {
        return { ok: false, status: 400, error: 'Username cannot be empty.' };
      }
      const existing = this.findByUsername(nextUsername);
      if (existing && existing.id !== account.id) {
        return { ok: false, status: 409, error: 'That username is already taken.' };
      }
      account.username = nextUsername;
      account.usernameLower = nextUsername.toLowerCase();
    }

    if (input.displayName !== undefined) {
      account.displayName = sanitizeDisplayName(input.displayName, account.username);
    }

    if (input.avatarUrl !== undefined) {
      const av = validateAvatarUrl(input.avatarUrl);
      if (!av.ok) return { ok: false, status: 400, error: av.error };
      account.avatarUrl = av.value;
    }

    if (input.newPassword !== undefined && String(input.newPassword).length > 0) {
      const nextPass = String(input.newPassword);
      if (nextPass.length < 6 || nextPass.length > 128) {
        return { ok: false, status: 400, error: 'New password must be between 6 and 128 characters.' };
      }
      const curPass = String(input.currentPassword ?? '');
      if (!verifyPassword(curPass, account.passwordHash)) {
        return { ok: false, status: 401, error: 'Current password is incorrect.' };
      }
      account.passwordHash = hashPassword(nextPass);
    }

    account.updatedAt = new Date().toISOString();
    this.persist();
    return { ok: true, user: toPublicAccount(account) };
  }

  revokeSession(token: string | null | undefined): void {
    if (!token) return;
    const tokenHash = hashOpaqueToken(token);
    if (this.sessions.delete(tokenHash)) {
      this.persist();
    }
  }

  createGillaTicket(account: StoredAccount): { ticket: string; payload: GillaTicketPayload } {
    const now = Date.now();
    for (const [k, v] of this.gillaTickets.entries()) {
      if (v.expiresAt <= now) this.gillaTickets.delete(k);
    }
    const ticket = crypto.randomBytes(24).toString('base64url');
    const payload: GillaTicketPayload = {
      userId: account.id,
      email: account.email,
      username: account.username,
      displayName: account.displayName,
      isOwner: account.email === OWNER_EMAIL,
      expiresAt: now + GILLA_TICKET_TTL_MS,
    };
    this.gillaTickets.set(ticket, payload);
    return { ticket, payload };
  }

  verifyGillaTicket(ticket: string | null | undefined): GillaTicketPayload | null {
    if (!ticket) return null;
    const hit = this.gillaTickets.get(ticket);
    if (!hit) return null;
    if (hit.expiresAt <= Date.now()) {
      this.gillaTickets.delete(ticket);
      return null;
    }
    return hit;
  }
}
