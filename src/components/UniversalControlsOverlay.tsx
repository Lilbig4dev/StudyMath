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
  sendResumeAudioToIframe,
  type ControlPresetId,
  type FireKeyMode,
  type GamepadBridgeMode,
  type KeyBinding,
  type MoveKeyScheme,
  type VirtualCursorState,
} from '../utils/universalControls';

interface UniversalControlsOverlayProps {
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  isFullscreen: boolean;
  defaultPreset?: ControlPresetId;
  defaultMoveScheme?: MoveKeyScheme;
  defaultTurnMode?: 'yaw-only' | 'pitch-yaw';
  defaultFireMode?: FireKeyMode;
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
  defaultTurnMode = 'yaw-only',
  defaultFireMode = 'lmb',
  showPanel,
  onTogglePanel,
  showFullscreenTrigger = true,
}) => {
  const [preset, setPreset] = useState<ControlPresetId>(defaultPreset);
  const [moveScheme, setMoveScheme] = useState<MoveKeyScheme>(defaultMoveScheme);
  const [turnMode, setTurnMode] = useState<'yaw-only' | 'pitch-yaw'>(defaultTurnMode);
  const [fireMode, setFireMode] = useState<FireKeyMode>(defaultFireMode);
  const [gamepadMode, setGamepadMode] = useState<GamepadBridgeMode>('hybrid');
  const [lookSpeed, setLookSpeed] = useState<number>(1.2);
  const [isTouchEnv] = useState<boolean>(() => detectTouchDevice());
  const [touchLookEnabled, setTouchLookEnabled] = useState<boolean>(() => detectTouchDevice());
  const [turboMode, setTurboMode] = useState<boolean>(() => detectTouchDevice());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [connectedPadName, setConnectedPadName] = useState<string | null>(null);

  // Sync defaults when launching a different game/runner type
  useEffect(() => {
    setPreset(defaultPreset);
  }, [defaultPreset]);

  useEffect(() => {
    setMoveScheme(defaultMoveScheme);
  }, [defaultMoveScheme]);

  useEffect(() => {
    setTurnMode(defaultTurnMode);
  }, [defaultTurnMode]);

  useEffect(() => {
    setFireMode(defaultFireMode);
  }, [defaultFireMode]);

  // Visual knob offset for smooth 60/120fps touch joysticks
  const [stickOffset, setStickOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const stickBaseRef = useRef<HTMLDivElement | null>(null);
  const stickPointerIdRef = useRef<number | null>(null);

  // Dedicated Right Joystick for Turning / Looking ONLY (never moves character)
  const [rightStickOffset, setRightStickOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const rightStickBaseRef = useRef<HTMLDivElement | null>(null);
  const rightStickPointerIdRef = useRef<number | null>(null);
  const rightStickDeltaRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });

  const lookPointerRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    downAt: number;
    moved: boolean;
  } | null>(null);

  // Track active virtual keys & mouse buttons cleanly in refs to avoid stuck/spamming inputs
  const touchHeldKeysRef = useRef<Map<string, KeyBinding>>(new Map());
  const touchHeldMouseRef = useRef<Set<number>>(new Set());
  const padHeldKeysRef = useRef<Map<string, KeyBinding>>(new Map());
  const padHeldMouseRef = useRef<Set<number>>(new Set());
  const virtualCursorRef = useRef<VirtualCursorState>({ x: 0, y: 0, buttonsMask: 0 });

  const presetRef = useRef(preset);
  const moveSchemeRef = useRef(moveScheme);
  const turnModeRef = useRef(turnMode);
  const fireModeRef = useRef(fireMode);
  const gamepadModeRef = useRef(gamepadMode);
  const lookSpeedRef = useRef(lookSpeed);
  const turboModeRef = useRef(turboMode);

  useEffect(() => {
    presetRef.current = preset;
  }, [preset]);

  useEffect(() => {
    moveSchemeRef.current = moveScheme;
  }, [moveScheme]);

  useEffect(() => {
    turnModeRef.current = turnMode;
  }, [turnMode]);

  useEffect(() => {
    fireModeRef.current = fireMode;
  }, [fireMode]);

  useEffect(() => {
    gamepadModeRef.current = gamepadMode;
  }, [gamepadMode]);

  useEffect(() => {
    lookSpeedRef.current = lookSpeed;
  }, [lookSpeed]);

  useEffect(() => {
    turboModeRef.current = turboMode;
    sendPerfModeToIframe(iframeRef.current, turboMode);
  }, [turboMode, iframeRef]);

  const setTouchKey = (binding: KeyBinding, active: boolean) => {
    const held = touchHeldKeysRef.current;
    const isCurrentlyHeld = held.has(binding.code);
    if (active && !isCurrentlyHeld) {
      held.set(binding.code, binding);
      dispatchIframeKey(iframeRef.current, binding, true);
      sendResumeAudioToIframe(iframeRef.current);
    } else if (!active && isCurrentlyHeld) {
      held.delete(binding.code);
      dispatchIframeKey(iframeRef.current, binding, false);
    }
  };

  const setTouchMouse = (button: number, active: boolean, emitClickOnUp = false) => {
    const held = touchHeldMouseRef.current;
    const isCurrentlyHeld = held.has(button);
    if (active && !isCurrentlyHeld) {
      held.add(button);
      dispatchIframeMouseButton(iframeRef.current, button, true, virtualCursorRef.current, {
        emitClick: false,
      });
      sendResumeAudioToIframe(iframeRef.current);
    } else if (!active && isCurrentlyHeld) {
      held.delete(button);
      dispatchIframeMouseButton(iframeRef.current, button, false, virtualCursorRef.current, {
        emitClick: emitClickOnUp,
      });
    }
  };

  const releaseAllTouchInputs = () => {
    touchHeldKeysRef.current.forEach((binding) => {
      dispatchIframeKey(iframeRef.current, binding, false);
    });
    touchHeldKeysRef.current.clear();
    touchHeldMouseRef.current.forEach((btn) => {
      dispatchIframeMouseButton(iframeRef.current, btn, false, virtualCursorRef.current, {
        emitClick: false,
      });
    });
    touchHeldMouseRef.current.clear();
    virtualCursorRef.current.buttonsMask = 0;
    stickPointerIdRef.current = null;
    rightStickPointerIdRef.current = null;
    rightStickDeltaRef.current = { dx: 0, dy: 0 };
    lookPointerRef.current = null;
    setStickOffset({ x: 0, y: 0 });
    setRightStickOffset({ x: 0, y: 0 });
  };

  useEffect(() => {
    if (!showPanel) {
      releaseAllTouchInputs();
    }
  }, [showPanel]);

  // Safety cleanup on window blur / visibility change / unmount so mouse/fire never gets stuck
  useEffect(() => {
    const onGlobalRelease = () => {
      releaseAllTouchInputs();
      if (padHeldKeysRef.current.size > 0) {
        padHeldKeysRef.current.forEach((binding) => {
          dispatchIframeKey(iframeRef.current, binding, false);
        });
        padHeldKeysRef.current.clear();
      }
      if (padHeldMouseRef.current.size > 0) {
        padHeldMouseRef.current.forEach((btn) => {
          dispatchIframeMouseButton(iframeRef.current, btn, false, virtualCursorRef.current, {
            emitClick: false,
          });
        });
        padHeldMouseRef.current.clear();
      }
      virtualCursorRef.current.buttonsMask = 0;
    };
    const onVisibility = () => {
      if (document.hidden) onGlobalRelease();
    };
    window.addEventListener('blur', onGlobalRelease);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('gamepaddisconnected', onGlobalRelease);
    return () => {
      window.removeEventListener('blur', onGlobalRelease);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('gamepaddisconnected', onGlobalRelease);
      onGlobalRelease();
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
      touchHeldMouseRef.current.clear();
      virtualCursorRef.current.buttonsMask = 0;
      rightStickDeltaRef.current = { dx: 0, dy: 0 };
      lastDocKeyRef.current = '';
      lastDocObjRef.current = null;
      sendPerfModeToIframe(iframeRef.current, turboModeRef.current);
      sendResumeAudioToIframe(iframeRef.current);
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

  // Real-time 60/120Hz rAF loop for on-screen touch Right Joystick + Bluetooth Gamepad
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
      if (found) {
        sendResumeAudioToIframe(iframeRef.current);
      }
    };

    syncConnectedName();
    window.addEventListener('gamepadconnected', syncConnectedName);
    window.addEventListener('gamepaddisconnected', syncConnectedName);

    let rafId = 0;
    let audioWakeTick = 0;
    const poll = () => {
      // 1. Process continuous camera rotation from Touch Right Joystick (if active)
      if (rightStickPointerIdRef.current !== null) {
        const isYawOnly = presetRef.current !== 'mouse' && turnModeRef.current === 'yaw-only';
        const rdx = rightStickDeltaRef.current.dx;
        const rdy = isYawOnly ? 0 : rightStickDeltaRef.current.dy;
        if (rdx !== 0 || rdy !== 0) {
          dispatchIframeMouseMove(iframeRef.current, rdx, rdy, virtualCursorRef.current, {
            horizontalTurnOnly: isYawOnly,
            wrapCursor: presetRef.current !== 'mouse',
          });
        }
      }

      // 2. Process Bluetooth / USB Gamepad input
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
              virtualCursorRef.current.buttonsMask = 0;
              sendPerfModeToIframe(iframeRef.current, turboModeRef.current);
              sendResumeAudioToIframe(iframeRef.current);
            }
          }
          if (stateKey === 'loading') docReady = false;
        } else {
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
          const isYawOnly = turnModeRef.current === 'yaw-only';
          const snap = mapGamepadStateToActions(activePad, {
            moveScheme: moveSchemeRef.current,
            lookSensitivity: Math.round(14 * lookSpeedRef.current),
            prevHeldMouse: padHeldMouseRef.current,
            horizontalTurnOnly: isYawOnly,
            fireMode: fireModeRef.current,
          });
          const nextKeys = new Map<string, KeyBinding>();
          for (const k of snap.heldKeys) nextKeys.set(k.code, k);

          let hadNewInput = false;

          // Diff movement & action key releases (Left Stick / Face Buttons)
          padHeldKeysRef.current.forEach((binding, code) => {
            if (!nextKeys.has(code)) {
              padHeldKeysRef.current.delete(code);
              dispatchIframeKey(iframeRef.current, binding, false);
            }
          });
          // Diff movement & action key presses (Left Stick ONLY moves, never turns)
          nextKeys.forEach((binding, code) => {
            if (!padHeldKeysRef.current.has(code)) {
              if (dispatchIframeKey(iframeRef.current, binding, true)) {
                padHeldKeysRef.current.set(code, binding);
                hadNewInput = true;
              }
            }
          });

          // Diff R2 / Trigger Shoot & Aim Mouse Clicks cleanly:
          // Immediately releases upon trigger release so weapons NEVER auto-spam
          const nextMouse = new Set<number>(snap.mouseButtons);
          padHeldMouseRef.current.forEach((btn) => {
            if (!nextMouse.has(btn)) {
              padHeldMouseRef.current.delete(btn);
              dispatchIframeMouseButton(iframeRef.current, btn, false, virtualCursorRef.current, {
                emitClick: false,
              });
            }
          });
          nextMouse.forEach((btn) => {
            if (!padHeldMouseRef.current.has(btn)) {
              if (
                dispatchIframeMouseButton(iframeRef.current, btn, true, virtualCursorRef.current, {
                  emitClick: false,
                })
              ) {
                padHeldMouseRef.current.add(btn);
                hadNewInput = true;
              }
            }
          });

          // Right Stick: Camera Turn / Look ONLY (never sends movement keys, clamps dy=0 in yaw-only mode)
          if (snap.lookDx !== 0 || snap.lookDy !== 0) {
            dispatchIframeMouseMove(iframeRef.current, snap.lookDx, snap.lookDy, virtualCursorRef.current, {
              horizontalTurnOnly: isYawOnly,
              wrapCursor: true,
            });
          }

          if (hadNewInput && audioWakeTick++ % 8 === 0) {
            sendResumeAudioToIframe(iframeRef.current);
          }
        } else if (padHeldKeysRef.current.size > 0 || padHeldMouseRef.current.size > 0) {
          padHeldKeysRef.current.forEach((binding) => {
            dispatchIframeKey(iframeRef.current, binding, false);
          });
          padHeldKeysRef.current.clear();
          padHeldMouseRef.current.forEach((btn) => {
            dispatchIframeMouseButton(iframeRef.current, btn, false, virtualCursorRef.current, {
              emitClick: false,
            });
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

  // Smooth Left-Thumb Analog Movement Joystick (STRICTLY MOVES, NEVER TURNS)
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
    const thresh = 0.22;
    const scheme = moveSchemeRef.current;
    const up = normY < -thresh;
    const down = normY > thresh;
    const left = normX < -thresh;
    const right = normX > thresh;

    if (scheme === 'strafe') {
      // Universal Move-Only (modern WASD + classic DOOM/DOS strafe):
      // NEVER sends ArrowLeft / ArrowRight so Left Joystick strictly moves and NEVER turns!
      setTouchKey(KEY_DEFS.KeyW, up);
      setTouchKey(KEY_DEFS.ArrowUp, up);
      setTouchKey(KEY_DEFS.KeyS, down);
      setTouchKey(KEY_DEFS.ArrowDown, down);
      setTouchKey(KEY_DEFS.KeyA, left);
      setTouchKey(KEY_DEFS.Comma, left);
      setTouchKey(KEY_DEFS.KeyD, right);
      setTouchKey(KEY_DEFS.Period, right);
      setTouchKey(KEY_DEFS.ArrowLeft, false);
      setTouchKey(KEY_DEFS.ArrowRight, false);
    } else if (scheme === 'arrows') {
      setTouchKey(KEY_DEFS.ArrowUp, up);
      setTouchKey(KEY_DEFS.ArrowDown, down);
      setTouchKey(KEY_DEFS.ArrowLeft, left);
      setTouchKey(KEY_DEFS.ArrowRight, right);
      setTouchKey(KEY_DEFS.KeyW, false);
      setTouchKey(KEY_DEFS.KeyS, false);
      setTouchKey(KEY_DEFS.KeyA, false);
      setTouchKey(KEY_DEFS.KeyD, false);
      setTouchKey(KEY_DEFS.Comma, false);
      setTouchKey(KEY_DEFS.Period, false);
    } else {
      setTouchKey(KEY_DEFS.KeyW, up);
      setTouchKey(KEY_DEFS.KeyS, down);
      setTouchKey(KEY_DEFS.KeyA, left);
      setTouchKey(KEY_DEFS.KeyD, right);
      setTouchKey(KEY_DEFS.ArrowUp, false);
      setTouchKey(KEY_DEFS.ArrowDown, false);
      setTouchKey(KEY_DEFS.ArrowLeft, false);
      setTouchKey(KEY_DEFS.ArrowRight, false);
      setTouchKey(KEY_DEFS.Comma, false);
      setTouchKey(KEY_DEFS.Period, false);
    }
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
    setTouchKey(KEY_DEFS.Comma, false);
    setTouchKey(KEY_DEFS.Period, false);
  };

  // Smooth Right-Thumb Analog Turn / Look Joystick (STRICTLY TURNS, NEVER MOVES)
  const applyRightStickDelta = (clientX: number, clientY: number) => {
    const base = rightStickBaseRef.current;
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
    setRightStickOffset({ x: dx, y: dy });

    const normX = dx / maxRadius;
    const normY = dy / maxRadius;
    const deadzone = 0.15;
    const mag = Math.hypot(normX, normY);
    const isYawOnly = presetRef.current !== 'mouse' && turnModeRef.current === 'yaw-only';

    if (mag > deadzone) {
      const scale = ((mag - deadzone) / (1 - deadzone)) / mag;
      const speed = 12 * lookSpeedRef.current;
      rightStickDeltaRef.current = {
        dx: Math.round(normX * scale * speed),
        dy: isYawOnly ? 0 : Math.round(normY * scale * speed),
      };
    } else {
      rightStickDeltaRef.current = { dx: 0, dy: 0 };
    }
    sendResumeAudioToIframe(iframeRef.current);
  };

  const releaseRightStick = () => {
    rightStickPointerIdRef.current = null;
    rightStickDeltaRef.current = { dx: 0, dy: 0 };
    setRightStickOffset({ x: 0, y: 0 });
  };

  const TouchKeyButton: React.FC<{
    label: string;
    binding: KeyBinding;
    className?: string;
  }> = ({ label, binding, className = '' }) => {
    const activePointerRef = useRef<number | null>(null);
    const release = () => {
      if (activePointerRef.current !== null) {
        activePointerRef.current = null;
        setTouchKey(binding, false);
      }
    };
    return (
      <button
        type="button"
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          activePointerRef.current = e.pointerId;
          try {
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
          setTouchKey(binding, true);
        }}
        onPointerUp={(e) => {
          e.preventDefault();
          e.stopPropagation();
          release();
        }}
        onPointerCancel={release}
        onLostPointerCapture={release}
        style={{ touchAction: 'none' }}
        className={`select-none active:scale-95 transition-transform ${className}`}
      >
        {label}
      </button>
    );
  };

  const TouchMouseButton: React.FC<{
    label: string;
    button: number;
    emitClickOnTap?: boolean;
    mirrorCtrlForDoom?: boolean;
    className?: string;
  }> = ({ label, button, emitClickOnTap = false, mirrorCtrlForDoom = false, className = '' }) => {
    const activePointerRef = useRef<number | null>(null);
    const release = () => {
      if (activePointerRef.current !== null) {
        activePointerRef.current = null;
        setTouchMouse(button, false, emitClickOnTap);
        if (mirrorCtrlForDoom && fireModeRef.current === 'lmb-ctrl') {
          setTouchKey(KEY_DEFS.ControlLeft, false);
        }
      }
    };
    return (
      <button
        type="button"
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (activePointerRef.current !== null) return;
          activePointerRef.current = e.pointerId;
          try {
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
          setTouchMouse(button, true, false);
          if (mirrorCtrlForDoom && fireModeRef.current === 'lmb-ctrl') {
            setTouchKey(KEY_DEFS.ControlLeft, true);
          }
        }}
        onPointerUp={(e) => {
          e.preventDefault();
          e.stopPropagation();
          release();
        }}
        onPointerCancel={release}
        onLostPointerCapture={release}
        style={{ touchAction: 'none' }}
        className={`select-none active:scale-95 transition-transform ${className}`}
      >
        {label}
      </button>
    );
  };

  const handleScreenLookDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Never hijack real desktop mouse clicks — let them reach the game canvas natively
    if (e.pointerType === 'mouse' && !isTouchEnv) return;
    e.preventDefault();
    if (lookPointerRef.current) return;
    lookPointerRef.current = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      downAt: Date.now(),
      moved: false,
    };
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    sendResumeAudioToIframe(iframeRef.current);
  };

  const handleScreenLookMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const ptr = lookPointerRef.current;
    if (!ptr || ptr.id !== e.pointerId) return;
    e.preventDefault();
    if (!ptr.moved && Math.hypot(e.clientX - ptr.startX, e.clientY - ptr.startY) > 6) {
      ptr.moved = true;
    }
    const isYawOnly = presetRef.current !== 'mouse' && turnModeRef.current === 'yaw-only';
    const mult = 1.35 * lookSpeedRef.current;
    const dx = Math.round((e.clientX - ptr.lastX) * mult);
    const dy = isYawOnly ? 0 : Math.round((e.clientY - ptr.lastY) * mult);
    ptr.lastX = e.clientX;
    ptr.lastY = e.clientY;
    if (dx !== 0 || dy !== 0) {
      dispatchIframeMouseMove(iframeRef.current, dx, dy, virtualCursorRef.current, {
        horizontalTurnOnly: isYawOnly,
        wrapCursor: presetRef.current !== 'mouse',
      });
    }
  };

  const handleScreenLookEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const ptr = lookPointerRef.current;
    if (!ptr || ptr.id !== e.pointerId) return;
    lookPointerRef.current = null;
    // Quick clean tap (without drag) on Mouse/EXE screen performs a single clean left click
    if (preset === 'mouse' && !ptr.moved && Date.now() - ptr.downAt < 240) {
      dispatchIframeMouseButton(iframeRef.current, 0, true, virtualCursorRef.current, {
        emitClick: false,
      });
      window.setTimeout(() => {
        dispatchIframeMouseButton(iframeRef.current, 0, false, virtualCursorRef.current, {
          emitClick: false,
        });
      }, 28);
    }
  };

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
          {/* Full-screen Swipe-to-Turn / Mouse Trackpad background layer (touch-only by default so desktop clicks hit the game cleanly) */}
          {touchLookEnabled && (preset === 'dual-stick' || preset === 'mouse') && (
            <div
              data-testid="screen-look-surface"
              onPointerDown={handleScreenLookDown}
              onPointerMove={handleScreenLookMove}
              onPointerUp={handleScreenLookEnd}
              onPointerCancel={handleScreenLookEnd}
              onLostPointerCapture={handleScreenLookEnd}
              onContextMenu={(e) => e.preventDefault()}
              style={{ touchAction: 'none' }}
              className="absolute inset-0 z-0 pointer-events-auto bg-transparent"
              aria-label="Touch screen drag to look or move cursor"
            />
          )}

          {/* Top Compact Controls Bar */}
          <div className="relative z-10 flex flex-wrap items-center gap-1.5 pointer-events-auto max-w-[calc(100%-6.5rem)]">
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
              onClick={() => setTurnMode((m) => (m === 'yaw-only' ? 'pitch-yaw' : 'yaw-only'))}
              title={
                turnMode === 'yaw-only'
                  ? 'Right Stick: Turn Only (horizontal yaw — stops DOOM/DOS from walking forward/back when turning)'
                  : 'Right Stick: Full 3D Look (yaw + pitch)'
              }
              className={`h-8 px-2.5 rounded-full border text-[11px] font-bold backdrop-blur-md transition-colors ${
                turnMode === 'yaw-only'
                  ? 'bg-indigo-600/85 border-indigo-400/55 text-white'
                  : 'bg-black/75 border-white/20 text-slate-300'
              }`}
            >
              {turnMode === 'yaw-only' ? 'Turn: Only' : 'Turn: 3D'}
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
                title="Switch between Hybrid (Left Stick Move • Right Stick Turn • R2 Shoot) and Native input"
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
                    {id === 'dpad' ? 'Arcade Pad' : id === 'dual-stick' ? 'Dual-Stick FPS/3D' : 'Mouse / EXE'}
                  </button>
                ))}

                <span className="text-slate-400 font-semibold px-1 ml-1">L-Stick:</span>
                {([
                  { id: 'strafe', label: 'Move/Strafe (DOOM+WASD)' },
                  { id: 'wasd', label: 'WASD' },
                  { id: 'arrows', label: 'Arrows' },
                ] as { id: MoveKeyScheme; label: string }[]).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMoveScheme(opt.id)}
                    className={`h-7 px-2.5 rounded-lg font-bold ${
                      moveScheme === opt.id ? 'bg-indigo-600 text-white' : 'bg-white/10 text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}

                <span className="text-slate-400 font-semibold px-1 ml-1">R-Stick:</span>
                <button
                  type="button"
                  onClick={() => setTurnMode('yaw-only')}
                  className={`h-7 px-2.5 rounded-lg font-bold ${
                    turnMode === 'yaw-only' ? 'bg-indigo-600 text-white' : 'bg-white/10 text-slate-300'
                  }`}
                >
                  Turn Only (No Move)
                </button>
                <button
                  type="button"
                  onClick={() => setTurnMode('pitch-yaw')}
                  className={`h-7 px-2.5 rounded-lg font-bold ${
                    turnMode === 'pitch-yaw' ? 'bg-indigo-600 text-white' : 'bg-white/10 text-slate-300'
                  }`}
                >
                  Full 3D Look
                </button>

                <span className="text-slate-400 font-semibold px-1 ml-1">Fire:</span>
                <button
                  type="button"
                  onClick={() => setFireMode('lmb')}
                  className={`h-7 px-2.5 rounded-lg font-bold ${
                    fireMode === 'lmb' ? 'bg-rose-600 text-white' : 'bg-white/10 text-slate-300'
                  }`}
                >
                  LMB
                </button>
                <button
                  type="button"
                  onClick={() => setFireMode('lmb-ctrl')}
                  className={`h-7 px-2.5 rounded-lg font-bold ${
                    fireMode === 'lmb-ctrl' ? 'bg-rose-600 text-white' : 'bg-white/10 text-slate-300'
                  }`}
                >
                  LMB + Ctrl (DOOM)
                </button>

                <span className="text-slate-400 font-semibold px-1 ml-1">Turn Speed:</span>
                {[
                  { label: '0.8x', val: 0.8 },
                  { label: '1.2x', val: 1.2 },
                  { label: '1.8x', val: 1.8 },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setLookSpeed(opt.val)}
                    className={`h-7 px-2 rounded-lg font-bold ${
                      lookSpeed === opt.val ? 'bg-indigo-600 text-white' : 'bg-white/10 text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}

                <button
                  type="button"
                  onClick={() => setTouchLookEnabled((v) => !v)}
                  className={`h-7 px-2.5 rounded-lg font-bold ${
                    touchLookEnabled ? 'bg-emerald-600 text-white' : 'bg-white/10 text-slate-300'
                  }`}
                >
                  Touch Drag: {touchLookEnabled ? 'On' : 'Off'}
                </button>

                <span className="text-slate-400 font-semibold px-1 ml-1">Bluetooth:</span>
                <button
                  type="button"
                  onClick={() => setGamepadMode((m) => (m === 'hybrid' ? 'native' : 'hybrid'))}
                  className="h-7 px-2.5 rounded-lg bg-white/10 text-slate-200 font-semibold"
                >
                  {gamepadMode === 'hybrid'
                    ? 'Hybrid (L-Stick Move • R-Stick Turn • R2 Shoot)'
                    : 'Native Pass-Through Only'}
                </button>
              </div>
            )}
          </div>

          {/* Bottom Interactive Controls Layer */}
          <div className="relative z-10 flex items-end justify-between gap-4 pb-[max(0.25rem,env(safe-area-inset-bottom))]">
            {/* Left Side: Dedicated Analog Movement Joystick (MOVE ONLY) */}
            <div className="flex flex-col items-start gap-2 pointer-events-auto">
              {preset === 'mouse' && (
                <div className="flex items-center gap-1.5">
                  <TouchKeyButton
                    label="ESC"
                    binding={KEY_DEFS.Escape}
                    className="h-8 px-2.5 rounded-lg bg-black/65 border border-white/25 text-[10px] font-bold text-white backdrop-blur-sm"
                  />
                  <TouchKeyButton
                    label="ENTER"
                    binding={KEY_DEFS.Enter}
                    className="h-8 px-2.5 rounded-lg bg-indigo-600/80 border border-indigo-400/50 text-[10px] font-bold text-white backdrop-blur-sm"
                  />
                </div>
              )}
              <div
                ref={stickBaseRef}
                data-testid="touch-left-joystick"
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
                  e.stopPropagation();
                  applyStickDelta(e.clientX, e.clientY);
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  if (stickPointerIdRef.current === e.pointerId) releaseStick();
                }}
                onPointerCancel={(e) => {
                  e.stopPropagation();
                  if (stickPointerIdRef.current === e.pointerId) releaseStick();
                }}
                onLostPointerCapture={() => releaseStick()}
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
                <span className="absolute inset-0 flex items-center justify-center text-[9px] font-mono tracking-wider font-bold text-white/25 pointer-events-none">
                  MOVE
                </span>
                <div
                  style={{
                    transform: `translate3d(${stickOffset.x}px, ${stickOffset.y}px, 0)`,
                  }}
                  className="w-14 h-14 rounded-full bg-white/30 border-2 border-white/70 shadow-lg pointer-events-none"
                />
              </div>
            </div>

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
              <div className="pointer-events-auto flex items-end gap-3">
                {/* Action buttons cluster: E, R, JUMP, AIM, FIRE */}
                <div className="flex flex-col items-end gap-2">
                  <div className="flex items-center gap-1.5">
                    <TouchKeyButton
                      label="E"
                      binding={KEY_DEFS.KeyE}
                      className="w-9 h-9 rounded-full bg-black/65 border border-white/25 text-xs font-extrabold text-white backdrop-blur-sm"
                    />
                    <TouchKeyButton
                      label="R"
                      binding={KEY_DEFS.KeyR}
                      className="w-9 h-9 rounded-full bg-black/65 border border-white/25 text-xs font-extrabold text-white backdrop-blur-sm"
                    />
                    <TouchKeyButton
                      label="JUMP"
                      binding={KEY_DEFS.Space}
                      className="h-9 px-3 rounded-full bg-emerald-600/75 border border-emerald-300/70 text-[11px] font-extrabold text-white backdrop-blur-sm"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <TouchMouseButton
                      label="AIM"
                      button={2}
                      className="w-11 h-11 rounded-full bg-black/65 border border-white/30 text-[11px] font-extrabold text-white backdrop-blur-sm"
                    />
                    <TouchMouseButton
                      label="FIRE"
                      button={0}
                      emitClickOnTap={false}
                      mirrorCtrlForDoom
                      className="h-12 px-4 rounded-2xl bg-rose-600/85 border-2 border-rose-300/85 text-xs font-extrabold text-white backdrop-blur-sm shadow-lg"
                    />
                  </div>
                </div>

                {/* Dedicated Touch Right Joystick: TURN / LOOK ONLY (never moves character) */}
                <div
                  ref={rightStickBaseRef}
                  data-testid="touch-right-joystick"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    rightStickPointerIdRef.current = e.pointerId;
                    try {
                      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                    applyRightStickDelta(e.clientX, e.clientY);
                  }}
                  onPointerMove={(e) => {
                    if (rightStickPointerIdRef.current !== e.pointerId) return;
                    e.preventDefault();
                    e.stopPropagation();
                    applyRightStickDelta(e.clientX, e.clientY);
                  }}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    if (rightStickPointerIdRef.current === e.pointerId) releaseRightStick();
                  }}
                  onPointerCancel={(e) => {
                    e.stopPropagation();
                    if (rightStickPointerIdRef.current === e.pointerId) releaseRightStick();
                  }}
                  onLostPointerCapture={() => releaseRightStick()}
                  style={{ touchAction: 'none' }}
                  className="relative w-32 h-32 sm:w-36 sm:h-36 rounded-full bg-black/45 border-2 border-indigo-400/40 backdrop-blur-sm flex items-center justify-center shadow-xl"
                  aria-label="Right Joystick Turn and Look"
                >
                  <span className="absolute top-2 text-[10px] font-bold text-indigo-300/50 pointer-events-none">
                    ▲
                  </span>
                  <span className="absolute bottom-2 text-[10px] font-bold text-indigo-300/50 pointer-events-none">
                    ▼
                  </span>
                  <span className="absolute left-2.5 text-[10px] font-bold text-indigo-300/50 pointer-events-none">
                    ◀
                  </span>
                  <span className="absolute right-2.5 text-[10px] font-bold text-indigo-300/50 pointer-events-none">
                    ▶
                  </span>
                  <span className="absolute inset-0 flex items-center justify-center text-[9px] font-mono tracking-wider font-bold text-indigo-300/40 pointer-events-none">
                    LOOK / TURN
                  </span>
                  <div
                    style={{
                      transform: `translate3d(${rightStickOffset.x}px, ${rightStickOffset.y}px, 0)`,
                    }}
                    className="w-14 h-14 rounded-full bg-indigo-500/35 border-2 border-indigo-300/80 shadow-lg pointer-events-none flex items-center justify-center text-xs text-white"
                  >
                    ✛
                  </div>
                </div>
              </div>
            )}

            {preset === 'mouse' && (
              <div className="pointer-events-auto flex items-end gap-3">
                <div className="flex flex-col items-end gap-2">
                  <div className="flex items-center gap-1.5">
                    <TouchKeyButton
                      label="SHIFT"
                      binding={KEY_DEFS.ShiftLeft}
                      className="h-8 px-2.5 rounded-full bg-black/65 border border-white/25 text-[10px] font-bold text-white backdrop-blur-sm"
                    />
                    <TouchKeyButton
                      label="SPACE"
                      binding={KEY_DEFS.Space}
                      className="h-8 px-2.5 rounded-full bg-emerald-600/75 border border-emerald-300/70 text-[10px] font-bold text-white backdrop-blur-sm"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <TouchMouseButton
                      label="Right Click"
                      button={2}
                      className="h-10 px-3 rounded-xl bg-black/70 border border-white/30 text-xs font-bold text-white backdrop-blur-sm"
                    />
                    <TouchMouseButton
                      label="Left Click"
                      button={0}
                      emitClickOnTap
                      className="h-10 px-4 rounded-xl bg-indigo-600/85 border border-indigo-300/80 text-xs font-extrabold text-white backdrop-blur-sm shadow-lg"
                    />
                  </div>
                </div>

                {/* Right Trackpad / Turn Stick */}
                <div
                  ref={rightStickBaseRef}
                  data-testid="touch-right-joystick"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    rightStickPointerIdRef.current = e.pointerId;
                    try {
                      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                    applyRightStickDelta(e.clientX, e.clientY);
                  }}
                  onPointerMove={(e) => {
                    if (rightStickPointerIdRef.current !== e.pointerId) return;
                    e.preventDefault();
                    e.stopPropagation();
                    applyRightStickDelta(e.clientX, e.clientY);
                  }}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    if (rightStickPointerIdRef.current === e.pointerId) releaseRightStick();
                  }}
                  onPointerCancel={(e) => {
                    e.stopPropagation();
                    if (rightStickPointerIdRef.current === e.pointerId) releaseRightStick();
                  }}
                  onLostPointerCapture={() => releaseRightStick()}
                  style={{ touchAction: 'none' }}
                  className="relative w-32 h-32 sm:w-36 sm:h-36 rounded-2xl bg-black/55 border-2 border-indigo-400/35 backdrop-blur-sm flex flex-col items-center justify-center gap-1 text-white/75 shadow-xl"
                  aria-label="Cursor Trackpad and Turn"
                >
                  <MousePointer2 className="w-5 h-5 text-indigo-300" />
                  <span className="text-[10px] font-bold">TURN / CURSOR</span>
                  <div
                    style={{
                      transform: `translate3d(${rightStickOffset.x}px, ${rightStickOffset.y}px, 0)`,
                    }}
                    className="absolute w-12 h-12 rounded-full bg-indigo-500/30 border border-indigo-300/70 pointer-events-none"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
