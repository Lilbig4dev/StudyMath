import crypto from 'node:crypto';

export type SoundboardFilter = 'all_time' | 'hot' | 'recent';

export interface SoundboardApiItem {
  id: number;
  title: string;
  category: string;
  preview: string;
  username: string;
  taps: number;
  createdAt?: string;
}

export interface SoundboardCursor {
  lastSeenId?: number;
  lastSeenTapCount?: number;
  lastSeenCreationDate?: string;
  lastSeenInterleaveKey?: string;
  feedSeed?: string;
  feedTimestamp?: string;
  poolCurHot?: string;
  poolCurId?: number;
}

const POOL_CUR_HOT_RE =
  /"next_pool_cursor"\s*:\s*\{[^{}]*"hot"\s*:\s*(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/;

const ISO_DATE_PREFIX_RE = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(?:\.(\d+))?/;

export function isoToCursorDate(iso: string): string {
  const m = iso.trim().match(ISO_DATE_PREFIX_RE);
  if (!m) {
    // Fallback if upstream already formatted YYYY-MM-DD HH:MM:SS.xxxxxx
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{1,6})?$/.test(iso.trim())) {
      return iso.trim();
    }
    return '';
  }
  const frac = (m[3] ?? '').padEnd(6, '0').slice(0, 6);
  return `${m[1]} ${m[2]}.${frac}`;
}

export function createHotFeedSeed(): string {
  const buf = crypto.randomBytes(8);
  const signed = buf.readBigInt64BE(0);
  return signed.toString();
}

export function encodeSoundboardCursor(cursor: SoundboardCursor | null): string | null {
  if (!cursor) return null;
  const clean: SoundboardCursor = {};
  if (typeof cursor.lastSeenId === 'number' && Number.isInteger(cursor.lastSeenId) && cursor.lastSeenId > 0) {
    clean.lastSeenId = cursor.lastSeenId;
  }
  if (typeof cursor.lastSeenTapCount === 'number' && Number.isFinite(cursor.lastSeenTapCount)) {
    clean.lastSeenTapCount = Math.trunc(cursor.lastSeenTapCount);
  }
  if (typeof cursor.lastSeenCreationDate === 'string' && cursor.lastSeenCreationDate) {
    clean.lastSeenCreationDate = cursor.lastSeenCreationDate.slice(0, 40);
  }
  if (typeof cursor.lastSeenInterleaveKey === 'string' && cursor.lastSeenInterleaveKey) {
    clean.lastSeenInterleaveKey = cursor.lastSeenInterleaveKey.slice(0, 64);
  }
  if (typeof cursor.feedSeed === 'string' && /^-?\d{1,25}$/.test(cursor.feedSeed)) {
    clean.feedSeed = cursor.feedSeed;
  }
  if (typeof cursor.feedTimestamp === 'string' && cursor.feedTimestamp.length <= 40) {
    clean.feedTimestamp = cursor.feedTimestamp;
  }
  if (typeof cursor.poolCurHot === 'string' && /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(cursor.poolCurHot)) {
    clean.poolCurHot = cursor.poolCurHot;
  }
  if (typeof cursor.poolCurId === 'number' && Number.isInteger(cursor.poolCurId) && cursor.poolCurId > 0) {
    clean.poolCurId = cursor.poolCurId;
  }
  if (Object.keys(clean).length === 0) return null;
  return Buffer.from(JSON.stringify(clean), 'utf8').toString('base64url');
}

