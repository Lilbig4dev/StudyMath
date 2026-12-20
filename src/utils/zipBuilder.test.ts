import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildJsDosBundle, buildZipArchive, crc32 } from './zipBuilder.ts';

describe('zipBuilder', () => {
  it('computes standard CRC-32 for ASCII check value 123456789', () => {
    const val = crc32(new TextEncoder().encode('123456789'));
    assert.equal(val, 0xcbf43926);
  });

  it('builds a spec-compliant uncompressed ZIP archive with valid signatures', () => {
    const zip = buildZipArchive([
      { name: 'hello.txt', data: new TextEncoder().encode('hello') },
      { name: '../sub/game.exe', data: new Uint8Array([0x4d, 0x5a, 0x90, 0x00]) },
    ]);
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    // Local file header signature PK\x03\x04
    assert.equal(view.getUint32(0, true), 0x04034b50);
    // End of central directory signature PK\x05\x06 at last 22 bytes
    assert.equal(view.getUint32(zip.byteLength - 22, true), 0x06054b50);
    assert.equal(view.getUint16(zip.byteLength - 22 + 10, true), 2);
  });

  it('builds a .jsdos bundle containing .jsdos/dosbox.conf', () => {
    const bundle = buildJsDosBundle('[autoexec]\nTEST.EXE\n', [
      { name: 'TEST.EXE', data: new Uint8Array([0x4d, 0x5a]) },
    ]);
    const asText = new TextDecoder().decode(bundle);
    assert.ok(asText.includes('.jsdos/dosbox.conf'));
    assert.ok(asText.includes('TEST.EXE'));
  });
});
