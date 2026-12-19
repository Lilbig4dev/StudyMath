import path from 'node:path';

export type GameSourceId =
  | 'basket'
  | 'truffled'
  | 'noah'
  | 'gilla'
  | 'doszone'
  | 'doszone-cdn'
  | 'doszone-br'
  | 'doszone-uploads'
  | 'stellite';

export const ALLOWED_SOURCES: Record<GameSourceId, string> = {
  basket: 'https://basket.us.com',
  truffled: 'https://truffled.lol',
  noah: 'https://noahstutoring.academy',
  gilla: 'https://gilla-webxr.pages.dev',
  doszone: 'https://dos.zone',
  'doszone-cdn': 'https://cdn.dos.zone',
  'doszone-br': 'https://br.cdn.dos.zone',
  'doszone-uploads': 'https://storage.yandexcloud.net',
  stellite: 'https://dvmathcounts.com',
};

export interface SafeUpstreamTarget {
  source: GameSourceId;
  origin: string;
  cleanPath: string;
  url: string;
}

export function isValidSource(source: string): source is GameSourceId {
  return Object.prototype.hasOwnProperty.call(ALLOWED_SOURCES, source);
}

/**
 * Strictly validates and resolves an upstream URL for an allowlisted game source.
 * Prevents SSRF, protocol injection, authority confusion, and path traversal.
 */
export function resolveSafeUpstreamUrl(
  source: string,
  rawPathWithQuery: string
): SafeUpstreamTarget | null {
  if (!isValidSource(source)) return null;
  if (typeof rawPathWithQuery !== 'string' || rawPathWithQuery.includes('\0')) return null;

  const origin = ALLOWED_SOURCES[source];

  // Separate pathname from query string
  const qIdx = rawPathWithQuery.indexOf('?');
  const rawPathname = qIdx >= 0 ? rawPathWithQuery.slice(0, qIdx) : rawPathWithQuery;
  const rawQuery = qIdx >= 0 ? rawPathWithQuery.slice(qIdx) : '';

  // Reject protocol-relative, explicit schemes, or authority characters in path
  const trimmed = rawPathname.trim();
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return null;
  }

  // Decode carefully to catch encoded traversal like %2e%2e
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(trimmed);
  } catch {
    return null;
  }

  if (decodedPath.includes('..') || decodedPath.includes('\\') || decodedPath.includes('\0')) {
    return null;
  }

  const leadingSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const normalized = path.posix.normalize(leadingSlash);
  if (!normalized.startsWith('/') || normalized.startsWith('//') || normalized.includes('..')) {
    return null;
  }

  // Preserve trailing slash if present on directory indexes like /_/19/
  const preserveSlash = leadingSlash.length > 1 && leadingSlash.endsWith('/') && !normalized.endsWith('/')
    ? `${normalized}/`
    : normalized;

  let parsed: URL;
  try {
    parsed = new URL(preserveSlash + rawQuery, origin);
  } catch {
    return null;
  }

  // Final strict origin and protocol verification
  if (parsed.protocol !== 'https:' || parsed.origin !== origin) {
    return null;
  }

  return {
    source,
    origin,
    cleanPath: parsed.pathname + parsed.search,
    url: parsed.toString(),
  };
}

/**
 * Validates that a signed audio/media URL from online-soundboard.com
 * strictly points to HTTPS on online-soundboard.com or its subdomains.
 */
export function isAllowedSoundboardMediaUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase();
  if (host === 'online-soundboard.com' || host.endsWith('.online-soundboard.com')) {
    return true;
  }
  return false;
}

/**
 * Unwraps Basket/Kiwi wrapper pages (e.g. /_/19/) which embed the raw game HTML
 * inside <iframe id="kiwiGame" data-src="/storage/Coreball.html">.
 */
