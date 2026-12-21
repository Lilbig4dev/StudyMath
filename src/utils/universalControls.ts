export type ControlPresetId = 'dpad' | 'dual-stick' | 'mouse';
export type MoveKeyScheme = 'strafe' | 'arrows' | 'wasd';
export type FireKeyMode = 'lmb' | 'lmb-ctrl';
export type GamepadBridgeMode = 'hybrid' | 'native';

export interface KeyBinding {
  key: string;
  code: string;
  keyCode: number;
}

export interface GamepadActionSnapshot {
  heldKeys: KeyBinding[];
  mouseButtons: number[]; // 0 = left, 2 = right
  lookDx: number;
  lookDy: number;
}

export interface GamepadLike {
  id: string;
  connected: boolean;
  buttons: ReadonlyArray<{ pressed: boolean; value?: number }>;
  axes: ReadonlyArray<number>;
}

export const KEY_DEFS: Record<string, KeyBinding> = {
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  KeyW: { key: 'w', code: 'KeyW', keyCode: 87 },
  KeyS: { key: 's', code: 'KeyS', keyCode: 83 },
  KeyA: { key: 'a', code: 'KeyA', keyCode: 65 },
  KeyD: { key: 'd', code: 'KeyD', keyCode: 68 },
  Space: { key: ' ', code: 'Space', keyCode: 32 },
  ShiftLeft: { key: 'Shift', code: 'ShiftLeft', keyCode: 16 },
  Enter: { key: 'Enter', code: 'Enter', keyCode: 13 },
  Escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
  Tab: { key: 'Tab', code: 'Tab', keyCode: 9 },
  KeyE: { key: 'e', code: 'KeyE', keyCode: 69 },
  KeyF: { key: 'f', code: 'KeyF', keyCode: 70 },
  KeyQ: { key: 'q', code: 'KeyQ', keyCode: 81 },
  KeyR: { key: 'r', code: 'KeyR', keyCode: 82 },
  KeyZ: { key: 'z', code: 'KeyZ', keyCode: 90 },
  KeyX: { key: 'x', code: 'KeyX', keyCode: 88 },
  KeyC: { key: 'c', code: 'KeyC', keyCode: 67 },
  KeyM: { key: 'm', code: 'KeyM', keyCode: 77 },
  Comma: { key: ',', code: 'Comma', keyCode: 188 },
  Period: { key: '.', code: 'Period', keyCode: 190 },
  ControlLeft: { key: 'Control', code: 'ControlLeft', keyCode: 17 },
  AltLeft: { key: 'Alt', code: 'AltLeft', keyCode: 18 },
};

export function classifyControllerName(rawId: string): string {
  const s = (rawId || '').toLowerCase();
  if (!s) return 'Bluetooth Controller';
  if (s.includes('dualsense') || (s.includes('054c') && s.includes('0ce6'))) return 'PS5 DualSense';
  if (s.includes('xbox') || s.includes('xinput') || s.includes('045e')) return 'Xbox Controller';
  if (s.includes('dualshock') || s.includes('playstation') || s.includes('054c')) {
    return 'PlayStation Controller';
  }
  if (s.includes('pro controller') || s.includes('joy-con') || s.includes('nintendo') || s.includes('057e')) {
    return 'Switch Controller';
  }
  if (s.includes('backbone')) return 'Backbone Controller';
  if (s.includes('8bitdo')) return '8BitDo Controller';
  if (s.includes('mfi') || s.includes('iphone') || s.includes('made for')) return 'MFi Bluetooth Pad';
  if (s.includes('wireless controller')) return 'PlayStation Controller';
  const cleaned = rawId.replace(/\s*\([^)]*\)/g, '').trim();
  return cleaned ? cleaned.slice(0, 24) : 'Bluetooth Controller';
}

export function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const touchPoints = typeof navigator !== 'undefined' && (navigator.maxTouchPoints || 0) > 0;
  return coarse || touchPoints;
}

export interface VirtualCursorState {
  x: number;
  y: number;
  buttonsMask?: number;
}

