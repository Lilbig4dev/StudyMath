export const GAME_FRAME_ISOLATION_HEADERS: Record<string, string> = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'cross-origin',
};

/**
 * Returns true for browsers whose engine (WebKit / Safari / all iOS & iPadOS
 * browsers including Chrome on iPhone "CriOS", Firefox "FxiOS", Edge "EdgiOS")
 * does NOT support Cross-Origin-Embedder-Policy: credentialless and therefore
 * requires COEP: require-corp to unlock window.crossOriginIsolated and SharedArrayBuffer.
 */
export function isWebKitWithoutCredentialless(userAgent?: string | string[] | null): boolean {
  const ua = Array.isArray(userAgent) ? userAgent.join(' ') : String(userAgent || '');
  if (!ua) return false;
  // Every browser on iOS/iPadOS uses WebKit under the hood (CriOS, FxiOS, EdgiOS, OPiOS, Safari)
  if (/\b(?:iPhone|iPad|iPod|CriOS|FxiOS|EdgiOS|OPiOS)\b/i.test(ua)) {
    return true;
  }
  // Desktop Safari (has Safari/ token without Chrome/Chromium/Edge/Opera/Firefox/Android tokens)
  if (/\bSafari\//i.test(ua) && !/\b(?:Chrome|Chromium|Edg|OPR|Firefox|Android)\b/i.test(ua)) {
    return true;
  }
  return false;
}

/**
 * Computes top-level app shell COOP/COEP/CORP headers:
 * - iOS/iPadOS/Safari (including Chrome on iPhone): COEP: require-corp (required by WebKit for SharedArrayBuffer)
 * - Chromium/Firefox: COEP: credentialless (enables SharedArrayBuffer while keeping third-party Watch/Video embeds working)
 */
export function getTopLevelIsolationHeaders(userAgent?: string | string[] | null): Record<string, string> {
  return {
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': isWebKitWithoutCredentialless(userAgent)
      ? 'require-corp'
      : 'credentialless',
    'Cross-Origin-Resource-Policy': 'cross-origin',
  };
}
