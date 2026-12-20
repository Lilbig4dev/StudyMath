import path from 'node:path';

export type GameSourceId =
  | 'basket'
  | 'truffled'
  | 'noah'
  | 'playtab'
  | 'playtab-play'
  | 'playtab-ps2'
  | 'fiveplay-gta5'
  | 'playgta5'
  | 'rabisco-gtavc'
  | 'boxedwine64'
  | 'doszone'
  | 'doszone-cdn'
  | 'doszone-br'
  | 'doszone-uploads';

export const ALLOWED_SOURCES: Record<GameSourceId, string> = {
  basket: 'https://basket.us.com',
  truffled: 'https://truffled.lol',
  noah: 'https://noahstutoring.academy',
  playtab: 'https://bigpicture.playtab.fun',
  'playtab-play': 'https://play.playtab.fun',
  'playtab-ps2': 'https://ps2.playtab.fun',
  'fiveplay-gta5': 'https://v2.fiveplay.lol',
  playgta5: 'https://playgta5.com',
  'rabisco-gtavc': 'https://gta.rabisco.net',
  boxedwine64: 'https://andrewnakas.github.io',
  doszone: 'https://dos.zone',
  'doszone-cdn': 'https://cdn.dos.zone',
  'doszone-br': 'https://br.cdn.dos.zone',
  'doszone-uploads': 'https://storage.yandexcloud.net',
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

export function isAllowedPlayTabThumbUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || !host.includes('.')) return false;
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return false;
  }
  // Reject IPv4 literals in private/loopback/link-local ranges & raw numeric/hex IPs
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const parts = host.split('.').map(Number);
    if (
      parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255) ||
      parts[0] === 0 ||
      parts[0] === 10 ||
      parts[0] === 127 ||
      (parts[0] === 169 && parts[1] === 254) ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168) ||
      (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127)
    ) {
      return false;
    }
  }
  if (/^(?:\d+|0x[0-9a-f]+)$/i.test(host) || host.includes(':')) {
    return false;
  }
  return true;
}

