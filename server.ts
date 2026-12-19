import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { fileURLToPath } from 'node:url';
import {
  resolveSafeUpstreamUrl,
  isAllowedSoundboardMediaUrl,
  extractBasketInnerSrc,
  extractDosZoneSpecialRedirect,
  rewriteGameHtml,
  isValidSource,
  type GameSourceId,
} from './src/utils/htmlRewriter.ts';
import { attachGillaWebSocketServer } from './src/server/gillaWsServer.ts';
import { attachDevscordWebSocketServer } from './src/server/devscordWsServer.ts';
import { buildEmuPlayerHtml } from './src/server/emuPlayerHtml.ts';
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

const DOSZONE_ENGINE_MAX_BYTES = 35 * 1024 * 1024;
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
  if (buf.byteLength > 10 * 1024 * 1024) return;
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
const DOSZONE_BUNDLE_MAX_TOTAL_BYTES = 120 * 1024 * 1024;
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

function resolveBinaryContentType(source: GameSourceId, cleanPath: string, upstreamType: string): string {
  const pathOnly = cleanPath.split('?')[0].toLowerCase();
  if (pathOnly.endsWith('.wasm') || pathOnly.endsWith('.wasm.ea')) return 'application/wasm';
  if (pathOnly.endsWith('.js') || pathOnly.endsWith('.js.ea') || pathOnly.endsWith('.mjs')) {
    return 'application/javascript; charset=utf-8';
  }
  if (pathOnly.endsWith('.css')) return 'text/css; charset=utf-8';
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

const GILLA_HTML_TTL_MS = 10 * 60 * 1000;
let gillaHtmlCache: { html: string; expiresAt: number } | null = null;

async function warmGillaHtml() {
  const target = resolveSafeUpstreamUrl('gilla', '/');
  if (!target) return;
  const res = await fetch(target.url, {
    headers: upstreamHeaders('gilla'),
    redirect: 'follow',
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) return;
  const html = await res.text();
  if (html.length > 1000) {
    gillaHtmlCache = {
      html: rewriteGameHtml(html, 'gilla'),
      expiresAt: Date.now() + GILLA_HTML_TTL_MS,
    };
  }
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
  app.use((_req, res, next) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
    next();
  });
  const httpServer = http.createServer(app);
  const gillaWs = attachGillaWebSocketServer(httpServer);
  const devscordWs = attachDevscordWebSocketServer(httpServer);

  // Warm/restore catalog files and js-dos v8 engine assets automatically on startup
  void ensureCatalogFiles().catch((err) => {
    console.error('Startup catalog import error:', err);
  });
  void warmDosZoneEngine().catch(() => {
    // Non-fatal: assets still cache lazily on first game launch
  });
  void warmGillaHtml().catch(() => {
    // Non-fatal: Gilla HTML caches on first open if offline at boot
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
      ...gillaWs.getStatus(),
      devscordOnline: devscordWs.getOnlineCount(),
    });
  });

  // ---------------------------------------------------------------------------
  // LOCAL WEBPORT ASSET LOADER: /host/webport/* & /api/thumb/webport/*
  // ---------------------------------------------------------------------------
  app.get('/host/webport/*', (req, res) => {
    const rawRest = req.originalUrl.slice('/host/webport'.length) || '/';
    const safeRel = path.normalize(rawRest).replace(/^(\.\.[\/\\])+/, '');
    const absPath = path.join(__dirname, 'public', safeRel);
    if (!absPath.startsWith(path.join(__dirname, 'public'))) {
      res.status(403).end();
      return;
    }
    if (fs.existsSync(absPath)) {
      res.sendFile(absPath);
    } else {
      res.status(404).send('Webport game file not found');
    }
  });

  app.get('/api/thumb/webport/*', (req, res) => {
    const rawRest = req.originalUrl.slice('/api/thumb/webport'.length) || '/';
    const safeRel = path.normalize(rawRest).replace(/^(\.\.[\/\\])+/, '');
    const absPath = path.join(__dirname, 'public', safeRel);
    if (!absPath.startsWith(path.join(__dirname, 'public'))) {
      res.status(403).end();
      return;
    }
    if (fs.existsSync(absPath)) {
      res.sendFile(absPath);
    } else {
      res.status(404).end();
    }
  });

  // ---------------------------------------------------------------------------
  // STELLITE ROOT ASSET PROXY: /5xd63rmqt9220uq.json, *.bin, *.wasm, /assets/*
  // ---------------------------------------------------------------------------
  app.use(async (req, res, next) => {
    const p = req.path;
    const isStelliteJson =
      /^\/[a-z0-9_-]{8,30}\.json$/i.test(p) &&
      !p.startsWith('/data/') &&
      !p.startsWith('/api/');
    const isStelliteJs = /^\/[a-z0-9_-]{8,30}\.js$/i.test(p);
    const isStelliteRootAsset =
      p.endsWith('.bin') ||
      p.endsWith('.wasm') ||
      isStelliteJson ||
      (p.startsWith('/assets/') && !p.startsWith('/assets/aistudio')) ||
      isStelliteJs ||
      /^\/[a-f0-9]{40,}(?:\/.*)?$/i.test(p);
    if (isStelliteRootAsset) {
      const target = resolveSafeUpstreamUrl('stellite', req.originalUrl);
      if (target) {
        try {
          const upstream = await fetch(target.url, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
            signal: AbortSignal.timeout(20000),
          });
          if (upstream.ok || upstream.status === 206) {
            res.status(upstream.status);
            const ct = upstream.headers.get('content-type');
            if (ct) res.setHeader('Content-Type', ct);
            if (isStelliteJson || isStelliteJs) {
              res.setHeader('Cache-Control', 'private, no-store');
            }
            upstream.headers.forEach((value, key) => {
              const lower = key.toLowerCase();
              if (lower.startsWith('x-') && lower !== 'x-frame-options') {
                res.setHeader(key, value);
              }
            });
            res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
            res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
            res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
            const swAllowed = upstream.headers.get('service-worker-allowed');
            if (swAllowed) res.setHeader('Service-Worker-Allowed', swAllowed);
            if (upstream.body) {
              Readable.fromWeb(upstream.body as unknown as WebReadableStream<Uint8Array>).pipe(res);
              return;
            }
            const buf = Buffer.from(await upstream.arrayBuffer());
            res.send(buf);
            return;
          }
        } catch {
          // fall through
        }
      }
    }
    next();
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

  app.get('/host/:source/*', async (req, res) => {
    const sourceParam = String(req.params.source || '');
    const rawRest = req.originalUrl.slice(`/host/${sourceParam}`.length) || '/';

    const target = resolveSafeUpstreamUrl(sourceParam, rawRest);
    if (!target) {
      res.status(400).json({ error: 'Invalid game source or path' });
      return;
    }

    const hasRangeHeader = typeof req.headers.range === 'string';
    if (req.method === 'GET' && !hasRangeHeader) {
      if (target.source === 'gilla' && (target.cleanPath === '/' || target.cleanPath === '/index.html')) {
        if (gillaHtmlCache && Date.now() < gillaHtmlCache.expiresAt) {
          res.status(200);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'public, max-age=300');
          res.send(gillaHtmlCache.html);
          return;
        }
      } else if (target.source === 'doszone') {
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
      } else if (target.source === 'doszone-br' && /^\/js-dos\//i.test(target.cleanPath)) {
        const cachedEngine = getCachedEngineAsset(target.cleanPath);
        if (cachedEngine) {
          res.status(200);
          res.setHeader('Content-Type', cachedEngine.contentType);
          res.setHeader('Content-Length', String(cachedEngine.buf.byteLength));
          res.setHeader('Cache-Control', 'public, max-age=86400');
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
          res.setHeader('Cache-Control', 'public, max-age=86400');
          res.send(cachedBundle.buf);
          return;
        }
      }
    }

    const connectAbort = new AbortController();
    const connectTimer = setTimeout(() => connectAbort.abort(), 20000);
    try {
      const upstream = await fetch(target.url, {
        method: req.method === 'HEAD' ? 'HEAD' : 'GET',
        headers: upstreamHeaders(target.source, req.headers),
        redirect: 'follow',
        signal: connectAbort.signal,
      });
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
        if (cl && !ce) res.setHeader('Content-Length', cl);
        if (ar) res.setHeader('Accept-Ranges', ar);
        if (cr) res.setHeader('Content-Range', cr);
        if (dl) res.setHeader('X-Download-URL', dl);
        res.end();
        return;
      }

      const rawContentType = upstream.headers.get('content-type') || 'application/octet-stream';
      const isStelliteSvgShell =
        target.source === 'stellite' && target.cleanPath.toLowerCase().endsWith('.svg');
      const isHtml =
        !isStelliteSvgShell &&
        (rawContentType.toLowerCase().includes('text/html') ||
          target.cleanPath.endsWith('.html') ||
          target.cleanPath.endsWith('/'));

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
          (target.source === 'truffled' &&
            /^\/tools\/(playjs|dolphin|axa|eden|vita3k)\//i.test(target.cleanPath)) ||
          (target.source === 'doszone' && /^\/(vcmi|vcsky)\//i.test(target.cleanPath)) ||
          target.source === 'stellite';

        const rewritten = rewriteGameHtml(html, target.source);
        if (target.source === 'doszone') {
          setCachedDosZonePage(target.cleanPath, { html: rewritten });
        } else if (target.source === 'gilla' && (target.cleanPath === '/' || target.cleanPath === '/index.html')) {
          gillaHtmlCache = { html: rewritten, expiresAt: Date.now() + GILLA_HTML_TTL_MS };
        }
        res.status(200);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=300');
        if (isIsolatedWasmTool) {
          res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
          res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
        }
        res.send(rewritten);
        return;
      }

      // Binary / JS / CSS / WASM / .swf / .data / .pck / .jsdos / media passthrough
      const isIsolatedWasmAsset =
        (target.source === 'truffled' &&
          /^\/tools\/(playjs|dolphin|axa|eden|vita3k)\//i.test(target.cleanPath)) ||
        (target.source === 'doszone' && /^\/(vcmi|vcsky)\//i.test(target.cleanPath)) ||
        target.source === 'stellite';
      const resolvedCt = resolveBinaryContentType(target.source, target.cleanPath, rawContentType);
      const upstreamEncoding = upstream.headers.get('content-encoding');
      const rawLength = Number(upstream.headers.get('content-length') || '0');
      const isEngineAsset =
        target.source === 'doszone-br' &&
        /^\/js-dos\//i.test(target.cleanPath) &&
        upstream.status === 200 &&
        !hasRangeHeader;
      const isCacheableBundle =
        (target.source === 'doszone-cdn' || target.source === 'doszone-br' || target.source === 'doszone-uploads') &&
        target.cleanPath.toLowerCase().includes('.jsdos') &&
        upstream.status === 200 &&
        !hasRangeHeader &&
        rawLength > 0 &&
        rawLength <= DOSZONE_BUNDLE_MAX_ITEM_BYTES;

      const isStelliteDynamic =
        target.source === 'stellite' &&
        (isStelliteSvgShell || /\.(?:js|json)(?:$|\?)/i.test(target.cleanPath));
      res.status(upstream.status);
      res.setHeader('Content-Type', resolvedCt);
      res.setHeader(
        'Cache-Control',
        isStelliteDynamic
          ? 'private, no-store'
          : target.source.startsWith('doszone-')
            ? 'public, max-age=86400'
            : 'public, max-age=3600'
      );
      if (isIsolatedWasmAsset) {
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        const swAllowed = upstream.headers.get('service-worker-allowed');
        if (swAllowed) res.setHeader('Service-Worker-Allowed', swAllowed);
      }
      if (target.source === 'stellite') {
        upstream.headers.forEach((value, key) => {
          const lower = key.toLowerCase();
          if (lower.startsWith('x-') && lower !== 'x-frame-options') {
            res.setHeader(key, value);
          }
        });
      }
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      const acceptRanges = upstream.headers.get('accept-ranges');
      if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
      const downloadUrl = upstream.headers.get('x-download-url');
      if (downloadUrl) res.setHeader('X-Download-URL', downloadUrl);

      if (isEngineAsset || isCacheableBundle) {
        const buf = Buffer.from(await upstream.arrayBuffer());
        if (isEngineAsset) {
          setCachedEngineAsset(target.cleanPath, buf, resolvedCt);
        } else {
          setCachedBundleAsset(`${target.source}:${target.cleanPath}`, buf, resolvedCt);
        }
        res.setHeader('Content-Length', String(buf.byteLength));
        res.send(buf);
        return;
      }

      if (target.source === 'stellite' && target.cleanPath.split('?')[0].endsWith('.js')) {
        const jsText = await upstream.text();
        const idPat = '(?:[A-Za-z0-9_$]|\\\\u\\{[0-9a-fA-F]+\\}|\\\\u[0-9a-fA-F]{4})+';
        const revWord =
          '(?:\\\\u\\{72\\}|\\\\u0072|r)(?:\\\\u\\{65\\}|\\\\u0065|e)(?:\\\\u\\{76\\}|\\\\u0076|v)(?:\\\\u\\{69\\}|\\\\u0069|i)(?:\\\\u\\{73\\}|\\\\u0073|s)(?:\\\\u\\{69\\}|\\\\u0069|i)(?:\\\\u\\{6f\\}|\\\\u006f|o)(?:\\\\u\\{6e\\}|\\\\u006e|n)';
        const revCheckRe = new RegExp(
          `await\\s+${idPat}\\(${idPat}\\)\\s*!==\\s*${idPat}\\.${revWord}`,
          'g'
        );
        const patched = jsText.replace(revCheckRe, 'false');
        res.setHeader('Content-Length', String(Buffer.byteLength(patched, 'utf8')));
        res.send(patched);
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
  // 3. SOUNDBOARD: online-soundboard.com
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

  // ---------------------------------------------------------------------------
  // 3B. CONSOLE EMULATOR PLAYER (isolated headers for optional threaded cores)
  // ---------------------------------------------------------------------------
  app.get('/emu-player', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
    res.send(buildEmuPlayerHtml());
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
  });
}

startServer().catch((err) => {
  console.error('Failed to start StudyMath server:', err);
  process.exit(1);
});
