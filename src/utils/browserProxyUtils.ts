export type SearchEngineId = 'google' | 'duckduckgo' | 'bing' | 'wikipedia';
export type FrameEngineId = 'primary' | 'backup';

export interface SearchEngineOption {
  id: SearchEngineId;
  label: string;
  template: string;
}

export interface NodeServerOption {
  id: string;
  label: string;
  url: string;
}

export const SEARCH_ENGINES: SearchEngineOption[] = [
  { id: 'google', label: 'Google', template: 'https://www.google.com/search?q=%s' },
  { id: 'duckduckgo', label: 'DuckDuckGo', template: 'https://duckduckgo.com/?q=%s' },
  { id: 'bing', label: 'Bing', template: 'https://www.bing.com/search?q=%s' },
  { id: 'wikipedia', label: 'Wikipedia', template: 'https://en.wikipedia.org/w/index.php?search=%s' },
];

export const FRAME_NODES: NodeServerOption[] = [
  { id: 'node1', label: 'Node 1', url: 'wss://bestspark.org/wisp/' },
  { id: 'node2', label: 'Node 2', url: 'wss://d1vajlb5xnngpm.cloudfront.net/api/' },
  { id: 'node3', label: 'Node 3', url: 'wss://wisp.mercurywork.shop/' },
  { id: 'node4', label: 'Node 4', url: 'wss://gointospace.app/wisp/' },
  { id: 'node5', label: 'Node 5', url: 'wss://anura.pro/' },
];

export const DEFAULT_BROWSER_BOOKMARKS: Array<{ name: string; url: string }> = [
  { name: 'Google', url: 'https://www.google.com/' },
  { name: 'YouTube', url: 'https://www.youtube.com/' },
  { name: 'Music', url: 'https://soundcloud.com/' },
  { name: 'Classroom', url: 'https://classroom.google.com/' },
  { name: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Main_Page' },
  { name: 'GitHub', url: 'https://github.com/explore' },
];

// Exact Axiom bridge endpoints
const PRIMARY_BRIDGE_URL =
  'https://cdn.jsdelivr.net/gh/Onex558/Sx-entertainment-proxy-@main/classGoogle.svg';
const BACKUP_BRIDGE_URL =
  'https://cdn.jsdelivr.net/gh/lightspedfr/zakastatic@main/logo-b2b3e4d75f89f6104a35c1c7a5972ddd1be2cf72.svg';

export function normalizeBrowserInput(
  raw: string,
  searchEngine: SearchEngineId = 'google'
): string {
  const value = raw.trim();
  if (!value) return '';

  if (/^https?:\/\//i.test(value)) {
    return value;
  }

  // Domain-like input without scheme
  if (!/\s/.test(value) && /^[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(?:[/?#].*)?$/i.test(value)) {
    return `https://${value}`;
  }

  const engine = SEARCH_ENGINES.find((s) => s.id === searchEngine) || SEARCH_ENGINES[0];
  return engine.template.replace('%s', encodeURIComponent(value));
}

function toBase64Url(str: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'utf8').toString('base64url');
  }
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function buildPrimaryBridgeUrl(targetUrl: string): string {
  return `${PRIMARY_BRIDGE_URL}?goto=${encodeURIComponent(targetUrl.trim())}`;
}

export function buildBackupBridgeUrl(
  targetUrl: string,
  nodeUrl: string = FRAME_NODES[0].url
): string {
  return `${BACKUP_BRIDGE_URL}?w1=${toBase64Url(nodeUrl)}&go=${toBase64Url(targetUrl.trim())}`;
}

export function buildViewerFrameSrc(
  targetUrl: string,
  engine: FrameEngineId,
  nodeUrl: string = FRAME_NODES[0].url
): string {
  if (engine === 'backup') {
    return buildBackupBridgeUrl(targetUrl, nodeUrl);
  }
  return buildPrimaryBridgeUrl(targetUrl);
}

export function extractDomainLabel(url: string | null): string {
  if (!url) return 'New Tab';
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return url;
  }
}

export function getFaviconUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname;
    return `https://www.google.com/s2/favicons?sz=64&domain=${encodeURIComponent(host)}`;
  } catch {
    return null;
  }
}
