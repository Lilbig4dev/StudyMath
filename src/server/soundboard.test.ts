import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildUpstreamActionParams,
  decodeSoundboardCursor,
  detectAudioContentType,
  encodeSoundboardCursor,
  extractNextCursor,
  isoToCursorDate,
  normalizeSoundboardResult,
  resolveAudioByteRange,
} from './soundboardApi.ts';
import { SoundboardStore } from './soundboardStore.ts';

describe('soundboardApi pagination & normalization', () => {
  it('converts ISO timestamps into cursor timestamps matching upstream format', () => {
    assert.equal(isoToCursorDate('2026-12-20T12:55:41.424189'), '2026-12-20 12:55:41.424189');
    assert.equal(isoToCursorDate('2026-12-20T12:55:41.42Z'), '2026-12-20 12:55:41.420000');
  });

  it('deduplicates repeated sound IDs during normalization', () => {
    const items = normalizeSoundboardResult([
      { id: 10, filename: 'A', category: 'memes', previewimage: 'a.jpg', username: 'u1', ranked_tap_count: 50 },
      { id: 10, filename: 'A dup', category: 'memes', previewimage: 'a.jpg', username: 'u1', ranked_tap_count: 50 },
      { id: 20, filename: 'B', category: 'games', previewimage: 'b.jpg', username: 'u2', ranked_tap_count: 25 },
    ]);
    assert.equal(items.length, 2);
    assert.deepEqual(items.map((x) => x.id), [10, 20]);
  });

  it('extracts and round-trips cursor for all_time, recent, and hot pool transitions', () => {
    const allTime = extractNextCursor({
      rawText: '{}',
      parsed: {
        has_more: true,
        result: [{ id: 93340, ranked_tap_count: 257550 }],
      },
      filter: 'all_time',
    });
    assert.equal(allTime.hasMore, true);
    const decodedAll = decodeSoundboardCursor(allTime.nextCursor);
    assert.deepEqual(decodedAll, { lastSeenId: 93340, lastSeenTapCount: 257550 });

    const { params } = buildUpstreamActionParams({
      action: 'get-video-data',
      filter: 'all_time',
      category: 'games',
      cursor: decodedAll,
    });
    assert.equal(params.get('data_category'), 'games');
    assert.equal(params.get('last_seen_data_id'), '93340');
    assert.equal(params.get('last_seen_tap_count'), '257550');

    const hotRaw = '{"has_more":false,"result":[],"next_pool_cursor":{"hot":270.7342692651111,"id":93550}}';
    const hotCur = extractNextCursor({
      rawText: hotRaw,
      parsed: JSON.parse(hotRaw),
      filter: 'hot',
      feedSeed: '12345',
      feedTimestamp: '2026-12-20T12:00:00.000Z',
    });
    assert.equal(hotCur.hasMore, true);
    const decodedHot = decodeSoundboardCursor(hotCur.nextCursor);
    assert.equal(decodedHot?.poolCurHot, '270.7342692651111');
    assert.equal(decodedHot?.poolCurId, 93550);
  });

  it('rejects malformed or tampered cursors cleanly', () => {
    assert.equal(decodeSoundboardCursor('not-valid-base64-json!!!'), null);
    const encoded = encodeSoundboardCursor({
      lastSeenId: 5,
      lastSeenCreationDate: 'invalid; DROP TABLE',
    });
    assert.equal(decodeSoundboardCursor(encoded)?.lastSeenCreationDate, undefined);
  });
});

describe('SoundboardStore custom uploads', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const d of tempDirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it('stores validated MP3/WAV uploads, persists across reload, and enforces owner/uploader delete permissions', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-store-'));
    tempDirs.push(dir);

    // Minimal valid RIFF/WAVE header + silence
    const wavHeader = Buffer.alloc(44);
    wavHeader.write('RIFF', 0, 'ascii');
    wavHeader.writeUInt32LE(36, 4);
    wavHeader.write('WAVE', 8, 'ascii');
    wavHeader.write('fmt ', 12, 'ascii');
    wavHeader.write('data', 36, 'ascii');
    const wavDataUrl = `data:audio/wav;base64,${wavHeader.toString('base64')}`;

    const store = new SoundboardStore(dir);
    const created = store.create({
      title: 'Vine Boom Custom',
      category: 'memes',
      audioDataUrl: wavDataUrl,
      username: 'Tester',
      userKey: 'tester',
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    assert.equal(store.getAudioFile(created.sound.id)?.mime, 'audio/wav');
    assert.equal(store.recordTap(created.sound.id), 1);

    // Reload from disk to verify persistence
    const reloaded = new SoundboardStore(dir);
    assert.equal(reloaded.list().length, 1);
    assert.equal(reloaded.list()[0].title, 'Vine Boom Custom');
    assert.equal(reloaded.list()[0].taps, 1);

    // Non-owner, non-uploader cannot delete
    const denied = reloaded.delete(created.sound.id, 'otheruser', false);
    assert.equal(denied.ok, false);

    // Uploader can delete
    const allowed = reloaded.delete(created.sound.id, 'tester', false);
    assert.equal(allowed.ok, true);
    assert.equal(reloaded.list().length, 0);
  });

  it('rejects non-audio payloads disguised with audio MIME types', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-store-'));
    tempDirs.push(dir);
    const store = new SoundboardStore(dir);
    const fakeAudio = `data:audio/mpeg;base64,${Buffer.from('<script>alert(1)</script>').toString('base64')}`;
    const res = store.create({
      title: 'Bad File',
      category: 'memes',
      audioDataUrl: fakeAudio,
      username: 'Tester',
      userKey: 'tester',
    });
    assert.equal(res.ok, false);
  });
});

describe('soundboardApi audio sniffing and HTTP byte-range serving', () => {
  it('corrects mislabeled audio/mpeg and video/mp4 containers to audio/mp4 using magic bytes', () => {
    const m4aBuf = Buffer.from([0x00, 0x00, 0x00, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20]);
    assert.equal(detectAudioContentType(m4aBuf, 'https://cdn.example/clip.m4a', 'audio/mpeg'), 'audio/mp4');

    const mp4Buf = Buffer.from([0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
    assert.equal(detectAudioContentType(mp4Buf, 'https://cdn.example/clip.mp4', 'video/mp4'), 'audio/mp4');

    const mp3Buf = Buffer.from([0x49, 0x44, 0x33, 0x04, 0x00, 0x00]);
    assert.equal(detectAudioContentType(mp3Buf, 'https://cdn.example/clip.mp3', 'application/octet-stream'), 'audio/mpeg');
  });

  it('parses iOS Safari single-byte probes, open ranges, suffix ranges, and rejects invalid ranges', () => {
    assert.deepEqual(resolveAudioByteRange('bytes=0-1', 30387), { start: 0, end: 1 });
    assert.deepEqual(resolveAudioByteRange('bytes=1024-', 30387), { start: 1024, end: 30386 });
    assert.deepEqual(resolveAudioByteRange('bytes=-500', 30387), { start: 29887, end: 30386 });
    assert.deepEqual(resolveAudioByteRange('bytes=0-999999', 30387), { start: 0, end: 30386 });
    assert.equal(resolveAudioByteRange('bytes=40000-40010', 30387), 'unsatisfiable');
    assert.equal(resolveAudioByteRange(undefined, 30387), null);
  });
});

