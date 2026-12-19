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
    thumb: { source: 'truffled', path: '/png/slope.jpg' },
    sources: [
      { s: 'truffled', sub: 'truffled', l: 'Truffled', p: '/games/slope/index.html' },
      { s: 'noah', sub: 'noah', l: "Noah's Tutoring", p: '/games/slope.html' },
    ],
  },
  {
    id: 'ovo',
    title: 'OvO',
    desc: '',
    cat: 'Platformer',
    pop: 250,
    thumb: { source: 'noah', path: '/images/1.png' },
    sources: [{ s: 'noah', sub: 'noah', l: "Noah's Tutoring", p: '/games/ovo.html' }],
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
  {
    id: 'wolfenstein-3d',
    title: 'Wolfenstein 3D',
    desc: 'Classic DOS FPS',
    cat: 'Shooter',
    pop: 220,
    thumb: { source: 'doszone', path: '/images/wolf3d.webp' },
    sources: [{ s: 'doszone', sub: 'top', l: 'DOS Zone', p: '/wolfenstein-3d-1992' }],
  },
];

describe('catalogUtils', () => {
  it('builds safe internal host and thumb URLs', () => {
    assert.equal(buildGameHostUrl('noah', 'games/ovo.html'), '/host/noah/games/ovo.html');
    assert.equal(buildThumbUrl({ source: 'basket', path: '/images/a.png' }), '/api/thumb/basket/images/a.png');
    assert.equal(
      buildThumbUrl({ source: 'playtab', path: 'https://images.igdb.com/igdb/image/upload/t_cover_big/co2n91.jpg' }),
      '/api/thumb/playtab-ext?u=https%3A%2F%2Fimages.igdb.com%2Figdb%2Fimage%2Fupload%2Ft_cover_big%2Fco2n91.jpg'
    );
    assert.equal(buildThumbUrl({ source: 'playtab', path: 'http://insecure.example/a.png' }), null);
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

    const byDosZone = filterAndSortCatalog(SAMPLE, {
      search: '',
      source: 'doszone',
      category: 'All',
      favoritesOnly: false,
      favoriteIds: new Set(),
      sort: 'popular',
    });
    assert.deepEqual(byDosZone.map((g) => g.id), ['wolfenstein-3d']);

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
    assert.deepEqual(az.map((g) => g.id), ['coreball', 'ovo', 'slope', 'wolfenstein-3d']);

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
