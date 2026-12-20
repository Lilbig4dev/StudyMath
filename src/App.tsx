import React, { useState, useEffect, useMemo } from 'react';
import { Search, SlidersHorizontal, Clock, X, Heart } from 'lucide-react';
import { Navbar, type ActiveTab } from './components/Navbar';
import { GameCard } from './components/GameCard';
import { GamePlayerModal } from './components/GamePlayerModal';
import { Soundboard } from './components/Soundboard';
import { CloakModal } from './components/CloakModal';
import { FakeDisguiseScreen } from './components/FakeDisguiseScreen';
import { ProfileModal } from './components/ProfileModal';
import { AuthGate } from './components/AuthGate';
import { OwnerSecurityModal } from './components/OwnerSecurityModal';
import { HtmlRunnerSection } from './components/HtmlRunnerSection';
import { ExeRunnerSection } from './components/ExeRunnerSection';
import { IsoRunnerSection } from './components/IsoRunnerSection';
import { WatchSection } from './components/WatchSection';
import { BrowserSection } from './components/BrowserSection';
import { useProfile } from './contexts/ProfileContext';
import { useOnlinePresence } from './hooks/useOnlinePresence';
import { applyTabCloak } from './utils/cloakManager';
import {
  GAME_CATEGORIES,
  SOURCE_FILTERS,
  filterAndSortCatalog,
  type CatalogItem,
  type CatalogPayload,
  type SourceKey,
  type SortMode,
} from './utils/catalogUtils';

const FAVORITES_KEY = 'studymath_favorite_games_v2';
const RECENT_KEY = 'studymath_recent_games_v2';
const CLOAK_KEY = 'studymath_active_cloak';
const PANIC_KEY_STORAGE = 'studymath_panic_key';
const PANIC_ACTION_STORAGE = 'studymath_panic_action';
const PAGE_SIZE = 60;

