import type { GameSourceId } from './htmlRewriter';

export type SourceKey = GameSourceId;

export interface CatalogSourceEntry {
  /** Upstream source key */
  s: SourceKey;
  /** Sub-library identifier */
  sub: string;
  /** Human-readable source label */
  l: string;
  /** Path on upstream site */
  p: string;
}

export interface CatalogThumb {
  source: SourceKey;
  path: string;
}

export interface CatalogItem {
  id: string;
  title: string;
  desc: string;
  cat: string;
  pop: number;
  thumb: CatalogThumb | null;
  sources: CatalogSourceEntry[];
}

export interface CatalogStats {
  totalUniqueGames: number;
  totalTools: number;
  totalRawEntries: number;
  bySource: Partial<Record<SourceKey, number>>;
  importedAt: string;
}

export interface CatalogPayload {
  stats: CatalogStats;
  games: CatalogItem[];
  tools: CatalogItem[];
}

export interface SoundboardItem {
  id: number | string;
  source?: 'online' | 'custom';
  title: string;
  category: string;
  preview: string;
  username: string;
  userKey?: string;
  taps: number;
  createdAt?: string;
}

export type SortMode = 'popular' | 'az' | 'za' | 'sources';

export interface CatalogFilterOptions {
  search: string;
  source: 'all' | SourceKey;
  category: string;
  favoritesOnly: boolean;
  favoriteIds: Set<string>;
  sort: SortMode;
}

export const GAME_CATEGORIES = [
  'All',
  'Platformer',
  'Shooter',
  'Racing',
  'Sports',
  'Sandbox & Sim',
  'Puzzle & Strategy',
  'Horror',
  'Adventure & RPG',
  'Web Ports',
  'Arcade',
] as const;

export const SOURCE_FILTERS: { id: 'all' | SourceKey; label: string }[] = [
  { id: 'all', label: 'All Libraries' },
  { id: 'playtab', label: 'PlayTab' },
  { id: 'doszone', label: 'DOS Zone' },
  { id: 'noah', label: "Noah's Tutoring" },
  { id: 'basket', label: 'Basket / Kiwi' },
  { id: 'truffled', label: 'Truffled' },
];

export function buildGameHostUrl(source: SourceKey, rawPath: string): string {
  const clean = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  return `/host/${source}${clean}`;
}

export function buildThumbUrl(thumb: CatalogThumb | null): string | null {
  if (!thumb || !thumb.path) return null;
  if (/^https:\/\//i.test(thumb.path)) {
    return `/api/thumb/playtab-ext?u=${encodeURIComponent(thumb.path)}`;
  }
  if (/^http:\/\//i.test(thumb.path)) return null;
  const clean = thumb.path.startsWith('/') ? thumb.path : `/${thumb.path}`;
  return `/api/thumb/${thumb.source}${clean}`;
}

export function filterAndSortCatalog(
  items: CatalogItem[],
  opts: CatalogFilterOptions
): CatalogItem[] {
  const q = opts.search.trim().toLowerCase();

  const filtered = items.filter((item) => {
    if (opts.favoritesOnly && !opts.favoriteIds.has(item.id)) {
      return false;
    }
    if (opts.source !== 'all' && !item.sources.some((src) => src.s === opts.source)) {
      return false;
    }
    if (opts.category !== 'All' && item.cat !== opts.category) {
      return false;
    }
    if (q) {
      const inTitle = item.title.toLowerCase().includes(q);
      const inCat = item.cat.toLowerCase().includes(q);
      const inDesc = item.desc ? item.desc.toLowerCase().includes(q) : false;
      if (!inTitle && !inCat && !inDesc) return false;
    }
    return true;
  });

  if (opts.sort === 'popular') {
    if (!q) return filtered;
    return [...filtered].sort((a, b) => {
      const aExact = a.title.toLowerCase().startsWith(q) ? 1 : 0;
      const bExact = b.title.toLowerCase().startsWith(q) ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      return b.pop - a.pop || a.title.localeCompare(b.title);
    });
  }

  if (opts.sort === 'az') {
    return [...filtered].sort((a, b) => a.title.localeCompare(b.title));
  }

  if (opts.sort === 'za') {
    return [...filtered].sort((a, b) => b.title.localeCompare(a.title));
  }

  return [...filtered].sort(
    (a, b) => b.sources.length - a.sources.length || b.pop - a.pop || a.title.localeCompare(b.title)
  );
}
