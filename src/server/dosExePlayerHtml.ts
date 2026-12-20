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
      overscroll-behavior: none;
      background: #05070b;
      color: #e2e8f0;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif;
    }
    #dos, #dos canvas {
      width: 100%;
      height: 100%;
      touch-action: none !important;
      -webkit-user-select: none;
      user-select: none;
    }
    html.studymath-dos-fs, body.studymath-dos-fs {
      overflow: hidden !important;
      width: 100vw !important;
      height: 100dvh !important;
      background: #000 !important;
    }
    body.studymath-dos-fs #dos {
      position: fixed !important;
      inset: 0 !important;
      width: 100vw !important;
      height: 100dvh !important;
      z-index: 10 !important;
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

      // Preserve AudioContext options/prototype & prevent audio muting when Bluetooth controllers connect
      try {
        var __dosAudioContexts = [];
        var __OrigDosAC = window.AudioContext || window.webkitAudioContext;
        var __resumeDosAudio = function () {
          for (var i = 0; i < __dosAudioContexts.length; i++) {
            var ac = __dosAudioContexts[i];
            if (ac && (ac.state === 'suspended' || ac.state === 'interrupted')) {
              try { ac.resume().catch(function () {}); } catch (e) {}
            }
          }
        };
        if (__OrigDosAC) {
          var __PatchedDosAC = function (options) {
            var ctx = arguments.length > 0 ? new __OrigDosAC(options) : new __OrigDosAC();
            __dosAudioContexts.push(ctx);
            if (typeof ctx.addEventListener === 'function') {
              ctx.addEventListener('statechange', function () {
                if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
                  try { ctx.resume().catch(function () {}); } catch (e) {}
                }
              });
            }
            return ctx;
          };
          __PatchedDosAC.prototype = __OrigDosAC.prototype;
          try { Object.setPrototypeOf(__PatchedDosAC, __OrigDosAC); } catch (e) {}
          window.AudioContext = window.webkitAudioContext = __PatchedDosAC;
        }
        window.addEventListener('pointerdown', __resumeDosAudio, { capture: true, passive: true });
        window.addEventListener('touchstart', __resumeDosAudio, { capture: true, passive: true });
        window.addEventListener('keydown', __resumeDosAudio, { capture: true, passive: true });
        window.addEventListener('gamepadconnected', function () {
          __resumeDosAudio();
          setTimeout(__resumeDosAudio, 120);
          setTimeout(__resumeDosAudio, 500);
        });
        if (navigator.mediaDevices && typeof navigator.mediaDevices.addEventListener === 'function') {
          navigator.mediaDevices.addEventListener('devicechange', function () {
            __resumeDosAudio();
            setTimeout(__resumeDosAudio, 150);
          });
        }
        window.addEventListener('message', function (ev) {
          if (ev.data && typeof ev.data === 'object' && ev.data.type === 'studymath:resume-audio') {
            __resumeDosAudio();
          }
        });
      } catch (e) {}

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
      var localFs = false;
      var origReqFs = Element.prototype.requestFullscreen;
      var origWebkitReqFs = Element.prototype.webkitRequestFullscreen;
      var origExitFs = Document.prototype.exitFullscreen;
      var origWebkitExitFs = Document.prototype.webkitExitFullscreen;
      function ensureLocalExitBtn() {
        var btn = document.getElementById('__studymath_fs_x');
        if (!btn) {
          btn = document.createElement('button');
          btn.id = '__studymath_fs_x';
          btn.type = 'button';
          btn.setAttribute('aria-label', 'Exit fullscreen');
          btn.title = 'Exit fullscreen';
          btn.textContent = '\\u2715';
          btn.style.cssText = 'position:fixed;top:max(12px,env(safe-area-inset-top));right:max(12px,env(safe-area-inset-right));z-index:2147483647;width:44px;height:44px;border-radius:9999px;border:1px solid rgba(255,255,255,0.45);background:rgba(0,0,0,0.85);color:#fff;font-size:18px;font-weight:700;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,0.65);backdrop-filter:blur(8px);';
          btn.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            setLocalFs(false);
            try {
              if (document.fullscreenElement && origExitFs) origExitFs.call(document);
              else if (document.webkitFullscreenElement && origWebkitExitFs) origWebkitExitFs.call(document);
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
      function setLocalFs(active) {
        localFs = Boolean(active);
        var method = localFs ? 'add' : 'remove';
        try { document.documentElement.classList[method]('studymath-dos-fs'); } catch (e) {}
        try { if (document.body) document.body.classList[method]('studymath-dos-fs'); } catch (e) {}
        try { window.dispatchEvent(new Event('resize')); } catch (e) {}
        if (!(window.parent && window.parent !== window)) {
          if (localFs) ensureLocalExitBtn();
          else if (!(document.fullscreenElement || document.webkitFullscreenElement)) hideLocalExitBtn();
        }
      }
      Element.prototype.requestFullscreen = function (opts) {
        if (window.parent && window.parent !== window) {
          if (localFs) {
            setLocalFs(false);
            notify({ type: 'studymath:exit-fullscreen' });
          } else {
            setLocalFs(true);
            notify({ type: 'studymath:request-fullscreen' });
          }
          return Promise.resolve();
        }
        if (typeof origReqFs === 'function') {
          var target = (this && this.tagName === 'CANVAS') ? document.documentElement : this;
          try {
            var p = origReqFs.call(target, opts);
            if (p && typeof p.catch === 'function') {
              return p.catch(function () { setLocalFs(true); });
            }
            return Promise.resolve(p);
          } catch (err) {
            setLocalFs(true);
            return Promise.resolve();
          }
        }
        setLocalFs(!localFs);
        return Promise.resolve();
      };
      Element.prototype.webkitRequestFullscreen = function () {
        if (window.parent && window.parent !== window) {
          if (localFs) {
            setLocalFs(false);
            notify({ type: 'studymath:exit-fullscreen' });
          } else {
            setLocalFs(true);
            notify({ type: 'studymath:request-fullscreen' });
          }
          return;
        }
        if (typeof origWebkitReqFs === 'function') {
          var target = (this && this.tagName === 'CANVAS') ? document.documentElement : this;
          try { return origWebkitReqFs.apply(target, arguments); } catch (err) { setLocalFs(true); return; }
        }
        setLocalFs(!localFs);
      };
      Document.prototype.exitFullscreen = function () {
        var wasLocal = localFs;
        setLocalFs(false);
        if (wasLocal && notify({ type: 'studymath:exit-fullscreen' })) return Promise.resolve();
        if (typeof origExitFs === 'function' && document.fullscreenElement) {
          try { return origExitFs.call(document); } catch (err) {}
        }
        return Promise.resolve();
      };
      Document.prototype.webkitExitFullscreen = function () {
        var wasLocal = localFs;
        setLocalFs(false);
        if (wasLocal && notify({ type: 'studymath:exit-fullscreen' })) return;
        if (typeof origWebkitExitFs === 'function' && document.webkitFullscreenElement) {
          try { return origWebkitExitFs.apply(document, arguments); } catch (err) {}
        }
      };
      document.addEventListener('fullscreenchange', function () {
        if (document.fullscreenElement || document.webkitFullscreenElement) { setLocalFs(true); ensureLocalExitBtn(); }
        else { if (!(window.parent && window.parent !== window)) setLocalFs(false); hideLocalExitBtn(); }
      });
      document.addEventListener('webkitfullscreenchange', function () {
        if (document.fullscreenElement || document.webkitFullscreenElement) { setLocalFs(true); ensureLocalExitBtn(); }
        else { if (!(window.parent && window.parent !== window)) setLocalFs(false); hideLocalExitBtn(); }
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
        } else if (data.type === 'studymath:set-fullscreen') {
          setLocalFs(Boolean(data.active));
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