/**
 * Maps a live W3C Standard Gamepad snapshot into zero-lag keyboard + mouse actions.
 * - Left Stick: Movement ONLY (in 'strafe' mode sends W+ArrowUp, S+ArrowDown, A+Comma, D+Period — NEVER ArrowLeft/ArrowRight so it never turns!)
 * - Right Stick: Camera Turn / Aim ONLY (zero movement keys; clamps lookDy=0 when horizontalTurnOnly is true so DOS/Doom never walks on Right Stick)
 * - R2 / RT: Primary Shoot / Left Click (0) ONLY, with strict hysteresis (press >= 0.55, release < 0.25) so triggers never auto-spam
 * - L2 / LT & R1 / RB: Aim / Right Click (2)
 */
export function mapGamepadStateToActions(
  pad: GamepadLike,
  options: {
    moveScheme?: MoveKeyScheme;
    deadzone?: number;
    lookSensitivity?: number;
    prevHeldMouse?: ReadonlySet<number>;
    horizontalTurnOnly?: boolean;
    fireMode?: FireKeyMode;
  } = {}
): GamepadActionSnapshot {
  const moveScheme = options.moveScheme ?? 'wasd';
  const deadzone = options.deadzone ?? 0.22;
  const lookSensitivity = options.lookSensitivity ?? 15;
  const prevMouse = options.prevHeldMouse;
  const horizontalTurnOnly = Boolean(options.horizontalTurnOnly);
  const fireMode = options.fireMode ?? 'lmb';

  const heldMap = new Map<string, KeyBinding>();
  const addKey = (k: KeyBinding) => {
    heldMap.set(k.code, k);
  };

  const btn = (idx: number, wasHeld = false): boolean => {
    const b = pad.buttons[idx];
    if (!b) return false;
    if (typeof b.value === 'number' && Number.isFinite(b.value)) {
      // Binary pads sometimes report pressed=true with value=0
      if (b.pressed && b.value === 0) return true;
      // Strict hysteresis prevents resting trigger drift & auto-spam:
      // must reach >= 0.55 to fire, releases immediately once < 0.25
      return wasHeld ? b.value >= 0.25 : b.value >= 0.55;
    }
    return Boolean(b.pressed);
  };

  const ax = (idx: number): number => {
    const v = pad.axes[idx];
    return typeof v === 'number' && Number.isFinite(v) ? v : 0;
  };

  // Left stick: Movement ONLY (strictly zero turning keys in 'strafe' mode)
  const lx = ax(0);
  const ly = ax(1);
  const moveUp = ly < -deadzone || btn(12);
  const moveDown = ly > deadzone || btn(13);
  const moveLeft = lx < -deadzone || btn(14);
  const moveRight = lx > deadzone || btn(15);

  if (moveScheme === 'strafe') {
    // Universal FPS / DOOM / DOS / Modern mode:
    // Forward/Back send BOTH W/S and Up/Down arrows; Left/Right send A/D and Doom's , / . strafe keys.
    // NEVER sends ArrowLeft or ArrowRight so the Left Stick strictly moves and never turns.
    if (moveUp) {
      addKey(KEY_DEFS.KeyW);
      addKey(KEY_DEFS.ArrowUp);
    }
    if (moveDown) {
      addKey(KEY_DEFS.KeyS);
      addKey(KEY_DEFS.ArrowDown);
    }
    if (moveLeft) {
      addKey(KEY_DEFS.KeyA);
      addKey(KEY_DEFS.Comma);
    }
    if (moveRight) {
      addKey(KEY_DEFS.KeyD);
      addKey(KEY_DEFS.Period);
    }
  } else if (moveScheme === 'arrows') {
    if (moveUp) addKey(KEY_DEFS.ArrowUp);
    if (moveDown) addKey(KEY_DEFS.ArrowDown);
    if (moveLeft) addKey(KEY_DEFS.ArrowLeft);
    if (moveRight) addKey(KEY_DEFS.ArrowRight);
  } else {
    if (moveUp) addKey(KEY_DEFS.KeyW);
    if (moveDown) addKey(KEY_DEFS.KeyS);
    if (moveLeft) addKey(KEY_DEFS.KeyA);
    if (moveRight) addKey(KEY_DEFS.KeyD);
    // Mirror D-Pad to Arrow keys when moving via WASD
    if (btn(12)) addKey(KEY_DEFS.ArrowUp);
    if (btn(13)) addKey(KEY_DEFS.ArrowDown);
    if (btn(14)) addKey(KEY_DEFS.ArrowLeft);
    if (btn(15)) addKey(KEY_DEFS.ArrowRight);
  }

  // Face buttons & bumpers
  if (btn(0)) addKey(KEY_DEFS.Space);      // A / Cross -> Jump / Open Door / Action
  if (btn(1)) addKey(KEY_DEFS.KeyC);       // B / Circle -> Crouch / Cancel
  if (btn(2)) addKey(KEY_DEFS.KeyE);       // X / Square -> Use / Interact
  if (btn(3)) addKey(KEY_DEFS.KeyR);       // Y / Triangle -> Reload / Alt Action
  if (btn(4)) addKey(KEY_DEFS.KeyQ);       // L1 / LB -> Prev / Quick Action
  if (btn(10)) addKey(KEY_DEFS.ShiftLeft); // L3 -> Sprint
  if (btn(8)) addKey(KEY_DEFS.Tab);        // Select / Back -> Map / Scoreboard
  if (btn(9)) addKey(KEY_DEFS.Enter);      // Start / Options -> Enter / Menu
  if (btn(11)) addKey(KEY_DEFS.KeyF);      // R3 -> Melee / Vehicle

  const mouseButtons: number[] = [];
  const wasLmb = Boolean(prevMouse?.has(0));
  const wasRmb = Boolean(prevMouse?.has(2));
  const shooting = btn(7, wasLmb);
  if (shooting) {
    mouseButtons.push(0); // R2 / RT -> Shoot / Left Click ONLY
    if (fireMode === 'lmb-ctrl') {
      addKey(KEY_DEFS.ControlLeft); // Classic DOOM / DOS keyboard fire compatibility
    }
  }
  if (btn(6, wasRmb) || btn(5, wasRmb)) mouseButtons.push(2); // L2 / R1 -> Aim / Right Click

  // Right stick: Camera Turn / Aim ONLY (never sends movement keys)
  let rx = ax(2);
  let ry = ax(3);
  if (Math.hypot(rx, ry) < 0.05 && pad.axes.length >= 5) {
    if (Math.hypot(ax(3), ax(4)) > 0.15) {
      rx = ax(3);
      ry = ax(4);
    }
  }
  const rMag = Math.hypot(rx, ry);
  let lookDx = 0;
  let lookDy = 0;
  if (rMag > deadzone) {
    const scale = Math.min(1, (rMag - deadzone) / (1 - deadzone)) / rMag;
    lookDx = Math.round(rx * scale * lookSensitivity);
    // In horizontal-turn-only mode (DOOM / DOS / 2.5D), strictly zero out Y so Mouse Y never moves the player forward/backward
    lookDy = horizontalTurnOnly ? 0 : Math.round(ry * scale * lookSensitivity);
  }

  return {
    heldKeys: Array.from(heldMap.values()),
    mouseButtons,
    lookDx,
    lookDy,
  };
}

