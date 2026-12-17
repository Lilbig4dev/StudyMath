import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveSafeUpstreamUrl,
  isAllowedSoundboardMediaUrl,
  extractBasketInnerSrc,
  rewriteGameHtml,
} from './htmlRewriter.ts';

describe('resolveSafeUpstreamUrl', () => {
  it('resolves valid paths for allowlisted sources', () => {
    const res = resolveSafeUpstreamUrl('noah', '/games/1-fde.html');
    assert.ok(res);
    assert.equal(res.url, 'https://noahstutoring.academy/games/1-fde.html');

    const gillaRes = resolveSafeUpstreamUrl('gilla', '/assets/tex/Gilla_LoadingSanta.jpg');
    assert.ok(gillaRes);
    assert.equal(gillaRes.url, 'https://gillawebxr.pages.dev/assets/tex/Gilla_LoadingSanta.jpg');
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

  it('injects base href, CORS anonymous flag, built-in WS routing, auto-join public room, osKey digit fix, smProfile owner sync, hardened WebRTC voice, and strips cloudflareinsights beacon for gilla', () => {
    const input = `<!doctype html><html><head><title>Gilla</title></head><body><script>const LOCAL_PAGE = /^(localhost|127\\.)/.test(location.hostname); const p = { room: typeof p.room === 'string' ? p.room : '' }; img.src = 'assets/tex/Gilla_LoadingSanta.jpg'; function osKey(id) { const digit = /^[0-9]$/.test(id); return digit; } const TITLE_LOOK = { OWNER: ['#fff', '#000'] }; m.peers.forEach(addPeer); this.ws.onopen = () => { this.open = true; myArea = ''; if (this.wantJoin) this.hello(); }; async function startMic() { return true; } function closePeer(id) { const p = peers.get(id); if (p) { p.pc.close(); peers.delete(id); } }</script><script defer src='https://static.cloudflareinsights.com/beacon.min.js'></script></body></html>`;
    const out = rewriteGameHtml(input, 'gilla');
    assert.ok(out.includes('<base href="https://gillawebxr.pages.dev/">'));
    assert.ok(out.includes("img.crossOrigin = 'anonymous'; img.src = 'assets/tex/Gilla_LoadingSanta.jpg'"));
    assert.ok(out.includes('const LOCAL_PAGE = true;'));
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
});
