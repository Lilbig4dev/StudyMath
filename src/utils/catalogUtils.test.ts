import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGameHostUrl,
  buildThumbUrl,
  filterAndSortCatalog,
  type CatalogItem,
} from './catalogUtils.ts';

const SAMPLE: CatalogItem[] = [
  {
    id: 'slope',
    title: 'Slope',
    desc: 'Roll down a neon hill',
    cat: 'Platformer',
    pop: 200,
    thumb: { source: 'sumi', path: '/i4rt/thumbnails/slope.jpg' },
    sources: [
      { s: 'sumi', sub: 'seraph', l: 'Sumi / DreamWorld', p: '/g2na/slope/index.html' },
      { s: 'voya', sub: 'gn-math', l: 'GN-Math / Voya', p: '/study2/slope.html' },
    ],
  },
  {
    id: 'ovo',
    title: 'OvO',
    desc: '',
    cat: 'Platformer',
    pop: 250,
    thumb: { source: 'voya', path: '/images/covers/1.png' },
    sources: [{ s: 'voya', sub: 'gn-math', l: 'GN-Math / Voya', p: '/study2/1-fde.html' }],
  },
  {
    id: 'coreball',
    title: 'Coreball',
    desc: '',
    cat: 'Arcade',
    pop: 150,
    thumb: { source: 'basket', path: '/images/coreball.png' },
    sources: [{ s: 'basket', sub: 'kiwi', l: 'Basket / Kiwi', p: '/_/19/' }],
  },
];

describe('catalogUtils', () => {
  it('builds safe internal host and thumb URLs', () => {
    assert.equal(buildGameHostUrl('voya', 'study2/1-fde.html'), '/host/voya/study2/1-fde.html');
    assert.equal(buildThumbUrl({ source: 'basket', path: '/images/a.png' }), '/api/thumb/basket/images/a.png');
    assert.equal(buildThumbUrl(null), null);
  });

  it('filters by search, source, category, and favorites', () => {
    const bySource = filterAndSortCatalog(SAMPLE, {
      search: '',
      source: 'basket',
      category: 'All',
      favoritesOnly: false,
      favoriteIds: new Set(),
      sort: 'popular',
    });
    assert.deepEqual(bySource.map((g) => g.id), ['coreball']);

    const bySearch = filterAndSortCatalog(SAMPLE, {
      search: 'slo',
      source: 'all',
      category: 'All',
      favoritesOnly: false,
      favoriteIds: new Set(),
      sort: 'popular',
    });
    assert.deepEqual(bySearch.map((g) => g.id), ['slope']);

    const byFav = filterAndSortCatalog(SAMPLE, {
      search: '',
      source: 'all',
      category: 'All',
      favoritesOnly: true,
      favoriteIds: new Set(['ovo']),
      sort: 'popular',
    });
    assert.deepEqual(byFav.map((g) => g.id), ['ovo']);
  });

  it('sorts alphabetically and by source count', () => {
    const az = filterAndSortCatalog(SAMPLE, {
      search: '',
      source: 'all',
      category: 'All',
      favoritesOnly: false,
      favoriteIds: new Set(),
      sort: 'az',
    });
    assert.deepEqual(az.map((g) => g.id), ['coreball', 'ovo', 'slope']);

    const bySources = filterAndSortCatalog(SAMPLE, {
      search: '',
      source: 'all',
      category: 'All',
      favoritesOnly: false,
      favoriteIds: new Set(),
      sort: 'sources',
    });
    assert.equal(bySources[0].id, 'slope');
  });
});