export interface IframeTarget {
  win: Window;
  doc: Document;
  el: HTMLElement;
}

export function resolveIframeGameTarget(iframe: HTMLIFrameElement | null): IframeTarget | null {
  if (!iframe) return null;
  try {
    const win = iframe.contentWindow;
    const doc = iframe.contentDocument || win?.document;
    if (!win || !doc) return null;
    const candidate =
      (doc.pointerLockElement as HTMLElement | null) ||
      doc.getElementById('canvas') ||
      doc.querySelector('canvas');
    const el =
      (candidate && candidate.isConnected ? (candidate as HTMLElement) : null) ||
      doc.body ||
      doc.documentElement;
    if (!el) return null;
    return { win, doc, el };
  } catch {
    return null;
  }
}

function dispatchWithWindowFallback<T extends Event>(
  target: IframeTarget,
  eventType: string,
  createEvent: () => T,
  forceFallbackOnStop: boolean
): void {
  let reachedWin = false;
  const probe = () => {
    reachedWin = true;
  };
  if (forceFallbackOnStop) {
    try {
      target.win.addEventListener(eventType, probe, { once: true });
    } catch {
      // ignore
    }
  }
  const ev = createEvent();
  target.el.dispatchEvent(ev);
  if (forceFallbackOnStop) {
    try {
      target.win.removeEventListener(eventType, probe);
    } catch {
      // ignore
    }
    // Only dispatch directly on window if the element called stopPropagation(),
    // guaranteeing delivery without firing duplicate key/mouse events!
    if (!reachedWin && target.el !== (target.win as unknown as HTMLElement)) {
      try {
        target.win.dispatchEvent(createEvent());
      } catch {
        // ignore
      }
    }
  }
}