export function extractBasketInnerSrc(html: string): string | null {
  const iframeMatch = html.match(
    /<iframe\b[^>]*\bid=["']kiwiGame["'][^>]*\b(?:data-src|src)=["']([^"']+)["'][^>]*>/i
  ) || html.match(
    /<iframe\b[^>]*\b(?:data-src|src)=["'](\/storage\/[^"']+)["'][^>]*>/i
  );

  if (!iframeMatch) return null;
  const inner = iframeMatch[1].trim();
  if (!inner.startsWith('/') || inner.startsWith('//')) return null;
  return inner;
}

/**
 * Builds the runtime shim injected into imported game HTML so dynamic root-relative
 * fetch/XHR requests route back through StudyMath's /host/:source/* loader and
 * legacy UGS/Google-Sites globals (like maeExportApis_) never throw.
 */
export function buildRuntimeShim(source: GameSourceId): string {
  const prefix = `/host/${source}`;
  const isDosZone =
    source === 'doszone' ||
    source === 'doszone-cdn' ||
    source === 'doszone-br' ||
    source === 'doszone-uploads';
  return `<script data-studymath-shim="1">(function(){
var P=${JSON.stringify(prefix)};
var IS_DZ=${isDosZone ? 'true' : 'false'};
function rw(u){
  if(typeof u!=="string")return u;
  if(IS_DZ){
    if(u.indexOf("https://cdn.dos.zone/")===0)return "/host/doszone-cdn/"+u.slice(21);
    if(u.indexOf("https://br.cdn.dos.zone/")===0)return "/host/doszone-br/"+u.slice(24);
    if(u.indexOf("https://dos.zone/")===0)return "/host/doszone/"+u.slice(17);
    if(u.indexOf("https://storage.yandexcloud.net/")===0)return "/host/doszone-uploads/"+u.slice(32);
  }
  if(u.indexOf("/")===0 && u.indexOf("//")!==0 && u.indexOf("/host/")!==0 && u.indexOf("/api/")!==0){return P+u;}
  return u;
}
if(typeof window.maeExportApis_!=="function"){window.maeExportApis_=function(){};}
try{if(window.parent&&window.parent!==window&&typeof window.parent.maeExportApis_!=="function"){window.parent.maeExportApis_=function(){};}}catch(e){}
if(IS_DZ){
  if(typeof window.ym!=="function"){window.ym=function(){};}
  var origSetAttr=Element.prototype.setAttribute;
  Element.prototype.setAttribute=function(k,v){
    if((k==="src"||k==="href")&&typeof v==="string"){v=rw(v);}
    return origSetAttr.call(this,k,v);
  };
  var scriptDesc=Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype,"src");
  if(scriptDesc&&scriptDesc.set){
    Object.defineProperty(HTMLScriptElement.prototype,"src",{
      get:function(){return scriptDesc.get.call(this);},
      set:function(v){scriptDesc.set.call(this,rw(v));},
      configurable:true
    });
  }
  var linkDesc=Object.getOwnPropertyDescriptor(HTMLLinkElement.prototype,"href");
  if(linkDesc&&linkDesc.set){
    Object.defineProperty(HTMLLinkElement.prototype,"href",{
      get:function(){return linkDesc.get.call(this);},
      set:function(v){linkDesc.set.call(this,rw(v));},
      configurable:true
    });
  }
}
var origFetch=window.fetch;
if(typeof origFetch==="function"){
  window.fetch=function(input,init){
    if(typeof input==="string"){input=rw(input);}
    else if(input&&typeof input==="object"&&typeof input.url==="string"){
      var p=input.url;
      var rwAbs=rw(p);
      if(rwAbs!==p){input=new Request(rwAbs.indexOf("/")===0?location.origin+rwAbs:rwAbs,input);}
      else if(p.indexOf(location.origin+"/")===0){
        var rel=p.slice(location.origin.length);
        var next=rw(rel);
        if(next!==rel){input=new Request(location.origin+next,input);}
      }
    }
    return origFetch.call(this,input,init);
  };
}
var origOpen=XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open=function(method,url){
  var args=Array.prototype.slice.call(arguments);
  if(typeof url==="string"){args[1]=rw(url);}
  return origOpen.apply(this,args);
};
})();</script>`;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function escapeHtmlText(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function rewriteDosZoneUrl(rawUrl: string): string {
  const u = decodeHtmlEntities(rawUrl).trim();
  if (!u) return '';
  if (u.startsWith('https://cdn.dos.zone/')) return `/host/doszone-cdn/${u.slice(21)}`;
  if (u.startsWith('https://br.cdn.dos.zone/')) return `/host/doszone-br/${u.slice(24)}`;
  if (u.startsWith('https://storage.yandexcloud.net/')) return `/host/doszone-uploads/${u.slice(32)}`;
  if (u.startsWith('https://dos.zone/')) return `/host/doszone/${u.slice(17)}`;
  if (u.startsWith('/') && !u.startsWith('//') && !u.startsWith('/host/') && !u.startsWith('/api/')) {
    return `/host/doszone${u}`;
  }
  return u;
}

/**
 * Resolves special DOS Zone pages that wrap crafted HTML apps, multiplayer lobbies,
 * or DMCA alternate links so they boot directly without extra portal pages.
 */
export function extractDosZoneSpecialRedirect(html: string): string | null {
  const authIframe = html.match(/\bdata-auth-iframe-src=["']([^"']+)["']/i)?.[1];
  if (authIframe) {
    const rw = rewriteDosZoneUrl(authIframe);
    if (rw.startsWith('/host/')) return rw;
  }

  const hasJsdos = /<div\b[^>]*\bclass=["'][^"']*\bjsdos\b[^"']*["'][^>]*>/i.test(html);
  const hasTorrent = /class=["'][^"']*\btorrent-launcher\b/i.test(html);
  if (!hasJsdos && !hasTorrent) {
    const mpLobby = html.match(/\bhref=["'](https:\/\/dos\.zone\/mp\/\?lobby=[^"']+)["']/i)?.[1];
    if (mpLobby) {
      const rw = rewriteDosZoneUrl(mpLobby);
      if (rw.startsWith('/host/')) return rw;
    }

    const dmcaAlt = html.match(/Perhaps you meant:[\s\S]{0,400}?\bhref=["']([^"']+)["']/i)?.[1];
    if (dmcaAlt) {
      const rw = rewriteDosZoneUrl(dmcaAlt);
      if (rw.startsWith('/host/') && !rw.endsWith('/revcdos')) return rw;
    }
  }

  return null;
}

/**
 * Extracts js-dos v8 configuration from a DOS Zone game page and compiles it into
 * a clean, self-contained HTML5 game document (skipping 2.25MB portal scripts & UI bloat).
 */
export function buildDosZoneStandaloneHtml(html: string): string | null {
  const divMatch = html.match(/<div\b[^>]*\bclass=["'][^"']*\bjsdos\b[^"']*["'][^>]*>/i);
  if (!divMatch) return null;
  const divTag = divMatch[0];

  const getAttr = (name: string): string => {
    const m =
      divTag.match(new RegExp(`\\b${name}=(["'])([\\s\\S]*?)\\1`, 'i')) ||
      divTag.match(new RegExp(`\\b${name}=([^\\s>]+)`, 'i'));
    return m ? decodeHtmlEntities((m[2] ?? m[1] ?? '').trim()) : '';
  };

  if (getAttr('data-legacy') === '1') return null;

  const rawUrl = getAttr('data-url');
  const rawConfig = getAttr('data-config');
  if (!rawUrl && !rawConfig) return null;

  const bundleUrl = rawUrl ? rewriteDosZoneUrl(rawUrl) : '';
  const bgUrl = getAttr('data-bg') ? rewriteDosZoneUrl(getAttr('data-bg')) : '';
  const backendRaw = getAttr('data-backend');
  const backend = backendRaw && backendRaw !== 'any' ? backendRaw : 'dosbox';
  const backendLocked = Boolean(backendRaw && backendRaw !== 'any');
  const mouseLock = getAttr('data-mouse-lock') === 'lock';
  const noCursor = getAttr('data-no-cursor') === '1';
  const fastForwardOnBoot = getAttr('data-disable-fast-boot') === '1' ? 0 : 5;
  const rawTitle =
    html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ||
    getAttr('data-title') ||
    'DOS Zone Game';
  const cleanTitle = decodeHtmlEntities(rawTitle.replace(/\s*\|\s*DOS games in browser\s*$/i, '').trim()) || 'DOS Zone Game';

  const shim = buildRuntimeShim('doszone');
  const dosConfig: Record<string, unknown> = {
    url: bundleUrl || undefined,
    dosboxConf: !bundleUrl && rawConfig ? rawConfig : undefined,
    backend,
    backendLocked,
    theme: 'dark',
    autoStart: true,
    countDownStart: 0,
    noCloud: true,
    kiosk: false,
    thinSidebar: true,
    softFullscreen: false,
    offscreenCanvas: true,
    renderBackend: 'canvas',
    fastForwardOnBoot,
    noCursor,
    pathPrefix: '/host/doszone-br/js-dos/latest/emulators/',
    pathSuffix: '.ea',
    fsChanges: { local: true },
  };
  if (bgUrl) dosConfig.background = bgUrl;
  if (mouseLock) dosConfig.mouseCapture = true;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>${escapeHtmlText(cleanTitle)}</title>
  <link rel="preload" as="script" href="/host/doszone-br/js-dos/latest/emulators/emulators.js.ea">
  <link rel="stylesheet" href="/host/doszone-br/js-dos/latest/js-dos.css">
  <style data-doszone-standalone="1">
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #05070b;
      color: #e2e8f0;
      font-family: system-ui, -apple-system, sans-serif;
    }
    #dos {
      width: 100%;
      height: 100%;
    }
  </style>
  ${shim}
</head>
<body>
  <div id="dos"></div>
  <script src="/host/doszone-br/js-dos/latest/js-dos.js.ea"></script>
  <script>
    (function () {
      var el = document.getElementById('dos');
      var cfg = ${JSON.stringify(dosConfig)};
      var origin = window.location.origin;
      if (typeof cfg.pathPrefix === 'string' && cfg.pathPrefix.charAt(0) === '/') {
        cfg.pathPrefix = origin + cfg.pathPrefix;
      }
      if (typeof cfg.url === 'string' && cfg.url.charAt(0) === '/') {
        cfg.url = origin + cfg.url;
      }
      if (typeof cfg.background === 'string' && cfg.background.charAt(0) === '/') {
        cfg.background = origin + cfg.background;
      }
      var isAppleMobile = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      if (typeof OffscreenCanvas === 'undefined' || isAppleMobile) {
        cfg.offscreenCanvas = false;
      }
      cfg.onEvent = function (event) {
        if (event === 'ci-ready') {
          try {
            window.focus();
            var canvas = el.querySelector('canvas');
            if (canvas && typeof canvas.focus === 'function') canvas.focus();
          } catch (e) {}
        }
      };
      if (typeof window.Dos === 'function') {
        window.dosInstance = window.Dos(el, cfg);
      }
    })();
  </script>
</body>
</html>`;
}

export const STELLITE_RDR_HASH = '#CDCsxDo83AfwW0bQAtzQKEIXaNyGahptZ5ozKiJutmxJ';

export const STELLITE_RDR_LOCK_CSS = `html,body{margin:0!important;padding:0!important;width:100%!important;height:100%!important;overflow:hidden!important;background:#05070b!important;}
aside,nav,.rail,.skip-link,.toasts,[role="dialog"]{display:none!important;visibility:hidden!important;pointer-events:none!important;}
.player{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;margin:0!important;padding:0!important;z-index:9999!important;background:#05070b!important;display:flex!important;flex-direction:column!important;}
.player>.bar{display:none!important;visibility:hidden!important;height:0!important;min-height:0!important;overflow:hidden!important;pointer-events:none!important;}
.player>.frame,.player>.frame.gex-stage{position:relative!important;flex:1 1 auto!important;width:100%!important;height:100%!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;}
iframe.gex-frame{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;border:0!important;}
.player-failure .r>button.btn.ghost,.player-failure button.ghost,.player-failure a{display:none!important;pointer-events:none!important;}`;

/**
 * Rewrites imported HTML game documents so they execute cleanly inside StudyMath:
 * - Strips frame-blocking meta tags (X-Frame-Options, CSP frame-ancestors)
 * - Strips third-party ad/tracker scripts
 * - Rewrites root-relative asset URLs (/foo/bar.js) to /host/:source/foo/bar.js
 * - Injects runtime fetch/XHR shim + UGS compatibility guard
 */
export function rewriteGameHtml(html: string, source: GameSourceId): string {
  if (source === 'doszone') {
    const standalone = buildDosZoneStandaloneHtml(html);
    if (standalone) {
      return standalone;
    }
  }

  // Stellite ships its SPA shell as an SVG+XHTML XML document (logo.svg).
  // When rewriteGameHtml is invoked directly on an SVG shell, inject a CDATA runtime shim.
  if (source === 'stellite' && /^\s*<svg\b/i.test(html)) {
    const rawShim = buildRuntimeShim('stellite');
    const cdataShim = rawShim
      .replace(
        '<script data-studymath-shim="1">',
        '<script type="text/javascript" data-studymath-shim="1"><![CDATA['
      )
      .replace('</script>', ']]></script>');
    return html.replace(/<svg\b[^>]*>/i, (match) => `${match}${cdataShim}`);
  }

  const prefix = `/host/${source}`;
  let out = html;

  // Strip XML <Module> wrapper artifacts sometimes present in UGS files
  out = out.replace(/^\s*<Module>\s*/i, '');

  // Strip frame-blocking meta tags
  out = out.replace(/<meta[^>]+http-equiv=["']?(?:X-Frame-Options|Content-Security-Policy)["']?[^>]*>/gi, '');

  // Strip ad & analytics scripts that slow loading or break offline/sandboxed frames
  out = out.replace(
    /<script\b[^>]*\bsrc=["'][^"']*(?:googletagmanager\.com|google-analytics\.com|googlesyndication\.com|doubleclick\.net|cloudflareinsights\.com|bmwguide\.org|abscloud\.org|afders\.org|wingsmob\.com)[^"']*["'][^>]*>\s*<\/script>/gi,
    ''
  );

  // Rewrite root-relative src/href/data-src/action/poster attributes (not //, not /host/, not /api/)
  out = out.replace(
    /\b(src|href|data-src|action|poster)=(["'])\/(?!\/|host\/|api\/)([^"']*)\2/gi,
    (_m, attr, quote, rest) => `${attr}=${quote}${prefix}/${rest}${quote}`
  );

  // Rewrite CSS url('/...') root-relative references in inline styles
  out = out.replace(
    /url\(\s*(["']?)\/(?!\/|host\/|api\/)([^)"']+)\1\s*\)/gi,
    (_m, quote, rest) => `url(${quote}${prefix}/${rest}${quote})`
  );

  const isDosZoneSource =
    source === 'doszone' ||
    source === 'doszone-cdn' ||
    source === 'doszone-br' ||
    source === 'doszone-uploads';

  const shim = buildRuntimeShim(source);
  const dosZoneEmbedStyle =
    source === 'doszone'
      ? `<style data-doszone-embed="1">
html, body { margin: 0 !important; padding: 0 !important; width: 100% !important; height: 100% !important; overflow: hidden !important; background: #05070b !important; }
.portal-navigation, .genre-pane, .breadcrumbs, #support, #donate, footer, article.prose, #alert, .fullscreen-controls, .rate, .a_z { display: none !important; }
.page-body { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; margin: 0 !important; padding: 0 !important; z-index: 40 !important; background: #05070b !important; }
.page-body > .block { height: 100% !important; padding: 0 !important; margin: 0 !important; }
.page-body .mockup-window, .page-body .h-aspect { position: relative !important; width: 100% !important; height: 100% !important; max-height: 100% !important; margin: 0 !important; padding: 0 !important; border-radius: 0 !important; background: #05070b !important; }
.page-body .mockup-window::before { display: none !important; }
.page-body .jsdos, .page-body #torrent-launcher-iframe { width: 100% !important; height: 100% !important; }
</style>`
      : '';

  if (isDosZoneSource) {
    out = out.replace(/https:\/\/cdn\.dos\.zone\//g, '/host/doszone-cdn/');
    out = out.replace(/https:\/\/br\.cdn\.dos\.zone\//g, '/host/doszone-br/');
    out = out.replace(/https:\/\/storage\.yandexcloud\.net\//g, '/host/doszone-uploads/');
    out = out.replace(/https:\/\/dos\.zone\/(vcmi|vcsky|mp|images|assets|js|css)\//g, '/host/doszone/$1/');
    // Strip Yandex Metrika inline counter script cleanly without crossing </script> boundaries
    out = out.replace(/<script\b[^>]*>(?:(?!<\/script>)[\s\S])*?mc\.yandex\.ru(?:(?!<\/script>)[\s\S])*?<\/script>/gi, '');
  }

  const headInject =
    source === 'gilla'
      ? `<base href="${ALLOWED_SOURCES.gilla}/">${shim}`
      : source === 'doszone'
        ? `${dosZoneEmbedStyle}${shim}`
        : shim;

  if (source === 'gilla') {
    // Enable true FPS PC Pointer Lock look + center-crosshair interaction without holding mouse button
    out = out.replace(
      /function\s+lockPointer\s*\(\s*\)\s*\{[^}]*\}(?:\s*\/\/[^\n\r]*)?\s*const\s+drag\s*=\s*\{[^}]+\};\s*renderer\.domElement\.addEventListener\('mousedown'[\s\S]*?addEventListener\('mouseup'[\s\S]*?\}\);/,
      `function lockPointer() {
  if (MODE !== 'pc' || renderer.xr.isPresenting) return;
  try {
    const p = renderer.domElement.requestPointerLock?.();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch {}
}
const drag = { on: false, x: 0, y: 0, moved: 0 };
renderer.domElement.addEventListener('mousedown', e => {
  if (!playing || renderer.xr.isPresenting || MODE !== 'pc') return;
  if (document.pointerLockElement === renderer.domElement) {
    if (e.button === 0) pressAt(innerWidth / 2, innerHeight / 2);
    return;
  }
  lockPointer();
  drag.on = true; drag.x = e.clientX; drag.y = e.clientY; drag.moved = 0;
});
addEventListener('mousemove', e => {
  if (MODE !== 'pc' || !playing || renderer.xr.isPresenting) return;
  if (document.pointerLockElement === renderer.domElement) {
    yaw -= (e.movementX || 0) * 0.0028;
    pitch = THREE.MathUtils.clamp(pitch - (e.movementY || 0) * 0.0028, -1.48, 1.48);
    return;
  }
  if (!drag.on) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
  yaw -= dx * 0.005; pitch = THREE.MathUtils.clamp(pitch - dy * 0.005, -1.48, 1.48);
});
addEventListener('mouseup', e => {
  if (!drag.on) return;
  drag.on = false;
  if (document.pointerLockElement !== renderer.domElement && e.button === 0 && drag.moved < 6 && playing && MODE === 'pc' && !renderer.xr.isPresenting) {
    pressAt(e.clientX, e.clientY);
  }
});
document.addEventListener('pointerlockchange', () => updateLookHint());`
    );
    out = out.replace(
      /function\s+updateLookHint\s*\(\s*\)\s*\{\s*\$\('dot'\)\.style\.display\s*=\s*'none';\s*\}/,
      `function updateLookHint() { $('dot').style.display = (MODE === 'pc' && playing && !renderer.xr.isPresenting && document.pointerLockElement === renderer.domElement) ? 'block' : 'none'; }`
    );
    out = out.replace(
      /function\s+backToMenu\s*\(\s*\)\s*\{/,
      `function backToMenu() { try { if (document.pointerLockElement === renderer.domElement) document.exitPointerLock?.(); } catch {}`
    );
    // Allow bootCanvas getImageData() on cross-origin Santa-hat loading sprite (CORS: *)
    out = out.replace(
      /img\.src\s*=\s*(['"])assets\/tex\/Gilla_LoadingSanta\.jpg\1/g,
      `img.crossOrigin = 'anonymous'; img.src = $1assets/tex/Gilla_LoadingSanta.jpg$1`
    );
    // Always route Gilla multiplayer WebSocket straight to StudyMath's built-in /ws room server
    // (upstream added HAS_SERVER/OFFLINE_ONLY/GILLA_SERVER pointing at gilla.endlock.net; force SERVER='' and OFFLINE_ONLY=false)
    out = out.replace(
      /const\s+LOCAL_PAGE\s*=\s*\/\^[^;]+;/,
      `const LOCAL_PAGE = true;`
    );
    out = out.replace(
      /const\s+HAS_SERVER\s*=\s*[^;]+;/,
      `const HAS_SERVER = true;`
    );
    out = out.replace(
      /const\s+OFFLINE_ONLY\s*=\s*[^;]+;/,
      `const OFFLINE_ONLY = false;`
    );
    out = out.replace(
      /let\s+SERVER\s*=\s*\([^;]+;/,
      `let SERVER = '';`
    );
    out = out.replace(
      /window\.GILLA_SERVER\s*=\s*[^;]+;/g,
      `window.GILLA_SERVER = '';`
    );
    // Always auto-join a public server on game entry (players can switch to any public/private code on GillaOS)
    out = out.replace(
      /room:\s*typeof\s+p\.room\s*===\s*'string'\s*\?\s*p\.room\s*:\s*''/,
      `room: ''`
    );
    // Fix GillaOS computer number keys: map.json stores digit key IDs with literal quotes ("0".."9")
    out = out.replace(
      /function\s+osKey\s*\(\s*id\s*\)\s*\{/,
      `function osKey(id) { id = String(id == null ? '' : id).replace(/^"+|"+$/g, '').trim();`
    );
    // Sync mic mute state, transform state, and current lobby area immediately after joining or seeing a peer join
    out = out.replace(
      /m\.peers\.forEach\(addPeer\);/,
      `m.peers.forEach(addPeer); if (micStream) net.send({ t: 'mute', muted: micMuted }); try { sendState(1); } catch {} try { const __a = lobbyNow(); myArea = __a; areaSentAt = clock.t; net.send({ t: 'area', a: __a }); } catch {}`
    );
    out = out.replace(
      /case\s+'join':\s*addPeer\(m\);\s*redrawComputers\(\);\s*break;/,
      `case 'join': addPeer(m); redrawComputers(); try { sendState(1); net.send({ t: 'area', a: lobbyNow() }); } catch {} break;`
    );
    out = out.replace(
      /code\s*===\s*4001\s*\?\s*15000\s*:\s*4000/,
      `code === 4001 ? 1500 : 350`
    );
    // Blue (OWNER) tag directly above the player's actual name
    out = out.replace(
      /const\s+TITLE_LOOK\s*=\s*\{[^}]+\};/,
      `const TITLE_LOOK = { OWNER: ['#60a5fa', '#2563eb'], '(OWNER)': ['#60a5fa', '#2563eb'], MOD: ['#7fd8ff', '#2f7bff'], MODELER: ['#9dff8a', '#21b04a'] };`
    );
    out = out.replace(
      /g\.roundRect\(58,\s*4,\s*140,\s*34,\s*10\);/,
      `g.roundRect(46, 4, 164, 34, 10);`
    );
    out = out.replace(
      /g\.fillText\(title,\s*128,\s*22\);/,
      `g.fillText(title === 'OWNER' ? '(OWNER)' : title, 128, 22);`
    );
    // Unlock all Mod Menu pages (OWNER, EVENTS, MORPH, POWERS, OP MODS, SIZE) for verified owner
    out = out.replace(
      /const\s+worn\s*=\s*n\s*=>\s*MenuAccess\.owned\.has\(n\)\s*&&\s*MenuAccess\.worn\.has\(n\);/,
      `const worn = n => (OWNER.on && OWNER.role === 'owner') || (MenuAccess.owned.has(n) && MenuAccess.worn.has(n));`
    );
    // Allow both Right Shift and M key on PC to toggle Mod Menu
    out = out.replace(
      /if\s*\(e\.code\s*===\s*'ShiftRight'\s*&&\s*!e\.repeat\s*&&\s*!renderer\.xr\.isPresenting\)\s*ModMenu\.toggleOpen\(\);/,
      `if ((e.code === 'ShiftRight' || e.code === 'KeyM') && !e.repeat && !renderer.xr.isPresenting) ModMenu.toggleOpen();`
    );
    // Render floating (OWNER) Mod Menu toggle button for PC & Mobile when verified owner is active
    out = out.replace(
      /case\s+'owner':\s*OWNER\.on\s*=\s*!!m\.on;\s*OWNER\.role\s*=\s*m\.on\s*\?\s*\(m\.role\s*\|\|\s*'owner'\)\s*:\s*'';\s*OWNER\.tell\s*=\s*OWNER\.on;\s*ModMenu\.refresh\?\.\(\);/,
      `case 'owner': OWNER.on = !!m.on; OWNER.role = m.on ? (m.role || 'owner') : ''; OWNER.tell = OWNER.on;
      if (m.displayName) {
        const cleanDn = String(m.displayName).replace(/[^A-Za-z0-9 _-]/g, '').trim().slice(0, 12);
        if (cleanDn && cleanDn !== profile.name) { profile.name = cleanDn; saveProfile(); sendProfile(); redrawComputers(); }
      }
      (function syncOwnerHud(){
        let btn = document.getElementById('smOwnerModBtn');
        if (OWNER.on) {
          if (!btn) {
            btn = document.createElement('button');
            btn.id = 'smOwnerModBtn';
            btn.type = 'button';
            btn.style.cssText = 'position:fixed;top:max(10px,env(safe-area-inset-top));left:max(10px,env(safe-area-inset-left));z-index:25;padding:6px 12px;border-radius:10px;background:rgba(10,15,28,0.86);border:1px solid rgba(96,165,250,0.55);color:#fff;font-family:system-ui,-apple-system,sans-serif;font-weight:700;font-size:11px;line-height:1.15;display:flex;flex-direction:column;align-items:flex-start;gap:1px;cursor:pointer;backdrop-filter:blur(8px);box-shadow:0 4px 16px rgba(37,99,235,0.28);touch-action:manipulation;';
            const tag = document.createElement('span');
            tag.style.cssText = 'color:#60a5fa;font-size:10px;letter-spacing:0.04em;';
            tag.textContent = '(OWNER)';
            const sub = document.createElement('span');
            sub.style.cssText = 'color:#f8fafc;font-size:11px;';
            sub.textContent = 'MOD MENU';
            btn.appendChild(tag);
            btn.appendChild(sub);
            btn.addEventListener('click', (ev) => { ev.stopPropagation(); ModMenu.toggleOpen(); });
            document.body.appendChild(btn);
          }
          btn.style.display = 'flex';
        } else if (btn) {
          btn.style.display = 'none';
        }
      })();
      ModMenu.refresh?.();`
    );
    // Automatically sync StudyMath username profile on WebSocket open & postMessage from parent
    out = out.replace(
      /this\.ws\.onopen\s*=\s*\(\)\s*=>\s*\{\s*this\.open\s*=\s*true;\s*myArea\s*=\s*'';\s*if\s*\(this\.wantJoin\)\s*this\.hello\(\);\s*\};/,
      `const __readSmUsername = () => {
        try {
          const raw = localStorage.getItem('studymath_player_profile_v1');
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed.username === 'string') return parsed.username.trim();
          }
        } catch {}
        return typeof window.__smUsername === 'string' ? window.__smUsername.trim() : '';
      };
      const __applySmUsername = (uname) => {
        const cleanFull = String(uname || '').trim().slice(0, 24);
        window.__smUsername = cleanFull;
        const cleanGilla = cleanFull.replace(/[^A-Za-z0-9 _-]/g, '').trim().slice(0, 12);
        if (cleanGilla && cleanGilla !== profile.name) {
          profile.name = cleanGilla;
          saveProfile();
          redrawComputers();
        }
        if (net && net.open) {
          net.send({ t: 'smProfile', username: cleanFull });
          if (cleanGilla) sendProfile();
        }
      };
      if (!window.__smProfileWired) {
        window.__smProfileWired = true;
        window.addEventListener('message', (ev) => {
          if (ev.origin === location.origin && ev.data && ev.data.type === 'studymath:profile' && typeof ev.data.username === 'string') {
            __applySmUsername(ev.data.username);
          }
        });
      }
      this.ws.onopen = () => {
        this.open = true; myArea = '';
        const smUname = __readSmUsername();
        if (smUname) {
          const cleanGilla = smUname.replace(/[^A-Za-z0-9 _-]/g, '').trim().slice(0, 12);
          if (cleanGilla) { profile.name = cleanGilla; saveProfile(); redrawComputers(); }
          this.send({ t: 'smProfile', username: smUname });
        }
        if (this.wantJoin) this.hello();
      };`
    );
    // Harden WebRTC voice chat for mobile (iOS Safari + Android Chrome) & desktop
    out = out.replace(
      /async function startMic\(\)\s*\{[\s\S]*?function closePeer\(id\)\s*\{\s*const p = peers\.get\(id\);[\s\S]*?peers\.delete\(id\);\s*\}\s*\}/,
      `const __isAppleMobile = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function __unlockVoiceAudio() {
  try { if (audio && audio.state !== 'running') audio.resume().catch(() => {}); } catch {}
  for (const [peerId, p] of peers) {
    if (p.el) {
      if (!__isAppleMobile && audio && audio.state === 'running') {
        p.el.muted = true;
        if (p.gain) p.gain.gain.value = listenMuted.has(peerId) ? 0 : 1;
      }
      if (p.el.paused && p.el.srcObject) p.el.play().catch(() => {});
    }
  }
}
['pointerdown', 'touchstart', 'keydown'].forEach(ev => addEventListener(ev, __unlockVoiceAudio, { passive: true }));
async function startMic() {
  __unlockVoiceAudio();
  if (micStream) {
    micMuted = false;
    micStream.getAudioTracks().forEach(t => { t.enabled = true; });
    for (const [, p] of peers) {
      micStream.getTracks().forEach(t => {
        if (!p.pc.getSenders().some(s => s.track && s.track.id === t.id)) p.pc.addTrack(t, micStream);
      });
    }
    net.send({ t: 'mute', muted: false });
    return true;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return false;
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch {
    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return false;
    }
  }
  try {
    micAnalyser = audio.createAnalyser();
    micAnalyser.fftSize = 512;
    audio.createMediaStreamSource(micStream).connect(micAnalyser);
  } catch {}
  micMuted = false;
  for (const [, p] of peers) {
    micStream.getTracks().forEach(t => {
      if (!p.pc.getSenders().some(s => s.track && s.track.id === t.id)) p.pc.addTrack(t, micStream);
    });
  }
  net.send({ t: 'mute', muted: false });
  return true;
}
async function toggleMute() {
  __unlockVoiceAudio();
  if (!micStream) { await startMic(); redrawComputers(); return; }
  micMuted = !micMuted;
  micStream.getAudioTracks().forEach(t => t.enabled = !micMuted);
  net.send({ t: 'mute', muted: micMuted }); redrawComputers();
}
function toggleListenId(id) {
  if (listenMuted.has(id)) listenMuted.delete(id); else listenMuted.add(id);
  const muted = listenMuted.has(id);
  const r = remotes.get(id);
  const p = peers.get(id);
  const useDirectEl = __isAppleMobile || !audio || audio.state !== 'running';
  if (r && r.gain) r.gain.gain.value = (muted || useDirectEl) ? 0 : 1;
  if (p && p.el) p.el.muted = useDirectEl ? muted : true;
  return muted;
}
function peerFor(id) {
  if (peers.has(id)) return peers.get(id);
  const pc = new RTCPeerConnection({ iceServers });
  const p = { pc, polite: myId > id, makingOffer: false, ignoreOffer: false, pendingCandidates: [], el: null, gain: null };
  peers.set(id, p);
  pc.onicecandidate = e => e.candidate && net.send({ t: 'rtc', to: id, data: { candidate: e.candidate } });
  pc.oniceconnectionstatechange = () => {
    if (pc.iceConnectionState === 'failed' && typeof pc.restartIce === 'function') {
      try { pc.restartIce(); } catch {}
    }
  };
  pc.onnegotiationneeded = async () => {
    try {
      p.makingOffer = true;
      try { await pc.setLocalDescription(); } catch { const offer = await pc.createOffer(); await pc.setLocalDescription(offer); }
      net.send({ t: 'rtc', to: id, data: { description: pc.localDescription } });
    } catch (e) { console.warn(e); } finally { p.makingOffer = false; }
  };
  pc.ontrack = e => {
    __unlockVoiceAudio();
    const stream = e.streams[0] || new MediaStream([e.track]);
    if (p.el) { try { p.el.pause(); p.el.srcObject = null; } catch {} }
    const el = new Audio();
    el.autoplay = true;
    el.playsInline = true;
    el.setAttribute('playsinline', '');
    el.srcObject = stream;
    const src = audio.createMediaStreamSource(stream);
    const pan = makePanner(1, 40), an = audio.createAnalyser(), gain = audio.createGain();
    an.fftSize = 512;
    const useDirectEl = __isAppleMobile || !audio || audio.state !== 'running';
    el.muted = useDirectEl ? listenMuted.has(id) : true;
    gain.gain.value = useDirectEl ? 0 : (listenMuted.has(id) ? 0 : 1);
    src.connect(an); src.connect(gain).connect(pan).connect(master);
    const r = remotes.get(id); if (r) { r.panner = pan; r.analyser = an; r.gain = gain; }
    p.el = el; p.gain = gain;
    el.play().catch(() => {});
    if (!__isAppleMobile && audio && audio.state !== 'running') {
      audio.resume().then(() => {
        if (p.el === el) { el.muted = true; gain.gain.value = listenMuted.has(id) ? 0 : 1; }
      }).catch(() => {});
    }
  };
  if (micStream) {
    micStream.getTracks().forEach(t => {
      if (!pc.getSenders().some(s => s.track && s.track.id === t.id)) pc.addTrack(t, micStream);
    });
  }
  return p;
}
async function onRtc(from, data) {
  const p = peerFor(from), pc = p.pc;
  try {
    if (data.description) {
      const collision = data.description.type === 'offer' && (p.makingOffer || pc.signalingState !== 'stable');
      p.ignoreOffer = !p.polite && collision;
      if (p.ignoreOffer) return;
      await pc.setRemoteDescription(data.description);
      if (p.pendingCandidates.length) {
        const queued = p.pendingCandidates.splice(0);
        for (const cand of queued) {
          try { await pc.addIceCandidate(cand); } catch (e) { if (!p.ignoreOffer) console.warn('rtc ice', e); }
        }
      }
      if (data.description.type === 'offer') {
        try { await pc.setLocalDescription(); } catch { const ans = await pc.createAnswer(); await pc.setLocalDescription(ans); }
        net.send({ t: 'rtc', to: from, data: { description: pc.localDescription } });
      }
    } else if (data.candidate) {
      if (!pc.remoteDescription) {
        p.pendingCandidates.push(data.candidate);
      } else {
        try { await pc.addIceCandidate(data.candidate); } catch (e) { if (!p.ignoreOffer) throw e; }
      }
    }
  } catch (e) { console.warn('rtc', e); }
}
function closePeer(id) { const p = peers.get(id); if (p) { p.pc.close(); if (p.el) { try { p.el.pause(); } catch {} p.el.srcObject = null; } peers.delete(id); } }`
    );
  }

  if (/<head\b[^>]*>/i.test(out)) {
    out = out.replace(/<head\b[^>]*>/i, (match) => `${match}${headInject}`);
  } else if (/<html\b[^>]*>/i.test(out)) {
    out = out.replace(/<html\b[^>]*>/i, (match) => `${match}<head>${headInject}</head>`);
  } else if (/<svg\b[^>]*>/i.test(out)) {
    out = out.replace(/<svg\b[^>]*>/i, (match) => `${match}${headInject}`);
  } else {
    out = `${headInject}${out}`;
  }

  return out;
}
