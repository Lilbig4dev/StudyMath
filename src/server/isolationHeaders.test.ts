import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  GAME_FRAME_ISOLATION_HEADERS,
  getTopLevelIsolationHeaders,
  isWebKitWithoutCredentialless,
} from './isolationHeaders.ts';

describe('isolationHeaders', () => {
  it('detects Chrome on iPhone (CriOS), Safari iOS, iPadOS, and macOS Safari as requiring require-corp', () => {
    const iphoneChrome =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1';
    const iphoneSafari =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
    const iphoneFirefox =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/132.0 Mobile/15E148 Safari/605.1.15';
    const macSafari =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
    const desktopChrome =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
    const androidChrome =
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
    const desktopFirefox =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0';

    assert.equal(isWebKitWithoutCredentialless(iphoneChrome), true);
    assert.equal(isWebKitWithoutCredentialless(iphoneSafari), true);
    assert.equal(isWebKitWithoutCredentialless(iphoneFirefox), true);
    assert.equal(isWebKitWithoutCredentialless(macSafari), true);
    assert.equal(isWebKitWithoutCredentialless(desktopChrome), false);
    assert.equal(isWebKitWithoutCredentialless(androidChrome), false);
    assert.equal(isWebKitWithoutCredentialless(desktopFirefox), false);
  });

  it('serves require-corp on top-level iPhone Chrome and credentialless on desktop Chrome', () => {
    const iphoneHeaders = getTopLevelIsolationHeaders(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 CriOS/131.0.0.0 Mobile/15E148 Safari/604.1'
    );
    assert.equal(iphoneHeaders['Cross-Origin-Opener-Policy'], 'same-origin');
    assert.equal(iphoneHeaders['Cross-Origin-Embedder-Policy'], 'require-corp');
    assert.equal(iphoneHeaders['Cross-Origin-Resource-Policy'], 'cross-origin');

    const chromeHeaders = getTopLevelIsolationHeaders(
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36'
    );
    assert.equal(chromeHeaders['Cross-Origin-Embedder-Policy'], 'credentialless');
    assert.equal(chromeHeaders['Cross-Origin-Resource-Policy'], 'cross-origin');
  });

  it('always uses require-corp and cross-origin CORP on game and emulator frames', () => {
    assert.equal(GAME_FRAME_ISOLATION_HEADERS['Cross-Origin-Opener-Policy'], 'same-origin');
    assert.equal(GAME_FRAME_ISOLATION_HEADERS['Cross-Origin-Embedder-Policy'], 'require-corp');
    assert.equal(GAME_FRAME_ISOLATION_HEADERS['Cross-Origin-Resource-Policy'], 'cross-origin');
  });
});
