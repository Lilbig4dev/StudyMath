export type ControlPresetId = 'dpad' | 'dual-stick' | 'mouse';
export type MoveKeyScheme = 'arrows' | 'wasd';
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

/**
 * Maps a live W3C Standard Gamepad snapshot into zero-lag keyboard + mouse actions.
 * Works with Bluetooth Xbox, PlayStation, Switch, 8BitDo, Backbone, and iOS MFi pads.
 */
export function mapGamepadStateToActions(
  pad: GamepadLike,
  options: { moveScheme?: MoveKeyScheme; deadzone?: number; lookSensitivity?: number } = {}
): GamepadActionSnapshot {
  const moveScheme = options.moveScheme ?? 'wasd';
  const deadzone = options.deadzone ?? 0.2;
  const lookSensitivity = options.lookSensitivity ?? 14;

  const heldMap = new Map<string, KeyBinding>();
  const addKey = (k: KeyBinding) => {
    heldMap.set(k.code, k);
  };

  const btn = (idx: number): boolean => {
    const b = pad.buttons[idx];
    return Boolean(b && (b.pressed || (typeof b.value === 'number' && b.value > 0.35)));
  };

  const ax = (idx: number): number => {
    const v = pad.axes[idx];
    return typeof v === 'number' && Number.isFinite(v) ? v : 0;
  };

  const upKey = moveScheme === 'wasd' ? KEY_DEFS.KeyW : KEY_DEFS.ArrowUp;
  const downKey = moveScheme === 'wasd' ? KEY_DEFS.KeyS : KEY_DEFS.ArrowDown;
  const leftKey = moveScheme === 'wasd' ? KEY_DEFS.KeyA : KEY_DEFS.ArrowLeft;
  const rightKey = moveScheme === 'wasd' ? KEY_DEFS.KeyD : KEY_DEFS.ArrowRight;

  // Left stick + D-Pad directional movement
  const lx = ax(0);
  const ly = ax(1);
  if (ly < -deadzone || btn(12)) addKey(upKey);
  if (ly > deadzone || btn(13)) addKey(downKey);
  if (lx < -deadzone || btn(14)) addKey(leftKey);
  if (lx > deadzone || btn(15)) addKey(rightKey);

  // If moving via WASD, also mirror D-Pad explicitly to Arrow keys when D-Pad is pressed cleanly
  if (moveScheme === 'wasd') {
    if (btn(12)) addKey(KEY_DEFS.ArrowUp);
    if (btn(13)) addKey(KEY_DEFS.ArrowDown);
    if (btn(14)) addKey(KEY_DEFS.ArrowLeft);
    if (btn(15)) addKey(KEY_DEFS.ArrowRight);
  }

  // Face buttons & bumpers
  if (btn(0)) addKey(KEY_DEFS.Space);      // A / Cross -> Jump / Action
  if (btn(1)) addKey(KEY_DEFS.KeyC);       // B / Circle -> Crouch / Cancel
  if (btn(2)) addKey(KEY_DEFS.KeyE);       // X / Square -> Use / Interact
  if (btn(3)) addKey(KEY_DEFS.KeyR);       // Y / Triangle -> Reload / Alt Action
  if (btn(4)) addKey(KEY_DEFS.KeyQ);       // L1 / LB
  if (btn(6) || btn(10)) addKey(KEY_DEFS.ShiftLeft); // L2 / L3 -> Sprint
  if (btn(8)) addKey(KEY_DEFS.Tab);        // Select / Back -> Map / Scoreboard
  if (btn(9)) addKey(KEY_DEFS.Enter);      // Start / Options -> Enter / Menu
  if (btn(11)) addKey(KEY_DEFS.KeyF);      // R3 -> Melee / Vehicle

  const mouseButtons: number[] = [];
  if (btn(7)) mouseButtons.push(0);        // R2 / RT -> Primary Fire / Left Click
  if (btn(5)) mouseButtons.push(2);        // R1 / RB -> Aim / Right Click

  // Right stick look / mouse aim delta
  const rx = ax(2);
  const ry = ax(3);
  const lookDx = Math.abs(rx) > deadzone ? Math.round((rx - Math.sign(rx) * deadzone) * lookSensitivity) : 0;
  const lookDy = Math.abs(ry) > deadzone ? Math.round((ry - Math.sign(ry) * deadzone) * lookSensitivity) : 0;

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
    const candidate = doc.getElementById('canvas') || doc.querySelector('canvas');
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

export function dispatchIframeKey(
  iframe: HTMLIFrameElement | null,
  binding: KeyBinding,
  pressed: boolean
): boolean {
  const target = resolveIframeGameTarget(iframe);
  if (!target) return false;
  try {
    const EventCtor = (target.win as Window & { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent || KeyboardEvent;
    const type = pressed ? 'keydown' : 'keyup';
    const ev = new EventCtor(type, {
      key: binding.key,
      code: binding.code,
      keyCode: binding.keyCode,
      which: binding.keyCode,
      bubbles: true,
      cancelable: true,
      view: target.win,
    } as KeyboardEventInit);
    target.el.dispatchEvent(ev);
    return true;
  } catch {
    return false;
  }
}

export function dispatchIframeMouseMove(
  iframe: HTMLIFrameElement | null,
  dx: number,
  dy: number,
  cursorState: { x: number; y: number }
): boolean {
  if (dx === 0 && dy === 0) return false;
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
    cursorState.x = Math.min(rect.left + w - 1, Math.max(rect.left, cursorState.x + dx));
    cursorState.y = Math.min(rect.top + h - 1, Math.max(rect.top, cursorState.y + dy));

    const MouseCtor = (target.win as Window & { MouseEvent: typeof MouseEvent }).MouseEvent || MouseEvent;
    const ev = new MouseCtor('mousemove', {
      bubbles: true,
      cancelable: true,
      view: target.win,
      clientX: cursorState.x,
      clientY: cursorState.y,
      movementX: dx,
      movementY: dy,
    });
    target.el.dispatchEvent(ev);
    return true;
  } catch {
    return false;
  }
}

export function dispatchIframeMouseButton(
  iframe: HTMLIFrameElement | null,
  button: number,
  pressed: boolean,
  cursorState: { x: number; y: number }
): boolean {
  const target = resolveIframeGameTarget(iframe);
  if (!target) return false;
  try {
    const rect = target.el.getBoundingClientRect();
    const w = Math.max(1, rect.width || target.win.innerWidth || 640);
    const h = Math.max(1, rect.height || target.win.innerHeight || 480);
    const clientX = cursorState.x > 0 ? cursorState.x : rect.left + w / 2;
    const clientY = cursorState.y > 0 ? cursorState.y : rect.top + h / 2;

    const MouseCtor = (target.win as Window & { MouseEvent: typeof MouseEvent }).MouseEvent || MouseEvent;
    const buttonsMask = pressed ? (button === 2 ? 2 : 1) : 0;
    const ev = new MouseCtor(pressed ? 'mousedown' : 'mouseup', {
      bubbles: true,
      cancelable: true,
      view: target.win,
      button,
      buttons: buttonsMask,
      clientX,
      clientY,
    });
    target.el.dispatchEvent(ev);
    if (!pressed && button === 0) {
      const clickEv = new MouseCtor('click', {
        bubbles: true,
        cancelable: true,
        view: target.win,
        button: 0,
        clientX,
        clientY,
      });
      target.el.dispatchEvent(clickEv);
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
