/**
 * Standalone EmulatorJS player HTML served at GET /emu-player.
 * Served with Cross-Origin-Opener-Policy: same-origin and
 * Cross-Origin-Embedder-Policy: credentialless so standalone threaded tabs
 * (e.g. PSP / Dreamcast) unlock SharedArrayBuffer without breaking embeds elsewhere.
 */
export function buildEmuPlayerHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
  <title>StudyMath Console Player</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #07090e;
      color: #e2e8f0;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif;
      user-select: none;
      -webkit-user-select: none;
      touch-action: none;
    }
    #stage {
      position: relative;
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #07090e;
    }
    #game {
      width: 100%;
      height: 100%;
    }
    #status-overlay {
      position: fixed;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 10px;
      padding: 24px;
      text-align: center;
      background: radial-gradient(circle at 50% 40%, #13192b 0%, #07090e 75%);
      z-index: 20;
      transition: opacity 0.25s ease;
    }
    #status-overlay.hidden {
      opacity: 0;
      pointer-events: none;
    }
    .spinner {
      width: 34px;
      height: 34px;
      border-radius: 999px;
      border: 3px solid rgba(99, 102, 241, 0.2);
      border-top-color: #6366f1;
      animation: spin 0.85s linear infinite;
    }
    .spinner.stopped {
      display: none;
    }
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
    #status-title {
      font-size: 15px;
      font-weight: 700;
      color: #f8fafc;
    }
    #status-sub {
      font-size: 12px;
      color: #94a3b8;
      max-width: 420px;
      line-height: 1.5;
    }
  </style>