export function extractPlayTabInnerSrc(
  html: string
): { hostUrl: string; externalUrl?: string } | null {
  const iframeMatch = html.match(/<iframe\b[^>]*\bsrc=(["'])([^"']+)\1/i);
  if (!iframeMatch) return null;
  const raw = decodeHtmlEntities(iframeMatch[2]).trim();
  if (!raw) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw, 'https://bigpicture.playtab.fun');
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.origin === 'https://play.playtab.fun') {
    return { hostUrl: `/host/playtab-play${parsed.pathname}${parsed.search}` };
  }
  if (parsed.origin === 'https://ps2.playtab.fun') {
    return { hostUrl: `/host/playtab-ps2${parsed.pathname}${parsed.search}` };
  }
  if (parsed.origin === 'https://bigpicture.playtab.fun') {
    return { hostUrl: `/host/playtab${parsed.pathname}${parsed.search}` };
  }
  if (parsed.origin === 'https://v2.fiveplay.lol') {
    return { hostUrl: `/host/fiveplay-gta5${parsed.pathname}${parsed.search}` };
  }
  if (parsed.origin === 'https://playgta5.com') {
    return { hostUrl: `/host/playgta5${parsed.pathname}${parsed.search}` };
  }
  if (parsed.origin === 'https://gta.rabisco.net') {
    return { hostUrl: `/host/rabisco-gtavc${parsed.pathname}${parsed.search}` };
  }
  return { hostUrl: parsed.toString(), externalUrl: parsed.toString() };
}

export function patchPlayTabPs2Js(js: string): string {
  let out = js;
  if (out.includes('eval(UTF8ToString(')) {
    out = out.replace(
      /eval\(UTF8ToString\(([^)]+)\)\)/g,
      'eval(String(UTF8ToString($1)).replace(/\\b(?:window\\.|self\\.|top\\.|parent\\.|globalThis\\.)?location\\.hostname\\b/g,"ps2.playtab.fun").replace(/\\b(?:window\\.|self\\.|top\\.|parent\\.|globalThis\\.)?location\\.host\\b/g,"ps2.playtab.fun").replace(/\\b(?:window\\.|self\\.|top\\.|parent\\.|globalThis\\.)?location\\.origin\\b/g,"https://ps2.playtab.fun"))'
    );
  }
  if (out.includes('ps2.playtab.cc')) {
    out = out.replace(
      /\['ps2\.playtab\.fun',\s*'ps2\.playtab\.cc'\]\.indexOf\(location\.hostname\)\s*<\s*0/g,
      'false'
    );
  }
  out = out.replace(/\b(?:window\.)?crossOriginIsolated\b/g, 'true');
  out = out.replace(/Unsupported browser/g, 'Loading Game...');
  return out;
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
  const isPlayTab =
    source === 'playtab' ||
    source === 'playtab-play' ||
    source === 'playtab-ps2' ||
    source === 'fiveplay-gta5' ||
    source === 'playgta5' ||
    source === 'rabisco-gtavc';
  return `<script data-studymath-shim="1">(function(){
var P=${JSON.stringify(prefix)};
var IS_DZ=${isDosZone ? 'true' : 'false'};
var IS_PT=${isPlayTab ? 'true' : 'false'};
try {
  var origTop = window.top;
  Object.defineProperty(window, 'top', {
    get: function() { try { return origTop && origTop.location ? origTop : window; } catch(e) { return window; } },
    configurable: true
  });
} catch(e) {}
try {
  var origParent = window.parent;
  Object.defineProperty(window, 'parent', {
    get: function() { try { return origParent && origParent.location ? origParent : window; } catch(e) { return window; } },
    configurable: true
  });
} catch(e) {}
try {
  Object.defineProperty(document, 'domain', {
    get: function() { return location.hostname; },
    set: function(v) { return v; },
    configurable: true
  });
} catch(e) {}
try {
  Object.defineProperty(window, 'crossOriginIsolated', {
    get: function() { return true; },
    configurable: true
  });
} catch(e) {}
try {
  window.open = function() { return null; };
  var origAlert = window.alert;
  var origConfirm = window.confirm;
  window.alert = function(msg) {
    var txt = String(msg || '');
    if (/photos|deleted|warning|attention|virus|update|flash|prize|won|battery|infected/i.test(txt)) {
      return;
    }
    return origAlert ? origAlert.apply(this, arguments) : undefined;
  };
  window.confirm = function(msg) {
    var txt = String(msg || '');
    if (/photos|deleted|warning|attention|virus|update|flash|prize|won|battery|infected/i.test(txt)) {
      return false;
    }
    return origConfirm ? origConfirm.apply(this, arguments) : false;
  };
  document.addEventListener('click', function(e) {
    var target = e.target;
    while (target && target !== document.body) {
      if (target.tagName === 'A') {
        var href = target.getAttribute('href') || '';
        var targetAttr = target.getAttribute('target') || '';
        if (targetAttr === '_blank' || (/^(https?:)?\/\//i.test(href) && href.indexOf(location.origin) < 0 && href.indexOf('/host/') < 0)) {
          e.preventDefault();
          e.stopPropagation();
          return false;
        }
      }
      target = target.parentElement;
    }
  }, true);
  var adKeywords = /ads|adsystem|banner|clickadu|popads|propellerads|googlesyndication|doubleclick|outbrain|taboola|ezoic|sponsor|analytics|tracker|photos.*deleted|warning.*deleted/i;
  function removeAds(root) {
    if (!root || !root.querySelectorAll) return;
    var els = root.querySelectorAll('iframe, script, div, ins, embed, object, dialog');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var src = el.src || el.getAttribute('data-src') || '';
      var id = el.id || '';
      var cls = typeof el.className === 'string' ? el.className : '';
      var text = el.innerText || el.textContent || '';
      if (
        adKeywords.test(src) ||
        adKeywords.test(id) ||
        adKeywords.test(cls) ||
        adKeywords.test(text) ||
        el.matches('.adsbygoogle, .ad-container, .advertisement') ||
        (el.style && (el.style.zIndex > 9999 || el.style.position === 'fixed'))
      ) {
        if (/photos|deleted|warning|attention|virus/i.test(text) || adKeywords.test(src) || adKeywords.test(id) || adKeywords.test(cls)) {
          try { el.remove(); } catch(e) { el.style.display = 'none'; }
        }
      }
    }
  }
  if (document.body) {
    removeAds(document);
    var observer = new MutationObserver(function(mutations) {
      for (var j = 0; j < mutations.length; j++) {
        var added = mutations[j].addedNodes;
        for (var k = 0; k < added.length; k++) {
          if (added[k].nodeType === 1) {
            removeAds(added[k]);
          }
        }
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  } else {
    document.addEventListener('DOMContentLoaded', function() {
      removeAds(document);
      var observer = new MutationObserver(function(mutations) {
        for (var j = 0; j < mutations.length; j++) {
          var added = mutations[j].addedNodes;
          for (var k = 0; k < added.length; k++) {
            if (added[k].nodeType === 1) {
              removeAds(added[k]);
            }
          }
        }
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
    });
  }
} catch(e) {}
try {
  var audioContexts = [];
  var OrigAudioContext = window.AudioContext || window.webkitAudioContext;
  var resumeAllAudio = function() {
    for (var i = 0; i < audioContexts.length; i++) {
      var actx = audioContexts[i];
      if (actx && (actx.state === 'suspended' || actx.state === 'interrupted')) {
        try { actx.resume().catch(function(){}); } catch(e) {}
      }
    }
    var mediaElements = document.querySelectorAll('audio, video');
    for (var m = 0; m < mediaElements.length; m++) {
      if (mediaElements[m].paused && mediaElements[m].autoplay) {
        try { mediaElements[m].play().catch(function(){}); } catch(e) {}
      }
    }
  };
  if (OrigAudioContext) {
    var PatchedAudioContext = function(options) {
      var ctx = arguments.length > 0 ? new OrigAudioContext(options) : new OrigAudioContext();
      audioContexts.push(ctx);
      if (typeof ctx.addEventListener === 'function') {
        ctx.addEventListener('statechange', function() {
          if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
            try { ctx.resume().catch(function(){}); } catch(e) {}
          }
        });
      }
      if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
        try { ctx.resume().catch(function(){}); } catch(e) {}
      }
      return ctx;
    };
    PatchedAudioContext.prototype = OrigAudioContext.prototype;
    try { Object.setPrototypeOf(PatchedAudioContext, OrigAudioContext); } catch(e) {}
    window.AudioContext = window.webkitAudioContext = PatchedAudioContext;
  }
  window.addEventListener('click', resumeAllAudio, { capture: true, passive: true });
  window.addEventListener('pointerdown', resumeAllAudio, { capture: true, passive: true });
  window.addEventListener('keydown', resumeAllAudio, { capture: true, passive: true });
  window.addEventListener('touchstart', resumeAllAudio, { capture: true, passive: true });
  window.addEventListener('gamepadconnected', function() {
    resumeAllAudio();
    setTimeout(resumeAllAudio, 120);
    setTimeout(resumeAllAudio, 500);
  });
  if (navigator.mediaDevices && typeof navigator.mediaDevices.addEventListener === 'function') {
    navigator.mediaDevices.addEventListener('devicechange', function() {
      resumeAllAudio();
      setTimeout(resumeAllAudio, 150);
    });
  }
  window.addEventListener('message', function(ev) {
    if (ev.data && typeof ev.data === 'object' && ev.data.type === 'studymath:resume-audio') {
      resumeAllAudio();
    }
  });
} catch(e) {}
try {
  var realDprDesc = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
  var nativeDpr = Number(window.devicePixelRatio) || 1;
  var turboDprCap = false;
  var applyPerfStyle = function(enableTurbo) {
    turboDprCap = Boolean(enableTurbo);
    try {
      var canvases = document.querySelectorAll('canvas');
      for (var ci = 0; ci < canvases.length; ci++) {
        canvases[ci].style.touchAction = 'none';
      }
      if (document.documentElement) {
        document.documentElement.classList.toggle('studymath-turbo', turboDprCap);
      }
      window.dispatchEvent(new Event('resize'));
    } catch(e) {}
  };
  if (!realDprDesc || realDprDesc.configurable) {
    Object.defineProperty(window, 'devicePixelRatio', {
      get: function() { return turboDprCap ? Math.min(nativeDpr, 1.25) : nativeDpr; },
      configurable: true
    });
  }
  window.addEventListener('message', function(ev) {
    if (ev.data && typeof ev.data === 'object' && ev.data.type === 'studymath:perf-mode') {
      applyPerfStyle(Boolean(ev.data.turbo));
    }
  });
} catch(e) {}
function rw(u){
  if(typeof u!=="string")return u;
  if(IS_DZ){
    if(u.indexOf("https://cdn.dos.zone/")===0)return "/host/doszone-cdn/"+u.slice(21);
    if(u.indexOf("https://br.cdn.dos.zone/")===0)return "/host/doszone-br/"+u.slice(24);
    if(u.indexOf("https://dos.zone/")===0)return "/host/doszone/"+u.slice(17);
    if(u.indexOf("https://storage.yandexcloud.net/")===0)return "/host/doszone-uploads/"+u.slice(32);
  }
  if(IS_PT){
    if(u.indexOf("https://play.playtab.fun/")===0)return "/host/playtab-play/"+u.slice(25);
    if(u.indexOf("https://ps2.playtab.fun/")===0)return "/host/playtab-ps2/"+u.slice(24);
    if(u.indexOf("https://bigpicture.playtab.fun/")===0)return "/host/playtab/"+u.slice(31);
  }
  if(u.indexOf("/")===0 && u.indexOf("//")!==0 && u.indexOf("/host/")!==0 && u.indexOf("/api/")!==0){return P+u;}
  return u;
}
if(typeof window.maeExportApis_!=="function"){window.maeExportApis_=function(){};}
try{if(window.parent&&window.parent!==window&&typeof window.parent.maeExportApis_!=="function"){window.parent.maeExportApis_=function(){};}}catch(e){}
if(IS_DZ && typeof window.ym!=="function"){window.ym=function(){};}
if(IS_DZ||IS_PT){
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

/**
 * Rewrites imported HTML game documents so they execute cleanly inside StudyMath:
 * - Strips frame-blocking meta tags (X-Frame-Options, CSP frame-ancestors)
 * - Strips third-party ad/tracker scripts
 * - Rewrites root-relative asset URLs (/foo/bar.js) to /host/:source/foo/bar.js
 * - Injects runtime fetch/XHR shim + UGS compatibility guard
 */
export function rewriteGameHtml(html: string, source: GameSourceId): string {
  if (source === 'boxedwine64') {
    let bwOut = html;
    // Strip frame-blocking meta tags and coi-serviceworker.js (StudyMath already serves real COOP/COEP headers)
    bwOut = bwOut.replace(/<meta[^>]+http-equiv=["']?(?:X-Frame-Options|Content-Security-Policy)["']?[^>]*>/gi, '');
    bwOut = bwOut.replace(
      /<script\b[^>]*\bsrc=["'][^"']*coi-serviceworker\.js[^"']*["'][^>]*>\s*<\/script>/gi,
      ''
    );
    const bwHelper = `<script data-studymath-bw64="1">(function(){
var notified=false;
var rangeWarned=false;
var localFs=false;
function notifyParent(type){
  try{
    if(window.parent&&window.parent!==window){
      window.parent.postMessage({type:type},window.location.origin);
      return true;
    }
  }catch(e){}
  return false;
}
function notifyRangeFailed(){
  if(rangeWarned)return;
  rangeWarned=true;
  notifyParent("studymath:bw64-range-failed");
}
function setLocalFs(active){
  localFs=Boolean(active);
  var method=localFs?"add":"remove";
  try{document.documentElement.classList[method]("studymath-bw64-fs");}catch(e){}
  try{if(document.body)document.body.classList[method]("studymath-bw64-fs");}catch(e){}
  try{
    var dz=document.getElementById("dropzone");
    if(dz)dz.classList[method]("studymath-bw64-fs");
  }catch(e){}
  try{window.dispatchEvent(new Event("resize"));}catch(e){}
  if(!(window.parent&&window.parent!==window)){
    if(localFs)ensureLocalExitBtn();
    else if(!(document.fullscreenElement||document.webkitFullscreenElement))hideLocalExitBtn();
  }
}
// Intercept inner fullscreen requests (e.g. Boxedwine64's Fullscreen button) and sync with parent so the actual EXE canvas fills the screen with the X button visible
var origReqFs=Element.prototype.requestFullscreen;
var origWebkitReqFs=Element.prototype.webkitRequestFullscreen;
var origExitFs=Document.prototype.exitFullscreen;
var origWebkitExitFs=Document.prototype.webkitExitFullscreen;
function ensureLocalExitBtn(){
  var btn=document.getElementById("__studymath_fs_x");
  if(!btn){
    btn=document.createElement("button");
    btn.id="__studymath_fs_x";
    btn.type="button";
    btn.setAttribute("aria-label","Exit fullscreen");
    btn.title="Exit fullscreen";
    btn.textContent="\\u2715";
    btn.style.cssText="position:fixed;top:max(12px,env(safe-area-inset-top));right:max(12px,env(safe-area-inset-right));z-index:2147483647;width:44px;height:44px;border-radius:9999px;border:1px solid rgba(255,255,255,0.45);background:rgba(0,0,0,0.85);color:#fff;font-size:18px;font-weight:700;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,0.65);backdrop-filter:blur(8px);";
    btn.addEventListener("click",function(e){
      e.preventDefault();
      e.stopPropagation();
      setLocalFs(false);
      try{
        if(document.fullscreenElement&&origExitFs)origExitFs.call(document);
        else if(document.webkitFullscreenElement&&origWebkitExitFs)origWebkitExitFs.call(document);
      }catch(err){}
      notifyParent("studymath:exit-fullscreen");
    });
    (document.body||document.documentElement).appendChild(btn);
  }
  btn.style.display="flex";
}
function hideLocalExitBtn(){
  var btn=document.getElementById("__studymath_fs_x");
  if(btn)btn.style.display="none";
}
function handleRequestFs(el,opts){
  if(window.parent&&window.parent!==window){
    if(localFs){
      setLocalFs(false);
      notifyParent("studymath:exit-fullscreen");
    }else{
      setLocalFs(true);
      notifyParent("studymath:request-fullscreen");
    }
    return Promise.resolve();
  }
  if(typeof origReqFs==="function"){
    var target=(el&&el.tagName==="CANVAS")?document.documentElement:el;
    try{
      var p=origReqFs.call(target,opts);
      if(p&&typeof p.catch==="function"){
        return p.catch(function(){setLocalFs(true);});
      }
      return Promise.resolve(p);
    }catch(err){
      setLocalFs(true);
      return Promise.resolve();
    }
  }
  setLocalFs(!localFs);
  return Promise.resolve();
}
Element.prototype.requestFullscreen=function(opts){
  return handleRequestFs(this,opts);
};
Element.prototype.webkitRequestFullscreen=function(){
  if(window.parent&&window.parent!==window){
    if(localFs){
      setLocalFs(false);
      notifyParent("studymath:exit-fullscreen");
    }else{
      setLocalFs(true);
      notifyParent("studymath:request-fullscreen");
    }
    return;
  }
  if(typeof origWebkitReqFs==="function"){
    var target=(this&&this.tagName==="CANVAS")?document.documentElement:this;
    try{return origWebkitReqFs.apply(target,arguments);}catch(e){setLocalFs(true);return;}
  }
  setLocalFs(!localFs);
};
Document.prototype.exitFullscreen=function(){
  var wasLocal=localFs;
  setLocalFs(false);
  if(wasLocal&&notifyParent("studymath:exit-fullscreen"))return Promise.resolve();
  if(typeof origExitFs==="function"&&document.fullscreenElement){
    try{return origExitFs.call(document);}catch(e){}
  }
  return Promise.resolve();
};
Document.prototype.webkitExitFullscreen=function(){
  var wasLocal=localFs;
  setLocalFs(false);
  if(wasLocal&&notifyParent("studymath:exit-fullscreen"))return;
  if(typeof origWebkitExitFs==="function"&&document.webkitFullscreenElement){
    try{return origWebkitExitFs.apply(document,arguments);}catch(e){}
  }
};
window.addEventListener("message",function(ev){
  if(ev.origin!==window.location.origin)return;
  var d=ev.data;
  if(d&&typeof d==="object"&&d.type==="studymath:set-fullscreen"){
    setLocalFs(Boolean(d.active));
  }
});
document.addEventListener("DOMContentLoaded",function(){
  if(localFs)setLocalFs(true);
});
function onInnerFsChange(){
  var fsEl=document.fullscreenElement||document.webkitFullscreenElement;
  if(fsEl){setLocalFs(true);ensureLocalExitBtn();}
  else{if(!(window.parent&&window.parent!==window))setLocalFs(false);hideLocalExitBtn();}
}
document.addEventListener("fullscreenchange",onInnerFsChange);
document.addEventListener("webkitfullscreenchange",onInnerFsChange);
var origErr=console.error;
console.error=function(){
  try{
    var txt=Array.prototype.slice.call(arguments).join(" ");
    if(/fszipurl:\\s*range fetch FAILED/i.test(txt))notifyRangeFailed();
  }catch(e){}
  return origErr?origErr.apply(this,arguments):undefined;
};
var origLog=console.log;
console.log=function(){
  try{
    var txt=Array.prototype.slice.call(arguments).join(" ");
    if(/fszipurl:\\s*range fetch FAILED/i.test(txt))notifyRangeFailed();
  }catch(e){}
  return origLog?origLog.apply(this,arguments):undefined;
};
var timer=setInterval(function(){
  try{
    var outEl=document.getElementById("output");
    if(outEl&&typeof outEl.value==="string"&&/fszipurl:\\s*range fetch FAILED/i.test(outEl.value)){
      notifyRangeFailed();
    }
    if(window.Module&&typeof window.Module.ccall==="function"&&typeof window.Module.FS==="object"){
      var ready=0;
      try{ready=window.Module.ccall("bw64_session_ready","number",[],[]);}catch(e){}
      if(ready===1&&!notified){
        notified=true;
        notifyParent("studymath:bw64-ready");
      }
    }
  }catch(e){}
},600);
})();</script>`;
    const bwPreloads = `<link rel="preload" as="style" href="boxedwine.css"><link rel="preload" as="script" href="wine64-launcher.js"><link rel="preload" as="script" href="boxedwine64.js"><link rel="preload" as="fetch" href="boxedwine64.wasm" crossorigin="anonymous"><link rel="preload" as="fetch" href="glibc-rootfs64.zip" crossorigin="anonymous"><link rel="preload" as="fetch" href="prefix64.zip" crossorigin="anonymous">`;
    const bwStyle = `<style data-studymath-bw64="1">
html, body { background: #07090f !important; color: #e2e8f0 !important; overscroll-behavior: none; }
#dropzone, #canvas, canvas.emscripten { touch-action: none !important; -webkit-user-select: none; user-select: none; }
html.studymath-bw64-fs, body.studymath-bw64-fs {
  overflow: hidden !important;
  margin: 0 !important;
  padding: 0 !important;
  width: 100% !important;
  height: 100% !important;
  background: #000 !important;
}
body.studymath-bw64-fs #loading:not([hidden]) {
  position: fixed !important;
  top: max(12px, env(safe-area-inset-top)) !important;
  left: max(12px, env(safe-area-inset-left)) !important;
  right: 68px !important;
  z-index: 2147483642 !important;
  background: rgba(7, 9, 15, 0.78) !important;
  border: 1px solid rgba(255, 255, 255, 0.14) !important;
  border-radius: 8px !important;
  padding: 6px 10px !important;
  pointer-events: none !important;
}
#dropzone.studymath-bw64-fs {
  position: fixed !important;
  inset: 0 !important;
  width: 100vw !important;
  height: 100dvh !important;
  z-index: 2147483640 !important;
  background: #000 !important;
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  margin: 0 !important;
  padding: 0 !important;
  border: 0 !important;
}
#dropzone.studymath-bw64-fs .emscripten_border {
  border: 0 !important;
  margin: 0 !important;
  padding: 0 !important;
  width: 100% !important;
  height: 100% !important;
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
}
#dropzone.studymath-bw64-fs canvas.emscripten {
  width: 100vw !important;
  height: 100dvh !important;
  max-width: 100vw !important;
  max-height: 100dvh !important;
  object-fit: contain !important;
  display: block !important;
  margin: 0 !important;
}
</style>`;
    if (/<head\b[^>]*>/i.test(bwOut)) {
      bwOut = bwOut.replace(/<head\b[^>]*>/i, (m) => `${m}${bwPreloads}${bwStyle}${bwHelper}`);
    } else {
      bwOut = `${bwPreloads}${bwStyle}${bwHelper}${bwOut}`;
    }
    return bwOut;
  }

  if (source === 'doszone') {
    const standalone = buildDosZoneStandaloneHtml(html);
    if (standalone) {
      return standalone;
    }
  }

  const prefix = `/host/${source}`;
  let out = html;

  // Strip XML <Module> wrapper artifacts sometimes present in UGS files
  out = out.replace(/^\s*<Module>\s*/i, '');

  // Strip frame-blocking meta tags
  out = out.replace(/<meta[^>]+http-equiv=["']?(?:X-Frame-Options|Content-Security-Policy)["']?[^>]*>/gi, '');

  // Strip ad & analytics scripts that slow loading or break offline/sandboxed frames
  out = out.replace(
    /<script\b[^>]*\bsrc=["'][^"']*(?:googletagmanager\.com|google-analytics\.com|googlesyndication\.com|doubleclick\.net|cloudflareinsights\.com|ads\.playtab\.fun|static\.ads-twitter\.com|bmwguide\.org|abscloud\.org|afders\.org|wingsmob\.com|quge5\.com|alwingulla\.com|monetag|clickadu|popads|propellerads|ezoic|amung\.us|quantserve|scorecardresearch|outbrain|taboola|pagead|adsbygoogle|adsystem|telemetry|tracker|analytics)[^"']*["'][^>]*>\s*<\/script>/gi,
    ''
  );
  // Strip inline ad-loader snippets targeting alwingulla / quge5 / monetag
  out = out.replace(/<script\b[^>]*>(?:(?!<\/script>)[\s\S])*?(?:alwingulla\.com|quge5\.com|monetag)(?:(?!<\/script>)[\s\S])*?<\/script>/gi, '');
  out = out.replace(/<meta[^>]+name=["']monetag["'][^>]*>/gi, '');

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
  const adHidingStyle = `<style data-studymath-ads="1">html, body { overscroll-behavior: none; } canvas { touch-action: none !important; } iframe[src*="ads"], iframe[src*="adsystem"], iframe[src*="banner"], iframe[src*="clickadu"], div[class*="ad-"], div[id*="ad-"], .adsbygoogle, .ad-container, .advertisement { display: none !important; pointer-events: none !important; }</style>`;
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

  const isPlayTabSource =
    source === 'playtab' ||
    source === 'playtab-play' ||
    source === 'playtab-ps2';

  if (isPlayTabSource) {
    out = out.replace(/<script\b[^>]*>(?:(?!<\/script>)[\s\S])*?ads\.playtab\.fun(?:(?!<\/script>)[\s\S])*?<\/script>/gi, '');
  }

  const headInject =
    source === 'doszone'
      ? `${dosZoneEmbedStyle}${adHidingStyle}${shim}`
      : `${adHidingStyle}${shim}`;

  if (/<head\b[^>]*>/i.test(out)) {
    out = out.replace(/<head\b[^>]*>/i, (match) => `${match}${headInject}`);
  } else if (/<html\b[^>]*>/i.test(out)) {
    out = out.replace(/<html\b[^>]*>/i, (match) => `${match}<head>${headInject}</head>`);
  } else {
    out = `${headInject}${out}`;
  }

  return out;
}
