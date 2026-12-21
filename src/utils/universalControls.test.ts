import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyControllerName,
  mapGamepadStateToActions,
} from './universalControls.ts';

describe('universalControls', () => {
  it('identifies Bluetooth PlayStation, Xbox, Nintendo, Backbone, and generic controllers cleanly', () => {
    assert.equal(classifyControllerName('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'), 'PS5 DualSense');
    assert.equal(classifyControllerName('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)'), 'Xbox Controller');
    assert.equal(classifyControllerName('Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)'), 'Switch Controller');
    assert.equal(classifyControllerName('Backbone One USB-C'), 'Backbone Controller');
    assert.equal(classifyControllerName(''), 'Bluetooth Controller');
  });

  it('ignores stick jitter inside deadzone and converts Bluetooth stick + triggers into zero-lag game keys/mouse actions', () => {
    const idleSnap = mapGamepadStateToActions({
      id: 'Xbox Wireless Controller',
      connected: true,
      axes: [0.05, -0.09, 0.08, -0.04],
      buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
    });
    assert.equal(idleSnap.heldKeys.length, 0);
    assert.equal(idleSnap.mouseButtons.length, 0);
    assert.equal(idleSnap.lookDx, 0);
    assert.equal(idleSnap.lookDy, 0);

    const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
    buttons[0] = { pressed: true, value: 1 }; // A -> Space
    buttons[7] = { pressed: true, value: 1 }; // R2 -> Left Mouse Fire
    buttons[9] = { pressed: true, value: 1 }; // Start -> Enter

    const activeSnap = mapGamepadStateToActions(
      {
        id: 'Xbox Wireless Controller',
        connected: true,
        axes: [-0.9, -0.8, 0.95, 0.0],
        buttons,
      },
      { moveScheme: 'wasd' }
    );
    const codes = new Set(activeSnap.heldKeys.map((k) => k.code));
    assert.ok(codes.has('KeyW'));
    assert.ok(codes.has('KeyA'));
    assert.ok(codes.has('Space'));
    assert.ok(codes.has('Enter'));
    assert.deepEqual(activeSnap.mouseButtons, [0]);
    assert.ok(activeSnap.lookDx > 0);
    assert.equal(activeSnap.lookDy, 0);
  });

  it('prevents R2 trigger chatter via hysteresis and isolates Left Stick (move) from Right Stick (turn)', () => {
    const padWithLightNoise = {
      id: 'PS5 DualSense',
      connected: true,
      axes: [0.95, 0.0, 0.0, 0.0], // Left stick pushed right -> KeyD ONLY, zero lookDx
      buttons: Array.from({ length: 16 }, (_, idx) =>
        idx === 7 ? { pressed: false, value: 0.4 } : { pressed: false, value: 0 }
      ),
    };

    // Fresh trigger below 0.55 must NOT fire (prevents accidental/noisy shoot spam)
    const snapIdle = mapGamepadStateToActions(padWithLightNoise);
    assert.deepEqual(snapIdle.mouseButtons, []);
    assert.deepEqual(snapIdle.heldKeys.map((k) => k.code), ['KeyD']);
    assert.equal(snapIdle.lookDx, 0);
    assert.equal(snapIdle.lookDy, 0);

    // Trigger already held at 0.4 remains smoothly held until dropping below 0.25
    const snapHeld = mapGamepadStateToActions(padWithLightNoise, {
      prevHeldMouse: new Set([0]),
    });
    assert.deepEqual(snapHeld.mouseButtons, [0]);

    // When trigger drops below 0.25 upon release, it must immediately release with zero auto-spam
    const padReleased = {
      ...padWithLightNoise,
      buttons: Array.from({ length: 16 }, (_, idx) =>
        idx === 7 ? { pressed: false, value: 0.15 } : { pressed: false, value: 0 }
      ),
    };
    const snapReleased = mapGamepadStateToActions(padReleased, {
      prevHeldMouse: new Set([0]),
    });
    assert.deepEqual(snapReleased.mouseButtons, []);

    // Right stick ONLY turns camera, zero movement keys
    const rightStickOnly = mapGamepadStateToActions({
      id: 'PS5 DualSense',
      connected: true,
      axes: [0, 0, -0.85, 0.65],
      buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
    });
    assert.equal(rightStickOnly.heldKeys.length, 0);
    assert.ok(rightStickOnly.lookDx < 0);
    assert.ok(rightStickOnly.lookDy > 0);

    // 6-axis controller where right stick is axes 2 and 3
    const sixAxisPad = mapGamepadStateToActions({
      id: 'Xbox Wireless Controller',
      connected: true,
      axes: [0, 0, 0.75, -0.6, 0, 0],
      buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
    });
    assert.equal(sixAxisPad.heldKeys.length, 0);
    assert.ok(sixAxisPad.lookDx > 0);
    assert.ok(sixAxisPad.lookDy < 0);
  });

  it('enforces strict DOOM/universal strafe isolation, horizontalTurnOnly, lmb-ctrl fire, and binary trigger release', () => {
    const emptyButtons = () => Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));

    // Left stick in 'strafe' mode sends W+ArrowUp / A+Comma / D+Period and NEVER ArrowLeft/ArrowRight
    const strafeLeftForward = mapGamepadStateToActions(
      { id: 'Xbox', connected: true, axes: [-0.9, -0.85, 0, 0], buttons: emptyButtons() },
      { moveScheme: 'strafe', horizontalTurnOnly: true }
    );
    const leftCodes = new Set(strafeLeftForward.heldKeys.map((k) => k.code));
    assert.ok(leftCodes.has('KeyW'));
    assert.ok(leftCodes.has('ArrowUp'));
    assert.ok(leftCodes.has('KeyA'));
    assert.ok(leftCodes.has('Comma'));
    assert.ok(!leftCodes.has('ArrowLeft'));
    assert.ok(!leftCodes.has('ArrowRight'));
    assert.equal(strafeLeftForward.lookDx, 0);
    assert.equal(strafeLeftForward.lookDy, 0);

    // Right stick with horizontalTurnOnly: true strictly turns horizontally (lookDy === 0, zero movement keys)
    const turnOnly = mapGamepadStateToActions(
      { id: 'Xbox', connected: true, axes: [0, 0, 0.8, -0.95], buttons: emptyButtons() },
      { moveScheme: 'strafe', horizontalTurnOnly: true }
    );
    assert.equal(turnOnly.heldKeys.length, 0);
    assert.ok(turnOnly.lookDx > 0);
    assert.equal(turnOnly.lookDy, 0);

    // Binary controller trigger (pressed=true, value=0) fires cleanly and mirrors ControlLeft in lmb-ctrl mode
    const fireBtns = emptyButtons();
    fireBtns[7] = { pressed: true, value: 0 };
    const firing = mapGamepadStateToActions(
      { id: 'Generic Pad', connected: true, axes: [0, 0, 0, 0], buttons: fireBtns },
      { fireMode: 'lmb-ctrl' }
    );
    assert.deepEqual(firing.mouseButtons, [0]);
    assert.ok(firing.heldKeys.some((k) => k.code === 'ControlLeft'));

    // Releasing the trigger clears both mouse button 0 and ControlLeft immediately
    const released = mapGamepadStateToActions(
      { id: 'Generic Pad', connected: true, axes: [0, 0, 0, 0], buttons: emptyButtons() },
      { fireMode: 'lmb-ctrl', prevHeldMouse: new Set([0]) }
    );
    assert.deepEqual(released.mouseButtons, []);
    assert.ok(!released.heldKeys.some((k) => k.code === 'ControlLeft'));
  });
});
