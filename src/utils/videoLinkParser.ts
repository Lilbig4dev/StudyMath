export type VideoPlatform = 'youtube' | 'tiktok';
export type VideoAspect = 'landscape' | 'portrait';

export interface ParsedVideoLink {
  platform: VideoPlatform;
  kind: 'video' | 'short' | 'playlist' | 'shortlink';
  aspect: VideoAspect;
  id: string;
  canonicalUrl: string;
  embedUrl: string;
  altEmbedUrl?: string;
  startSeconds?: number;
  needsServerResolve?: boolean;
}

const ALLOWED_VIDEO_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'tiktok.com',
  'www.tiktok.com',
  'm.tiktok.com',
  'vm.tiktok.com',
  'vt.tiktok.com',
]);

export function parseYouTubeTimestamp(raw: string | null): number {
  if (!raw) return 0;
  const trimmed = raw.trim().toLowerCase();
  if (/^\d+$/.test(trimmed)) return Number.parseInt(trimmed, 10);
  let total = 0;
  const h = trimmed.match(/(\d+)h/);
  const m = trimmed.match(/(\d+)m/);
  const s = trimmed.match(/(\d+)s/);
  if (h) total += Number.parseInt(h[1], 10) * 3600;
  if (m) total += Number.parseInt(m[1], 10) * 60;
  if (s) total += Number.parseInt(s[1], 10);
  return total;
}

export function normalizeInputVideoUrl(rawInput: string): URL | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    u.protocol = 'https:';
    const host = u.hostname.toLowerCase();
    if (!ALLOWED_VIDEO_HOSTS.has(host)) return null;
    return u;
  } catch {
    return null;
  }
}

export function isAllowedVideoUrl(rawUrl: string): boolean {
  return normalizeInputVideoUrl(rawUrl) !== null;
}

export function buildYouTubeEmbedUrl(
  videoId: string,
  opts?: { noCookie?: boolean; startSeconds?: number; loop?: boolean; isPlaylist?: boolean }
): string {
  const host = opts?.noCookie === false ? 'www.youtube.com' : 'www.youtube-nocookie.com';
  const params = new URLSearchParams({
    autoplay: '1',
    rel: '0',
    modestbranding: '1',
    iv_load_policy: '3',
    playsinline: '1',
  });
  if (opts?.startSeconds && opts.startSeconds > 0) {
    params.set('start', String(opts.startSeconds));
  }
  if (opts?.loop && !opts?.isPlaylist) {
    params.set('loop', '1');
    params.set('playlist', videoId);
  }
  if (opts?.isPlaylist) {
    params.set('list', videoId);
    return `https://${host}/embed/videoseries?${params.toString()}`;
  }
  return `https://${host}/embed/${encodeURIComponent(videoId)}?${params.toString()}`;
}

export function buildTikTokEmbedUrl(videoId: string, opts?: { loop?: boolean; classic?: boolean }): string {
  if (opts?.classic) {
    return `https://www.tiktok.com/embed/v2/${encodeURIComponent(videoId)}`;
  }
  const params = new URLSearchParams({
    autoplay: '1',
    controls: '1',
    progress_bar: '1',
    play_button: '1',
    volume_control: '1',
    fullscreen_button: '1',
    timestamp: '1',
    description: '1',
    music_info: '1',
    rel: '0',
    loop: opts?.loop === false ? '0' : '1',
  });
  return `https://www.tiktok.com/player/v1/${encodeURIComponent(videoId)}?${params.toString()}`;
}

export function parseVideoLink(rawInput: string): ParsedVideoLink | null {
  const url = normalizeInputVideoUrl(rawInput);
  if (!url) return null;

  const host = url.hostname.toLowerCase();
  const pathParts = url.pathname.split('/').filter(Boolean);

  // 1. YouTube
  if (host.includes('youtube.com') || host.includes('youtube-nocookie.com') || host.includes('youtu.be')) {
    const startSeconds = parseYouTubeTimestamp(url.searchParams.get('t') || url.searchParams.get('start'));
    let videoId = '';
    let kind: ParsedVideoLink['kind'] = 'video';
    let aspect: VideoAspect = 'landscape';

    if (host.includes('youtu.be')) {
      videoId = pathParts[0] || '';
    } else if (pathParts[0] === 'shorts' && pathParts[1]) {
      videoId = pathParts[1];
      kind = 'short';
      aspect = 'portrait';
    } else if ((pathParts[0] === 'embed' || pathParts[0] === 'live' || pathParts[0] === 'v') && pathParts[1]) {
      videoId = pathParts[1];
    } else if (pathParts[0] === 'playlist' && url.searchParams.get('list')) {
      const listId = url.searchParams.get('list') || '';
      if (!/^[a-zA-Z0-9_-]{8,64}$/.test(listId)) return null;
      return {
        platform: 'youtube',
        kind: 'playlist',
        aspect: 'landscape',
        id: listId,
        canonicalUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(listId)}`,
        embedUrl: buildYouTubeEmbedUrl(listId, { noCookie: true, isPlaylist: true }),
        altEmbedUrl: buildYouTubeEmbedUrl(listId, { noCookie: false, isPlaylist: true }),
      };
    } else {
      videoId = url.searchParams.get('v') || '';
    }

    if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return null;

    return {
      platform: 'youtube',
      kind,
      aspect,
      id: videoId,
      canonicalUrl:
        kind === 'short'
          ? `https://www.youtube.com/shorts/${videoId}`
          : `https://www.youtube.com/watch?v=${videoId}`,
      embedUrl: buildYouTubeEmbedUrl(videoId, { noCookie: true, startSeconds }),
      altEmbedUrl: buildYouTubeEmbedUrl(videoId, { noCookie: false, startSeconds }),
      startSeconds,
    };
  }

  // 2. TikTok
  if (host.includes('tiktok.com')) {
    // Direct numeric ID in /@user/video/123456... or /v/123456... or /embed/v2/123456... or /player/v1/123456...
    const videoMatch = url.pathname.match(/(?:\/video\/|\/embed\/v2\/|\/player\/v1\/|\/v\/)(\d{8,24})/);
    if (videoMatch) {
      const id = videoMatch[1];
      const hasUserVideoPath = /^\/@[^/]+\/video\/\d+/.test(url.pathname);
      const canonicalUrl = hasUserVideoPath
        ? `https://www.tiktok.com${url.pathname}`
        : `https://www.tiktok.com/@tiktok/video/${id}`;
      return {
        platform: 'tiktok',
        kind: 'video',
        aspect: 'portrait',
        id,
        canonicalUrl,
        embedUrl: buildTikTokEmbedUrl(id),
        altEmbedUrl: `https://www.tiktok.com/embed/v2/${id}`,
      };
    }

    // Short / share links like vm.tiktok.com/ZM..., vt.tiktok.com/..., tiktok.com/t/...
    if (
      host === 'vm.tiktok.com' ||
      host === 'vt.tiktok.com' ||
      pathParts[0] === 't'
    ) {
      const slug = pathParts[pathParts[0] === 't' ? 1 : 0] || '';
      if (!slug || !/^[a-zA-Z0-9_-]{4,32}$/.test(slug)) return null;
      return {
        platform: 'tiktok',
        kind: 'shortlink',
        aspect: 'portrait',
        id: slug,
        canonicalUrl: url.toString(),
        embedUrl: '',
        needsServerResolve: true,
      };
    }
  }

  return null;
}