</head>
<body>
  <div id="stage">
    <div id="game"></div>
  </div>
  <div id="status-overlay">
    <div id="status-spinner" class="spinner"></div>
    <div id="status-title">Waiting for Console File...</div>
    <div id="status-sub">Ready to mount your ISO or ROM image.</div>
  </div>

  <script>
    (function () {
      const origin = window.location.origin;
      const overlay = document.getElementById('status-overlay');
      const spinner = document.getElementById('status-spinner');
      const statusTitle = document.getElementById('status-title');
      const statusSub = document.getElementById('status-sub');

      let activeRomUrl = null;
      let activeBiosUrl = null;
      let booted = false;
      let desiredMobileMode = false;
      let hideBuiltInGamepad = false;

      function notifyHost(type, payload) {
        const msg = Object.assign({ type: type }, payload || {});
        try {
          if (window.parent && window.parent !== window) {
            window.parent.postMessage(msg, origin);
          }
        } catch (e) {}
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(msg, origin);
          }
        } catch (e) {}
      }

      function setOverlay(title, sub, showSpinner, hidden) {
        statusTitle.textContent = title;
        statusSub.textContent = sub || '';
        spinner.className = showSpinner ? 'spinner' : 'spinner stopped';
        overlay.className = hidden ? 'hidden' : '';
      }

      function cleanupUrls() {
        if (activeRomUrl) {
          try { URL.revokeObjectURL(activeRomUrl); } catch (e) {}
          activeRomUrl = null;
        }
        if (activeBiosUrl) {
          try { URL.revokeObjectURL(activeBiosUrl); } catch (e) {}
          activeBiosUrl = null;
        }
      }

      function applyMobileControlsState(mobile, nativeOverlay) {
        desiredMobileMode = Boolean(mobile);
        if (typeof nativeOverlay === 'boolean') {
          hideBuiltInGamepad = !nativeOverlay;
        }
        try {
          if (window.EJS_emulator && typeof window.EJS_emulator.toggleVirtualGamepad === 'function') {
            window.EJS_emulator.toggleVirtualGamepad(Boolean(desiredMobileMode && !hideBuiltInGamepad));
          }
        } catch (e) {}
      }

      function bootEmulator(cfg) {
        if (!cfg || !cfg.romBlob) {
          setOverlay('No ROM data provided', 'Select an ISO or ROM file in StudyMath to launch.', false, false);
          return;
        }
        if (booted) {
          window.location.reload();
          return;
        }
        booted = true;
        cleanupUrls();

        desiredMobileMode = Boolean(cfg.isMobileMode);
        hideBuiltInGamepad = Boolean(cfg.hideBuiltInGamepad);
        activeRomUrl = URL.createObjectURL(cfg.romBlob);
        if (cfg.biosBlob) {
          activeBiosUrl = URL.createObjectURL(cfg.biosBlob);
        }

        const core = String(cfg.core || 'psx');
        const title = String(cfg.title || cfg.fileName || 'Console Game');

        setOverlay(
          'Booting ' + title + '...',
          'Loading ' + core.toUpperCase() + ' core & WebAssembly runtime' +
            (window.crossOriginIsolated ? ' (Multi-Threaded)' : ''),
          true,
          false
        );

        window.EJS_player = '#game';
        window.EJS_core = core;
        window.EJS_gameName = title;
        window.EJS_gameUrl = activeRomUrl;
        window.EJS_pathtodata = 'https://cdn.emulatorjs.org/stable/data/';
        window.EJS_startOnLoaded = true;
        window.EJS_color = '#4f46e5';
        window.EJS_threads = Boolean(window.crossOriginIsolated);
        window.EJS_DEBUG_XX = false;

        if (activeBiosUrl) {
          window.EJS_biosUrl = activeBiosUrl;
        }
        if (cfg.defaultControls) {
          window.EJS_defaultControls = cfg.defaultControls;
        }
        window.EJS_VirtualGamepadSettings = hideBuiltInGamepad || !desiredMobileMode ? [] : undefined;

        window.EJS_onGameStart = function () {
          setOverlay('', '', false, true);
          applyMobileControlsState(desiredMobileMode);
          notifyHost('studymath:emu-started', {
            core: core,
            title: title,
            crossOriginIsolated: Boolean(window.crossOriginIsolated),
          });
        };

        window.EJS_ready = function () {
          applyMobileControlsState(desiredMobileMode);
          notifyHost('studymath:emu-core-ready', { core: core });
        };

        const script = document.createElement('script');
        script.src = 'https://cdn.emulatorjs.org/stable/data/loader.js';
        script.async = true;
        script.onerror = function () {
          setOverlay(
            'Could not load emulator runtime',
            'Check your network connection or reload the player.',
            false,
            false
          );
          notifyHost('studymath:emu-error', {
            message: 'Failed to load EmulatorJS runtime from CDN.',
          });
        };
        document.body.appendChild(script);
      }

      function dispatchSimulatedInput(msg) {
        const emu = window.EJS_emulator;
        const down = Boolean(msg.down);
        const idx = typeof msg.index === 'number' ? msg.index : -1;

        if (emu && emu.gameManager && typeof emu.gameManager.simulateInput === 'function' && idx >= 0) {
          try {
            const val = down ? (idx >= 16 ? 0x7fff : 1) : 0;
            emu.gameManager.simulateInput(0, idx, val);
          } catch (e) {}
        }

        // Also dispatch keyboard event on EmulatorJS container for menus / fallback mappings
        if (msg.key || msg.keyCode) {
          const target = (emu && emu.elements && emu.elements.parent) || document;
          try {
            const evt = new KeyboardEvent(down ? 'keydown' : 'keyup', {
              key: msg.key || '',
              code: msg.code || '',
              keyCode: msg.keyCode || 0,
              which: msg.keyCode || 0,
              bubbles: true,
              cancelable: true,
            });
            Object.defineProperty(evt, 'keyCode', { get: function () { return msg.keyCode || 0; } });
            Object.defineProperty(evt, 'which', { get: function () { return msg.keyCode || 0; } });
            target.dispatchEvent(evt);
          } catch (e) {}
        }
      }

      window.addEventListener('message', function (ev) {
        if (ev.origin !== origin) return;
        const data = ev.data;
        if (!data || typeof data.type !== 'string') return;

        if (data.type === 'studymath:boot-rom') {
          bootEmulator(data);
        } else if (data.type === 'studymath:control-mode') {
          applyMobileControlsState(Boolean(data.isMobileMode), data.nativeOverlay);
        } else if (data.type === 'studymath:sim-input') {
          dispatchSimulatedInput(data);
        } else if (data.type === 'studymath:set-controls' && data.defaultControls) {
          const next = JSON.parse(JSON.stringify(data.defaultControls));
          if (!next[1]) next[1] = {};
          if (!next[2]) next[2] = {};
          if (!next[3]) next[3] = {};
          window.EJS_defaultControls = next;
          if (window.EJS_emulator && window.EJS_emulator.controls) {
            window.EJS_emulator.controls = JSON.parse(JSON.stringify(next));
            if (typeof window.EJS_emulator.setupKeys === 'function') {
              try { window.EJS_emulator.setupKeys(); } catch (e) {}
            }
          }
        }
      });

      window.addEventListener('beforeunload', cleanupUrls);

      // Standalone tab mode: if opened as /emu-player?romId=... read ROM from IndexedDB directly
      const params = new URLSearchParams(window.location.search);
      const romId = params.get('romId');
      const mobileParam = params.get('mobile') === '1';
      const coreOverride = params.get('core');

      if (romId && typeof indexedDB !== 'undefined') {
        setOverlay('Loading Saved Console Image...', 'Reading local disc/ROM library', true, false);
        const req = indexedDB.open('studymath_iso_library_v1', 1);
        req.onsuccess = function () {
          try {
            const db = req.result;
            const tx = db.transaction('console_roms', 'readonly');
            const store = tx.objectStore('console_roms');
            const getReq = store.get(romId);
            getReq.onsuccess = function () {
              const item = getReq.result;
              if (!item || !item.blob) {
                setOverlay('Saved file not found', 'Return to StudyMath Add ISO File and upload your game again.', false, false);
                return;
              }
              bootEmulator({
                title: item.title,
                fileName: item.fileName,
                core: coreOverride || item.core || 'psx',
                romBlob: item.blob,
                isMobileMode: mobileParam,
              });
            };
            getReq.onerror = function () {
              setOverlay('Could not read saved file', 'Try relaunching from Add ISO File.', false, false);
            };
          } catch (e) {
            setOverlay('Database unavailable', 'Launch directly from the Add ISO File tab.', false, false);
          }
        };
        req.onerror = function () {
          setOverlay('Database unavailable', 'Launch directly from the Add ISO File tab.', false, false);
        };
      } else {
        notifyHost('studymath:emu-ready', {
          crossOriginIsolated: Boolean(window.crossOriginIsolated),
        });
      }
    })();
  </script>
</body>
</html>`;
}
