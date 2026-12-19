import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveSafeUpstreamUrl,
  isAllowedSoundboardMediaUrl,
  extractBasketInnerSrc,
  extractDosZoneSpecialRedirect,
  rewriteGameHtml,
} from './htmlRewriter.ts';

describe('resolveSafeUpstreamUrl', () => {
  it('resolves valid paths for allowlisted sources', () => {
    const res = resolveSafeUpstreamUrl('noah', '/games/1-fde.html');
    assert.ok(res);
    assert.equal(res.url, 'https://noahstutoring.academy/games/1-fde.html');

    const gillaRes = resolveSafeUpstreamUrl('gilla', '/assets/tex/Gilla_LoadingSanta.jpg');
    assert.ok(gillaRes);
    assert.equal(gillaRes.url, 'https://gilla-webxr.pages.dev/assets/tex/Gilla_LoadingSanta.jpg');
  });

  it('preserves trailing slash for directory indexes like basket /_/19/', () => {
    const res = resolveSafeUpstreamUrl('basket', '/_/19/');
    assert.ok(res);
    assert.equal(res.url, 'https://basket.us.com/_/19/');
  });

  it('rejects non-allowlisted sources', () => {
    assert.equal(resolveSafeUpstreamUrl('evil', '/index.html'), null);
    assert.equal(resolveSafeUpstreamUrl('localhost', '/admin'), null);
  });

  it('blocks path traversal and protocol/host injection', () => {
    assert.equal(resolveSafeUpstreamUrl('noah', '/../../etc/passwd'), null);
    assert.equal(resolveSafeUpstreamUrl('noah', '/%2e%2e/secret'), null);
    assert.equal(resolveSafeUpstreamUrl('noah', '//169.254.169.254/latest'), null);
    assert.equal(resolveSafeUpstreamUrl('noah', 'http://127.0.0.1:3000/'), null);
    assert.equal(resolveSafeUpstreamUrl('noah', 'javascript:alert(1)'), null);
  });
});

describe('isAllowedSoundboardMediaUrl', () => {
  it('allows https online-soundboard.com CDN media URLs', () => {
    assert.equal(
      isAllowedSoundboardMediaUrl('https://content-prod.online-soundboard.com/u3/1/clip.m4a?sig=abc'),
      true
    );
    assert.equal(isAllowedSoundboardMediaUrl('https://online-soundboard.com/api/preview/a.jpg'), true);
  });

  it('blocks non-HTTPS or arbitrary hosts / loopback / metadata IPs', () => {
    assert.equal(isAllowedSoundboardMediaUrl('http://content-prod.online-soundboard.com/a.m4a'), false);
    assert.equal(isAllowedSoundboardMediaUrl('https://127.0.0.1/a.m4a'), false);
    assert.equal(isAllowedSoundboardMediaUrl('https://169.254.169.254/latest/meta-data'), false);
    assert.equal(isAllowedSoundboardMediaUrl('https://evil-online-soundboard.com/a.m4a'), false);
  });
});

describe('extractBasketInnerSrc', () => {
  it('extracts /storage/*.html from kiwiGame iframe', () => {
    const html = '<iframe id="kiwiGame" allowfullscreen data-src="/storage/Coreball.html"></iframe>';
    assert.equal(extractBasketInnerSrc(html), '/storage/Coreball.html');
  });

  it('returns null when no kiwiGame iframe exists', () => {
    assert.equal(extractBasketInnerSrc('<html><body>Direct game</body></html>'), null);
  });
});

