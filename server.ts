import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import os from 'node:os';
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  resolveSafeUpstreamUrl,
  isAllowedSoundboardMediaUrl,
  isAllowedPlayTabThumbUrl,
  extractBasketInnerSrc,
  extractDosZoneSpecialRedirect,
  extractPlayTabInnerSrc,
  patchPlayTabPs2Js,
  rewriteGameHtml,
  isValidSource,
  type GameSourceId,
} from './src/utils/htmlRewriter.ts';
import { attachDevscordWebSocketServer } from './src/server/devscordWsServer.ts';
import { AuthStore, type AuthUser } from './src/server/authStore.ts';
import { attachPresenceWebSocketServer } from './src/server/presenceWsServer.ts';
import {
  buildUpstreamActionParams,
  decodeSoundboardCursor,
  detectAudioContentType,
  extractNextCursor,
  normalizeSoundboardResult,
  resolveAudioByteRange,
  type SoundboardFilter,
} from './src/server/soundboardApi.ts';
import { SoundboardStore } from './src/server/soundboardStore.ts';
import { attachSoundboardWebSocketServer } from './src/server/soundboardWsServer.ts';
import { buildEmuPlayerHtml } from './src/server/emuPlayerHtml.ts';
import { buildDosExePlayerHtml } from './src/server/dosExePlayerHtml.ts';
import {
  GAME_FRAME_ISOLATION_HEADERS,
  getTopLevelIsolationHeaders,
} from './src/server/isolationHeaders.ts';
import {
  expectedRangeLength,
  isImmutableBinaryAssetPath,
  parseByteRange,
} from './src/server/rangeUtils.ts';
import { isAllowedVideoUrl, parseVideoLink } from './src/utils/videoLinkParser.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const PUBLIC_DATA_DIR = path.resolve(__dirname, 'public', 'data');
const DIST_DATA_DIR = path.resolve(__dirname, 'dist', 'data');
let catalogBuildPromise: Promise<void> | null = null;

function findDataFile(fileName: string): string | null {
  const pub = path.join(PUBLIC_DATA_DIR, fileName);
  if (fs.existsSync(pub)) return pub;
  const distFile = path.join(DIST_DATA_DIR, fileName);
  if (fs.existsSync(distFile)) return distFile;
  return null;
}