export function decodeSoundboardCursor(raw: unknown): SoundboardCursor | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1024) return null;
  try {
    const json = Buffer.from(trimmed, 'base64url').toString('utf8');
    const obj = JSON.parse(json) as Record<string, unknown>;
    if (!obj || typeof obj !== 'object') return null;
    const out: SoundboardCursor = {};
    if (typeof obj.lastSeenId === 'number' && Number.isInteger(obj.lastSeenId) && obj.lastSeenId > 0) {
      out.lastSeenId = obj.lastSeenId;
    }
    if (typeof obj.lastSeenTapCount === 'number' && Number.isFinite(obj.lastSeenTapCount)) {
      out.lastSeenTapCount = Math.trunc(obj.lastSeenTapCount);
    }
    if (
      typeof obj.lastSeenCreationDate === 'string' &&
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{1,6})?$/.test(obj.lastSeenCreationDate)
    ) {
      out.lastSeenCreationDate = obj.lastSeenCreationDate;
    }
    if (
      typeof obj.lastSeenInterleaveKey === 'string' &&
      /^-?\d+(?:\.\d+)?$/.test(obj.lastSeenInterleaveKey)
    ) {
      out.lastSeenInterleaveKey = obj.lastSeenInterleaveKey;
    }
    if (typeof obj.feedSeed === 'string' && /^-?\d{1,25}$/.test(obj.feedSeed)) {
      out.feedSeed = obj.feedSeed;
    }
    if (
      typeof obj.feedTimestamp === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(obj.feedTimestamp)
    ) {
      out.feedTimestamp = obj.feedTimestamp;
    }
    if (
      typeof obj.poolCurHot === 'string' &&
      /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(obj.poolCurHot)
    ) {
      out.poolCurHot = obj.poolCurHot;
    }
    if (typeof obj.poolCurId === 'number' && Number.isInteger(obj.poolCurId) && obj.poolCurId > 0) {
      out.poolCurId = obj.poolCurId;
    }
    return Object.keys(out).length > 0 ? out : null;
  } catch {
    return null;
  }
}

export function normalizeSoundboardResult(raw: unknown): SoundboardApiItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const out: SoundboardApiItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    const id = Number(s.id || 0);
    if (!Number.isInteger(id) || id <= 0 || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      title: String(s.filename || `Sound #${id}`),
      category: String(s.category || 'memes'),
      preview: String(s.previewimage || ''),
      username: String(s.username || 'community'),
      taps: Number(s.ranked_tap_count || s.tap_count || 0),
      createdAt: typeof s.creationdate === 'string' ? s.creationdate : undefined,
    });
  }
  return out;
}

export function buildUpstreamActionParams(opts: {
  action: 'get-video-data' | 'search-video-data';
  filter: SoundboardFilter;
  category?: string;
  searchText?: string;
  cursor?: SoundboardCursor | null;
}): { params: URLSearchParams; feedSeed?: string; feedTimestamp?: string } {
  const params = new URLSearchParams({
    action: opts.action,
    filter: opts.filter,
  });

  if (opts.category) {
    params.set('data_category', opts.category);
  }
  if (opts.searchText) {
    params.set('search_text', opts.searchText);
  }

  let feedSeed = opts.cursor?.feedSeed;
  let feedTimestamp = opts.cursor?.feedTimestamp;

  if (opts.filter === 'hot') {
    if (!feedSeed) feedSeed = createHotFeedSeed();
    if (!feedTimestamp) feedTimestamp = new Date().toISOString();
    params.set('feed_seed', feedSeed);
    params.set('feed_timestamp', feedTimestamp);
    if (opts.cursor?.poolCurHot !== undefined && opts.cursor?.poolCurId !== undefined) {
      params.set('pool_cur_hot', opts.cursor.poolCurHot);
      params.set('pool_cur_id', String(opts.cursor.poolCurId));
    }
  }

  if (opts.cursor?.lastSeenId !== undefined) {
    params.set('last_seen_data_id', String(opts.cursor.lastSeenId));
    if (opts.filter === 'recent' && opts.cursor.lastSeenCreationDate) {
      params.set('last_seen_data_creationDate', opts.cursor.lastSeenCreationDate);
    } else if (opts.filter === 'hot' && opts.cursor.lastSeenInterleaveKey !== undefined) {
      params.set('last_seen_interleave_key', opts.cursor.lastSeenInterleaveKey);
    } else if (opts.filter === 'all_time' && opts.cursor.lastSeenTapCount !== undefined) {
      params.set('last_seen_tap_count', String(opts.cursor.lastSeenTapCount));
    }
  }

  return { params, feedSeed, feedTimestamp };
}

