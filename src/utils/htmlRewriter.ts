import path from 'node:path';

export type GameSourceId =
  | 'basket'
  | 'truffled'
  | 'noah'
  | 'gnmath'
  | 'voya'
  | 'cinera'
  | 'flvr'
  | 'inter'
  | 'rook'
  | 'auro'
  | 'utopia'
  | 'solara'
  | 'ttt'
  | 'space'
  | 'lunr'
  | 'onyx'
  | 'boba'
  | 'shub'
  | 'tt'
  | 'strobeeri'
  | 'doge'
  | 'sumi'
  | 'qasar'
  | 'kite'
  | 'gilla';

export const ALLOWED_SOURCES: Record<GameSourceId, string> = {
  basket: 'https://basket.us.com',
  truffled: 'https://truffled.lol',
  noah: 'https://noahstutoring.academy',
  gnmath: 'https://gn-math.dev',
  voya: 'https://voya.mydreamworld.co.za',
  cinera: 'https://cinera.mydreamworld.co.za',
  flvr: 'https://flvr.mydreamworld.co.za',
  inter: 'https://inter.mydreamworld.co.za',
  rook: 'https://rook.mydreamworld.co.za',
  auro: 'https://auro.mydreamworld.co.za',
  utopia: 'https://utopia.mydreamworld.co.za',
  solara: 'https://solara.mydreamworld.co.za',
  ttt: 'https://ttt.mydreamworld.co.za',
  space: 'https://space.mydreamworld.co.za',
  lunr: 'https://lunr.mydreamworld.co.za',
  onyx: 'https://onyx.mydreamworld.co.za',
  boba: 'https://boba.mydreamworld.co.za',
  shub: 'https://shub.mydreamworld.co.za',
  tt: 'https://tt.mydreamworld.co.za',
  strobeeri: 'https://strobeeri.mydreamworld.co.za',
  doge: 'https://doge.mydreamworld.co.za',
  sumi: 'https://sumi.mydreamworld.co.za',
  qasar: 'https://qasar.mydreamworld.co.za',
  kite: 'https://kite.mydreamworld.co.za',
  gilla: 'https://gillawebxr.pages.dev',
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
  return `<script data-studymath-shim="1">(function(){
var P=${JSON.stringify(prefix)};
function rw(u){
  if(typeof u!=="string")return u;
  if(u.indexOf("/")===0 && u.indexOf("//")!==0 && u.indexOf("/host/")!==0 && u.indexOf("/api/")!==0){return P+u;}
  return u;
}
if(typeof window.maeExportApis_!=="function"){window.maeExportApis_=function(){};}
try{if(window.parent&&window.parent!==window&&typeof window.parent.maeExportApis_!=="function"){window.parent.maeExportApis_=function(){};}}catch(e){}
var origFetch=window.fetch;
if(typeof origFetch==="function"){
  window.fetch=function(input,init){
    if(typeof input==="string"){input=rw(input);}
    else if(input&&typeof input==="object"&&typeof input.url==="string"){
      var p=input.url;
      if(p.indexOf(location.origin+"/")===0){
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

/**
 * Rewrites imported HTML game documents so they execute cleanly inside StudyMath:
 * - Strips frame-blocking meta tags (X-Frame-Options, CSP frame-ancestors)
 * - Strips third-party ad/tracker scripts
 * - Rewrites root-relative asset URLs (/foo/bar.js) to /host/:source/foo/bar.js
 * - Injects runtime fetch/XHR shim + UGS compatibility guard
 */
export function rewriteGameHtml(html: string, source: GameSourceId): string {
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

  const shim = buildRuntimeShim(source);
  const headInject =
    source === 'gilla'
      ? `<base href="${ALLOWED_SOURCES.gilla}/">${shim}`
      : shim;

  if (source === 'gilla') {
    // Allow bootCanvas getImageData() on cross-origin Santa-hat loading sprite (CORS: *)
    out = out.replace(
      /img\.src\s*=\s*(['"])assets\/tex\/Gilla_LoadingSanta\.jpg\1/g,
      `img.crossOrigin = 'anonymous'; img.src = $1assets/tex/Gilla_LoadingSanta.jpg$1`
    );
    // Always route Gilla multiplayer WebSocket straight to StudyMath's built-in /ws room server
    out = out.replace(
      /const\s+LOCAL_PAGE\s*=\s*\/\^[^;]+;/,
      `const LOCAL_PAGE = true;`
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
    // Sync mic mute state with room peers immediately after joining
    out = out.replace(
      /m\.peers\.forEach\(addPeer\);/,
      `m.peers.forEach(addPeer); if (micStream) net.send({ t: 'mute', muted: micMuted });`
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
  } else {
    out = `${headInject}${out}`;
  }

  return out;
}
