import React, { useEffect, useRef, useState } from 'react';
import {
  Gamepad2,
  MousePointer2,
  SlidersHorizontal,
  Zap,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  classifyControllerName,
  detectTouchDevice,
  dispatchIframeKey,
  dispatchIframeMouseButton,
  dispatchIframeMouseMove,
  KEY_DEFS,
  mapGamepadStateToActions,
  sendPerfModeToIframe,
  type ControlPresetId,
  type GamepadBridgeMode,
  type KeyBinding,
  type MoveKeyScheme,
} from '../utils/universalControls';

interface UniversalControlsOverlayProps {
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  isFullscreen: boolean;
  defaultPreset?: ControlPresetId;
  defaultMoveScheme?: MoveKeyScheme;
  showPanel: boolean;
  onTogglePanel: () => void;
  /** Render the sleek fullscreen floating toggle button beside the top-right X button */
  showFullscreenTrigger?: boolean;
}

export const UniversalControlsOverlay: React.FC<UniversalControlsOverlayProps> = ({
  iframeRef,
  isFullscreen,
  defaultPreset = 'dpad',
  defaultMoveScheme = 'wasd',
  showPanel,
  onTogglePanel,
  showFullscreenTrigger = true,
}) => {
  const [preset, setPreset] = useState<ControlPresetId>(defaultPreset);
  const [moveScheme, setMoveScheme] = useState<MoveKeyScheme>(defaultMoveScheme);
  const [gamepadMode, setGamepadMode] = useState<GamepadBridgeMode>('hybrid');
  const [turboMode, setTurboMode] = useState<boolean>(() => detectTouchDevice());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [connectedPadName, setConnectedPadName] = useState<string | null>(null);

  // Visual knob offset for smooth 60/120fps touch joystick without full tree thrash
  const [stickOffset, setStickOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const stickBaseRef = useRef<HTMLDivElement | null>(null);
  const stickPointerIdRef = useRef<number | null>(null);
  const lookPointerRef = useRef<{ id: number; lastX: number; lastY: number } | null>(null);

  // Track active virtual keys & gamepad keys cleanly in refs to avoid stuck keys or wasted events
  const touchHeldKeysRef = useRef<Map<string, KeyBinding>>(new Map());
  const padHeldKeysRef = useRef<Map<string, KeyBinding>>(new Map());
  const padHeldMouseRef = useRef<Set<number>>(new Set());
  const virtualCursorRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const presetRef = useRef(preset);
  const moveSchemeRef = useRef(moveScheme);
  const gamepadModeRef = useRef(gamepadMode);
  const turboModeRef = useRef(turboMode);

  useEffect(() => {
    presetRef.current = preset;
  }, [preset]);

  useEffect(() => {
    moveSchemeRef.current = moveScheme;
  }, [moveScheme]);

  useEffect(() => {
    gamepadModeRef.current = gamepadMode;
  }, [gamepadMode]);

  useEffect(() => {
    turboModeRef.current = turboMode;
    sendPerfModeToIframe(iframeRef.current, turboMode);
  }, [turboMode, iframeRef]);

  // Helper to press/release a touch-held key cleanly
  const setTouchKey = (binding: KeyBinding, active: boolean) => {
    const held = touchHeldKeysRef.current;
    const isCurrentlyHeld = held.has(binding.code);
    if (active && !isCurrentlyHeld) {
      held.set(binding.code, binding);
      dispatchIframeKey(iframeRef.current, binding, true);
    } else if (!active && isCurrentlyHeld) {
      held.delete(binding.code);
      dispatchIframeKey(iframeRef.current, binding, false);
    }
  };

  // Release all held touch & pad inputs when unmounting or hiding controls
  const releaseAllTouchInputs = () => {
    touchHeldKeysRef.current.forEach((binding) => {
      dispatchIframeKey(iframeRef.current, binding, false);
    });
    touchHeldKeysRef.current.clear();
    setStickOffset({ x: 0, y: 0 });
  };

  useEffect(() => {
    if (!showPanel) {
      releaseAllTouchInputs();
    }
  }, [showPanel]);

  useEffect(() => {
    return () => {
      releaseAllTouchInputs();
      padHeldKeysRef.current.forEach((binding) => {
        dispatchIframeKey(iframeRef.current, binding, false);
      });
      padHeldKeysRef.current.clear();
      padHeldMouseRef.current.forEach((btn) => {
        dispatchIframeMouseButton(iframeRef.current, btn, false, virtualCursorRef.current);
      });
      padHeldMouseRef.current.clear();
    };
  }, []);

  // Re-apply turbo performance settings & reset held controller transition cache when iframe finishes loading
  const lastDocKeyRef = useRef<string>('');
  const lastDocObjRef = useRef<Document | null>(null);

  useEffect(() => {
    let attachedFrame: HTMLIFrameElement | null = null;
    const onIframeLoad = () => {
      padHeldKeysRef.current.clear();
      padHeldMouseRef.current.clear();
      touchHeldKeysRef.current.clear();
      lastDocKeyRef.current = '';
      lastDocObjRef.current = null;
      sendPerfModeToIframe(iframeRef.current, turboModeRef.current);
    };
    const attachToCurrentFrame = () => {
      const currentFrame = iframeRef.current;
      if (currentFrame && currentFrame !== attachedFrame) {
        if (attachedFrame) attachedFrame.removeEventListener('load', onIframeLoad);
        attachedFrame = currentFrame;
        attachedFrame.addEventListener('load', onIframeLoad);
      }
    };
    attachToCurrentFrame();
    const timer = window.setInterval(() => {
      attachToCurrentFrame();
      sendPerfModeToIframe(iframeRef.current, turboModeRef.current);
    }, 500);
    return () => {
      if (attachedFrame) attachedFrame.removeEventListener('load', onIframeLoad);
      window.clearInterval(timer);
    };
  }, [iframeRef]);

  // Real-time 60/120Hz rAF Bluetooth / USB Gamepad detection + zero-lag bridge
  useEffect(() => {
    const syncConnectedName = () => {
      if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
        setConnectedPadName(null);
        return;
      }
      const pads = navigator.getGamepads();
      let found: string | null = null;
      for (let i = 0; i < pads.length; i++) {
        const p = pads[i];
        if (p && p.connected) {
          found = classifyControllerName(p.id);
          break;
        }
      }
      setConnectedPadName(found);
    };

    syncConnectedName();
    window.addEventListener('gamepadconnected', syncConnectedName);
    window.addEventListener('gamepaddisconnected', syncConnectedName);

    let rafId = 0;
    const poll = () => {
      // Detect same-origin iframe document swap or readyState completion (handles <iframe key=...> remounts & Blob HTML loads)
      let docReady = true;
      try {
        const doc = iframeRef.current?.contentDocument || iframeRef.current?.contentWindow?.document || null;
        if (doc) {
          const stateKey = doc.readyState;
          if (doc !== lastDocObjRef.current || stateKey !== lastDocKeyRef.current) {
            const wasUnready = lastDocObjRef.current !== doc || lastDocKeyRef.current === 'loading';
            lastDocObjRef.current = doc;
            lastDocKeyRef.current = stateKey;
            if (wasUnready && stateKey !== 'loading') {
              padHeldKeysRef.current.clear();
              padHeldMouseRef.current.clear();
              sendPerfModeToIframe(iframeRef.current, turboModeRef.current);
            }
          }
          if (stateKey === 'loading') docReady = false;
        } else {
          // Cross-origin iframe or detached frame: allow postMessage/dispatch fallback cleanly
          lastDocObjRef.current = null;
          lastDocKeyRef.current = '';
        }
      } catch {
        // Cross-origin iframe
      }

      if (docReady && typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
        const pads = navigator.getGamepads();
        let activePad: Gamepad | null = null;
        for (let i = 0; i < pads.length; i++) {
          const p = pads[i];
          if (p && p.connected) {
            activePad = p;
            break;
          }
        }

        if (activePad && gamepadModeRef.current === 'hybrid') {
          const snap = mapGamepadStateToActions(activePad, {
            moveScheme: moveSchemeRef.current,
          });
          const nextKeys = new Map<string, KeyBinding>();
          for (const k of snap.heldKeys) nextKeys.set(k.code, k);

          // Diff key releases
          padHeldKeysRef.current.forEach((binding, code) => {
            if (!nextKeys.has(code)) {
              dispatchIframeKey(iframeRef.current, binding, false);
              padHeldKeysRef.current.delete(code);
            }
          });
          // Diff key presses (latch only when dispatch succeeded into a ready target)
          nextKeys.forEach((binding, code) => {
            if (!padHeldKeysRef.current.has(code)) {
              if (dispatchIframeKey(iframeRef.current, binding, true)) {
                padHeldKeysRef.current.set(code, binding);
              }
            }
          });

          // Diff mouse clicks
          const nextMouse = new Set<number>(snap.mouseButtons);
          padHeldMouseRef.current.forEach((btn) => {
            if (!nextMouse.has(btn)) {
              dispatchIframeMouseButton(iframeRef.current, btn, false, virtualCursorRef.current);
              padHeldMouseRef.current.delete(btn);
            }
          });
          nextMouse.forEach((btn) => {
            if (!padHeldMouseRef.current.has(btn)) {
              if (dispatchIframeMouseButton(iframeRef.current, btn, true, virtualCursorRef.current)) {
                padHeldMouseRef.current.add(btn);
              }
            }
          });

          if (snap.lookDx !== 0 || snap.lookDy !== 0) {
            dispatchIframeMouseMove(iframeRef.current, snap.lookDx, snap.lookDy, virtualCursorRef.current);
          }
        } else if (padHeldKeysRef.current.size > 0 || padHeldMouseRef.current.size > 0) {
          padHeldKeysRef.current.forEach((binding) => {
            dispatchIframeKey(iframeRef.current, binding, false);
          });
          padHeldKeysRef.current.clear();
          padHeldMouseRef.current.forEach((btn) => {
            dispatchIframeMouseButton(iframeRef.current, btn, false, virtualCursorRef.current);
          });
          padHeldMouseRef.current.clear();
        }
      }
      rafId = window.requestAnimationFrame(poll);
    };

    rafId = window.requestAnimationFrame(poll);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('gamepadconnected', syncConnectedName);
      window.removeEventListener('gamepaddisconnected', syncConnectedName);
    };
  }, [iframeRef]);

  // Analog stick pointer logic (supports diagonals cleanly)
  const applyStickDelta = (clientX: number, clientY: number) => {
    const base = stickBaseRef.current;
    if (!base) return;
    const rect = base.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxRadius = Math.max(24, rect.width * 0.36);

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }
    setStickOffset({ x: dx, y: dy });

    const normX = dx / maxRadius;
    const normY = dy / maxRadius;
    const thresh = 0.28;
    const useWasd = moveScheme === 'wasd';

    setTouchKey(useWasd ? KEY_DEFS.KeyW : KEY_DEFS.ArrowUp, normY < -thresh);
    setTouchKey(useWasd ? KEY_DEFS.KeyS : KEY_DEFS.ArrowDown, normY > thresh);
    setTouchKey(useWasd ? KEY_DEFS.KeyA : KEY_DEFS.ArrowLeft, normX < -thresh);
    setTouchKey(useWasd ? KEY_DEFS.KeyD : KEY_DEFS.ArrowRight, normX > thresh);
  };

  const releaseStick = () => {
    stickPointerIdRef.current = null;
    setStickOffset({ x: 0, y: 0 });
    setTouchKey(KEY_DEFS.KeyW, false);
    setTouchKey(KEY_DEFS.KeyS, false);
    setTouchKey(KEY_DEFS.KeyA, false);
    setTouchKey(KEY_DEFS.KeyD, false);
    setTouchKey(KEY_DEFS.ArrowUp, false);
    setTouchKey(KEY_DEFS.ArrowDown, false);
    setTouchKey(KEY_DEFS.ArrowLeft, false);
    setTouchKey(KEY_DEFS.ArrowRight, false);
  };

  const TouchKeyButton: React.FC<{
    label: string;
    binding: KeyBinding;
    className?: string;
  }> = ({ label, binding, className = '' }) => (
    <button
      type="button"
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        setTouchKey(binding, true);
      }}
      onPointerUp={(e) => {
        e.preventDefault();
        setTouchKey(binding, false);
      }}
      onPointerCancel={() => setTouchKey(binding, false)}
      style={{ touchAction: 'none' }}
      className={`select-none active:scale-95 transition-transform ${className}`}
    >
      {label}
    </button>
  );

  const TouchMouseButton: React.FC<{
    label: string;
    button: number;
    className?: string;
  }> = ({ label, button, className = '' }) => (
    <button
      type="button"
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        dispatchIframeMouseButton(iframeRef.current, button, true, virtualCursorRef.current);
      }}
      onPointerUp={(e) => {
        e.preventDefault();
        dispatchIframeMouseButton(iframeRef.current, button, false, virtualCursorRef.current);
      }}
      onPointerCancel={() => {
        dispatchIframeMouseButton(iframeRef.current, button, false, virtualCursorRef.current);
      }}
      style={{ touchAction: 'none' }}
      className={`select-none active:scale-95 transition-transform ${className}`}
    >
      {label}
    </button>
  );

  return (
    <>
      {/* Sleek floating Controls pill button next to the fullscreen X exit button */}
      {isFullscreen && showFullscreenTrigger && (
        <button
          type="button"
          onClick={onTogglePanel}
          title={showPanel ? 'Hide touch & Bluetooth controls' : 'Show touch & Bluetooth controls'}
          aria-label="Toggle universal game controls"
          className={`fixed top-[max(0.75rem,env(safe-area-inset-top))] right-[calc(max(0.75rem,env(safe-area-inset-right))+3.35rem)] z-[9998] pointer-events-auto h-11 px-3 rounded-full border backdrop-blur-md shadow-2xl flex items-center gap-1.5 text-xs font-bold transition-colors ${
            showPanel
              ? 'bg-indigo-600/90 border-indigo-400/60 text-white'
              : 'bg-black/80 hover:bg-black border-white/35 text-slate-100'
          }`}
        >
          <Gamepad2 className="w-4 h-4" />
          {connectedPadName && (
            <span
              title={`${connectedPadName} connected`}
              className="w-2 h-2 rounded-full bg-emerald-400 shrink-0"
            />
          )}
        </button>
      )}

      {showPanel && (
        <div
          className="absolute inset-0 z-20 pointer-events-none select-none flex flex-col justify-between p-3 sm:p-4"
          style={{ touchAction: 'none' }}
        >
          {/* Top Compact Controls Bar */}
          <div className="flex flex-wrap items-center gap-1.5 pointer-events-auto max-w-[calc(100%-6.5rem)]">
            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              className="h-8 px-2.5 rounded-full bg-black/75 hover:bg-black/90 border border-white/20 text-[11px] font-bold text-white backdrop-blur-md flex items-center gap-1.5"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-400" />
              <span>
                {preset === 'dpad' ? 'Arcade' : preset === 'dual-stick' ? 'Dual-Stick' : 'Mouse/EXE'}
              </span>
              {settingsOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>

            <button
              type="button"
              onClick={() => setTurboMode((v) => !v)}
              title="Reduce touch delay & cut high-DPI GPU lag on phones/laptops"
              className={`h-8 px-2.5 rounded-full border text-[11px] font-bold backdrop-blur-md flex items-center gap-1 transition-colors ${
                turboMode
                  ? 'bg-emerald-600/85 border-emerald-400/50 text-white'
                  : 'bg-black/75 border-white/20 text-slate-300'
              }`}
            >
              <Zap className="w-3 h-3" />
              <span>Turbo</span>
            </button>

            {connectedPadName && (
              <button
                type="button"
                onClick={() => setGamepadMode((m) => (m === 'hybrid' ? 'native' : 'hybrid'))}
                title="Switch between Hybrid (works in every game) and Native controller input"
                className="h-8 px-2.5 rounded-full bg-emerald-950/85 border border-emerald-400/45 text-[11px] font-semibold text-emerald-200 backdrop-blur-md flex items-center gap-1.5"
              >
                <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                <span className="truncate max-w-[135px]">{connectedPadName}</span>
                <span className="text-[10px] text-emerald-300/90 font-mono uppercase">
                  {gamepadMode}
                </span>
              </button>
            )}

            {settingsOpen && (
              <div className="w-full mt-1 p-2 rounded-xl bg-black/85 border border-white/20 backdrop-blur-md flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-slate-400 font-semibold px-1">Layout:</span>
                {(['dpad', 'dual-stick', 'mouse'] as ControlPresetId[]).map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPreset(id)}
                    className={`h-7 px-2.5 rounded-lg font-bold ${
                      preset === id ? 'bg-indigo-600 text-white' : 'bg-white/10 text-slate-300'
                    }`}
                  >
                    {id === 'dpad' ? 'Arcade Pad' : id === 'dual-stick' ? 'Dual-Stick FPS/3D' : 'Trackpad / EXE'}
                  </button>
                ))}

                <span className="text-slate-400 font-semibold px-1 ml-1">Move:</span>
                {(['wasd', 'arrows'] as MoveKeyScheme[]).map((scheme) => (
                  <button
                    key={scheme}
                    type="button"
                    onClick={() => setMoveScheme(scheme)}
                    className={`h-7 px-2.5 rounded-lg font-bold uppercase ${
                      moveScheme === scheme ? 'bg-indigo-600 text-white' : 'bg-white/10 text-slate-300'
                    }`}
                  >
                    {scheme}
                  </button>
                ))}

                <span className="text-slate-400 font-semibold px-1 ml-1">Bluetooth:</span>
                <button
                  type="button"
                  onClick={() => setGamepadMode((m) => (m === 'hybrid' ? 'native' : 'hybrid'))}
                  className="h-7 px-2.5 rounded-lg bg-white/10 text-slate-200 font-semibold"
                >
                  {gamepadMode === 'hybrid'
                    ? 'Hybrid (Controller -> Keys + Native)'
                    : 'Native Pass-Through Only'}
                </button>
              </div>
            )}
          </div>

          {/* Bottom Interactive Controls Layer */}
          <div className="flex items-end justify-between gap-4 pb-[max(0.25rem,env(safe-area-inset-bottom))]">
            {/* Left Side: Smooth Multi-Touch Analog Thumbstick */}
            {preset !== 'mouse' ? (
              <div className="flex flex-col items-center gap-2 pointer-events-auto">
                <div
                  ref={stickBaseRef}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    stickPointerIdRef.current = e.pointerId;
                    try {
                      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                    applyStickDelta(e.clientX, e.clientY);
                  }}
                  onPointerMove={(e) => {
                    if (stickPointerIdRef.current !== e.pointerId) return;
                    e.preventDefault();
                    applyStickDelta(e.clientX, e.clientY);
                  }}
                  onPointerUp={(e) => {
                    if (stickPointerIdRef.current === e.pointerId) releaseStick();
                  }}
                  onPointerCancel={(e) => {
                    if (stickPointerIdRef.current === e.pointerId) releaseStick();
                  }}
                  style={{ touchAction: 'none' }}
                  className="relative w-32 h-32 sm:w-36 sm:h-36 rounded-full bg-black/45 border-2 border-white/25 backdrop-blur-sm flex items-center justify-center shadow-xl"
                >
                  <span className="absolute top-2 text-[10px] font-bold text-white/45 pointer-events-none">
                    {moveScheme === 'wasd' ? 'W' : '▲'}
                  </span>
                  <span className="absolute bottom-2 text-[10px] font-bold text-white/45 pointer-events-none">
                    {moveScheme === 'wasd' ? 'S' : '▼'}
                  </span>
                  <span className="absolute left-2.5 text-[10px] font-bold text-white/45 pointer-events-none">
                    {moveScheme === 'wasd' ? 'A' : '◀'}
                  </span>
                  <span className="absolute right-2.5 text-[10px] font-bold text-white/45 pointer-events-none">
                    {moveScheme === 'wasd' ? 'D' : '▶'}
                  </span>
                  <div
                    style={{
                      transform: `translate3d(${stickOffset.x}px, ${stickOffset.y}px, 0)`,
                    }}
                    className="w-14 h-14 rounded-full bg-white/30 border-2 border-white/70 shadow-lg pointer-events-none"
                  />
                </div>
              </div>
            ) : (
              /* Mouse/EXE mode left utility cluster */
              <div className="flex flex-col gap-2 pointer-events-auto">
                <div className="flex items-center gap-2">
                  <TouchKeyButton
                    label="ESC"
                    binding={KEY_DEFS.Escape}
                    className="h-10 px-3.5 rounded-xl bg-black/65 border border-white/25 text-xs font-bold text-white backdrop-blur-sm"
                  />
                  <TouchKeyButton
                    label="ENTER"
                    binding={KEY_DEFS.Enter}
                    className="h-10 px-3.5 rounded-xl bg-indigo-600/80 border border-indigo-400/50 text-xs font-bold text-white backdrop-blur-sm"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <TouchMouseButton
                    label="Left Click"
                    button={0}
                    className="h-12 px-4 rounded-xl bg-white/20 border border-white/35 text-xs font-bold text-white backdrop-blur-sm"
                  />
                  <TouchMouseButton
                    label="Right Click"
                    button={2}
                    className="h-12 px-4 rounded-xl bg-black/65 border border-white/25 text-xs font-bold text-white backdrop-blur-sm"
                  />
                </div>
              </div>
            )}

            {/* Center Slim Menu Buttons */}
            <div className="hidden sm:flex items-center gap-2 pointer-events-auto mb-1">
              <TouchKeyButton
                label="TAB"
                binding={KEY_DEFS.Tab}
                className="h-8 px-3 rounded-full bg-black/60 border border-white/20 text-[10px] font-bold text-white/90"
              />
              <TouchKeyButton
                label="START"
                binding={KEY_DEFS.Enter}
                className="h-8 px-3.5 rounded-full bg-black/60 border border-white/20 text-[10px] font-bold text-white/90"
              />
            </div>

            {/* Right Side: Preset-specific Action Controls */}
            {preset === 'dpad' && (
              <div className="pointer-events-auto flex flex-col items-end gap-2">
                <div className="flex items-center gap-2">
                  <TouchKeyButton
                    label="SHIFT"
                    binding={KEY_DEFS.ShiftLeft}
                    className="h-8 px-3 rounded-full bg-black/65 border border-white/25 text-[10px] font-bold text-white backdrop-blur-sm"
                  />
                  <TouchKeyButton
                    label="ENTER"
                    binding={KEY_DEFS.Enter}
                    className="h-8 px-3 rounded-full bg-black/65 border border-white/25 text-[10px] font-bold text-white backdrop-blur-sm sm:hidden"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2 items-center">
                  <div />
                  <TouchKeyButton
                    label="Y"
                    binding={KEY_DEFS.KeyR}
                    className="w-12 h-12 rounded-full bg-amber-500/35 border-2 border-amber-300/70 text-sm font-extrabold text-white backdrop-blur-sm shadow-lg"
                  />
                  <div />
                  <TouchKeyButton
                    label="X"
                    binding={KEY_DEFS.KeyZ}
                    className="w-12 h-12 rounded-full bg-sky-500/35 border-2 border-sky-300/70 text-sm font-extrabold text-white backdrop-blur-sm shadow-lg"
                  />
                  <div />
                  <TouchKeyButton
                    label="B"
                    binding={KEY_DEFS.KeyX}
                    className="w-12 h-12 rounded-full bg-rose-500/35 border-2 border-rose-300/70 text-sm font-extrabold text-white backdrop-blur-sm shadow-lg"
                  />
                  <div />
                  <TouchKeyButton
                    label="A"
                    binding={KEY_DEFS.Space}
                    className="w-14 h-14 rounded-full bg-emerald-500/40 border-2 border-emerald-300/80 text-base font-extrabold text-white backdrop-blur-sm shadow-lg"
                  />
                  <div />
                </div>
              </div>
            )}

            {preset === 'dual-stick' && (
              <div className="pointer-events-auto flex flex-col items-end gap-2">
                <div className="flex items-center gap-1.5">
                  <TouchKeyButton
                    label="E"
                    binding={KEY_DEFS.KeyE}
                    className="w-10 h-10 rounded-full bg-black/65 border border-white/25 text-xs font-extrabold text-white backdrop-blur-sm"
                  />
                  <TouchKeyButton
                    label="R"
                    binding={KEY_DEFS.KeyR}
                    className="w-10 h-10 rounded-full bg-black/65 border border-white/25 text-xs font-extrabold text-white backdrop-blur-sm"
                  />
                  <TouchKeyButton
                    label="JUMP"
                    binding={KEY_DEFS.Space}
                    className="h-10 px-3.5 rounded-full bg-emerald-600/75 border border-emerald-300/70 text-xs font-extrabold text-white backdrop-blur-sm"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <TouchMouseButton
                    label="FIRE"
                    button={0}
                    className="w-14 h-14 rounded-full bg-rose-600/65 border-2 border-rose-300/80 text-xs font-extrabold text-white backdrop-blur-sm shadow-lg"
                  />
                  <div
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      lookPointerRef.current = { id: e.pointerId, lastX: e.clientX, lastY: e.clientY };
                      try {
                        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                      } catch {
                        // ignore
                      }
                    }}
                    onPointerMove={(e) => {
                      if (!lookPointerRef.current || lookPointerRef.current.id !== e.pointerId) return;
                      e.preventDefault();
                      const dx = Math.round((e.clientX - lookPointerRef.current.lastX) * 1.45);
                      const dy = Math.round((e.clientY - lookPointerRef.current.lastY) * 1.45);
                      lookPointerRef.current.lastX = e.clientX;
                      lookPointerRef.current.lastY = e.clientY;
                      dispatchIframeMouseMove(iframeRef.current, dx, dy, virtualCursorRef.current);
                    }}
                    onPointerUp={(e) => {
                      if (lookPointerRef.current?.id === e.pointerId) lookPointerRef.current = null;
                    }}
                    onPointerCancel={(e) => {
                      if (lookPointerRef.current?.id === e.pointerId) lookPointerRef.current = null;
                    }}
                    style={{ touchAction: 'none' }}
                    className="w-28 h-28 rounded-2xl bg-black/45 border-2 border-white/25 backdrop-blur-sm flex items-center justify-center text-[11px] font-bold text-white/70 shadow-xl"
                  >
                    AIM PAD
                  </div>
                </div>
              </div>
            )}

            {preset === 'mouse' && (
              <div
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  lookPointerRef.current = { id: e.pointerId, lastX: e.clientX, lastY: e.clientY };
                  try {
                    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                }}
                onPointerMove={(e) => {
                  if (!lookPointerRef.current || lookPointerRef.current.id !== e.pointerId) return;
                  e.preventDefault();
                  const dx = Math.round((e.clientX - lookPointerRef.current.lastX) * 1.35);
                  const dy = Math.round((e.clientY - lookPointerRef.current.lastY) * 1.35);
                  lookPointerRef.current.lastX = e.clientX;
                  lookPointerRef.current.lastY = e.clientY;
                  dispatchIframeMouseMove(iframeRef.current, dx, dy, virtualCursorRef.current);
                }}
                onPointerUp={(e) => {
                  if (lookPointerRef.current?.id === e.pointerId) lookPointerRef.current = null;
                }}
                onPointerCancel={(e) => {
                  if (lookPointerRef.current?.id === e.pointerId) lookPointerRef.current = null;
                }}
                style={{ touchAction: 'none' }}
                className="pointer-events-auto w-44 h-32 rounded-2xl bg-black/55 border-2 border-white/25 backdrop-blur-sm flex flex-col items-center justify-center gap-1 text-white/75 shadow-xl"
              >
                <MousePointer2 className="w-5 h-5 text-indigo-300" />
                <span className="text-[11px] font-bold">Touch Trackpad</span>
                <span className="text-[10px] text-white/50">Drag to move EXE cursor</span>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
