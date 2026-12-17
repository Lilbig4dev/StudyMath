import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVideoLink, isAllowedVideoUrl, parseYouTubeTimestamp } from './videoLinkParser.ts';

test('parseVideoLink handles all YouTube URL formats with privacy nocookie embeds', () => {
  const std = parseVideoLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s');
  assert.ok(std);
  assert.equal(std.platform, 'youtube');
  assert.equal(std.id, 'dQw4w9WgXcQ');
  assert.equal(std.aspect, 'landscape');
  assert.equal(std.startSeconds, 90);
  assert.match(std.embedUrl, /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
  assert.match(std.embedUrl, /start=90/);

  const shortUrl = parseVideoLink('youtu.be/dQw4w9WgXcQ');
  assert.ok(shortUrl);
  assert.equal(shortUrl.id, 'dQw4w9WgXcQ');

  const ytShort = parseVideoLink('https://youtube.com/shorts/abcdefghijk');
  assert.ok(ytShort);
  assert.equal(ytShort.kind, 'short');
  assert.equal(ytShort.aspect, 'portrait');

  const playlist = parseVideoLink('https://www.youtube.com/playlist?list=PL1234567890ABCDEF');
  assert.ok(playlist);
  assert.equal(playlist.kind, 'playlist');
  assert.match(playlist.embedUrl, /videoseries\?.*list=PL1234567890ABCDEF/);
});

test('parseVideoLink handles full and short TikTok URLs', () => {
  const full = parseVideoLink('https://www.tiktok.com/@scout2015/video/6718335390845095173');
  assert.ok(full);
  assert.equal(full.platform, 'tiktok');
  assert.equal(full.id, '6718335390845095173');
  assert.equal(full.aspect, 'portrait');
  assert.equal(full.needsServerResolve, undefined);
  assert.match(full.embedUrl, /^https:\/\/www\.tiktok\.com\/player\/v1\/6718335390845095173/);

  const vm = parseVideoLink('https://vm.tiktok.com/ZM8abcdef/');
  assert.ok(vm);
  assert.equal(vm.platform, 'tiktok');
  assert.equal(vm.kind, 'shortlink');
  assert.equal(vm.needsServerResolve, true);
});

test('isAllowedVideoUrl blocks non-video hosts and unsafe protocols', () => {
  assert.equal(isAllowedVideoUrl('http://127.0.0.1:8080/test'), false);
  assert.equal(isAllowedVideoUrl('https://evil.example.com/watch?v=1234567'), false);
  assert.equal(isAllowedVideoUrl('javascript:alert(1)'), false);
  assert.equal(isAllowedVideoUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), true);
  assert.equal(parseYouTubeTimestamp('45'), 45);
});