describe('rewriteGameHtml', () => {
  it('strips X-Frame-Options meta tags, rewrites root-relative assets, and injects runtime shim', () => {
    const input = `<!doctype html><html><head><meta http-equiv="X-Frame-Options" content="deny"><script src="/js/main.js"></script><link rel="stylesheet" href="/css/game.css"><script src="https://cdn.jsdelivr.net/gh/test/game.js"></script></head><body><img src="/img/a.png"></body></html>`;
    const out = rewriteGameHtml(input, 'truffled');
    assert.ok(!out.includes('X-Frame-Options'));
    assert.ok(out.includes('src="/host/truffled/js/main.js"'));
    assert.ok(out.includes('href="/host/truffled/css/game.css"'));
    assert.ok(out.includes('src="/host/truffled/img/a.png"'));
    assert.ok(out.includes('src="https://cdn.jsdelivr.net/gh/test/game.js"'));
    assert.ok(out.includes('data-studymath-shim="1"'));
  });

  it('injects base href, CORS anonymous flag, built-in WS routing, auto-join public room, osKey digit fix, smProfile owner sync, hardened WebRTC voice, PC pointer lock, and strips cloudflareinsights beacon for gilla', () => {
    const input = `<!doctype html><html><head><title>Gilla</title></head><body><script>window.GILLA_SERVER = 'https://gilla.endlock.net'; const LOCAL_PAGE = /^(localhost|127\\.)/.test(location.hostname); const HAS_SERVER = !!String(window.GILLA_SERVER || '').trim(); const OFFLINE_ONLY = LOCAL_PAGE && !HAS_SERVER; let SERVER = (LOCAL_PAGE && !HAS_SERVER) ? '' : String(window.GILLA_SERVER || '').trim().replace(/\\/+$/, ''); const p = { room: typeof p.room === 'string' ? p.room : '' }; function lockPointer() { } const drag = { on: false, x: 0, y: 0, moved: 0 }; renderer.domElement.addEventListener('mousedown', e => { drag.on = true; }); addEventListener('mousemove', e => { if (!drag.on) return; }); addEventListener('mouseup', e => { drag.on = false; }); function updateLookHint() { $('dot').style.display = 'none'; } function backToMenu() { playing = false; } img.src = 'assets/tex/Gilla_LoadingSanta.jpg'; function osKey(id) { const digit = /^[0-9]$/.test(id); return digit; } const TITLE_LOOK = { OWNER: ['#fff', '#000'] }; m.peers.forEach(addPeer); this.ws.onopen = () => { this.open = true; myArea = ''; if (this.wantJoin) this.hello(); }; async function startMic() { return true; } function closePeer(id) { const p = peers.get(id); if (p) { p.pc.close(); peers.delete(id); } }</script><script defer src='https://static.cloudflareinsights.com/beacon.min.js'></script></body></html>`;
    const out = rewriteGameHtml(input, 'gilla');
    assert.ok(out.includes('<base href="https://gilla-webxr.pages.dev/">'));
    assert.ok(out.includes('renderer.domElement.requestPointerLock'));
    assert.ok(out.includes('e.movementX'));
    assert.ok(out.includes('pressAt(innerWidth / 2, innerHeight / 2)'));
    assert.ok(out.includes('pointerlockchange'));
    assert.ok(out.includes('exitPointerLock'));
    assert.ok(out.includes("img.crossOrigin = 'anonymous'; img.src = 'assets/tex/Gilla_LoadingSanta.jpg'"));
    assert.ok(out.includes('const LOCAL_PAGE = true;'));
    assert.ok(out.includes('const HAS_SERVER = true;'));
    assert.ok(out.includes('const OFFLINE_ONLY = false;'));
    assert.ok(out.includes("let SERVER = '';"));
    assert.ok(!out.includes('gilla.endlock.net'));
    assert.ok(out.includes("room: ''"));
    assert.ok(out.includes(`.replace(/^"+|"+$/g, '').trim()`));
    assert.ok(out.includes("'(OWNER)': ['#60a5fa', '#2563eb']"));
    assert.ok(out.includes("t: 'smProfile'"));
    assert.ok(out.includes('studymath_player_profile_v1'));
    assert.ok(out.includes('__unlockVoiceAudio'));
    assert.ok(out.includes('pendingCandidates'));
    assert.ok(out.includes("if (micStream) net.send({ t: 'mute', muted: micMuted });"));
    assert.ok(!out.includes('cloudflareinsights.com'));
  });

  it('compiles standard doszone jsdos pages into standalone auto-start HTML without portal bloat', () => {
    const input = `<!doctype html><html><head><title>Doom | DOS games in browser</title><script src="/js/dynamics.js"></script><link rel="stylesheet" href="https://br.cdn.dos.zone/js-dos/latest/js-dos.css"></head><body><div class="portal-navigation">nav</div><div class="page-body"><div class="jsdos" data-url="https://cdn.dos.zone/custom/dos/doom.jsdos" data-bg="https://dos.zone/images/doom.webp"></div></div><script>/* mc.yandex.ru */</script></body></html>`;
    const out = rewriteGameHtml(input, 'doszone');
    const cdnTarget = resolveSafeUpstreamUrl('doszone-cdn', '/custom/dos/doom.jsdos');
    const brTarget = resolveSafeUpstreamUrl('doszone-br', '/js-dos/latest/js-dos.js.ea');
    assert.equal(cdnTarget?.url, 'https://cdn.dos.zone/custom/dos/doom.jsdos');
    assert.equal(brTarget?.url, 'https://br.cdn.dos.zone/js-dos/latest/js-dos.js.ea');
    assert.ok(out.includes('data-doszone-standalone="1"'));
    assert.ok(out.includes('<title>Doom</title>'));
    assert.ok(out.includes('/host/doszone-cdn/custom/dos/doom.jsdos'));
    assert.ok(out.includes('/host/doszone/images/doom.webp'));
    assert.ok(out.includes('/host/doszone-br/js-dos/latest/js-dos.js.ea'));
    assert.ok(out.includes('"autoStart":true'));
    assert.ok(out.includes('"noCloud":true'));
    assert.ok(!out.includes('dynamics.js'));
    assert.ok(!out.includes('portal-navigation'));
    assert.ok(!out.includes('mc.yandex.ru'));
    assert.ok(out.includes('var IS_DZ=true;'));
  });

  it('keeps embed rewrite fallback for legacy/non-jsdos doszone pages and resolves crafted/MP/DMCA redirects', () => {
    const legacyInput = `<!doctype html><html><head><script src="/js/dynamics.js"></script><link rel="stylesheet" href="https://br.cdn.dos.zone/js-dos/latest/js-dos.css"></head><body><div class="jsdos" data-legacy="1" data-url="https://cdn.dos.zone/custom/dos/doom.jsdos"></div><script>/* mc.yandex.ru */</script></body></html>`;
    const out = rewriteGameHtml(legacyInput, 'doszone');
    assert.ok(out.includes('data-doszone-embed="1"'));
    assert.ok(out.includes('src="/host/doszone/js/dynamics.js"'));
    assert.ok(out.includes('data-url="/host/doszone-cdn/custom/dos/doom.jsdos"'));
    assert.ok(!out.includes('mc.yandex.ru'));

    assert.equal(
      extractDosZoneSpecialRedirect(`<iframe data-auth-iframe-src="https://cdn.dos.zone/custom/crafted/dune2/index.html"></iframe>`),
      '/host/doszone-cdn/custom/crafted/dune2/index.html'
    );
    assert.equal(
      extractDosZoneSpecialRedirect(`<a href="https://dos.zone/mp/?lobby=hldm">Play</a>`),
      '/host/doszone/mp/?lobby=hldm'
    );
    assert.equal(
      extractDosZoneSpecialRedirect(`<p>Perhaps you meant: <a href="/dos-theft-auto-1997">reGTA Dos</a></p>`),
      '/host/doszone/dos-theft-auto-1997'
    );
  });

  it('exports Red Dead Redemption lock styles and injects XML-safe CDATA runtime shim into stellite SVG shells', async () => {
    const { STELLITE_RDR_HASH, STELLITE_RDR_LOCK_CSS } = await import('./htmlRewriter.ts');
    assert.equal(STELLITE_RDR_HASH, '#CDCsxDo83AfwW0bQAtzQKEIXaNyGahptZ5ozKiJutmxJ');
    assert.ok(STELLITE_RDR_LOCK_CSS.includes('.player>.bar{display:none!important'));
    assert.ok(STELLITE_RDR_LOCK_CSS.includes('.player-failure .r>button.btn.ghost'));

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100%"><script>console.log(1);</script><foreignObject><html><head></head></html></foreignObject></svg>`;
    const out = rewriteGameHtml(svg, 'stellite');
    assert.ok(out.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="100%"><script type="text/javascript" data-studymath-shim="1"><![CDATA['));
    assert.ok(out.includes('var P="/host/stellite";'));
    assert.ok(out.includes(']]></script><script>console.log(1);</script>'));
    assert.ok(out.indexOf('data-studymath-shim') > 0);
    assert.ok(out.indexOf('data-studymath-shim') < out.indexOf('<script>console.log(1);</script>'));
    assert.ok(out.indexOf('data-studymath-shim') < out.indexOf('<head>'));
  });
});