export function dispatchIframeKey(
  iframe: HTMLIFrameElement | null,
  binding: KeyBinding,
  pressed: boolean
): boolean {
  const target = resolveIframeGameTarget(iframe);
  if (!target) return false;
  try {
    if (pressed && target.el.tagName === 'CANVAS' && target.doc.activeElement !== target.el) {
      try {
        target.el.focus({ preventScroll: true });
      } catch {
        // ignore
      }
    }
    const EventCtor = (target.win as Window & { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent || KeyboardEvent;
    const type = pressed ? 'keydown' : 'keyup';
    dispatchWithWindowFallback(
      target,
      type,
      () =>
        new EventCtor(type, {
          key: binding.key,
          code: binding.code,
          keyCode: binding.keyCode,
          which: binding.keyCode,
          bubbles: true,
          cancelable: true,
          view: target.win,
        } as KeyboardEventInit),
      true
    );
    return true;
  } catch {
    return false;
  }
}

export function dispatchIframeMouseMove(
  iframe: HTMLIFrameElement | null,
  dx: number,
  dy: number,
  cursorState: VirtualCursorState,
  options: { isDrag?: boolean; horizontalTurnOnly?: boolean; wrapCursor?: boolean } = {}
): boolean {
  const safeDy = options.horizontalTurnOnly ? 0 : dy;
  if (dx === 0 && safeDy === 0) return false;
  const target = resolveIframeGameTarget(iframe);
  if (!target) return false;
  try {
    const rect = target.el.getBoundingClientRect();
    const w = Math.max(1, rect.width || target.win.innerWidth || 640);
    const h = Math.max(1, rect.height || target.win.innerHeight || 480);
    if (cursorState.x <= 0 && cursorState.y <= 0) {
      cursorState.x = rect.left + w / 2;
      cursorState.y = rect.top + h / 2;
    }

    if (options.wrapCursor) {
      // In camera-look mode, wrap inside canvas bounds so engines reading clientX deltas never hit an invisible wall
      let nextX = cursorState.x + dx;
      if (nextX <= rect.left + 2) nextX = rect.left + w - 4;
      else if (nextX >= rect.left + w - 2) nextX = rect.left + 4;
      cursorState.x = nextX;
      if (!options.horizontalTurnOnly) {
        let nextY = cursorState.y + safeDy;
        if (nextY <= rect.top + 2) nextY = rect.top + h - 4;
        else if (nextY >= rect.top + h - 2) nextY = rect.top + 4;
        cursorState.y = nextY;
      }
    } else {
      cursorState.x = Math.min(rect.left + w - 1, Math.max(rect.left, cursorState.x + dx));
      if (!options.horizontalTurnOnly) {
        cursorState.y = Math.min(rect.top + h - 1, Math.max(rect.top, cursorState.y + safeDy));
      }
    }

    // For camera turn / look, buttons is ALWAYS 0 so mousemove NEVER accidentally triggers weapon fire
    const buttonsMask = options.isDrag ? (cursorState.buttonsMask ?? 0) : 0;
    const whichVal = buttonsMask > 0 ? 1 : 0;

    const PointerCtor = (target.win as Window & { PointerEvent?: typeof PointerEvent }).PointerEvent;
    if (typeof PointerCtor === 'function') {
      dispatchWithWindowFallback(
        target,
        'pointermove',
        () =>
          new PointerCtor('pointermove', {
            bubbles: true,
            cancelable: true,
            view: target.win,
            pointerId: 1,
            pointerType: 'mouse',
            isPrimary: true,
            clientX: cursorState.x,
            clientY: cursorState.y,
            movementX: dx,
            movementY: safeDy,
            button: buttonsMask > 0 ? 0 : -1,
            buttons: buttonsMask,
            which: whichVal,
          } as PointerEventInit),
        false
      );
    }

    const MouseCtor = (target.win as Window & { MouseEvent: typeof MouseEvent }).MouseEvent || MouseEvent;
    dispatchWithWindowFallback(
      target,
      'mousemove',
      () =>
        new MouseCtor('mousemove', {
          bubbles: true,
          cancelable: true,
          view: target.win,
          clientX: cursorState.x,
          clientY: cursorState.y,
          movementX: dx,
          movementY: safeDy,
          button: 0,
          buttons: buttonsMask,
          which: whichVal,
        }),
      false
    );
    return true;
  } catch {
    return false;
  }
}

export function dispatchIframeMouseButton(
  iframe: HTMLIFrameElement | null,
  button: number,
  pressed: boolean,
  cursorState: VirtualCursorState,
  options: { emitClick?: boolean } = {}
): boolean {
  const target = resolveIframeGameTarget(iframe);
  if (!target) return false;
  try {
    const rect = target.el.getBoundingClientRect();
    const w = Math.max(1, rect.width || target.win.innerWidth || 640);
    const h = Math.max(1, rect.height || target.win.innerHeight || 480);
    const clientX = cursorState.x > 0 ? cursorState.x : rect.left + w / 2;
    const clientY = cursorState.y > 0 ? cursorState.y : rect.top + h / 2;

    const bit = button === 2 ? 2 : button === 1 ? 4 : 1;
    const curMask = cursorState.buttonsMask ?? 0;
    const nextMask = pressed ? (curMask | bit) : (curMask & ~bit);
    cursorState.buttonsMask = nextMask;

    const PointerCtor = (target.win as Window & { PointerEvent?: typeof PointerEvent }).PointerEvent;
    const MouseCtor = (target.win as Window & { MouseEvent: typeof MouseEvent }).MouseEvent || MouseEvent;

    const pointerType = pressed ? 'pointerdown' : 'pointerup';
    const mouseType = pressed ? 'mousedown' : 'mouseup';
    // Standard DOM MouseEvent.which is button + 1 on BOTH down and up (1=left, 2=middle, 3=right).
    // Sending which=0 on mouseup causes SDL/Emscripten/Boxedwine64/DOS games to ignore the release and keep shooting forever!
    const whichVal = button === 2 ? 3 : button === 1 ? 2 : 1;

    if (typeof PointerCtor === 'function') {
      dispatchWithWindowFallback(
        target,
        pointerType,
        () =>
          new PointerCtor(pointerType, {
            bubbles: true,
            cancelable: true,
            view: target.win,
            pointerId: 1,
            pointerType: 'mouse',
            isPrimary: true,
            button,
            buttons: nextMask,
            which: whichVal,
            clientX,
            clientY,
          } as PointerEventInit),
        !pressed
      );
    }

    dispatchWithWindowFallback(
      target,
      mouseType,
      () =>
        new MouseCtor(mouseType, {
          bubbles: true,
          cancelable: true,
          view: target.win,
          button,
          buttons: nextMask,
          which: whichVal,
          clientX,
          clientY,
        }),
      !pressed
    );

    if (!pressed && button === 0 && options.emitClick) {
      target.el.dispatchEvent(
        new MouseCtor('click', {
          bubbles: true,
          cancelable: true,
          view: target.win,
          button: 0,
          buttons: nextMask,
          which: 1,
          clientX,
          clientY,
        })
      );
    }
    return true;
  } catch {
    return false;
  }
}

export function sendPerfModeToIframe(iframe: HTMLIFrameElement | null, turbo: boolean): void {
  try {
    iframe?.contentWindow?.postMessage(
      { type: 'studymath:perf-mode', turbo },
      '*'
    );
  } catch {
    // ignore
  }
}

export function sendResumeAudioToIframe(iframe: HTMLIFrameElement | null): void {
  try {
    iframe?.contentWindow?.postMessage(
      { type: 'studymath:resume-audio' },
      '*'
    );
  } catch {
    // ignore
  }
}