function ensureCatalogFiles(): Promise<void> {
  if (findDataFile('catalog.json') && findDataFile('soundboard-seed.json')) {
    return Promise.resolve();
  }
  if (catalogBuildPromise) return catalogBuildPromise;

  const scriptPath = path.resolve(__dirname, 'scripts', 'import-catalog.mjs');
  catalogBuildPromise = new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath], {
      cwd: __dirname,
      stdio: 'inherit',
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Catalog import exited with code ${code}`));
    });
  }).finally(() => {
    catalogBuildPromise = null;
  });

  return catalogBuildPromise;
}

const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const ALLOWED_SB_FILTERS = new Set(['all_time', 'hot', 'recent']);
const ALLOWED_SB_CATEGORIES = new Set([
  '',
  'memes',
  'games',
  'music',
  'movies',
  'sfx',
  'anime',
  'politics',
  'pranks',
  'reactions',
  'sports',
  'television',
  'tiktok',
  'viral',
]);

// Bounded in-memory LRU cache for thumbnails & preview images (max 500 items)
const IMAGE_CACHE_MAX = 500;
const imageCache = new Map<string, { buf: Buffer; contentType: string }>();

function getCachedImage(key: string) {
  const hit = imageCache.get(key);
  if (!hit) return null;
  imageCache.delete(key);
  imageCache.set(key, hit);
  return hit;
}

function setCachedImage(key: string, buf: Buffer, contentType: string) {
  if (buf.byteLength > 300 * 1024) return;
  if (imageCache.size >= IMAGE_CACHE_MAX) {
    const oldestKey = imageCache.keys().next().value;
    if (oldestKey) imageCache.delete(oldestKey);
  }
  imageCache.set(key, { buf, contentType });
}

// Fast bounded caches for DOS Zone standalone HTML, js-dos v8 engine, and small .jsdos bundles
const DOSZONE_HTML_TTL_MS = 60 * 60 * 1000;
const DOSZONE_HTML_MAX = 400;
const dosZoneHtmlCache = new Map<string, { html?: string; redirect?: string; expiresAt: number }>();

function getCachedDosZonePage(key: string) {
  const hit = dosZoneHtmlCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    dosZoneHtmlCache.delete(key);
    return null;
  }
  dosZoneHtmlCache.delete(key);
  dosZoneHtmlCache.set(key, hit);
  return hit;
}

function setCachedDosZonePage(key: string, entry: { html?: string; redirect?: string }) {
  if (dosZoneHtmlCache.size >= DOSZONE_HTML_MAX) {
    const oldest = dosZoneHtmlCache.keys().next().value;
    if (oldest) dosZoneHtmlCache.delete(oldest);
  }
  dosZoneHtmlCache.set(key, { ...entry, expiresAt: Date.now() + DOSZONE_HTML_TTL_MS });
}

interface CachedBinaryAsset {
  buf: Buffer;
  contentType: string;
}

const DOSZONE_ENGINE_MAX_BYTES = 120 * 1024 * 1024;
const DOSZONE_ENGINE_ITEM_MAX_BYTES = 24 * 1024 * 1024;
const dosZoneEngineCache = new Map<string, CachedBinaryAsset>();
let dosZoneEngineBytes = 0;

function getCachedEngineAsset(key: string): CachedBinaryAsset | null {
  const hit = dosZoneEngineCache.get(key);
  if (!hit) return null;
  dosZoneEngineCache.delete(key);
  dosZoneEngineCache.set(key, hit);
  return hit;
}

function setCachedEngineAsset(key: string, buf: Buffer, contentType: string) {
  if (buf.byteLength > DOSZONE_ENGINE_ITEM_MAX_BYTES) return;
  const prev = dosZoneEngineCache.get(key);
  if (prev) {
    dosZoneEngineBytes -= prev.buf.byteLength;
    dosZoneEngineCache.delete(key);
  }
  while (dosZoneEngineBytes + buf.byteLength > DOSZONE_ENGINE_MAX_BYTES && dosZoneEngineCache.size > 0) {
    const oldestKey = dosZoneEngineCache.keys().next().value;
    if (!oldestKey) break;
    const evicted = dosZoneEngineCache.get(oldestKey);
    if (evicted) dosZoneEngineBytes -= evicted.buf.byteLength;
    dosZoneEngineCache.delete(oldestKey);
  }
  dosZoneEngineCache.set(key, { buf, contentType });
  dosZoneEngineBytes += buf.byteLength;
}

const DOSZONE_BUNDLE_MAX_ITEM_BYTES = 16 * 1024 * 1024;
const DOSZONE_BUNDLE_MAX_TOTAL_BYTES = 160 * 1024 * 1024;
const dosZoneBundleCache = new Map<string, CachedBinaryAsset>();
let dosZoneBundleBytes = 0;

function getCachedBundleAsset(key: string): CachedBinaryAsset | null {
  const hit = dosZoneBundleCache.get(key);
  if (!hit) return null;
  dosZoneBundleCache.delete(key);
  dosZoneBundleCache.set(key, hit);
  return hit;
}

function setCachedBundleAsset(key: string, buf: Buffer, contentType: string) {
  if (buf.byteLength > DOSZONE_BUNDLE_MAX_ITEM_BYTES) return;
  const prev = dosZoneBundleCache.get(key);
  if (prev) {
    dosZoneBundleBytes -= prev.buf.byteLength;
    dosZoneBundleCache.delete(key);
  }
  while (dosZoneBundleBytes + buf.byteLength > DOSZONE_BUNDLE_MAX_TOTAL_BYTES && dosZoneBundleCache.size > 0) {
    const oldestKey = dosZoneBundleCache.keys().next().value;
    if (!oldestKey) break;
    const evicted = dosZoneBundleCache.get(oldestKey);
    if (evicted) dosZoneBundleBytes -= evicted.buf.byteLength;
    dosZoneBundleCache.delete(oldestKey);
  }
  dosZoneBundleCache.set(key, { buf, contentType });
  dosZoneBundleBytes += buf.byteLength;
}

// Bounded in-memory LRU cache for verified byte-range slices (e.g. Boxedwine64 512 KB blocks)
const RANGE_CHUNK_MAX_ITEM_BYTES = 4 * 1024 * 1024;
const RANGE_CHUNK_MAX_TOTAL_BYTES = 128 * 1024 * 1024;
const rangeChunkCache = new Map<string, { buf: Buffer; contentType: string; contentRange: string; status: number }>();
let rangeChunkBytes = 0;

function getCachedRangeChunk(key: string) {
  const hit = rangeChunkCache.get(key);
  if (!hit) return null;
  rangeChunkCache.delete(key);
  rangeChunkCache.set(key, hit);
  return hit;
}

function setCachedRangeChunk(
  key: string,
  entry: { buf: Buffer; contentType: string; contentRange: string; status: number }
) {
  if (entry.buf.byteLength > RANGE_CHUNK_MAX_ITEM_BYTES) return;
  const prev = rangeChunkCache.get(key);
  if (prev) {
    rangeChunkBytes -= prev.buf.byteLength;
    rangeChunkCache.delete(key);
  }
  while (rangeChunkBytes + entry.buf.byteLength > RANGE_CHUNK_MAX_TOTAL_BYTES && rangeChunkCache.size > 0) {
    const oldestKey = rangeChunkCache.keys().next().value;
    if (!oldestKey) break;
    const evicted = rangeChunkCache.get(oldestKey);
    if (evicted) rangeChunkBytes -= evicted.buf.byteLength;
    rangeChunkCache.delete(oldestKey);
  }
  rangeChunkCache.set(key, entry);
  rangeChunkBytes += entry.buf.byteLength;
}

function resolveBinaryContentType(source: GameSourceId, cleanPath: string, upstreamType: string): string {
  const pathOnly = cleanPath.split('?')[0].toLowerCase();
  if (pathOnly.endsWith('.wasm') || pathOnly.endsWith('.wasm.ea')) return 'application/wasm';
  if (pathOnly.endsWith('.js') || pathOnly.endsWith('.js.ea') || pathOnly.endsWith('.mjs')) {
    return 'application/javascript; charset=utf-8';
  }
  if (pathOnly.endsWith('.css')) return 'text/css; charset=utf-8';
  if (pathOnly.endsWith('.json')) return 'application/json; charset=utf-8';
  if (pathOnly.endsWith('.jsdos') || pathOnly.endsWith('.zip')) return 'application/zip';
  return upstreamType || 'application/octet-stream';
}

const CORE_JSDOS_FILES = [
  '/js-dos/latest/js-dos.css',
  '/js-dos/latest/js-dos.js.ea',
  '/js-dos/latest/emulators/emulators.js.ea',
  '/js-dos/latest/emulators/wlibzip.js.ea',
  '/js-dos/latest/emulators/wlibzip.wasm.ea',
  '/js-dos/latest/emulators/wdosbox.js.ea',
  '/js-dos/latest/emulators/wdosbox.wasm.ea',
  '/js-dos/latest/emulators/wdosbox-x.js.ea',
  '/js-dos/latest/emulators/wdosbox-x.wasm.ea',
];

async function warmDosZoneEngine() {
  await Promise.allSettled(
    CORE_JSDOS_FILES.map(async (assetPath) => {
      const target = resolveSafeUpstreamUrl('doszone-br', assetPath);
      if (!target || getCachedEngineAsset(target.cleanPath)) return;
      const res = await fetch(target.url, {
        headers: upstreamHeaders('doszone-br'),
        redirect: 'follow',
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) return;
      const buf = Buffer.from(await res.arrayBuffer());
      const ct = resolveBinaryContentType('doszone-br', target.cleanPath, res.headers.get('content-type') || '');
      setCachedEngineAsset(target.cleanPath, buf, ct);
    })
  );
}

const CORE_BOXEDWINE_FILES = [
  '/Boxedwine64/boxedwine.css',
  '/Boxedwine64/wine64-launcher.js',
  '/Boxedwine64/boxedwine64.js',
  '/Boxedwine64/boxedwine64.wasm',
  '/Boxedwine64/wine64.zip.manifest.json',
  '/Boxedwine64/wine32.zip.manifest.json',
  '/Boxedwine64/glibc-rootfs64.zip',
  '/Boxedwine64/prefix64.zip',
];

async function warmBoxedWineEngine() {
  await Promise.allSettled(
    CORE_BOXEDWINE_FILES.map(async (assetPath) => {
      const cacheKey = `bw64:${assetPath}`;
      const target = resolveSafeUpstreamUrl('boxedwine64', assetPath);
      if (!target || getCachedEngineAsset(cacheKey)) return;
      const res = await fetch(target.url, {
        headers: upstreamHeaders('boxedwine64'),
        redirect: 'follow',
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) return;
      const buf = Buffer.from(await res.arrayBuffer());
      const ct = resolveBinaryContentType('boxedwine64', target.cleanPath, res.headers.get('content-type') || '');
      setCachedEngineAsset(cacheKey, buf, ct);
    })
  );
}

function upstreamHeaders(source: GameSourceId, reqHeaders?: express.Request['headers']): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': UA,
    Accept: '*/*',
  };
  if (source === 'basket') {
    headers.Cookie = 'kiwi_basket_unlocked=1';
  }
  if (
    source === 'doszone' ||
    source === 'doszone-cdn' ||
    source === 'doszone-br' ||
    source === 'doszone-uploads'
  ) {
    headers.Origin = 'https://dos.zone';
    headers.Referer = 'https://dos.zone/';
  }
  if (source === 'playtab') {
    headers.Origin = 'https://bigpicture.playtab.fun';
    headers.Referer = 'https://bigpicture.playtab.fun/';
  } else if (source === 'playtab-play') {
    headers.Origin = 'https://play.playtab.fun';
    headers.Referer = 'https://play.playtab.fun/';
  } else if (source === 'playtab-ps2') {
    headers.Origin = 'https://ps2.playtab.fun';
    headers.Referer = 'https://ps2.playtab.fun/';
  } else if (source === 'fiveplay-gta5') {
    headers.Origin = 'https://v2.fiveplay.lol';
    headers.Referer = 'https://v2.fiveplay.lol/';
  } else if (source === 'playgta5') {
    headers.Origin = 'https://playgta5.com';
    headers.Referer = 'https://playgta5.com/';
  } else if (source === 'rabisco-gtavc') {
    headers.Origin = 'https://gta.rabisco.net';
    headers.Referer = 'https://gta.rabisco.net/';
  }
  if (reqHeaders?.range && typeof reqHeaders.range === 'string') {
    headers.Range = reqHeaders.range;
    headers['Accept-Encoding'] = 'identity';
  }
  return headers;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    const p = req.path || '/';
    if (p.startsWith('/host/') || p === '/emu-player' || p === '/dos-exe-player') {
      // Universal WebKit/iOS Chrome/Safari/Firefox/Chromium isolation for all game & emulator frames
      for (const [k, v] of Object.entries(GAME_FRAME_ISOLATION_HEADERS)) {
        res.setHeader(k, v);
      }
    } else if (p === '/' || p === '/index.html' || (!p.startsWith('/api/') && !path.extname(p))) {
      // Top-level HTML uses require-corp on WebKit/iOS (including Chrome on iPhone "CriOS")
      // so window.crossOriginIsolated & SharedArrayBuffer work on every device/browser.
      res.vary('User-Agent');
      const headers = getTopLevelIsolationHeaders(req.headers['user-agent']);
      for (const [k, v] of Object.entries(headers)) {
        res.setHeader(k, v);
      }
    } else {
      // Ensure static JS/CSS/WASM/JSON/data/thumbs load cleanly under COEP: require-corp
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    }
    next();
  });
  const httpServer = http.createServer(app);
  const authStore = new AuthStore();
  const SESSION_COOKIE = 'studymath_session';
  const devscordWs = attachDevscordWebSocketServer(httpServer);
  const presenceWs = attachPresenceWebSocketServer(httpServer, authStore, SESSION_COOKIE);
  const soundboardStore = new SoundboardStore();
  const soundboardWs = attachSoundboardWebSocketServer(httpServer);

  // Security helpers for auth & owner routes
  const parseCookie = (header: string | undefined, name: string): string | null => {
    if (!header) return null;
    for (const part of header.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      if (part.slice(0, idx).trim() === name) {
        return decodeURIComponent(part.slice(idx + 1).trim());
      }
    }
    return null;
  };

  const extractSessionToken = (req: express.Request): string | null => {
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
      const bearer = authHeader.slice(7).trim();
      if (bearer) return bearer;
    }
    return parseCookie(req.headers.cookie, SESSION_COOKIE);
  };

  const isHttpsRequest = (req: express.Request): boolean => {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(req.secure || req.protocol === 'https' || forwardedProto === 'https');
  };

  const setSessionCookie = (req: express.Request, res: express.Response, token: string) => {
    if (isHttpsRequest(req)) {
      res.setHeader(
        'Set-Cookie',
        `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${30 * 24 * 3600}; HttpOnly; Secure; SameSite=None; Partitioned`
      );
    } else {
      res.setHeader(
        'Set-Cookie',
        `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${30 * 24 * 3600}; HttpOnly; SameSite=Lax`
      );
    }
  };

  const clearSessionCookie = (req: express.Request, res: express.Response) => {
    if (isHttpsRequest(req)) {
      res.setHeader(
        'Set-Cookie',
        `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
      );
    } else {
      res.setHeader(
        'Set-Cookie',
        `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`
      );
    }
  };

  const isSameOriginOrCustomHeader = (req: express.Request): boolean => {
    if (req.headers['x-requested-with'] === 'StudyMath') {
      return true;
    }
    const origin = req.headers.origin;
    if (!origin || typeof origin !== 'string') return false;
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
        .split(',')[0]
        .trim()
        .toLowerCase();
      return Boolean(rawHost && originHost === rawHost);
    } catch {
      return false;
    }
  };

  const noStorePrivate = (_req: express.Request, res: express.Response, next: express.NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    next();
  };

  const requireCsrf = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!isSameOriginOrCustomHeader(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }
    next();
  };

  const authRateMap = new Map<string, { count: number; resetAt: number }>();
  const authRateLimit = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const now = Date.now();
    const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
    const bucket = authRateMap.get(ip);
    if (!bucket || bucket.resetAt <= now) {
      authRateMap.set(ip, { count: 1, resetAt: now + 60_000 });
      if (authRateMap.size > 5000) {
        for (const [k, v] of authRateMap.entries()) {
          if (v.resetAt <= now) authRateMap.delete(k);
        }
      }
      next();
      return;
    }
    if (bucket.count >= 30) {
      res.status(429).json({ error: 'Too many attempts. Please wait a minute and try again.' });
      return;
    }
    bucket.count++;
    next();
  };

  const authJsonParser = express.json({ limit: '512kb' });

  const getAuthedUser = (req: express.Request): AuthUser | null => {
    return authStore.verifySession(extractSessionToken(req));
  };

  const requireAuth = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const user = getAuthedUser(req);
    if (!user) {
      res.status(401).json({ error: 'Please sign in first.' });
      return;
    }
    (req as express.Request & { authUser?: AuthUser }).authUser = user;
    next();
  };

  const requireOwner = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const user = getAuthedUser(req);
    if (!user) {
      res.status(401).json({ error: 'Please sign in first.' });
      return;
    }
    if (!user.isOwner) {
      res.status(403).json({ error: 'Owner access required.' });
      return;
    }
    (req as express.Request & { authUser?: AuthUser }).authUser = user;
    next();
  };

  // --- Auth & Real-Time Presence API ---
  app.get('/api/presence/count', noStorePrivate, (_req, res) => {
    res.json({ onlineCount: presenceWs.getOnlineCount() });
  });

  app.get('/api/auth/me', noStorePrivate, (req, res) => {
    const token = extractSessionToken(req);
    const user = authStore.verifySession(token);
    if (user && token) {
      setSessionCookie(req, res, token);
    }
    res.json({
      authenticated: Boolean(user),
      user,
      token: user ? token : null,
      ownerClaimed: authStore.isOwnerClaimed(),
      ownerEnvConfigured: authStore.isOwnerEnvConfigured(),
      onlineCount: presenceWs.getOnlineCount(),
    });
  });

  app.post('/api/auth/register', noStorePrivate, requireCsrf, authRateLimit, authJsonParser, async (req, res) => {
    try {
      const body = (req.body || {}) as { username?: unknown; password?: unknown; avatarUrl?: unknown };
      const result = await authStore.register({
        username: body.username,
        password: body.password,
        avatarUrl: body.avatarUrl,
      });
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      setSessionCookie(req, res, result.token);
      res.status(201).json({
        user: result.user,
        token: result.token,
        onlineCount: presenceWs.getOnlineCount(),
      });
    } catch {
      res.status(500).json({ error: 'Could not create account.' });
    }
  });

  app.post('/api/auth/login', noStorePrivate, requireCsrf, authRateLimit, authJsonParser, async (req, res) => {
    try {
      const body = (req.body || {}) as { username?: unknown; password?: unknown };
      const result = await authStore.login({
        username: body.username,
        password: body.password,
      });
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      setSessionCookie(req, res, result.token);
      res.json({
        user: result.user,
        token: result.token,
        onlineCount: presenceWs.getOnlineCount(),
      });
    } catch {
      res.status(500).json({ error: 'Could not sign in.' });
    }
  });

  app.post('/api/auth/logout', noStorePrivate, requireCsrf, (req, res) => {
    const token = extractSessionToken(req);
    if (token) authStore.revokeSession(token);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.patch('/api/auth/profile', noStorePrivate, requireCsrf, requireAuth, authJsonParser, async (req, res) => {
    try {
      const authUser = (req as express.Request & { authUser: AuthUser }).authUser;
      const body = (req.body || {}) as {
        avatarUrl?: unknown;
        currentPassword?: unknown;
        newPassword?: unknown;
      };
      const result = await authStore.updateProfile(authUser.userKey, body);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({ user: result.user });
    } catch {
      res.status(500).json({ error: 'Could not update profile.' });
    }
  });

  // --- Owner-Only Security Panel API (NEVER returns plaintext passwords or hashes) ---
  app.get('/api/owner/users', noStorePrivate, requireOwner, (_req, res) => {
    const onlineKeys = presenceWs.getOnlineUserKeys();
    const users = authStore.listUsersForOwner(onlineKeys);
    res.json({
      users,
      onlineCount: presenceWs.getOnlineCount(),
      ownerEnvConfigured: authStore.isOwnerEnvConfigured(),
    });
  });

  app.post(
    '/api/owner/users/:userKey/reset-password',
    noStorePrivate,
    requireCsrf,
    requireOwner,
    authJsonParser,
    async (req, res) => {
      try {
        const body = (req.body || {}) as { newPassword?: unknown };
        const result = await authStore.resetUserPasswordByOwner(
          String(req.params.userKey || ''),
          body.newPassword
        );
        if (!result.ok) {
          res.status(result.status).json({ error: result.error });
          return;
        }
        res.json({ ok: true, user: result.user });
      } catch {
        res.status(500).json({ error: 'Could not reset password.' });
      }
    }
  );

  app.post(
    '/api/owner/users/:userKey/kick',
    noStorePrivate,
    requireCsrf,
    requireOwner,
    (req, res) => {
      const revoked = authStore.revokeUserSessions(String(req.params.userKey || ''));
      res.json({ ok: true, revokedSessions: revoked });
    }
  );

  app.delete(
    '/api/owner/users/:userKey',
    noStorePrivate,
    requireCsrf,
    requireOwner,
    (req, res) => {
      const result = authStore.deleteUserByOwner(String(req.params.userKey || ''));
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({ ok: true });
    }
  );

  // Warm/restore catalog files and js-dos v8 engine assets automatically on startup
  void ensureCatalogFiles().catch((err) => {
    console.error('Startup catalog import error:', err);
  });
  void warmDosZoneEngine().catch(() => {
    // Non-fatal: assets still cache lazily on first game launch
  });

  app.get('/data/:file(catalog\\.json|soundboard-seed\\.json)', async (req, res) => {
    const fileName = String(req.params.file || '');
    try {
      let filePath = findDataFile(fileName);
      if (!filePath) {
        await ensureCatalogFiles();
        filePath = findDataFile(fileName);
      }
      if (!filePath) {
        res.status(503).json({ error: 'Catalog is not available yet.' });
        return;
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.sendFile(filePath);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load catalog data';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      devscordOnline: devscordWs.getOnlineCount(),
      onlineCount: presenceWs.getOnlineCount(),
    });
  });

  // ---------------------------------------------------------------------------
  // 1. REAL IMPORTED GAME / APP HTML, JS & ASSET LOADER: /host/:source/*
  //    Supports ALL 24 user-requested site origins!
  // ---------------------------------------------------------------------------
  app.options('/host/:source/*', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.status(204).end();
  });
  app.options('/host/:source', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.status(204).end();
  });

  app.get('/host/:source', (req, res, next) => {
    if (req.path.endsWith('/')) {
      next();
      return;
    }
    const sourceParam = String(req.params.source || '');
    if (!isValidSource(sourceParam)) {
      res.status(400).json({ error: 'Invalid source' });
      return;
    }
    res.redirect(302, `/host/${sourceParam}/`);
  });

  app.get('/host/:source/*', async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', '*');

    const sourceParam = String(req.params.source || '');
    const rawRest = req.originalUrl.slice(`/host/${sourceParam}`.length) || '/';

    const target = resolveSafeUpstreamUrl(sourceParam, rawRest);
    if (!target) {
      res.status(400).json({ error: 'Invalid game source or path' });
      return;
    }

    const hasRangeHeader = typeof req.headers.range === 'string';
    const isBinaryPath = isImmutableBinaryAssetPath(target.cleanPath);
    const parsedReqRange = hasRangeHeader ? parseByteRange(req.headers.range as string) : null;
    const rangeCacheKey =
      req.method === 'GET' && hasRangeHeader && parsedReqRange
        ? `${target.source}:${target.cleanPath}:${String(req.headers.range).trim().toLowerCase()}`
        : null;
    if (rangeCacheKey) {
      const hit = getCachedRangeChunk(rangeCacheKey);
      if (hit) {
        res.status(hit.status);
        res.setHeader('Content-Type', hit.contentType);
        res.setHeader('Content-Range', hit.contentRange);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Encoding', 'identity');
        res.setHeader('Cache-Control', 'public, max-age=86400, no-transform');
        res.setHeader('X-Accel-Buffering', 'no');
        res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
        res.setHeader('Vary', 'Range');
        res.setHeader('Content-Length', String(hit.buf.byteLength));
        res.end(hit.buf);
        return;
      }
    }
    if (req.method === 'GET' && !hasRangeHeader) {
      if (target.source === 'doszone') {
        const cachedPage = getCachedDosZonePage(target.cleanPath);
        if (cachedPage?.redirect) {
          res.redirect(302, cachedPage.redirect);
          return;
        }
        if (cachedPage?.html) {
          res.status(200);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'public, max-age=300');
          res.send(cachedPage.html);
          return;
        }
      } else if (target.source === 'boxedwine64' && !isImmutableBinaryAssetPath(target.cleanPath.replace(/\.(?:wasm|js|css|json|zip)$/i, '.skip')) && /^\/Boxedwine64\/(?:boxedwine\.css|wine64-launcher\.js|boxedwine64\.js|boxedwine64\.wasm|glibc-rootfs64\.zip|prefix64\.zip|wine(?:32|64)\.zip\.manifest\.json)$/i.test(target.cleanPath.split('?')[0])) {
        const bwKey = `bw64:${target.cleanPath.split('?')[0]}`;
        const cachedBw = getCachedEngineAsset(bwKey);
        if (cachedBw) {
          res.status(200);
          res.setHeader('Content-Type', cachedBw.contentType);
          res.setHeader('Content-Length', String(cachedBw.buf.byteLength));
          res.setHeader('Accept-Ranges', 'bytes');
          res.setHeader('Content-Encoding', 'identity');
          res.setHeader('Cache-Control', 'public, max-age=604800, immutable, no-transform');
          res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
          for (const [k, v] of Object.entries(GAME_FRAME_ISOLATION_HEADERS)) {
            res.setHeader(k, v);
          }
          res.send(cachedBw.buf);
          return;
        }
      } else if (target.source === 'doszone-br' && /^\/js-dos\//i.test(target.cleanPath)) {
        const cachedEngine = getCachedEngineAsset(target.cleanPath);
        if (cachedEngine) {
          res.status(200);
          res.setHeader('Content-Type', cachedEngine.contentType);
          res.setHeader('Content-Length', String(cachedEngine.buf.byteLength));
          res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
          res.send(cachedEngine.buf);
          return;
        }
      } else if (
        (target.source === 'doszone-cdn' || target.source === 'doszone-br' || target.source === 'doszone-uploads') &&
        target.cleanPath.toLowerCase().includes('.jsdos')
      ) {
        const bundleKey = `${target.source}:${target.cleanPath}`;
        const cachedBundle = getCachedBundleAsset(bundleKey);
        if (cachedBundle) {
          res.status(200);
          res.setHeader('Content-Type', cachedBundle.contentType);
          res.setHeader('Content-Length', String(cachedBundle.buf.byteLength));
          res.setHeader('Accept-Ranges', 'bytes');
          res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
          res.send(cachedBundle.buf);
          return;
        }
      }
    }

    const connectAbort = new AbortController();
    const connectTimer = setTimeout(() => connectAbort.abort(), 20000);
    try {
      let upstream: Response;
      if (target.source === 'playtab' && req.method === 'GET') {
        let currentUrl = target.url;
        let manualRes: Response | null = null;
        for (let hop = 0; hop < 4; hop++) {
          manualRes = await fetch(currentUrl, {
            method: 'GET',
            headers: upstreamHeaders('playtab', req.headers),
            redirect: 'manual',
            signal: connectAbort.signal,
          });
          if (manualRes.status >= 300 && manualRes.status < 400) {
            const loc = manualRes.headers.get('location');
            if (!loc) break;
            const resolved = new URL(loc, currentUrl);
            if (resolved.origin === 'https://play.playtab.fun') {
              clearTimeout(connectTimer);
              res.redirect(302, `/host/playtab-play${resolved.pathname}${resolved.search}`);
              return;
            }
            if (resolved.origin === 'https://ps2.playtab.fun') {
              clearTimeout(connectTimer);
              res.redirect(302, `/host/playtab-ps2${resolved.pathname}${resolved.search}`);
              return;
            }
            if (resolved.origin === 'https://v2.fiveplay.lol') {
              clearTimeout(connectTimer);
              res.redirect(302, `/host/fiveplay-gta5${resolved.pathname}${resolved.search}`);
              return;
            }
            if (resolved.origin === 'https://playgta5.com') {
              clearTimeout(connectTimer);
              res.redirect(302, `/host/playgta5${resolved.pathname}${resolved.search}`);
              return;
            }
            if (resolved.origin === 'https://gta.rabisco.net') {
              clearTimeout(connectTimer);
              res.redirect(302, `/host/rabisco-gtavc${resolved.pathname}${resolved.search}`);
              return;
            }
            if (resolved.origin === 'https://bigpicture.playtab.fun') {
              currentUrl = resolved.toString();
              continue;
            }
            if (resolved.protocol === 'https:') {
              clearTimeout(connectTimer);
              const safeExt = resolved.toString().replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
              res.status(200);
              res.setHeader('Content-Type', 'text/html; charset=utf-8');
              res.setHeader('Cache-Control', 'public, max-age=300');
              res.send(
                `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PlayTab Game</title><style>html,body{margin:0;padding:0;width:100%;height:100%;background:#090b10;color:#e2e8f0;font-family:system-ui,-apple-system,sans-serif;overflow:hidden}.bar{height:38px;padding:0 12px;background:#0d111a;border-bottom:1px solid rgba(255,255,255,0.08);display:flex;align-items:center;justify-content:space-between;font-size:12px}.btn{background:#4f46e5;color:#fff;text-decoration:none;padding:5px 10px;border-radius:6px;font-weight:600;font-size:11px}iframe{width:100%;height:calc(100% - 38px);border:0;display:block;background:#000}iframe[src*="ads"],iframe[src*="adsystem"],div[class*="ad-"]{display:none!important}</style><script>try{window.open=function(){return null;};}catch(e){}</script></head><body><div class="bar"><span>Hosted externally by PlayTab partner</span><a class="btn" href="${safeExt}" target="_blank" rel="noopener noreferrer">Open in New Tab</a></div><iframe credentialless src="${safeExt}" allow="fullscreen; autoplay; gamepad; clipboard-read; clipboard-write" referrerpolicy="strict-origin-when-cross-origin"></iframe></body></html>`
              );
              return;
            }
          }
          break;
        }
        upstream = manualRes!;
      } else {
        const reqHdrs = upstreamHeaders(target.source, req.headers);
        if (isBinaryPath) reqHdrs['Accept-Encoding'] = 'identity';
        upstream = await fetch(target.url, {
          method: req.method === 'HEAD' ? 'HEAD' : 'GET',
          headers: reqHdrs,
          redirect: 'follow',
          signal: connectAbort.signal,
        });
      }
      clearTimeout(connectTimer);

      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).send(`Upstream returned HTTP ${upstream.status}`);
        return;
      }

      if (req.method === 'HEAD') {
        res.status(upstream.status);
        const ct = resolveBinaryContentType(
          target.source,
          target.cleanPath,
          upstream.headers.get('content-type') || ''
        );
        const ce = upstream.headers.get('content-encoding');
        const cl = upstream.headers.get('content-length');
        const ar = upstream.headers.get('accept-ranges');
        const cr = upstream.headers.get('content-range');
        const dl = upstream.headers.get('x-download-url');
        res.setHeader('Content-Type', ct);
        if (isBinaryPath || hasRangeHeader) {
          res.setHeader('Cache-Control', 'public, max-age=86400, no-transform');
          res.setHeader('Content-Encoding', 'identity');
          res.setHeader('X-Accel-Buffering', 'no');
          res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
          res.setHeader('Accept-Ranges', ar || 'bytes');
        } else if (ar) {
          res.setHeader('Accept-Ranges', ar);
        }
        if (cl && !ce) res.setHeader('Content-Length', cl);
        if (cr) res.setHeader('Content-Range', cr);
        if (dl) res.setHeader('X-Download-URL', dl);
        res.end();
        return;
      }

      const rawContentType = upstream.headers.get('content-type') || 'application/octet-stream';
      const isHtml =
        rawContentType.toLowerCase().includes('text/html') ||
        target.cleanPath.endsWith('.html') ||
        target.cleanPath.endsWith('/');

      if (isHtml) {
        let html = await upstream.text();

        // Automatically unwrap Basket/Kiwi ad/navbar shell to the raw /storage/*.html game
        if (target.source === 'basket' && !target.cleanPath.startsWith('/storage/')) {
          const inner = extractBasketInnerSrc(html);
          if (inner) {
            res.redirect(302, `/host/basket${inner}`);
            return;
          }
        }

        // Automatically unwrap PlayTab /play/<slug>?bp=1 wrapper pages directly to proxied runners
        if (target.source === 'playtab') {
          const inner = extractPlayTabInnerSrc(html);
          if (inner) {
            if (!inner.externalUrl) {
              res.redirect(302, inner.hostUrl);
              return;
            }
            html = html.replace(/<iframe\b(?![^>]*\bcredentialless\b)/gi, '<iframe credentialless');
          }
        }

        // Unwrap crafted HTML games, multiplayer lobbies, and DMCA alternate links on DOS Zone
        if (target.source === 'doszone') {
          const specialRedirect = extractDosZoneSpecialRedirect(html);
          if (specialRedirect) {
            setCachedDosZonePage(target.cleanPath, { redirect: specialRedirect });
            res.redirect(302, specialRedirect);
            return;
          }
        }

        const isBrokenUpstream =
          html.length < 600 &&
          /(?:Couldn['’]t find the requested file|Package size exceeded|User .* is blocked|<title>\s*404\b)/i.test(
            html
          );

        if (isBrokenUpstream) {
          res.status(200);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.send(
            `<!doctype html><html><body style="margin:0;background:#090b10;color:#cbd5e1;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;"><script>try{window.parent.postMessage({type:"studymath:source-unavailable"},window.location.origin);}catch(e){}</script><p style="font-size:14px;">Switching to alternate imported source...</p></body></html>`
          );
          return;
        }

        const isIsolatedWasmTool =
          target.source === 'playtab-ps2' ||
          target.source === 'playtab-play' ||
          target.source === 'playtab' ||
          target.source === 'fiveplay-gta5' ||
          target.source === 'playgta5' ||
          target.source === 'rabisco-gtavc' ||
          target.source === 'boxedwine64' ||
          target.source === 'doszone-br' ||
          target.source === 'doszone-cdn' ||
          target.source === 'doszone-uploads' ||
          (target.source === 'truffled' &&
            /^\/tools\/(playjs|dolphin|axa|eden|vita3k)\//i.test(target.cleanPath)) ||
          (target.source === 'doszone' && /^\/(vcmi|vcsky)\//i.test(target.cleanPath));

        const rewritten = rewriteGameHtml(html, target.source);
        if (target.source === 'doszone') {
          setCachedDosZonePage(target.cleanPath, { html: rewritten });
        }
        res.status(200);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=300');
        if (isIsolatedWasmTool) {
          for (const [k, v] of Object.entries(GAME_FRAME_ISOLATION_HEADERS)) {
            res.setHeader(k, v);
          }
        }
        res.send(rewritten);
        return;
      }

      // Binary / JS / CSS / WASM / .swf / .data / .pck / .jsdos / media passthrough
      const isIsolatedWasmAsset =
        target.source === 'playtab-ps2' ||
        target.source === 'playtab-play' ||
        target.source === 'playtab' ||
        target.source === 'fiveplay-gta5' ||
        target.source === 'playgta5' ||
        target.source === 'rabisco-gtavc' ||
        target.source === 'boxedwine64' ||
        target.source === 'doszone-br' ||
        target.source === 'doszone-cdn' ||
        target.source === 'doszone-uploads' ||
        (target.source === 'truffled' &&
          /^\/tools\/(playjs|dolphin|axa|eden|vita3k)\//i.test(target.cleanPath)) ||
        (target.source === 'doszone' && /^\/(vcmi|vcsky)\//i.test(target.cleanPath));
      const resolvedCt = resolveBinaryContentType(target.source, target.cleanPath, rawContentType);
      const upstreamEncoding = upstream.headers.get('content-encoding');
      const rawLength = Number(upstream.headers.get('content-length') || '0');
      const isEngineAsset =
        ((target.source === 'doszone-br' && /^\/js-dos\//i.test(target.cleanPath)) ||
          (target.source === 'boxedwine64' &&
            /^\/Boxedwine64\/(?:boxedwine\.css|wine64-launcher\.js|boxedwine64\.js|boxedwine64\.wasm|glibc-rootfs64\.zip|prefix64\.zip|wine(?:32|64)\.zip\.manifest\.json)$/i.test(
              target.cleanPath.split('?')[0]
            ))) &&
        upstream.status === 200 &&
        !hasRangeHeader;
      const engineCacheKey =
        target.source === 'boxedwine64' ? `bw64:${target.cleanPath.split('?')[0]}` : target.cleanPath;
      const isCacheableBundle =
        (target.source === 'doszone-cdn' || target.source === 'doszone-br' || target.source === 'doszone-uploads') &&
        target.cleanPath.toLowerCase().includes('.jsdos') &&
        upstream.status === 200 &&
        !hasRangeHeader &&
        rawLength > 0 &&
        rawLength <= DOSZONE_BUNDLE_MAX_ITEM_BYTES;
      const isPatchedPlayTabJs =
        target.source === 'playtab-ps2' &&
        upstream.status === 200 &&
        !hasRangeHeader &&
        resolvedCt.includes('javascript');

      res.status(upstream.status);
      res.setHeader('Content-Type', resolvedCt);
      res.setHeader(
        'Cache-Control',
        isBinaryPath || hasRangeHeader
          ? 'public, max-age=86400, no-transform'
          : target.source.startsWith('doszone-')
            ? 'public, max-age=86400'
            : 'public, max-age=3600'
      );
      if (isBinaryPath || hasRangeHeader) {
        res.setHeader('Content-Encoding', 'identity');
        res.setHeader('X-Accel-Buffering', 'no');
        res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
        res.setHeader('Vary', 'Range');
      }
      if (isIsolatedWasmAsset || target.source === 'playtab-play') {
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      }
      if (isIsolatedWasmAsset) {
        for (const [k, v] of Object.entries(GAME_FRAME_ISOLATION_HEADERS)) {
          res.setHeader(k, v);
        }
      }
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      const acceptRanges = upstream.headers.get('accept-ranges');
      if (acceptRanges || isBinaryPath || hasRangeHeader) {
        res.setHeader('Accept-Ranges', acceptRanges || 'bytes');
      }
      const downloadUrl = upstream.headers.get('x-download-url');
      if (downloadUrl) res.setHeader('X-Download-URL', downloadUrl);

      // Guaranteed exact-length delivery for byte-range requests (fixes short reads/truncations behind CDNs & reverse proxies)
      if (hasRangeHeader && req.method === 'GET' && parsedReqRange) {
        const expectedLen = expectedRangeLength(parsedReqRange, contentRange);
        const canBufferRange = expectedLen !== null && expectedLen > 0 && expectedLen <= 4 * 1024 * 1024;
        if (canBufferRange) {
          let buf = Buffer.from(await upstream.arrayBuffer());
          let finalStatus = upstream.status;
          let finalContentRange = contentRange || '';

          // Handle upstream ignoring Range and sending 200 full body
          if (upstream.status === 200 && parsedReqRange.end !== null && buf.byteLength > parsedReqRange.start) {
            const sliceEnd = Math.min(buf.byteLength, parsedReqRange.end + 1);
            const totalLen = buf.byteLength;
            buf = buf.subarray(parsedReqRange.start, sliceEnd);
            finalStatus = 206;
            finalContentRange = `bytes ${parsedReqRange.start}-${sliceEnd - 1}/${totalLen}`;
          }

          // Retry up to 2 times if the upstream stream returned fewer bytes than promised
          for (let attempt = 1; attempt <= 2 && buf.byteLength !== expectedLen; attempt++) {
            const retryHdrs = upstreamHeaders(target.source, req.headers);
            retryHdrs['Accept-Encoding'] = 'identity';
            const retryRes = await fetch(target.url, {
              method: 'GET',
              headers: retryHdrs,
              redirect: 'follow',
              signal: AbortSignal.timeout(20000),
            });
            if (!retryRes.ok && retryRes.status !== 206) continue;
            let retryBuf = Buffer.from(await retryRes.arrayBuffer());
            const retryCr = retryRes.headers.get('content-range') || '';
            if (retryRes.status === 200 && parsedReqRange.end !== null && retryBuf.byteLength > parsedReqRange.start) {
              const sliceEnd = Math.min(retryBuf.byteLength, parsedReqRange.end + 1);
              const totalLen = retryBuf.byteLength;
              retryBuf = retryBuf.subarray(parsedReqRange.start, sliceEnd);
              finalStatus = 206;
              finalContentRange = `bytes ${parsedReqRange.start}-${sliceEnd - 1}/${totalLen}`;
            } else {
              finalStatus = retryRes.status;
              if (retryCr) finalContentRange = retryCr;
            }
            if (retryBuf.byteLength === expectedLen || retryBuf.byteLength > buf.byteLength) {
              buf = retryBuf;
            }
          }

          if (buf.byteLength !== expectedLen) {
            res.status(502).end();
            return;
          }
          if (rangeCacheKey && finalContentRange) {
            setCachedRangeChunk(rangeCacheKey, {
              buf,
              contentType: resolvedCt,
              contentRange: finalContentRange,
              status: finalStatus,
            });
          }
          res.status(finalStatus);
          if (finalContentRange) res.setHeader('Content-Range', finalContentRange);
          res.setHeader('Content-Length', String(buf.byteLength));
          res.end(buf);
          return;
        }
      }

      if (isPatchedPlayTabJs) {
        const jsText = patchPlayTabPs2Js(await upstream.text());
        const jsBuf = Buffer.from(jsText, 'utf8');
        res.setHeader('Content-Length', String(jsBuf.byteLength));
        res.send(jsBuf);
        return;
      }

      if (isEngineAsset || isCacheableBundle) {
        const buf = Buffer.from(await upstream.arrayBuffer());
        if (isEngineAsset) {
          setCachedEngineAsset(engineCacheKey, buf, resolvedCt);
        } else {
          setCachedBundleAsset(`${target.source}:${target.cleanPath}`, buf, resolvedCt);
        }
        res.setHeader('Content-Length', String(buf.byteLength));
        res.send(buf);
        return;
      }

      // Only pass upstream Content-Length when upstream was NOT compressed (fetch auto-decompresses br/gzip)
      if (rawLength > 0 && !upstreamEncoding) {
        res.setHeader('Content-Length', String(rawLength));
      }

      if (upstream.body) {
        const nodeStream = Readable.fromWeb(upstream.body as unknown as WebReadableStream<Uint8Array>);
        nodeStream.on('error', () => {
          if (!res.headersSent) res.status(502);
          res.end();
        });
        nodeStream.pipe(res);
        return;
      }

      const arrayBuf = await upstream.arrayBuffer();
      res.setHeader('Content-Length', String(arrayBuf.byteLength));
      res.send(Buffer.from(arrayBuf));
    } catch (err) {
      clearTimeout(connectTimer);
      const msg = err instanceof Error ? err.message : 'Failed to load game asset';
      if (!res.headersSent) {
        const pathOnly = (target.cleanPath.split('?')[0] || '/').toLowerCase();
        const isDocReq = pathOnly === '/' || pathOnly.endsWith('.html') || pathOnly.endsWith('.htm') || pathOnly.endsWith('/');
        if (isDocReq) {
          const safeHost = target.origin.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          const safeMsg = msg.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          res.status(502);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.send(
            `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Source Temporarily Unreachable</title></head><body style="margin:0;background:#07090f;color:#e2e8f0;font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;box-sizing:border-box;"><div style="max-width:440px;width:100%;background:#111520;border:1px solid rgba(255,255,255,0.09);border-radius:16px;padding:24px;text-align:center;"><h1 style="margin:0 0 8px;font-size:18px;font-weight:700;color:#fff;">Upstream host unreachable</h1><p style="margin:0 0 18px;font-size:13px;line-height:1.5;color:#94a3b8;">Could not load live game files from <strong style="color:#cbd5e1;">${safeHost}</strong> (${safeMsg}). Try again once the host responds.</p><button type="button" onclick="location.reload()" style="background:#4f46e5;color:#fff;border:0;border-radius:10px;padding:9px 18px;font-size:13px;font-weight:600;cursor:pointer;">Retry</button></div></body></html>`
          );
          return;
        }
        res.status(502).send(`Game loader error: ${msg}`);
      } else {
        res.end();
      }
    }
  });

  // ---------------------------------------------------------------------------
  // 2. GAME COVER THUMBNAILS: /api/thumb/playtab-ext & /api/thumb/:source/*
  // ---------------------------------------------------------------------------
  app.get('/api/thumb/playtab-ext', async (req, res) => {
    const rawUrl = String(req.query.u || '').trim();
    if (!isAllowedPlayTabThumbUrl(rawUrl)) {
      res.status(400).end();
      return;
    }

    const cacheKey = `ptthumb:${rawUrl}`;
    const cached = getCachedImage(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.send(cached.buf);
      return;
    }

    try {
      const parsed = new URL(rawUrl);
      const reqHeaders: Record<string, string> = {
        'User-Agent': UA,
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      };
      if (parsed.hostname.endsWith('.playtab.fun')) {
        reqHeaders.Referer = 'https://bigpicture.playtab.fun/';
      }
      const upstream = await fetch(rawUrl, {
        headers: reqHeaders,
        redirect: 'follow',
        signal: AbortSignal.timeout(10000),
      });
      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }
      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      if (!contentType.startsWith('image/') && !contentType.includes('octet-stream')) {
        res.status(415).end();
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      setCachedImage(cacheKey, buf, contentType);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  });

  app.get('/api/thumb/:source/*', async (req, res) => {
    const sourceParam = String(req.params.source || '');
    const rawRest = req.originalUrl.slice(`/api/thumb/${sourceParam}`.length) || '/';

    const target = resolveSafeUpstreamUrl(sourceParam, rawRest);
    if (!target) {
      res.status(400).end();
      return;
    }

    const cacheKey = `${target.source}:${target.cleanPath}`;
    const cached = getCachedImage(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.send(cached.buf);
      return;
    }

    try {
      const upstream = await fetch(target.url, {
        headers: upstreamHeaders(target.source),
        redirect: 'follow',
        signal: AbortSignal.timeout(10000),
      });

      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'image/png';
      if (!contentType.startsWith('image/') && !contentType.includes('octet-stream')) {
        res.status(415).end();
        return;
      }

      const buf = Buffer.from(await upstream.arrayBuffer());
      setCachedImage(cacheKey, buf, contentType);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  });

  // ---------------------------------------------------------------------------
  // 3. SOUNDBOARD: online-soundboard.com + community uploads
  // ---------------------------------------------------------------------------
  const soundboardUploadParser = express.json({ limit: '24mb' });

  app.get('/api/soundboard/custom', noStorePrivate, (req, res) => {
    const category = String(req.query.category || '').trim().toLowerCase();
    const q = String(req.query.q || '').trim().slice(0, 100);
    res.json({
      sounds: soundboardStore.list({ category, query: q }),
    });
  });

  app.post(
    '/api/soundboard/custom',
    noStorePrivate,
    requireCsrf,
    requireAuth,
    soundboardUploadParser,
    (req, res) => {
      try {
        const authUser = (req as express.Request & { authUser: AuthUser }).authUser;
        const body = (req.body || {}) as {
          title?: unknown;
          category?: unknown;
          audioDataUrl?: unknown;
          imageDataUrl?: unknown;
        };
        const result = soundboardStore.create({
          title: body.title,
          category: body.category,
          audioDataUrl: body.audioDataUrl,
          imageDataUrl: body.imageDataUrl,
          username: authUser.username,
          userKey: authUser.userKey,
        });
        if (!result.ok) {
          res.status(result.status).json({ error: result.error });
          return;
        }
        soundboardWs.broadcastCustomAdded(result.sound);
        res.status(201).json({ sound: result.sound });
      } catch {
        res.status(500).json({ error: 'Failed to save uploaded sound.' });
      }
    }
  );

  app.post('/api/soundboard/custom/:id/tap', noStorePrivate, requireCsrf, (req, res) => {
    const id = String(req.params.id || '');
    if (!/^c_[a-zA-Z0-9_-]{8,40}$/.test(id)) {
      res.status(400).json({ error: 'Invalid sound ID' });
      return;
    }
    const taps = soundboardStore.recordTap(id);
    if (taps === null) {
      res.status(404).json({ error: 'Sound not found' });
      return;
    }
    soundboardWs.broadcastCustomTap(id, taps);
    res.json({ taps });
  });

  app.delete('/api/soundboard/custom/:id', noStorePrivate, requireCsrf, requireAuth, (req, res) => {
    const id = String(req.params.id || '');
    if (!/^c_[a-zA-Z0-9_-]{8,40}$/.test(id)) {
      res.status(400).json({ error: 'Invalid sound ID' });
      return;
    }
    const authUser = (req as express.Request & { authUser: AuthUser }).authUser;
    const result = soundboardStore.delete(id, authUser.userKey, authUser.isOwner);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    soundboardWs.broadcastCustomDeleted(id);
    res.json({ ok: true });
  });

  app.get('/api/soundboard/custom/:id/audio', (req, res) => {
    const id = String(req.params.id || '');
    if (!/^c_[a-zA-Z0-9_-]{8,40}$/.test(id)) {
      res.status(400).end();
      return;
    }
    const entry = soundboardStore.getAudioFile(id);
    if (!entry) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', entry.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(entry.path);
  });

  app.get('/api/soundboard/custom/:id/preview', (req, res) => {
    const id = String(req.params.id || '');
    if (!/^c_[a-zA-Z0-9_-]{8,40}$/.test(id)) {
      res.status(400).end();
      return;
    }
    const entry = soundboardStore.getPreviewFile(id);
    if (!entry) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', entry.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(entry.path);
  });

  app.get('/api/soundboard/feed', async (req, res) => {
    const filter = String(req.query.filter || 'all_time') as SoundboardFilter;
    const category = String(req.query.category || '').toLowerCase();
    const cursor = decodeSoundboardCursor(req.query.cursor);

    if (!ALLOWED_SB_FILTERS.has(filter) || !ALLOWED_SB_CATEGORIES.has(category)) {
      res.status(400).json({ error: 'Invalid soundboard filter or category' });
      return;
    }

    try {
      const { params, feedSeed, feedTimestamp } = buildUpstreamActionParams({
        action: 'get-video-data',
        filter,
        category: category || undefined,
        cursor,
      });

      const upstream = await fetch('https://online-soundboard.com/api/action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': UA,
        },
        body: params.toString(),
        signal: AbortSignal.timeout(12000),
      });

      if (!upstream.ok) {
        res.status(502).json({ error: `Soundboard upstream HTTP ${upstream.status}` });
        return;
      }

      const rawText = await upstream.text();
      const data = JSON.parse(rawText) as {
        has_more?: boolean;
        result?: unknown[];
        next_pool_cursor?: { hot?: unknown; id?: unknown };
      };
      const sounds = normalizeSoundboardResult(data.result);
      const { nextCursor, hasMore } = extractNextCursor({
        rawText,
        parsed: data,
        filter,
        feedSeed,
        feedTimestamp,
      });

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        hasMore,
        nextCursor,
        sounds,
      });
    } catch {
      res.status(502).json({ error: 'Could not reach online-soundboard.com' });
    }
  });

  app.get('/api/soundboard/search', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 100);
    const filter = String(req.query.filter || 'all_time') as SoundboardFilter;
    const cursor = decodeSoundboardCursor(req.query.cursor);

    if (!q) {
      res.json({ hasMore: false, nextCursor: null, sounds: [] });
      return;
    }
    if (!ALLOWED_SB_FILTERS.has(filter)) {
      res.status(400).json({ error: 'Invalid filter' });
      return;
    }

    try {
      const { params, feedSeed, feedTimestamp } = buildUpstreamActionParams({
        action: 'search-video-data',
        filter,
        searchText: q,
        cursor,
      });

      const upstream = await fetch('https://online-soundboard.com/api/action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': UA,
        },
        body: params.toString(),
        signal: AbortSignal.timeout(12000),
      });

      if (!upstream.ok) {
        res.status(502).json({ error: `Soundboard search HTTP ${upstream.status}` });
        return;
      }

      const rawText = await upstream.text();
      const data = JSON.parse(rawText) as {
        has_more?: boolean;
        result?: unknown[];
        next_pool_cursor?: { hot?: unknown; id?: unknown };
      };
      const sounds = normalizeSoundboardResult(data.result);
      const { nextCursor, hasMore } = extractNextCursor({
        rawText,
        parsed: data,
        filter,
        feedSeed,
        feedTimestamp,
      });

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        hasMore,
        nextCursor,
        sounds,
      });
    } catch {
      res.status(502).json({ error: 'Soundboard search failed' });
    }
  });

  app.get('/api/soundboard/preview/*', async (req, res) => {
    const rawRel = req.originalUrl.slice('/api/soundboard/preview/'.length);
    if (!rawRel || rawRel.includes('..') || rawRel.includes('\\') || rawRel.startsWith('/')) {
      res.status(400).end();
      return;
    }
    const targetUrl = `https://online-soundboard.com/api/preview/${rawRel}`;
    if (!isAllowedSoundboardMediaUrl(targetUrl)) {
      res.status(400).end();
      return;
    }

    const cacheKey = `sbprev:${rawRel}`;
    const cached = getCachedImage(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(cached.buf);
      return;
    }

    try {
      const upstream = await fetch(targetUrl, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(10000),
      });
      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }
      const ct = upstream.headers.get('content-type') || 'image/jpeg';
      if (!ct.startsWith('image/')) {
        res.status(415).end();
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      setCachedImage(cacheKey, buf, ct);
      res.setHeader('Content-Type', ct);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  });

  const execFileAsync = promisify(execFile);
  const MAX_SB_AUDIO_CACHE_ENTRIES = 120;
  const MAX_SB_AUDIO_CACHE_BYTES = 48 * 1024 * 1024;
  const SB_AUDIO_CACHE_TTL_MS = 10 * 60 * 1000;
  const sbAudioCache = new Map<string, { buf: Buffer; contentType: string; expiresAt: number }>();
  const sbAudioInflight = new Map<string, Promise<{ buf: Buffer; contentType: string }>>();
  let sbAudioCacheBytes = 0;

  const getCachedSoundboardAudio = (id: string) => {
    const entry = sbAudioCache.get(id);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      sbAudioCache.delete(id);
      sbAudioCacheBytes -= entry.buf.byteLength;
      return null;
    }
    // Refresh LRU order
    sbAudioCache.delete(id);
    sbAudioCache.set(id, entry);
    return entry;
  };

  const setCachedSoundboardAudio = (id: string, buf: Buffer, contentType: string) => {
    if (buf.byteLength > 8 * 1024 * 1024) return;
    const prev = sbAudioCache.get(id);
    if (prev) {
      sbAudioCache.delete(id);
      sbAudioCacheBytes -= prev.buf.byteLength;
    }
    while (
      (sbAudioCache.size >= MAX_SB_AUDIO_CACHE_ENTRIES ||
        sbAudioCacheBytes + buf.byteLength > MAX_SB_AUDIO_CACHE_BYTES) &&
      sbAudioCache.size > 0
    ) {
      const oldestKey = sbAudioCache.keys().next().value;
      if (!oldestKey) break;
      const oldest = sbAudioCache.get(oldestKey);
      sbAudioCache.delete(oldestKey);
      if (oldest) sbAudioCacheBytes -= oldest.buf.byteLength;
    }
    sbAudioCache.set(id, {
      buf,
      contentType,
      expiresAt: Date.now() + SB_AUDIO_CACHE_TTL_MS,
    });
    sbAudioCacheBytes += buf.byteLength;
  };

  const remuxMp4AudioFaststart = async (inputBuf: Buffer): Promise<Buffer> => {
    const token = crypto.randomBytes(8).toString('hex');
    const inPath = path.join(os.tmpdir(), `sb_in_${token}.mp4`);
    const outPath = path.join(os.tmpdir(), `sb_out_${token}.m4a`);
    try {
      await fs.promises.writeFile(inPath, inputBuf);
      await execFileAsync(
        'ffmpeg',
        ['-y', '-v', 'error', '-i', inPath, '-vn', '-c:a', 'copy', '-movflags', '+faststart', '-f', 'mp4', outPath],
        { timeout: 6000 }
      );
      const outBuf = await fs.promises.readFile(outPath);
      if (outBuf.length >= 64) {
        return outBuf;
      }
      return inputBuf;
    } catch {
      return inputBuf;
    } finally {
      await fs.promises.unlink(inPath).catch(() => {});
      await fs.promises.unlink(outPath).catch(() => {});
    }
  };

  const loadNormalizedSoundboardAudio = async (
    id: string
  ): Promise<{ buf: Buffer; contentType: string }> => {
    const cached = getCachedSoundboardAudio(id);
    if (cached) return { buf: cached.buf, contentType: cached.contentType };

    const existing = sbAudioInflight.get(id);
    if (existing) return existing;

    const task = (async () => {
      const signRes = await fetch(`https://online-soundboard.com/api/signed-url/${id}`, {
        method: 'POST',
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(10000),
      });
      if (!signRes.ok) {
        throw new Error(`sign_status:${signRes.status}`);
      }
      const signed = (await signRes.json()) as { url?: string };
      if (!signed.url || !isAllowedSoundboardMediaUrl(signed.url)) {
        throw new Error('invalid_signed_url');
      }

      const audioRes = await fetch(signed.url, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(15000),
      });
      if (!audioRes.ok) {
        throw new Error(`cdn_status:${audioRes.status}`);
      }

      const upstreamCt = audioRes.headers.get('content-type') || '';
      let buf: Buffer = Buffer.from(await audioRes.arrayBuffer());
      if (buf.byteLength === 0 || buf.byteLength > 20 * 1024 * 1024) {
        throw new Error('invalid_audio_size');
      }

      let contentType = detectAudioContentType(buf, signed.url, upstreamCt);
      const isFtypContainer = buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
      const isVideoMp4 =
        upstreamCt.toLowerCase().startsWith('video/') ||
        signed.url.split('?')[0].toLowerCase().endsWith('.mp4');

      // Strip video track & move moov atom to byte 0 so mobile/Safari/Chrome play instantly as pure audio/mp4
      if (isFtypContainer && (isVideoMp4 || upstreamCt.toLowerCase() === 'audio/mpeg')) {
        buf = await remuxMp4AudioFaststart(buf);
        contentType = detectAudioContentType(buf, '.m4a', 'audio/mp4');
      }

      setCachedSoundboardAudio(id, buf, contentType);
      return { buf, contentType };
    })();

    sbAudioInflight.set(id, task);
    try {
      return await task;
    } finally {
      sbAudioInflight.delete(id);
    }
  };

  app.get('/api/soundboard/audio/:id', async (req, res) => {
    const id = String(req.params.id || '');
    if (!/^\d{1,12}$/.test(id)) {
      res.status(400).json({ error: 'Invalid sound ID' });
      return;
    }

    try {
      const { buf, contentType } = await loadNormalizedSoundboardAudio(id);
      const total = buf.byteLength;
      const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
      const range = resolveAudioByteRange(rangeHeader, total);

      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=600');

      if (range === 'unsatisfiable') {
        res.status(416);
        res.setHeader('Content-Range', `bytes */${total}`);
        res.end();
        return;
      }

      if (range) {
        const chunk = buf.subarray(range.start, range.end + 1);
        res.status(206);
        res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${total}`);
        res.setHeader('Content-Length', String(chunk.byteLength));
        res.send(chunk);
        return;
      }

      res.status(200);
      res.setHeader('Content-Length', String(total));
      res.send(buf);
    } catch {
      res.status(502).json({ error: 'Audio stream error' });
    }
  });

  // ---------------------------------------------------------------------------
  // 3B. CONSOLE EMULATOR PLAYER (isolated headers for optional threaded cores)
  // ---------------------------------------------------------------------------
  app.get('/emu-player', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    for (const [k, v] of Object.entries(GAME_FRAME_ISOLATION_HEADERS)) {
      res.setHeader(k, v);
    }
    res.send(buildEmuPlayerHtml());
  });

  app.get('/dos-exe-player', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    for (const [k, v] of Object.entries(GAME_FRAME_ISOLATION_HEADERS)) {
      res.setHeader(k, v);
    }
    res.send(buildDosExePlayerHtml());
  });

  // ---------------------------------------------------------------------------
  // 3C. VIDEO LINK RESOLVER (YouTube & TikTok metadata + short-URL expansion)
  // ---------------------------------------------------------------------------
  app.get('/api/video/resolve', async (req, res) => {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl || !isAllowedVideoUrl(rawUrl)) {
      res.status(400).json({ error: 'Enter a valid YouTube or TikTok URL.' });
      return;
    }

    let parsed = parseVideoLink(rawUrl);
    if (!parsed) {
      res.status(400).json({ error: 'Unsupported YouTube or TikTok link format.' });
      return;
    }

    try {
      // Expand short TikTok URLs (vm.tiktok.com / vt.tiktok.com / tiktok.com/t/) safely
      if (parsed.platform === 'tiktok' && parsed.needsServerResolve) {
        let currentUrl = parsed.canonicalUrl;
        for (let hop = 0; hop < 4; hop++) {
          if (!isAllowedVideoUrl(currentUrl)) break;
          const r = await fetch(currentUrl, {
            method: 'GET',
            redirect: 'manual',
            headers: { 'User-Agent': UA },
            signal: AbortSignal.timeout(7000),
          });
          const loc = r.headers.get('location');
          if (!loc) break;
          const resolved = new URL(loc, currentUrl).toString();
          if (!isAllowedVideoUrl(resolved)) break;
          currentUrl = resolved;
          const attempt = parseVideoLink(currentUrl);
          if (attempt && !attempt.needsServerResolve) {
            parsed = attempt;
            break;
          }
        }
      }

      if (parsed.needsServerResolve) {
        res.status(422).json({
          error: 'Could not extract the TikTok video ID from that short link. Try pasting the full tiktok.com/@user/video/... URL.',
        });
        return;
      }

      let title = parsed.platform === 'youtube' ? `YouTube Video (${parsed.id})` : `TikTok Video (${parsed.id})`;
      let author = parsed.platform === 'youtube' ? 'YouTube' : 'TikTok';
      let thumbnailUrl: string | null =
        parsed.platform === 'youtube' && parsed.kind !== 'playlist'
          ? `https://i.ytimg.com/vi/${encodeURIComponent(parsed.id)}/hqdefault.jpg`
          : null;

      try {
        const oembedEndpoint =
          parsed.platform === 'youtube'
            ? `https://www.youtube.com/oembed?url=${encodeURIComponent(parsed.canonicalUrl)}&format=json`
            : `https://www.tiktok.com/oembed?url=${encodeURIComponent(parsed.canonicalUrl)}`;
        const metaRes = await fetch(oembedEndpoint, {
          headers: { 'User-Agent': UA },
          signal: AbortSignal.timeout(5000),
        });
        if (metaRes.ok) {
          const meta = (await metaRes.json()) as {
            title?: string;
            author_name?: string;
            thumbnail_url?: string;
          };
          if (typeof meta.title === 'string' && meta.title.trim()) {
            title = meta.title.trim().slice(0, 140);
          }
          if (typeof meta.author_name === 'string' && meta.author_name.trim()) {
            author = meta.author_name.trim().slice(0, 80);
          }
          if (typeof meta.thumbnail_url === 'string' && meta.thumbnail_url.startsWith('https://')) {
            thumbnailUrl = meta.thumbnail_url;
          }
        }
      } catch {
        // Metadata fetch is non-fatal; player still works directly
      }

      if (parsed.platform === 'tiktok' && !thumbnailUrl) {
        try {
          const pageRes = await fetch(parsed.canonicalUrl, {
            headers: { 'User-Agent': UA },
            signal: AbortSignal.timeout(5000),
          });
          if (pageRes.ok) {
            const pageHtml = await pageRes.text();
            const match = pageHtml.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
            if (match) {
              const data = JSON.parse(match[1]) as {
                __DEFAULT_SCOPE__?: {
                  ['webapp.video-detail']?: {
                    itemInfo?: {
                      itemStruct?: {
                        desc?: string;
                        author?: { nickname?: string; uniqueId?: string };
                        video?: { cover?: string; originCover?: string };
                      };
                    };
                  };
                };
              };
              const item = data.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct;
              if (item?.desc?.trim()) title = item.desc.trim().slice(0, 140);
              if (item?.author?.nickname?.trim()) author = item.author.nickname.trim().slice(0, 80);
              const cover = item?.video?.originCover || item?.video?.cover;
              if (typeof cover === 'string' && cover.startsWith('https://')) {
                thumbnailUrl = cover;
              }
            }
          }
        } catch {
          // ignore
        }
      }

      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json({
        ...parsed,
        title,
        author,
        thumbnailUrl,
      });
    } catch {
      res.status(502).json({ error: 'Could not resolve video link.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 4. FRONTEND SERVING (Vite middlewares in dev, dist/ in production)
  // ---------------------------------------------------------------------------
  if (!IS_PROD) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { maxAge: '1h' }));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`StudyMath server running on http://0.0.0.0:${PORT}`);
    void warmDosZoneEngine();
    void warmBoxedWineEngine();
  });
}

startServer().catch((err) => {
  console.error('Failed to start StudyMath server:', err);
  process.exit(1);
});