export function extractNextCursor(opts: {
  rawText: string;
  parsed: {
    has_more?: boolean;
    result?: unknown[];
    next_pool_cursor?: { hot?: unknown; id?: unknown };
  };
  filter: SoundboardFilter;
  feedSeed?: string;
  feedTimestamp?: string;
}): { nextCursor: string | null; hasMore: boolean } {
  const { rawText, parsed, filter, feedSeed, feedTimestamp } = opts;
  const rows = Array.isArray(parsed.result) ? parsed.result : [];
  const lastRaw = rows.length > 0 ? (rows[rows.length - 1] as Record<string, unknown>) : null;
  const poolHotMatch = rawText.match(POOL_CUR_HOT_RE);

  if (parsed.has_more && lastRaw) {
    const lastId = Number(lastRaw.id || 0);
    if (Number.isInteger(lastId) && lastId > 0) {
      const next: SoundboardCursor = { lastSeenId: lastId };
      if (filter === 'recent' && typeof lastRaw.creationdate === 'string') {
        const curDate = isoToCursorDate(lastRaw.creationdate);
        if (curDate) next.lastSeenCreationDate = curDate;
      } else if (filter === 'hot') {
        if (lastRaw.interleave_key !== undefined && lastRaw.interleave_key !== null) {
          next.lastSeenInterleaveKey = String(lastRaw.interleave_key);
        }
        if (feedSeed) next.feedSeed = feedSeed;
        if (feedTimestamp) next.feedTimestamp = feedTimestamp;
      } else if (filter === 'all_time') {
        const tapCount = Number(lastRaw.ranked_tap_count ?? 0);
        if (Number.isFinite(tapCount)) next.lastSeenTapCount = Math.trunc(tapCount);
      }
      const encoded = encodeSoundboardCursor(next);
      return { nextCursor: encoded, hasMore: Boolean(encoded) };
    }
  }

  if (
    filter === 'hot' &&
    poolHotMatch &&
    parsed.next_pool_cursor &&
    parsed.next_pool_cursor.id !== undefined
  ) {
    const poolCurId = Number(parsed.next_pool_cursor.id);
    if (Number.isInteger(poolCurId) && poolCurId > 0) {
      const encoded = encodeSoundboardCursor({
        feedSeed,
        feedTimestamp,
        poolCurHot: poolHotMatch[1],
        poolCurId,
      });
      return { nextCursor: encoded, hasMore: Boolean(encoded) };
    }
  }

  return { nextCursor: null, hasMore: false };
}

export function detectAudioContentType(
  buf: Buffer,
  urlHint?: string,
  upstreamContentType?: string | null
): string {
  const hintLower = (urlHint || '').split('?')[0].toLowerCase();

  if (buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    return 'audio/mp4';
  }
  if (buf.length >= 3 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
    return 'audio/mpeg';
  }
  if (buf.length >= 2 && buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) {
    if ((buf[1] & 0xf6) === 0xf0 || hintLower.endsWith('.aac')) {
      return 'audio/aac';
    }
    return 'audio/mpeg';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return 'audio/wav';
  }
  if (buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'OggS') {
    return 'audio/ogg';
  }
  if (buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'fLaC') {
    return 'audio/flac';
  }
  if (buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return 'audio/webm';
  }

  if (hintLower.endsWith('.m4a') || hintLower.endsWith('.mp4')) return 'audio/mp4';
  if (hintLower.endsWith('.mp3')) return 'audio/mpeg';
  if (hintLower.endsWith('.wav')) return 'audio/wav';
  if (hintLower.endsWith('.ogg')) return 'audio/ogg';
  if (hintLower.endsWith('.aac')) return 'audio/aac';
  if (hintLower.endsWith('.flac')) return 'audio/flac';
  if (hintLower.endsWith('.webm')) return 'audio/webm';

  if (upstreamContentType && upstreamContentType.toLowerCase().startsWith('audio/')) {
    return upstreamContentType.split(';')[0].trim().toLowerCase();
  }
  return 'audio/mp4';
}

export function resolveAudioByteRange(
  rangeHeader: string | undefined,
  totalLength: number
): { start: number; end: number } | 'unsatisfiable' | null {
  if (!rangeHeader || totalLength <= 0) return null;
  const match = rangeHeader.trim().match(/^bytes=(\d*)-(\d*)$/i);
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return null;

  let start: number;
  let end: number;

  if (!rawStart && rawEnd) {
    const suffix = Number.parseInt(rawEnd, 10);
    if (!Number.isFinite(suffix) || suffix <= 0) return 'unsatisfiable';
    start = Math.max(0, totalLength - suffix);
    end = totalLength - 1;
  } else {
    start = Number.parseInt(rawStart, 10);
    end = rawEnd ? Number.parseInt(rawEnd, 10) : totalLength - 1;
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalLength || end < start) {
    return 'unsatisfiable';
  }
  if (end >= totalLength) end = totalLength - 1;
  return { start, end };
}

