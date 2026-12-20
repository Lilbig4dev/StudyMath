import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildDosBoxConfig, cleanExeTitle, inspectExeBytes } from './exeInspector.ts';

function buildSyntheticPe(options: {
  machine: number;
  optMagic: number;
  subsystem: number;
  hasClr?: boolean;
  sections?: string[];
  markers?: string[];
}): Uint8Array {
  const sections = options.sections ?? ['.text', '.rdata', '.data'];
  const lfanew = 0x80;
  const optSize = options.optMagic === 0x020b ? 0xf0 : 0xe0;
  const secTableOff = lfanew + 4 + 20 + optSize;
  const markerText = (options.markers ?? []).join('\0') + '\0';
  const markerBytes = new TextEncoder().encode(markerText);
  const total = secTableOff + sections.length * 40 + 64 + markerBytes.byteLength;
  const buf = new Uint8Array(total);
  const view = new DataView(buf.buffer);

  // MZ header
  buf[0] = 0x4d;
  buf[1] = 0x5a;
  view.setUint32(0x3c, lfanew, true);

  // PE\0\0
  buf[lfanew] = 0x50;
  buf[lfanew + 1] = 0x45;
  view.setUint16(lfanew + 4, options.machine, true);
  view.setUint16(lfanew + 6, sections.length, true);
  view.setUint16(lfanew + 20, optSize, true);

  const optOff = lfanew + 24;
  view.setUint16(optOff, options.optMagic, true);
  view.setUint16(optOff + 68, options.subsystem, true);
  const isPlus = options.optMagic === 0x020b;
  const dirCountOff = isPlus ? optOff + 108 : optOff + 92;
  const dirStart = isPlus ? optOff + 112 : optOff + 96;
  view.setUint32(dirCountOff, 16, true);
  if (options.hasClr) {
    view.setUint32(dirStart + 14 * 8, 0x2000, true);
  }

  sections.forEach((sec, idx) => {
    const off = secTableOff + idx * 40;
    for (let i = 0; i < Math.min(8, sec.length); i++) {
      buf[off + i] = sec.charCodeAt(i);
    }
  });

  buf.set(markerBytes, secTableOff + sections.length * 40 + 32);
  return buf;
}

describe('exeInspector', () => {
  it('detects 16-bit DOS MZ executables and recommends js-dos v8', () => {
    const mz = new Uint8Array(128);
    mz[0] = 0x4d;
    mz[1] = 0x5a;
    const info = inspectExeBytes('DOOM.EXE', mz);
    assert.equal(info.format, 'dos-mz');
    assert.equal(info.recommendedRunner, 'dosbox');
    assert.equal(info.compatibility, 'great');
  });

  it('detects 64-bit Unity PE32+ executable with DirectX 11 and missing companion files', () => {
    const pe = buildSyntheticPe({
      machine: 0x8664,
      optMagic: 0x020b,
      subsystem: 2,
      markers: ['UnityPlayer.dll', 'd3d11.dll', 'kernel32.dll'],
    });
    const info = inspectExeBytes('MyCoolGame.exe', pe);
    assert.equal(info.format, 'win64-pe');
    assert.equal(info.is64Bit, true);
    assert.equal(info.engine, 'unity');
    assert.equal(info.graphicsApi, 'DirectX 11');
    assert.equal(info.compatibility, 'limited');
    assert.ok(info.missingCompanions.includes('UnityPlayer.dll'));
    assert.deepEqual(info.sections, ['.text', '.rdata', '.data']);
    assert.deepEqual(info.detectedDlls, ['unityplayer.dll', 'd3d11.dll', 'kernel32.dll']);
  });

  it('detects 32-bit Unreal Engine / DirectX 12 executable and marks companion files present when provided', () => {
    const pe = buildSyntheticPe({
      machine: 0x014c,
      optMagic: 0x010b,
      subsystem: 2,
      markers: ['UE5Game-Win64-Shipping', 'd3d12.dll'],
    });
    const info = inspectExeBytes('Game-Shipping.exe', pe, pe.byteLength, [
      'Game/Content/Paks/Game.pak',
      'Engine/Binaries/Win64/CrashReportClient.exe',
    ]);
    assert.equal(info.format, 'win32-pe');
    assert.equal(info.engine, 'unreal');
    assert.equal(info.graphicsApi, 'DirectX 12');
    assert.equal(info.missingCompanions.length, 0);
  });

  it('detects .NET C# PE32+ applications via CLR directory', () => {
    const pe = buildSyntheticPe({
      machine: 0x8664,
      optMagic: 0x020b,
      subsystem: 3,
      hasClr: true,
      markers: ['mscoree.dll'],
    });
    const info = inspectExeBytes('Tool.exe', pe);
    assert.equal(info.isDotNet, true);
    assert.equal(info.engine, 'dotnet');
    assert.equal(info.subsystem, 'Windows Console');
  });

  it('builds a valid DOSBox autoexec config and cleans titles', () => {
    assert.equal(cleanExeTitle('C:\\Games\\Cool_Game-Win64.exe'), 'Cool Game');
    const conf = buildDosBoxConfig('games/doom.exe', { args: '-warp 1 1', cycles: 'max', memsize: 64 });
    assert.ok(conf.includes('memsize=64'));
    assert.ok(conf.includes('cycles=max'));
    assert.ok(conf.includes('cd games'));
    assert.ok(conf.includes('doom.exe -warp 1 1'));
  });
});
