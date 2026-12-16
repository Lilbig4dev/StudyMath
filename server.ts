import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  resolveSafeUpstreamUrl,
  isAllowedSoundboardMediaUrl,
  extractBasketInnerSrc,
  rewriteGameHtml,
  isValidSource,
  type GameSourceId,
} from './src/utils/htmlRewriter.ts';
import { attachGillaWebSocketServer } from './src/server/gillaWsServer.ts';
import { AccountStore, toPublicAccount } from './src/server/accountStore.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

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

function upstreamHeaders(source: GameSourceId, reqHeaders?: express.Request['headers']): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': UA,
    Accept: '*/*',
  };
  if (source === 'basket') {
    headers.Cookie = 'kiwi_basket_unlocked=1';
  }
  if (reqHeaders?.range && typeof reqHeaders.range === 'string') {
    headers.Range = reqHeaders.range;
  }
  return headers;
}

function normalizeSoundboardResult(raw: unknown): Array<{
  id: number;
  title: string;
  category: string;
  preview: string;
  username: string;
  taps: number;
}> {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((s) => ({
      id: Number(s.id || 0),
      title: String(s.filename || `Sound #${s.id || 0}`),
      category: String(s.category || 'memes'),
      preview: String(s.previewimage || ''),
      username: String(s.username || 'community'),
      taps: Number(s.ranked_tap_count || 0),
    }))
    .filter((s) => Number.isInteger(s.id) && s.id > 0);
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  const httpServer = http.createServer(app);
  const accountStore = new AccountStore();
  const gillaWs = attachGillaWebSocketServer(httpServer, accountStore);

  app.get('/api/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(gillaWs.getStatus());
  });

  // ---------------------------------------------------------------------------
  // 0. ACCOUNTS, AUTHENTICATION, GOOGLE SIGN-IN & DEVICE LOCK (/api/auth/*)
  // ---------------------------------------------------------------------------
  const authJson = express.json({ limit: '350kb' });

  const parseCookies = (req: express.Request): Record<string, string> => {
    const out: Record<string, string> = {};
    const raw = req.headers.cookie;
    if (!raw) return out;
    for (const part of raw.split(';')) {
      const eq = part.indexOf('=');
      if (eq <= 0) continue;
      const k = part.slice(0, eq).trim();
      const v = part.slice(eq + 1).trim();
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
    return out;
  };

  const isSecureRequest = (req: express.Request): boolean => {
    if (req.secure) return true;
    const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
    return proto === 'https';
  };

  const setAuthCookies = (req: express.Request, res: express.Response, sessionToken: string, deviceId: string) => {
    const secure = isSecureRequest(req);
    const maxAgeSec = 30 * 24 * 60 * 60;
    const baseAttrs = secure
      ? `Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSec}`
      : `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
    res.setHeader('Set-Cookie', [
      `sm_session=${encodeURIComponent(sessionToken)}; ${baseAttrs}`,
      `sm_device=${encodeURIComponent(deviceId)}; ${baseAttrs}`,
    ]);
  };

  const clearSessionCookie = (req: express.Request, res: express.Response) => {
    const secure = isSecureRequest(req);
    const attrs = secure
      ? 'Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0'
      : 'Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
    res.setHeader('Set-Cookie', `sm_session=; ${attrs}`);
  };

  const extractAuthToken = (req: express.Request): string | null => {
    const authHeader = String(req.headers.authorization || '');
    if (authHeader.startsWith('Bearer ')) {
      const t = authHeader.slice(7).trim();
      if (t) return t;
    }
    const cookies = parseCookies(req);
    return cookies.sm_session || null;
  };

  const extractDeviceId = (req: express.Request): string => {
    const hdr = String(req.headers['x-device-id'] || '').trim();
    if (hdr) return hdr.slice(0, 160);
    const cookies = parseCookies(req);
    return (cookies.sm_device || '').slice(0, 160);
  };

  const verifyCsrfForMutation = (req: express.Request): boolean => {
    if (req.headers['x-requested-with'] === 'StudyMath') return true;
    const origin = String(req.headers.origin || '');
    if (!origin) return false;
    try {
      const parsedOrigin = new URL(origin);
      const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
      return Boolean(expectedHost && parsedOrigin.host === expectedHost);
    } catch {
      return false;
    }
  };

  app.get('/api/auth/config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      googleClientId: String(process.env.GOOGLE_CLIENT_ID || '').trim(),
    });
  });

  app.get('/api/auth/me', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const token = extractAuthToken(req);
    const deviceId = extractDeviceId(req);
    const account = accountStore.getAccountBySessionToken(token, deviceId || undefined);
    if (!account) {
      res.json({ user: null });
      return;
    }
    res.json({ user: toPublicAccount(account) });
  });

  app.post('/api/auth/signup', authJson, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!verifyCsrfForMutation(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const deviceId = extractDeviceId(req) || String(body.deviceId || '');
    const result = accountStore.signup({
      email: body.email,
      password: body.password,
      username: body.username,
      displayName: body.displayName,
      avatarUrl: body.avatarUrl,
      deviceLockEnabled: body.deviceLockEnabled,
      deviceId,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    setAuthCookies(req, res, result.token, deviceId);
    res.status(201).json({ user: result.user, token: result.token });
  });

  app.post('/api/auth/login', authJson, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!verifyCsrfForMutation(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const deviceId = extractDeviceId(req) || String(body.deviceId || '');
    const result = accountStore.login({
      identifier: body.identifier ?? body.email ?? body.username,
      password: body.password,
      deviceId,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    setAuthCookies(req, res, result.token, deviceId);
    res.json({ user: result.user, token: result.token });
  });

  app.post('/api/auth/google', authJson, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!verifyCsrfForMutation(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const googleClientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
    if (!googleClientId) {
      res.status(503).json({
        error: 'Google Sign-In needs GOOGLE_CLIENT_ID configured in Secrets. Use Email + Password Sign Up or Sign In below right now.',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const credential = String(body.credential || '').trim();
    const deviceId = extractDeviceId(req) || String(body.deviceId || '');
    if (!credential || credential.length > 4096) {
      res.status(400).json({ error: 'Missing Google sign-in token.' });
      return;
    }

    try {
      const verifyRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (!verifyRes.ok) {
        res.status(401).json({ error: 'Google token verification failed.' });
        return;
      }
      const info = (await verifyRes.json()) as {
        aud?: string;
        email?: string;
        email_verified?: string | boolean;
        name?: string;
        picture?: string;
      };
      if (info.aud !== googleClientId || (info.email_verified !== 'true' && info.email_verified !== true) || !info.email) {
        res.status(401).json({ error: 'Unverified Google account token.' });
        return;
      }

      const result = accountStore.loginOrCreateGoogle({
        email: info.email,
        name: info.name,
        picture: info.picture,
        deviceId,
      });
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      setAuthCookies(req, res, result.token, deviceId);
      res.json({ user: result.user, token: result.token });
    } catch {
      res.status(502).json({ error: 'Could not reach Google token verification service.' });
    }
  });

  app.patch('/api/auth/profile', authJson, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!verifyCsrfForMutation(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const token = extractAuthToken(req);
    const deviceId = extractDeviceId(req);
    const account = accountStore.getAccountBySessionToken(token, deviceId || undefined);
    if (!account) {
      res.status(401).json({ error: 'Please sign in first.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const result = accountStore.updateProfile(account.id, {
      username: body.username,
      displayName: body.displayName,
      avatarUrl: body.avatarUrl,
      deviceLockEnabled: body.deviceLockEnabled,
      currentPassword: body.currentPassword,
      newPassword: body.newPassword,
      deviceId,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ user: result.user });
  });

  app.post('/api/auth/logout', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!verifyCsrfForMutation(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const token = extractAuthToken(req);
    accountStore.revokeSession(token);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.post('/api/auth/gilla-ticket', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!verifyCsrfForMutation(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const token = extractAuthToken(req);
    const deviceId = extractDeviceId(req);
    const account = accountStore.getAccountBySessionToken(token, deviceId || undefined);
    if (!account) {
      res.json({ ticket: null, user: null });
      return;
    }
    const { ticket, payload } = accountStore.createGillaTicket(account);
    res.json({
      ticket,
      user: {
        username: payload.username,
        displayName: payload.displayName,
        isOwner: payload.isOwner,
      },
    });
  });

  // ---------------------------------------------------------------------------
  // 1. REAL IMPORTED GAME / APP HTML, JS & ASSET LOADER: /host/:source/*
  //    Supports ALL 24 user-requested site origins!
  // ---------------------------------------------------------------------------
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

  // Dynamic resolver for Flare (flvr.mydreamworld.co.za) games
  app.get('/host/flvr/__flvr_game/:id', async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^[a-zA-Z0-9._-]{1,120}$/.test(id)) {
      res.status(400).send('Invalid Flare game ID');
      return;
    }
    try {
      const apiRes = await fetch(`https://flvr.mydreamworld.co.za/api/games/${encodeURIComponent(id)}`, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(10000),
      });
      if (!apiRes.ok) {
        res.status(apiRes.status).send('Flare game not found');
        return;
      }
      const data = (await apiRes.json()) as { url?: string };
      if (!data.url || !data.url.startsWith('/') || data.url.startsWith('//')) {
        res.status(502).send('Invalid Flare game path');
        return;
      }
      res.redirect(302, `/host/flvr${data.url}`);
    } catch {
      res.status(502).send('Could not resolve Flare game');
    }
  });

  // Dynamic resolver for Boba games referencing Truffled HTML paths
  app.get('/host/boba/__boba_truffled/*', (req, res) => {
    const rest = req.originalUrl.slice('/host/boba/__boba_truffled'.length) || '/';
    const safe = resolveSafeUpstreamUrl('truffled', rest);
    if (!safe) {
      res.status(400).send('Invalid Boba game path');
      return;
    }
    res.redirect(302, `/host/truffled${safe.cleanPath}`);
  });

  app.get('/host/:source/*', async (req, res) => {
    const sourceParam = String(req.params.source || '');
    const rawRest = req.originalUrl.slice(`/host/${sourceParam}`.length) || '/';

    const target = resolveSafeUpstreamUrl(sourceParam, rawRest);
    if (!target) {
      res.status(400).json({ error: 'Invalid game source or path' });
      return;
    }

    try {
      const upstream = await fetch(target.url, {
        headers: upstreamHeaders(target.source, req.headers),
        redirect: 'follow',
        signal: AbortSignal.timeout(25000),
      });

      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).send(`Upstream returned HTTP ${upstream.status}`);
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
      const isHtml =
        contentType.toLowerCase().includes('text/html') ||
        target.cleanPath.endsWith('.html') ||
        target.cleanPath.endsWith('/');

      if (isHtml) {
        const html = await upstream.text();

        // Automatically unwrap Basket/Kiwi ad/navbar shell to the raw /storage/*.html game
        if (target.source === 'basket' && !target.cleanPath.startsWith('/storage/')) {
          const inner = extractBasketInnerSrc(html);
          if (inner) {
            res.redirect(302, `/host/basket${inner}`);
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

        const rewritten = rewriteGameHtml(html, target.source);
        res.status(200);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=300');
        res.send(rewritten);
        return;
      }

      // Binary / JS / CSS / WASM / .swf / .data / .pck / media passthrough
      res.status(upstream.status);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      const acceptRanges = upstream.headers.get('accept-ranges');
      if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);

      const arrayBuf = await upstream.arrayBuffer();
      res.send(Buffer.from(arrayBuf));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load game asset';
      res.status(502).send(`Game loader error: ${msg}`);
    }
  });

  // ---------------------------------------------------------------------------
  // 2. GAME COVER THUMBNAILS: /api/thumb/:source/*
  // ---------------------------------------------------------------------------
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
  // 3. SOUNDBOARDS: online-soundboard.com + solara.mydreamworld.co.za (1,800 MP3s)
  // ---------------------------------------------------------------------------
  app.get('/api/soundboard/feed', async (req, res) => {
    const filter = String(req.query.filter || 'all_time');
    const category = String(req.query.category || '').toLowerCase();
    const pageNum = Math.max(1, Math.min(50, Number.parseInt(String(req.query.page || '1'), 10) || 1));

    if (!ALLOWED_SB_FILTERS.has(filter) || !ALLOWED_SB_CATEGORIES.has(category)) {
      res.status(400).json({ error: 'Invalid soundboard filter or category' });
      return;
    }

    try {
      const params = new URLSearchParams({
        action: 'get-video-data',
        filter,
        page: String(pageNum),
      });
      if (category) params.set('category', category);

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

      const data = (await upstream.json()) as { has_more?: boolean; result?: unknown };
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.json({
        hasMore: Boolean(data.has_more),
        sounds: normalizeSoundboardResult(data.result),
      });
    } catch {
      res.status(502).json({ error: 'Could not reach online-soundboard.com' });
    }
  });

  app.get('/api/soundboard/search', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 100);
    const filter = String(req.query.filter || 'all_time');
    const pageNum = Math.max(1, Math.min(20, Number.parseInt(String(req.query.page || '1'), 10) || 1));

    if (!q) {
      res.json({ hasMore: false, sounds: [] });
      return;
    }
    if (!ALLOWED_SB_FILTERS.has(filter)) {
      res.status(400).json({ error: 'Invalid filter' });
      return;
    }

    try {
      const params = new URLSearchParams({
        action: 'search-video-data',
        filter,
        search_text: q,
        page: String(pageNum),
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

      const data = (await upstream.json()) as { has_more?: boolean; result?: unknown };
      res.json({
        hasMore: Boolean(data.has_more),
        sounds: normalizeSoundboardResult(data.result),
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

  app.get('/api/soundboard/audio/:id', async (req, res) => {
    const id = String(req.params.id || '');
    if (!/^\d{1,10}$/.test(id)) {
      res.status(400).json({ error: 'Invalid sound ID' });
      return;
    }

    try {
      const signRes = await fetch(`https://online-soundboard.com/api/signed-url/${id}`, {
        method: 'POST',
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(10000),
      });
      if (!signRes.ok) {
        res.status(502).json({ error: `Could not sign audio ${id}` });
        return;
      }
      const signed = (await signRes.json()) as { url?: string };
      if (!signed.url || !isAllowedSoundboardMediaUrl(signed.url)) {
        res.status(502).json({ error: 'Invalid upstream audio URL' });
        return;
      }

      const audioHeaders: Record<string, string> = { 'User-Agent': UA };
      if (typeof req.headers.range === 'string') {
        audioHeaders.Range = req.headers.range;
      }

      const audioRes = await fetch(signed.url, {
        headers: audioHeaders,
        signal: AbortSignal.timeout(15000),
      });
      if (!audioRes.ok && audioRes.status !== 206) {
        res.status(audioRes.status).end();
        return;
      }

      const ct = audioRes.headers.get('content-type') || 'audio/mp4';
      res.status(audioRes.status);
      res.setHeader('Content-Type', ct);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=600');
      const cr = audioRes.headers.get('content-range');
      if (cr) res.setHeader('Content-Range', cr);

      const buf = Buffer.from(await audioRes.arrayBuffer());
      res.send(buf);
    } catch {
      res.status(502).json({ error: 'Audio stream error' });
    }
  });

  // Solara 1,800 MP3 soundboard audio proxy
  app.get('/api/soundboard/solara/*', async (req, res) => {
    const rawRel = req.originalUrl.slice('/api/soundboard/solara'.length);
    if (!rawRel.startsWith('/media/sounds/')) {
      res.status(400).end();
      return;
    }
    const target = resolveSafeUpstreamUrl('solara', rawRel);
    if (!target) {
      res.status(400).end();
      return;
    }
    try {
      const upstream = await fetch(target.url, {
        headers: upstreamHeaders('solara', req.headers),
        signal: AbortSignal.timeout(12000),
      });
      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).end();
        return;
      }
      res.status(upstream.status);
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'audio/mpeg');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      const cr = upstream.headers.get('content-range');
      if (cr) res.setHeader('Content-Range', cr);
      res.send(Buffer.from(await upstream.arrayBuffer()));
    } catch {
      res.status(502).end();
    }
  });

  // ---------------------------------------------------------------------------
  // 4. LIVE MUSIC ENGINE (Solara + Strobeeri)
  // ---------------------------------------------------------------------------
  app.get('/api/music/discover', async (req, res) => {
    const src = req.query.source === 'strobeeri' ? 'strobeeri' : 'solara';
    const url =
      src === 'strobeeri'
        ? 'https://strobeeri.mydreamworld.co.za/api/music/discover'
        : 'https://solara.mydreamworld.co.za/api/music/discover';

    try {
      const upstream = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) });
      if (!upstream.ok) {
        res.status(502).json({ tracks: [] });
        return;
      }
      const data = (await upstream.json()) as { tracks?: Array<Record<string, unknown>> };
      const tracks = (data.tracks || []).map((t) => {
        const rawArt = String(t.artwork || '');
        const artwork =
          src === 'solara' && rawArt.startsWith('/api/music/cover')
            ? `/api/music/cover${rawArt.slice('/api/music/cover'.length)}`
            : rawArt;
        return {
          id: String(t.id || ''),
          title: String(t.title || 'Untitled'),
          artist: String(t.artist || 'Unknown Artist'),
          duration: Number(t.duration || 0),
          artwork,
          source: src,
        };
      });
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.json({ tracks });
    } catch {
      res.status(502).json({ tracks: [] });
    }
  });

  app.get('/api/music/search', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 100);
    if (!q) {
      res.json({ tracks: [] });
      return;
    }
    try {
      const upstream = await fetch(
        `https://solara.mydreamworld.co.za/api/music/search?q=${encodeURIComponent(q)}`,
        { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) }
      );
      if (!upstream.ok) {
        res.status(502).json({ tracks: [] });
        return;
      }
      const data = (await upstream.json()) as { tracks?: Array<Record<string, unknown>> };
      const tracks = (data.tracks || []).map((t) => {
        const rawArt = String(t.artwork || '');
        const artwork = rawArt.startsWith('/api/music/cover')
          ? `/api/music/cover${rawArt.slice('/api/music/cover'.length)}`
          : rawArt;
        return {
          id: String(t.id || ''),
          title: String(t.title || 'Untitled'),
          artist: String(t.artist || 'Unknown Artist'),
          duration: Number(t.duration || 0),
          artwork,
          source: 'solara' as const,
        };
      });
      res.json({ tracks });
    } catch {
      res.status(502).json({ tracks: [] });
    }
  });

  app.get('/api/music/cover', async (req, res) => {
    const u = String(req.query.u || '');
    if (!u || u.length > 600 || !/^[a-zA-Z0-9+/=_-]+$/.test(u)) {
      res.status(400).end();
      return;
    }
    try {
      const upstream = await fetch(`https://solara.mydreamworld.co.za/api/music/cover?u=${encodeURIComponent(u)}`, {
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
      res.setHeader('Content-Type', ct);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(Buffer.from(await upstream.arrayBuffer()));
    } catch {
      res.status(502).end();
    }
  });

  app.get('/api/music/stream/:source/:id', async (req, res) => {
    const src = req.params.source === 'strobeeri' ? 'strobeeri' : req.params.source === 'solara' ? 'solara' : null;
    const id = String(req.params.id || '').trim();
    if (!src || !/^[a-zA-Z0-9:_-]{1,80}$/.test(id)) {
      res.status(400).json({ error: 'Invalid track ID' });
      return;
    }

    const upstreamUrl =
      src === 'strobeeri'
        ? `https://strobeeri.mydreamworld.co.za/api/music/stream?id=${encodeURIComponent(id)}`
        : `https://solara.mydreamworld.co.za/api/music/play?id=${encodeURIComponent(id)}`;

    try {
      const headers: Record<string, string> = { 'User-Agent': UA };
      if (typeof req.headers.range === 'string') headers.Range = req.headers.range;

      const upstream = await fetch(upstreamUrl, {
        headers,
        redirect: 'follow',
        signal: AbortSignal.timeout(20000),
      });
      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).end();
        return;
      }
      res.status(upstream.status);
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'audio/mpeg');
      res.setHeader('Accept-Ranges', 'bytes');
      const cr = upstream.headers.get('content-range');
      if (cr) res.setHeader('Content-Range', cr);
      const cl = upstream.headers.get('content-length');
      if (cl) res.setHeader('Content-Length', cl);

      if (upstream.body) {
        const reader = upstream.body.getReader();
        const pump = async () => {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!res.write(Buffer.from(value))) {
              await new Promise((resolve) => res.once('drain', resolve));
            }
          }
          res.end();
        };
        pump().catch(() => res.end());
      } else {
        res.send(Buffer.from(await upstream.arrayBuffer()));
      }
    } catch {
      res.status(502).end();
    }
  });

  // ---------------------------------------------------------------------------
  // 5. MOVIES & TV CATALOG (Boba / Cinera / TTT)
  // ---------------------------------------------------------------------------
  app.get('/api/movies/home', async (req, res) => {
    const type = req.query.type === 'tv' ? 'tv' : 'movie';
    try {
      const upstream = await fetch(`https://boba.mydreamworld.co.za/api/watch/home?type=${type}`, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(12000),
      });
      if (!upstream.ok) {
        res.status(502).json({ rows: [] });
        return;
      }
      const data = await upstream.json();
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json(data);
    } catch {
      res.status(502).json({ rows: [] });
    }
  });

  app.get('/api/movies/search', async (req, res) => {
    const type = req.query.type === 'tv' ? 'tv' : 'movie';
    const q = String(req.query.q || '').trim().slice(0, 100);
    if (!q) {
      res.json({ items: [] });
      return;
    }
    try {
      const upstream = await fetch(
        `https://boba.mydreamworld.co.za/api/watch/search?type=${type}&q=${encodeURIComponent(q)}`,
        { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(12000) }
      );
      if (!upstream.ok) {
        res.status(502).json({ items: [] });
        return;
      }
      const data = await upstream.json();
      res.json(data);
    } catch {
      res.status(502).json({ items: [] });
    }
  });

  app.get('/api/movies/title/:type/:id', async (req, res) => {
    const type = req.params.type === 'tv' ? 'tv' : req.params.type === 'movie' ? 'movie' : null;
    const id = String(req.params.id || '');
    if (!type || !/^\d{1,10}$/.test(id)) {
      res.status(400).json({ error: 'Invalid title' });
      return;
    }
    try {
      const upstream = await fetch(`https://boba.mydreamworld.co.za/api/watch/title/${type}/${id}`, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(12000),
      });
      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }
      res.json(await upstream.json());
    } catch {
      res.status(502).end();
    }
  });

  // ---------------------------------------------------------------------------
  // 6. FRONTEND SERVING (Vite middlewares in dev, dist/ in production)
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
  });
}

startServer().catch((err) => {
  console.error('Failed to start StudyMath server:', err);
  process.exit(1);
});
