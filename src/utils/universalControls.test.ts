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
});
