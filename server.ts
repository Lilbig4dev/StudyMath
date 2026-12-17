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
import { attachDevscordWebSocketServer } from './src/server/devscordWsServer.ts';
import { buildEmuPlayerHtml } from './src/server/emuPlayerHtml.ts';
import { isAllowedVideoUrl, parseVideoLink } from './src/utils/videoLinkParser.ts';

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
  const gillaWs = attachGillaWebSocketServer(httpServer);
  const devscordWs = attachDevscordWebSocketServer(httpServer);

  app.get('/api/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ...gillaWs.getStatus(),
      devscordOnline: devscordWs.getOnlineCount(),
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

        const isIsolatedWasmTool =
          target.source === 'truffled' &&
          /^\/tools\/(playjs|dolphin|axa|eden|vita3k)\//i.test(target.cleanPath);

        const rewritten = rewriteGameHtml(html, target.source);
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

      // Binary / JS / CSS / WASM / .swf / .data / .pck / media passthrough
      const isIsolatedWasmAsset =
        target.source === 'truffled' &&
        /^\/tools\/(playjs|dolphin|axa|eden|vita3k)\//i.test(target.cleanPath);
      res.status(upstream.status);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      if (isIsolatedWasmAsset) {
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
      }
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
