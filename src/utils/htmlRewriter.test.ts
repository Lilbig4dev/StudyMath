import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveSafeUpstreamUrl,
  isAllowedSoundboardMediaUrl,
  isAllowedPlayTabThumbUrl,
  extractBasketInnerSrc,
  extractDosZoneSpecialRedirect,
  extractPlayTabInnerSrc,
  patchPlayTabPs2Js,
  rewriteGameHtml,
} from './htmlRewriter.ts';

describe('resolveSafeUpstreamUrl', () => {
  it('resolves valid paths for allowlisted sources', () => {
    const res = resolveSafeUpstreamUrl('noah', '/games/1-fde.html');
    assert.ok(res);
    assert.equal(res.url, 'https://noahstutoring.academy/games/1-fde.html');

    const playtabRes = resolveSafeUpstreamUrl('playtab', '/play/1-date-danger?bp=1');
    assert.ok(playtabRes);
    assert.equal(playtabRes.url, 'https://bigpicture.playtab.fun/play/1-date-danger?bp=1');

    const ps2Res = resolveSafeUpstreamUrl('playtab-ps2', '/X_RDR/?r=1');
    assert.ok(ps2Res);
    assert.equal(ps2Res.url, 'https://ps2.playtab.fun/X_RDR/?r=1');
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

  it('unwraps PlayTab /play/ inner runner URLs, validates external thumb URLs, strips ad scripts, and patches ps2 JS hostname checks', () => {
    assert.equal(isAllowedPlayTabThumbUrl('https://images.igdb.com/igdb/image/upload/t_cover_big/co2n91.jpg'), true);
    assert.equal(isAllowedPlayTabThumbUrl('https://127.0.0.1/test.png'), false);
    assert.equal(isAllowedPlayTabThumbUrl('https://169.254.169.254/latest'), false);
    assert.equal(isAllowedPlayTabThumbUrl('http://images.igdb.com/a.jpg'), false);

    assert.deepEqual(
      extractPlayTabInnerSrc('<iframe src="https://play.playtab.fun/bigpicture.html?id=653&amp;lang=en"></iframe>'),
      { hostUrl: '/host/playtab-play/bigpicture.html?id=653&lang=en' }
    );
    assert.deepEqual(
      extractPlayTabInnerSrc('<iframe src="https://ps2.playtab.fun/X_RDR/?r=202612177"></iframe>'),
      { hostUrl: '/host/playtab-ps2/X_RDR/?r=202612177' }
    );
    assert.deepEqual(
      extractPlayTabInnerSrc('<iframe src="https://v2.fiveplay.lol/game.html?mode=story"></iframe>'),
      { hostUrl: '/host/fiveplay-gta5/game.html?mode=story' }
    );
    assert.deepEqual(
      extractPlayTabInnerSrc('<iframe src="https://example.org/game.html"></iframe>'),
      { hostUrl: 'https://example.org/game.html', externalUrl: 'https://example.org/game.html' }
    );

    const ptHtml = rewriteGameHtml(
      '<html><head><link href="/fonts/fonts.css" rel="stylesheet"><script src="https://ads.playtab.fun/app/adframe?ad=pop"></script></head><body><script src="/pt-cloud/cloud-xbox.js"></script></body></html>',
      'playtab-ps2'
    );
    assert.ok(ptHtml.includes('href="/host/playtab-ps2/fonts/fonts.css"'));
    assert.ok(ptHtml.includes('src="/host/playtab-ps2/pt-cloud/cloud-xbox.js"'));
    assert.ok(!ptHtml.includes('ads.playtab.fun'));
    assert.ok(ptHtml.includes('var IS_PT=true;'));

    const patchedJs = patchPlayTabPs2Js(
      "var s=eval(UTF8ToString(ptr)); var blocked=['ps2.playtab.fun','ps2.playtab.cc'].indexOf(location.hostname)<0;"
    );
    assert.ok(patchedJs.includes('"ps2.playtab.fun"'));
    assert.ok(patchedJs.includes('var blocked=false;'));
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

  it('rewrites boxedwine64 HTML cleanly without coi-serviceworker or aggressive ad-blocker overrides', () => {
    const bwTarget = resolveSafeUpstreamUrl('boxedwine64', '/Boxedwine64/wine64.html?chunked=1&p=notepad.exe');
    assert.equal(
      bwTarget?.url,
      'https://andrewnakas.github.io/Boxedwine64/wine64.html?chunked=1&p=notepad.exe'
    );
    const input = `<!doctype html><html><head><script src="coi-serviceworker.js"></script><script src="wine64-launcher.js"></script></head><body><div id="dropzone"><canvas id="canvas"></canvas></div></body></html>`;
    const out = rewriteGameHtml(input, 'boxedwine64');
    assert.ok(!out.includes('coi-serviceworker.js'));
    assert.ok(out.includes('wine64-launcher.js'));
    assert.ok(out.includes('data-studymath-bw64="1"'));
    assert.ok(out.includes('#dropzone.studymath-bw64-fs'));
    assert.ok(out.includes('studymath:set-fullscreen'));
    assert.ok(out.includes('Element.prototype.requestFullscreen=function'));
    assert.ok(!out.includes('removeAds'));
  });

  it('unwraps GTA V, GTA Online, and GTA Vice City hosts same-origin and strips Monetag/alwingulla/quge5 ads', () => {
    assert.equal(
      extractPlayTabInnerSrc(`<iframe src="https://v2.fiveplay.lol/game.html?mode=story"></iframe>`)?.hostUrl,
      '/host/fiveplay-gta5/game.html?mode=story'
    );
    assert.equal(
      extractPlayTabInnerSrc(`<iframe src="https://playgta5.com/?mp=1&amp;server=3"></iframe>`)?.hostUrl,
      '/host/playgta5/?mp=1&server=3'
    );
    assert.equal(
      extractPlayTabInnerSrc(`<iframe src="https://gta.rabisco.net/"></iframe>`)?.hostUrl,
      '/host/rabisco-gtavc/'
    );
    const gtaHtml = `<!doctype html><html><head><meta name="monetag" content="abc"><script src="https://quge5.com/88/tag.min.js"></script><script>window.x="https://alwingulla.com/tag.min.js";</script><script src="/launch_url.js"></script></head><body><canvas id="canvas"></canvas></body></html>`;
    const rewritten = rewriteGameHtml(gtaHtml, 'fiveplay-gta5');
    assert.ok(!rewritten.includes('monetag'));
    assert.ok(!rewritten.includes('quge5.com'));
    assert.ok(!rewritten.includes('alwingulla.com'));
    assert.ok(rewritten.includes('/host/fiveplay-gta5/launch_url.js'));
  });
});
