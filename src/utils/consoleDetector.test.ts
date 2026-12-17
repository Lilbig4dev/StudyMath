import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectConsoleFromFile,
  detectDeviceControlMode,
  getControlBindings,
  CONSOLE_DEFINITIONS,
} from './consoleDetector.ts';

test('detectConsoleFromFile identifies ISO and executable headers across Xbox 360, Xbox, PS1, PS2, PSP, and GameCube', () => {
  // PSP UMD
  const pspBuf = new Uint8Array(0x8200);
  const pspText = 'PSP GAME';
  for (let i = 0; i < pspText.length; i++) pspBuf[0x8020 + i] = pspText.charCodeAt(i);
  assert.equal(detectConsoleFromFile('game.iso', pspBuf).core, 'psp');

  // PS1 CD ISO
  const psxBuf = new Uint8Array(0x8200);
  const psxText = 'PLAYSTATION';
  for (let i = 0; i < psxText.length; i++) psxBuf[0x8008 + i] = psxText.charCodeAt(i);
  assert.equal(detectConsoleFromFile('crash.iso', psxBuf, 450 * 1024 * 1024).core, 'psx');

  // PS2 DVD ISO (>740MB)
  assert.equal(detectConsoleFromFile('god_of_war.iso', psxBuf, 3_200_000_000).core, 'ps2');

  // GameCube disc header
  const gcBuf = new Uint8Array(64);
  gcBuf[0x1c] = 0xc2;
  gcBuf[0x1d] = 0x33;
  gcBuf[0x1e] = 0x9f;
  gcBuf[0x1f] = 0x3d;
  assert.equal(detectConsoleFromFile('melee.iso', gcBuf).core, 'dolphin');

  // Xbox 360 XEX2 header
  const xexBuf = new Uint8Array(32);
  xexBuf[0] = 0x58; // X
  xexBuf[1] = 0x45; // E
  xexBuf[2] = 0x58; // X
  xexBuf[3] = 0x32; // 2
  assert.equal(detectConsoleFromFile('default.xex', xexBuf).core, 'xbox360');

  // Original Xbox XBEH header
  const xbeBuf = new Uint8Array(32);
  xbeBuf[0] = 0x58; // X
  xbeBuf[1] = 0x42; // B
  xbeBuf[2] = 0x45; // E
  xbeBuf[3] = 0x48; // H
  assert.equal(detectConsoleFromFile('default.xbe', xbeBuf).core, 'xbox');

  // Xbox 360 XGD ISO descriptor at 0x10000
  const xgdBuf = new Uint8Array(0x10100);
  const xboxSig = 'MICROSOFT*XBOX*MEDIA';
  for (let i = 0; i < xboxSig.length; i++) xgdBuf[0x10000 + i] = xboxSig.charCodeAt(i);
  assert.equal(detectConsoleFromFile('halo_3_xbox360.iso', xgdBuf).core, 'xbox360');
});

test('detectConsoleFromFile maps ROM and package extensions accurately', () => {
  assert.equal(detectConsoleFromFile('mario64.z64').core, 'n64');
  assert.equal(detectConsoleFromFile('pokemon.gba').core, 'gba');
  assert.equal(detectConsoleFromFile('zelda.nds').core, 'nds');
  assert.equal(detectConsoleFromFile('sonic.md').core, 'segaMD');
  assert.equal(detectConsoleFromFile('chrono.sfc').core, 'snes');
  assert.equal(detectConsoleFromFile('ocarina.3ds').core, '3ds');
  assert.equal(detectConsoleFromFile('botw.nsp').core, 'switch');
  assert.equal(detectConsoleFromFile('persona.vpk').core, 'vita');
  assert.equal(detectConsoleFromFile('tempest.j64').core, 'jaguar');
  assert.equal(detectConsoleFromFile('doom.dosz').core, 'dos');
});

test('detectDeviceControlMode separates mobile touch devices from desktop PCs', () => {
  assert.equal(
    detectDeviceControlMode({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
      maxTouchPoints: 5,
      coarsePointer: true,
    }),
    'mobile'
  );
  assert.equal(
    detectDeviceControlMode({
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0',
      maxTouchPoints: 0,
      coarsePointer: false,
    }),
    'pc'
  );
});

test('getControlBindings builds collision-free Arrows, WASD, and Xbox layouts with 4 player keys', () => {
  const arrows = getControlBindings('arrows', 'playstation');
  const wasd = getControlBindings('wasd', 'xbox');
  assert.equal(arrows.ejsControls[0][4].value, 'up arrow');
  assert.equal(wasd.ejsControls[0][4].value, 'w');
  assert.notEqual(wasd.ejsControls[0][8].value, 'w');
  assert.notEqual(wasd.ejsControls[0][9].value, 'a');
  assert.equal(wasd.specs.find((s) => s.id === 10)?.label, 'LB');
  assert.equal(wasd.specs.find((s) => s.id === 13)?.label, 'RT');
  assert.ok(1 in wasd.ejsControls && 2 in wasd.ejsControls && 3 in wasd.ejsControls);
  assert.ok(CONSOLE_DEFINITIONS.length >= 38);
});
