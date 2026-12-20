/**
 * Standalone js-dos v8 player HTML served at GET /dos-exe-player.
 * Receives a client-generated .jsdos archive URL/Blob via same-origin postMessage
 * and boots user-uploaded DOS .exe / .com / .bat / .zip files right in the browser
 * using StudyMath's proxied /host/doszone-br/js-dos/latest/ engine.
 */
export function buildDosExePlayerHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
  <title>StudyMath DOS EXE Player</title>
  <link rel="preload" as="script" href="/host/doszone-br/js-dos/latest/emulators/emulators.js.ea" />
  <link rel="stylesheet" href="/host/doszone-br/js-dos/latest/js-dos.css" />
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #05070b;
      color: #e2e8f0;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif;
    }
    #dos {
      width: 100%;
      height: 100%;
    }
    #waiting {
      position: fixed;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 10px;
      padding: 24px;
      text-align: center;
      background: #07090f;
      z-index: 20;
    }
    #waiting.hidden { display: none; }
    .spinner {
      width: 30px;
      height: 30px;
      border-radius: 999px;
      border: 2.5px solid rgba(99, 102, 241, 0.25);
      border-top-color: #6366f1;
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    p { margin: 0; font-size: 13px; color: #cbd5e1; }
    small { font-size: 11px; color: #64748b; }
  </style>
</head>
<body>
  <div id="waiting">
    <div class="spinner"></div>
    <p id="status-text">Waiting for executable bundle...</p>
    <small id="status-sub">js-dos v8 (DOSBox / DOSBox-X WebAssembly)</small>
  </div>
  <div id="dos"></div>
  <script src="/host/doszone-br/js-dos/latest/js-dos.js.ea"></script>
  <script>
    (function () {
      var booted = false;
      var activeBundleUrl = null;
      var waiting = document.getElementById('waiting');
      var statusText = document.getElementById('status-text');
      var statusSub = document.getElementById('status-sub');
      var dosEl = document.getElementById('dos');

      function notify(payload) {
        try {
          if (window.parent && window.parent !== window) {
            window.parent.postMessage(payload, window.location.origin);
            return true;
          }
        } catch (e) {}
        return false;
      }

      // Intercept inner fullscreen calls so StudyMath's top-right X exit button always stays on top
      var origReqFs = Element.prototype.requestFullscreen;
      var origWebkitReqFs = Element.prototype.webkitRequestFullscreen;
      function ensureLocalExitBtn() {
        var btn = document.getElementById('__studymath_fs_x');
        if (!btn) {
          btn = document.createElement('button');
          btn.id = '__studymath_fs_x';
          btn.type = 'button';
          btn.setAttribute('aria-label', 'Exit fullscreen');
          btn.title = 'Exit fullscreen';
          btn.textContent = '\u2715';
          btn.style.cssText = 'position:fixed;top:max(12px,env(safe-area-inset-top));right:max(12px,env(safe-area-inset-right));z-index:2147483647;width:40px;height:40px;border-radius:9999px;border:1px solid rgba(255,255,255,0.4);background:rgba(0,0,0,0.82);color:#fff;font-size:18px;font-weight:700;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,0.6);';
          btn.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            try {
              if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen();
              else if (document.webkitFullscreenElement && document.webkitExitFullscreen) document.webkitExitFullscreen();
            } catch (err) {}
            notify({ type: 'studymath:exit-fullscreen' });
          });
          (document.body || document.documentElement).appendChild(btn);
        }
        btn.style.display = 'flex';
      }
      function hideLocalExitBtn() {
        var btn = document.getElementById('__studymath_fs_x');
        if (btn) btn.style.display = 'none';
      }
      if (typeof origReqFs === 'function') {
        Element.prototype.requestFullscreen = function (opts) {
          if (notify({ type: 'studymath:request-fullscreen' })) return Promise.resolve();
          var target = (this && this.tagName === 'CANVAS') ? document.documentElement : this;
          return origReqFs.call(target, opts);
        };
      }
      if (typeof origWebkitReqFs === 'function') {
        Element.prototype.webkitRequestFullscreen = function () {
          if (notify({ type: 'studymath:request-fullscreen' })) return;
          var target = (this && this.tagName === 'CANVAS') ? document.documentElement : this;
          return origWebkitReqFs.apply(target, arguments);
        };
      }
      document.addEventListener('fullscreenchange', function () {
        if (document.fullscreenElement || document.webkitFullscreenElement) ensureLocalExitBtn();
        else hideLocalExitBtn();
      });
      document.addEventListener('webkitfullscreenchange', function () {
        if (document.fullscreenElement || document.webkitFullscreenElement) ensureLocalExitBtn();
        else hideLocalExitBtn();
      });

      function launchBundle(cfg) {
        if (booted) return;
        booted = true;
        try {
          if (cfg.bundleBytes) {
            var blob = new Blob([cfg.bundleBytes], { type: 'application/zip' });
            activeBundleUrl = URL.createObjectURL(blob);
          } else if (cfg.bundleUrl) {
            activeBundleUrl = cfg.bundleUrl;
          } else {
            throw new Error('No .jsdos bundle provided');
          }
          if (statusText) statusText.textContent = 'Booting ' + (cfg.title || 'DOS executable') + '...';
          if (statusSub) statusSub.textContent = 'Backend: ' + (cfg.backend === 'dosbox-x' ? 'DOSBox-X' : 'DOSBox');

          var isAppleMobile = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
            (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

          var dosConfig = {
            url: activeBundleUrl,
            backend: cfg.backend === 'dosbox-x' ? 'dosbox-x' : 'dosbox',
            backendLocked: true,
            theme: 'dark',
            autoStart: true,
            countDownStart: 0,
            noCloud: true,
            kiosk: false,
            thinSidebar: true,
            softFullscreen: false,
            offscreenCanvas: typeof OffscreenCanvas !== 'undefined' && !isAppleMobile,
            renderBackend: 'canvas',
            fastForwardOnBoot: 3,
            mouseCapture: Boolean(cfg.mouseLock),
            pathPrefix: window.location.origin + '/host/doszone-br/js-dos/latest/emulators/',
            pathSuffix: '.ea',
            fsChanges: { local: true },
            onEvent: function (event) {
              if (event === 'ci-ready') {
                if (waiting) waiting.classList.add('hidden');
                try {
                  window.focus();
                  var canvas = dosEl.querySelector('canvas');
                  if (canvas && typeof canvas.focus === 'function') canvas.focus();
                } catch (e) {}
                notify({ type: 'studymath:dos-ready' });
              }
            }
          };

          if (typeof window.Dos !== 'function') {
            throw new Error('js-dos engine failed to load from server.');
          }
          if (waiting) waiting.classList.add('hidden');
          window.dosInstance = window.Dos(dosEl, dosConfig);
          notify({ type: 'studymath:dos-started' });
        } catch (err) {
          booted = false;
          var msg = err && err.message ? err.message : String(err);
          if (statusText) statusText.textContent = 'Could not launch executable';
          if (statusSub) statusSub.textContent = msg;
          notify({ type: 'studymath:dos-error', error: msg });
        }
      }

      window.addEventListener('message', function (ev) {
        if (ev.origin !== window.location.origin) return;
        var data = ev.data;
        if (!data || typeof data !== 'object') return;
        if (data.type === 'studymath:dos-launch') {
          launchBundle(data);
        }
      });

      window.addEventListener('beforeunload', function () {
        if (activeBundleUrl && activeBundleUrl.indexOf('blob:') === 0) {
          try { URL.revokeObjectURL(activeBundleUrl); } catch (e) {}
        }
      });

      window.studymathLaunchDos = launchBundle;
      notify({ type: 'studymath:dos-listener-ready' });
    })();
  </script>
</body>
</html>`;
}
