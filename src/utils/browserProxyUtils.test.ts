import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeBrowserInput,
  buildPrimaryBridgeUrl,
  buildBackupBridgeUrl,
  buildViewerFrameSrc,
  extractDomainLabel,
  EDUCATIONALS_BACKEND_URL,
  EDUCATIONALS_WISP_URL,
  FRAME_NODES,
} from './browserProxyUtils.ts';

test('normalizeBrowserInput converts search queries and bare domains cleanly', () => {
  assert.equal(
    normalizeBrowserInput('arch linux'),
    'https://www.google.com/search?q=arch%20linux'
  );
  assert.equal(
    normalizeBrowserInput('arch linux', 'duckduckgo'),
    'https://duckduckgo.com/?q=arch%20linux'
  );
  assert.equal(normalizeBrowserInput('wikipedia.org'), 'https://wikipedia.org');
  assert.equal(
    normalizeBrowserInput('https://example.com/test?a=1', 'bing'),
    'https://example.com/test?a=1'
  );
  assert.equal(normalizeBrowserInput('   '), '');
});

test('buildViewerFrameSrc builds Educationals CDN Wisp, primary, backup, and direct URLs cleanly', () => {
  assert.equal(FRAME_NODES[0].url, EDUCATIONALS_WISP_URL);

  const primary = buildPrimaryBridgeUrl('https://www.google.com/');
  assert.match(
    primary,
    /^https:\/\/cdn\.jsdelivr\.net\/gh\/Onex558\/Sx-entertainment-proxy-@main\/classGoogle\.svg\?goto=https%3A%2F%2Fwww\.google\.com%2F$/
  );

  const backup = buildBackupBridgeUrl('https://www.google.com/', FRAME_NODES[0].url);
  assert.match(
    backup,
    /^https:\/\/cdn\.jsdelivr\.net\/gh\/lightspedfr\/zakastatic@main\/logo-b2b3e4d75f89f6104a35c1c7a5972ddd1be2cf72\.svg\?w1=.*&go=/
  );

  assert.equal(buildViewerFrameSrc('https://example.com', 'primary'), buildPrimaryBridgeUrl('https://example.com'));
  assert.equal(
    buildViewerFrameSrc('https://example.com', 'backup', FRAME_NODES[0].url),
    buildBackupBridgeUrl('https://example.com', FRAME_NODES[0].url)
  );
  assert.equal(buildViewerFrameSrc('https://example.com', 'edu'), EDUCATIONALS_BACKEND_URL);
});

test('extractDomainLabel returns host or New Tab cleanly', () => {
  assert.equal(extractDomainLabel('https://www.archlinux.org/packages/'), 'archlinux.org');
  assert.equal(extractDomainLabel(null), 'New Tab');
});
