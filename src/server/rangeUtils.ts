export interface ByteRange {
  start: number;
  end: number | null;
}

/**
 * Parses a single HTTP Range header like "bytes=0-524287" or "bytes=1024-".
 * Returns null for missing, malformed, suffix-only, or multi-range headers.
 */
export function parseByteRange(header?: string | null): ByteRange | null {
  if (!header || typeof header !== 'string') return null;
  const match = header.trim().match(/^bytes=(\d+)-(\d*)$/i);
  if (!match) return null;
  const start = Number.parseInt(match[1], 10);
  if (!Number.isSafeInteger(start) || start < 0) return null;
  if (!match[2]) return { start, end: null };
  const end = Number.parseInt(match[2], 10);
  if (!Number.isSafeInteger(end) || end < start) return null;
  return { start, end };
}

/**
 * Parses Content-Range header like "bytes 0-524287/94371840" into start, end, and total.
 */
export function parseContentRange(
  header?: string | null
): { start: number; end: number; total: number | null } | null {
  if (!header || typeof header !== 'string') return null;
  const match = header.trim().match(/^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i);
  if (!match) return null;
  const start = Number.parseInt(match[1], 10);
  const end = Number.parseInt(match[2], 10);
  const total = match[3] === '*' ? null : Number.parseInt(match[3], 10);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start) {
    return null;
  }
  return {
    start,
    end,
    total: total !== null && Number.isSafeInteger(total) ? total : null,
  };
}

/**
 * Computes the exact byte length expected for a byte-range response.
 * Returns null when length cannot be determined upfront.
 */
export function expectedRangeLength(
  reqRange: ByteRange | null,
  contentRangeHeader?: string | null
): number | null {
  const cr = parseContentRange(contentRangeHeader);
  if (cr) {
    return cr.end - cr.start + 1;
  }
  if (reqRange && reqRange.end !== null) {
    return reqRange.end - reqRange.start + 1;
  }
  return null;
}

/**
 * Returns true if the upstream path points to binary/archive/WASM content
 * that must never be compressed or altered by reverse proxies/CDNs.
 */
export function isImmutableBinaryAssetPath(cleanPath: string): boolean {
  const pathOnly = cleanPath.split('?')[0].toLowerCase();
  return /\.(?:zip|part\d+|wasm|wasm\.ea|jsdos|iso|bin|data|pck|wad|pak|chd|rom|cue|gz)$/i.test(
    pathOnly
  );
}
