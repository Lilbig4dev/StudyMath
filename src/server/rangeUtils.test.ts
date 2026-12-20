import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  expectedRangeLength,
  isImmutableBinaryAssetPath,
  parseByteRange,
  parseContentRange,
} from './rangeUtils.ts';

describe('rangeUtils', () => {
  it('parses bounded and open-ended byte ranges safely', () => {
    assert.deepEqual(parseByteRange('bytes=0-524287'), { start: 0, end: 524287 });
    assert.deepEqual(parseByteRange('bytes=1024-'), { start: 1024, end: null });
    assert.equal(parseByteRange('bytes=500-100'), null);
    assert.equal(parseByteRange('items=0-10'), null);
    assert.equal(parseByteRange(null), null);
  });

  it('parses Content-Range headers and computes exact expected lengths', () => {
    assert.deepEqual(parseContentRange('bytes 0-524287/94371840'), {
      start: 0,
      end: 524287,
      total: 94371840,
    });
    assert.equal(
      expectedRangeLength(parseByteRange('bytes=0-524287'), 'bytes 0-524287/94371840'),
      524288
    );
    assert.equal(
      expectedRangeLength(parseByteRange('bytes=0-524287'), null),
      524288
    );
    assert.equal(
      expectedRangeLength(parseByteRange('bytes=0-'), 'bytes 0-99/100'),
      100
    );
  });

  it('identifies binary archive assets including split .partNNN chunks', () => {
    assert.equal(isImmutableBinaryAssetPath('/Boxedwine64/wine64.zip.part000'), true);
    assert.equal(isImmutableBinaryAssetPath('/Boxedwine64/wine32.zip.part002?v=1'), true);
    assert.equal(isImmutableBinaryAssetPath('/Boxedwine64/boxedwine64.wasm'), true);
    assert.equal(isImmutableBinaryAssetPath('/js-dos/latest/emulators/wdosbox.wasm.ea'), true);
    assert.equal(isImmutableBinaryAssetPath('/Boxedwine64/wine64.html'), false);
  });
});