export default function App() {
  const { authReady, authenticated, profile, accessToken, initialOnlineCount } = useProfile();
  const onlineCount = useOnlinePresence(accessToken, initialOnlineCount);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [ownerSecurityOpen, setOwnerSecurityOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('games');
  const [catalog, setCatalog] = useState<CatalogPayload | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  // Game Filters
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | SourceKey>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>('popular');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Active Game / Tool / Site Player
  const [activeItem, setActiveItem] = useState<CatalogItem | null>(null);

  // Favorites & Recently Played
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(FAVORITES_KEY);
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [recentIds, setRecentIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(RECENT_KEY);
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });

  // Stealth & Cloak State
  const [isCloakOpen, setIsCloakOpen] = useState(false);
  const [activeCloak, setActiveCloak] = useState<string>(
    () => localStorage.getItem(CLOAK_KEY) || 'default'
  );
  const [panicKey, setPanicKey] = useState<string>(
    () => localStorage.getItem(PANIC_KEY_STORAGE) || ']'
  );
  const [panicAction, setPanicAction] = useState<'fake_classroom' | 'fake_docs' | 'redirect'>(
    () =>
      (localStorage.getItem(PANIC_ACTION_STORAGE) as 'fake_classroom' | 'fake_docs' | 'redirect') ||
      'fake_classroom'
  );
  const [disguiseMode, setDisguiseMode] = useState<'classroom' | 'docs' | null>(null);

  // Load real imported catalog JSON
  useEffect(() => {
    let cancelled = false;
    fetch('/data/catalog.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<CatalogPayload>;
      })
      .then((data) => {
        if (!cancelled) setCatalog(data);
      })
      .catch(() => {
        if (!cancelled) setCatalogError('Failed to load imported games catalog.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(favoriteIds));
    } catch {
      // ignore
    }
  }, [favoriteIds]);

  useEffect(() => {
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(recentIds));
    } catch {
      // ignore
    }
  }, [recentIds]);

  useEffect(() => {
    applyTabCloak(activeCloak);
    localStorage.setItem(CLOAK_KEY, activeCloak);
  }, [activeCloak]);

  useEffect(() => {
    localStorage.setItem(PANIC_KEY_STORAGE, panicKey);
  }, [panicKey]);

  useEffect(() => {
    localStorage.setItem(PANIC_ACTION_STORAGE, panicAction);
  }, [panicAction]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [search, sourceFilter, categoryFilter, favoritesOnly, sortMode, activeTab]);

  // Global Panic Hotkey Listener
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && disguiseMode) {
        setDisguiseMode(null);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key.toLowerCase() === panicKey.toLowerCase()) {
        e.preventDefault();
        if (panicAction === 'redirect') {
          window.location.href = 'https://classroom.google.com';
        } else {
          setDisguiseMode(panicAction === 'fake_docs' ? 'docs' : 'classroom');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [panicKey, panicAction, disguiseMode]);

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const allItemsMap = useMemo(() => {
    const map = new Map<string, CatalogItem>();
    if (!catalog) return map;
    for (const g of catalog.games) map.set(g.id, g);
    for (const t of catalog.tools) map.set(t.id, t);
    return map;
  }, [catalog]);

  const recentItems = useMemo(
    () => recentIds.map((id) => allItemsMap.get(id)).filter((x): x is CatalogItem => Boolean(x)),
    [recentIds, allItemsMap]
  );

  const filteredGames = useMemo(() => {
    if (!catalog) return [];
    return filterAndSortCatalog(catalog.games, {
      search,
      source: sourceFilter,
      category: categoryFilter,
      favoritesOnly,
      favoriteIds: favoriteSet,
      sort: sortMode,
    });
  }, [catalog, search, sourceFilter, categoryFilter, favoritesOnly, favoriteSet, sortMode]);

  const visibleItems = useMemo(
    () => filteredGames.slice(0, visibleCount),
    [filteredGames, visibleCount]
  );

  const filteredTools = useMemo(() => {
    if (!catalog) return [];
    const q = search.trim().toLowerCase();
    if (!q) return catalog.tools;
    return catalog.tools.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.cat.toLowerCase().includes(q) ||
        (t.desc && t.desc.toLowerCase().includes(q))
    );
  }, [catalog, search]);

  const handleToggleFavorite = (id: string) => {
    setFavoriteIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev]
    );
  };

  const handlePlayItem = (item: CatalogItem) => {
    setActiveItem(item);
    if (!item.id.startsWith('site-')) {
      setRecentIds((prev) => [item.id, ...prev.filter((id) => id !== item.id)].slice(0, 12));
    }
  };

  const handleTriggerPanic = () => {
    if (panicAction === 'redirect') {
      window.location.href = 'https://classroom.google.com';
    } else {
      setDisguiseMode(panicAction === 'fake_docs' ? 'docs' : 'classroom');
    }
  };

  const hasActiveFilters =
    Boolean(search.trim()) || sourceFilter !== 'all' || categoryFilter !== 'All' || favoritesOnly;

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#07090f] flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-2 border-indigo-500/30 border-t-indigo-400 animate-spin" />
      </div>
    );
  }

  if (!authenticated) {
    return <AuthGate onlineCount={onlineCount} />;
  }

  return (
    <div className="min-h-screen bg-[#090b10] text-slate-100 flex flex-col">
      <Navbar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          setActiveItem(null);
          setSearch('');
        }}
        panicKey={panicKey}
        onOpenCloak={() => setIsCloakOpen(true)}
        onTriggerPanic={handleTriggerPanic}
        profile={profile}
        onOpenProfile={() => setProfileModalOpen(true)}
        onlineCount={onlineCount}
      />

      <main className="flex-1">
        {activeTab === 'browser' ? (
          <BrowserSection />
        ) : activeTab === 'watch' ? (
          <WatchSection />
        ) : activeTab === 'iso-runner' ? (
          <IsoRunnerSection />
        ) : activeTab === 'exe-runner' ? (
          <ExeRunnerSection
            onSearchCatalog={(q) => {
              setActiveTab('games');
              setSourceFilter('all');
              setCategoryFilter('All');
              setFavoritesOnly(false);
              setSearch(q);
            }}
          />
        ) : activeTab === 'html-runner' ? (
          <HtmlRunnerSection />
        ) : activeTab === 'soundboard' ? (
          <Soundboard />
        ) : activeTab === 'tools' ? (
          <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                  Web Tools
                </h1>
                <p className="text-sm text-slate-400 mt-1">
                  {catalog
                    ? `${catalog.tools.length} imported HTML/JS browser apps including Blender, Krita, Godot 3.7, Dolphin, and Firefox`
                    : 'Loading imported web tools...'}
                </p>
              </div>

              <div className="relative w-full sm:w-80 lg:w-96">
                <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search imported web tools (Blender, Krita, Godot...)"
                  className="w-full h-10 pl-10 pr-9 rounded-lg bg-[#111520] border border-white/[0.09] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {filteredTools.length === 0 ? (
              <div className="py-16 text-center bg-[#111520] border border-white/[0.07] rounded-2xl">
                <p className="text-slate-200 font-semibold">No matching web tools found.</p>
                <p className="text-xs text-slate-500 mt-1">Try another tool name or clear your search.</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                {filteredTools.map((tool) => (
                  <GameCard
                    key={tool.id}
                    item={tool}
                    isFavorite={favoriteSet.has(tool.id)}
                    onPlay={handlePlayItem}
                    onToggleFavorite={handleToggleFavorite}
                  />
                ))}
              </div>
            )}
          </section>
        ) : (
          <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
            {/* Compact Header + Primary Search */}
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                  Game Library
                </h1>
                <p className="text-sm text-slate-400 mt-1">
                  {catalog
                    ? `${catalog.stats.totalUniqueGames.toLocaleString()} real games imported across PlayTab, DOS Zone, Noah's Tutoring, Basket / Kiwi, and Truffled`
                    : 'Loading imported library...'}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full lg:w-auto">
                <div className="relative flex-1 sm:w-80 lg:w-96">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search games (Red Dead Redemption, Slope, OvO, BitLife...)"
                    className="w-full h-10 pl-10 pr-9 rounded-lg bg-[#111520] border border-white/[0.09] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch('')}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 h-10 px-3 rounded-lg bg-[#111520] border border-white/[0.09] shrink-0">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
                  <select
                    aria-label="Sort games"
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as SortMode)}
                    className="bg-transparent text-xs font-semibold text-slate-200 focus:outline-none cursor-pointer"
                  >
                    <option value="popular" className="bg-[#111520]">Popular</option>
                    <option value="sources" className="bg-[#111520]">Most Sources</option>
                    <option value="az" className="bg-[#111520]">A to Z</option>
                    <option value="za" className="bg-[#111520]">Z to A</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Source & Category Filter Bars */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {SOURCE_FILTERS.map((src) => {
                  const active = sourceFilter === src.id && !favoritesOnly;
                  return (
                    <button
                      key={src.id}
                      type="button"
                      onClick={() => {
                        setFavoritesOnly(false);
                        setSourceFilter(src.id);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-indigo-600 text-white'
                          : 'bg-[#111520] text-slate-300 hover:text-white border border-white/[0.07]'
                      }`}
                    >
                      {src.label}
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => setFavoritesOnly((v) => !v)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition-colors ${
                    favoritesOnly
                      ? 'bg-rose-600 text-white'
                      : 'bg-[#111520] text-slate-300 hover:text-white border border-white/[0.07]'
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${favoritesOnly ? 'fill-current' : ''}`} />
                  <span>Saved ({favoriteIds.length})</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {GAME_CATEGORIES.map((cat) => {
                  const active = categoryFilter === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-white text-slate-950 font-semibold'
                          : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.05]'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      setSourceFilter('all');
                      setCategoryFilter('All');
                      setFavoritesOnly(false);
                    }}
                    className="px-2.5 py-1 rounded-md text-xs font-semibold text-indigo-400 hover:text-indigo-300 whitespace-nowrap"
                  >
                    Reset filters
                  </button>
                )}
              </div>
            </div>

            {/* Recently Played Strip */}
            {!hasActiveFilters && recentItems.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                  <Clock className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Continue Playing</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3.5">
                  {recentItems.slice(0, 6).map((item) => (
                    <GameCard
                      key={`recent-${item.id}`}
                      item={item}
                      isFavorite={favoriteSet.has(item.id)}
                      onPlay={handlePlayItem}
                      onToggleFavorite={handleToggleFavorite}
                    />
                  ))}
                </div>
              </div>
            )}

            {catalogError && (
              <div className="p-4 rounded-xl bg-rose-950/30 border border-rose-500/30 text-sm text-rose-200">
                {catalogError}
              </div>
            )}

            {!catalog && !catalogError ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                {Array.from({ length: 24 }).map((_, i) => (
                  <div key={i} className="aspect-[16/13] rounded-xl bg-[#111520] border border-white/[0.05] animate-pulse" />
                ))}
              </div>
            ) : visibleItems.length === 0 ? (
              <div className="py-16 text-center bg-[#111520] border border-white/[0.07] rounded-2xl">
                <p className="text-slate-200 font-semibold">
                  {favoritesOnly ? 'No favorite games saved yet.' : 'No matching games found.'}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {favoritesOnly
                    ? 'Click the heart icon on any game card to save it here.'
                    : 'Try another title or reset your library and category filters.'}
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>
                    Showing <strong className="text-slate-200 font-mono">{visibleItems.length.toLocaleString()}</strong> of{' '}
                    <strong className="text-slate-200 font-mono">{filteredGames.length.toLocaleString()}</strong> games
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                  {visibleItems.map((item) => (
                    <GameCard
                      key={item.id}
                      item={item}
                      isFavorite={favoriteSet.has(item.id)}
                      onPlay={handlePlayItem}
                      onToggleFavorite={handleToggleFavorite}
                    />
                  ))}
                </div>

                {visibleCount < filteredGames.length && (
                  <div className="flex justify-center pt-4">
                    <button
                      type="button"
                      onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                      className="h-10 px-6 rounded-lg bg-[#111520] hover:bg-[#192030] border border-white/[0.1] text-sm font-semibold text-white transition-colors"
                    >
                      Load More ({Math.min(PAGE_SIZE, filteredGames.length - visibleCount)} more of{' '}
                      {(filteredGames.length - visibleCount).toLocaleString()} remaining)
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </main>

      <GamePlayerModal
        item={activeItem}
        preferredSource={sourceFilter === 'all' ? undefined : sourceFilter}
        isFavorite={activeItem ? favoriteSet.has(activeItem.id) : false}
        onToggleFavorite={handleToggleFavorite}
        onClose={() => setActiveItem(null)}
      />

      <ProfileModal
        isOpen={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
        onOpenOwnerSecurity={() => setOwnerSecurityOpen(true)}
      />

      <OwnerSecurityModal
        isOpen={ownerSecurityOpen}
        onClose={() => setOwnerSecurityOpen(false)}
        onlineCount={onlineCount}
      />

      <CloakModal
        isOpen={isCloakOpen}
        onClose={() => setIsCloakOpen(false)}
        activeCloak={activeCloak}
        onSelectCloak={setActiveCloak}
        panicKey={panicKey}
        onSetPanicKey={setPanicKey}
        panicAction={panicAction}
        onSetPanicAction={setPanicAction}
      />

      {disguiseMode && (
        <FakeDisguiseScreen mode={disguiseMode} onExit={() => setDisguiseMode(null)} />
      )}
    </div>
  );
}
