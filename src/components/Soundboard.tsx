import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Search,
  Volume2,
  Square,
  Heart,
  Loader2,
  Flame,
  Trophy,
  Clock,
  Layers,
  Disc3,
} from 'lucide-react';
import type { SoundboardItem, SolaraSoundItem } from '../utils/catalogUtils';

type BoardSource = 'online' | 'solara';
type FeedMode = 'all_time' | 'hot' | 'recent' | 'saved';

const SB_CATEGORIES = [
  { id: '', label: 'All' },
  { id: 'memes', label: 'Memes' },
  { id: 'games', label: 'Games' },
  { id: 'music', label: 'Music' },
  { id: 'movies', label: 'Movies' },
  { id: 'sfx', label: 'SFX' },
  { id: 'anime', label: 'Anime' },
  { id: 'reactions', label: 'Reactions' },
  { id: 'viral', label: 'Viral' },
];

const FAVORITE_SOUNDS_KEY = 'studymath_fav_sounds_v1';

function formatTaps(n: number): string {
  if (!n || n <= 0) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M plays`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K plays`;
  return `${n} plays`;
}

export const Soundboard: React.FC = () => {
  const [boardSource, setBoardSource] = useState<BoardSource>('online');
  const [feedMode, setFeedMode] = useState<FeedMode>('all_time');
  const [category, setCategory] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [sounds, setSounds] = useState<SoundboardItem[]>([]);
  const [solaraSounds, setSolaraSounds] = useState<SolaraSoundItem[]>([]);
  const [solaraVisible, setSolaraVisible] = useState(72);

  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [volume, setVolume] = useState(0.85);
  const [overlapMode, setOverlapMode] = useState(true);
  const [playingKeys, setPlayingKeys] = useState<Set<string>>(new Set());
  const [loadingAudioKey, setLoadingAudioKey] = useState<string | null>(null);

  const [savedSounds, setSavedSounds] = useState<SoundboardItem[]>(() => {
    try {
      const raw = localStorage.getItem(FAVORITE_SOUNDS_KEY);
      return raw ? (JSON.parse(raw) as SoundboardItem[]) : [];
    } catch {
      return [];
    }
  });

  const activeAudiosRef = useRef<Set<HTMLAudioElement>>(new Set());
  const seedCacheRef = useRef<{ all_time: SoundboardItem[]; hot: SoundboardItem[] } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(FAVORITE_SOUNDS_KEY, JSON.stringify(savedSounds));
    } catch {
      // ignore
    }
  }, [savedSounds]);

  useEffect(() => {
    for (const audio of activeAudiosRef.current) {
      audio.volume = volume;
    }
  }, [volume]);

  useEffect(() => {
    return () => {
      for (const audio of activeAudiosRef.current) {
        audio.pause();
        audio.src = '';
      }
      activeAudiosRef.current.clear();
    };
  }, []);

  // Load Solara 1,800 MP3 soundboard catalog when switched to Solara tab
  useEffect(() => {
    if (boardSource !== 'solara' || solaraSounds.length > 0) return;
    setLoading(true);
    fetch('/data/solara-soundboard.json')
      .then((r) => (r.ok ? r.json() : []))
      .then((list: SolaraSoundItem[]) => setSolaraSounds(list))
      .catch(() => setSolaraSounds([]))
      .finally(() => setLoading(false));
  }, [boardSource, solaraSounds.length]);

  const stopAll = useCallback(() => {
    for (const audio of activeAudiosRef.current) {
      audio.pause();
      audio.currentTime = 0;
    }
    activeAudiosRef.current.clear();
    setPlayingKeys(new Set());
    setLoadingAudioKey(null);
  }, []);

  const fetchSounds = useCallback(
    async (opts: { mode: FeedMode; cat: string; query: string; pageNum: number; append: boolean }) => {
      if (opts.mode === 'saved' && !opts.query) {
        setSounds(savedSounds);
        setHasMore(false);
        setLoading(false);
        setError(null);
        return;
      }

      if (opts.append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      if (
        !opts.append &&
        opts.pageNum === 1 &&
        !opts.query &&
        !opts.cat &&
        (opts.mode === 'all_time' || opts.mode === 'hot')
      ) {
        try {
          if (!seedCacheRef.current) {
            const seedRes = await fetch('/data/soundboard-seed.json');
            if (seedRes.ok) seedCacheRef.current = await seedRes.json();
          }
          const seedList = seedCacheRef.current?.[opts.mode];
          if (seedList && seedList.length > 0) {
            setSounds(seedList);
            setHasMore(true);
            setLoading(false);
            return;
          }
        } catch {
          // fallback
        }
      }

      try {
        let url: string;
        if (opts.query) {
          const filter = opts.mode === 'hot' || opts.mode === 'recent' ? opts.mode : 'all_time';
          url = `/api/soundboard/search?q=${encodeURIComponent(opts.query)}&filter=${filter}&page=${opts.pageNum}`;
        } else {
          const filter = opts.mode === 'saved' ? 'all_time' : opts.mode;
          const catParam = opts.cat ? `&category=${encodeURIComponent(opts.cat)}` : '';
          url = `/api/soundboard/feed?filter=${filter}${catParam}&page=${opts.pageNum}`;
        }

        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as { hasMore: boolean; sounds: SoundboardItem[] };
        setSounds((prev) => (opts.append ? [...prev, ...data.sounds] : data.sounds));
        setHasMore(Boolean(data.hasMore) && data.sounds.length > 0);
      } catch {
        setError('Could not load sounds from online-soundboard.com. Try again in a moment.');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [savedSounds]
  );

  useEffect(() => {
    if (boardSource !== 'online') return;
    setPage(1);
    fetchSounds({ mode: feedMode, cat: category, query: activeQuery, pageNum: 1, append: false });
  }, [boardSource, feedMode, category, activeQuery, fetchSounds]);

  const playUrl = (key: string, audioUrl: string) => {
    if (!overlapMode) stopAll();
    setLoadingAudioKey(key);
    const audio = new Audio(audioUrl);
    audio.volume = volume;
    activeAudiosRef.current.add(audio);

    const markStopped = () => {
      activeAudiosRef.current.delete(audio);
      setPlayingKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      setLoadingAudioKey((curr) => (curr === key ? null : curr));
    };

    audio.addEventListener('playing', () => {
      setLoadingAudioKey((curr) => (curr === key ? null : curr));
      setPlayingKeys((prev) => {
        const next = new Set(prev);
        next.add(key);
        return next;
      });
    });

    audio.addEventListener('ended', markStopped);
    audio.addEventListener('error', markStopped);
    audio.play().catch(markStopped);
  };

  const toggleSaveSound = (sound: SoundboardItem) => {
    setSavedSounds((prev) => {
      const exists = prev.some((s) => s.id === sound.id);
      if (exists) return prev.filter((s) => s.id !== sound.id);
      return [sound, ...prev];
    });
  };

  const filteredSolara = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    if (!q) return solaraSounds;
    return solaraSounds.filter((s) => s.title.toLowerCase().includes(q));
  }, [solaraSounds, searchInput]);

  const savedIdSet = new Set(savedSounds.map((s) => s.id));

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (boardSource === 'online') {
      setActiveQuery(searchInput.trim());
    }
  };

  const handleLoadMore = () => {
    const nextPage = page + 1;
    setPage(nextPage);
    fetchSounds({ mode: feedMode, cat: category, query: activeQuery, pageNum: nextPage, append: true });
  };

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-5">
      {/* Header + Board Switcher + Playback Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            Soundboard
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Live clips from online-soundboard.com + 1,800 instant MP3 sounds from Solara
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Board Library Switcher */}
          <div className="flex items-center gap-1 bg-[#111520] border border-white/[0.08] rounded-lg p-1">
            <button
              type="button"
              onClick={() => setBoardSource('online')}
              className={`h-7 px-3 rounded-md text-xs font-semibold transition-colors ${
                boardSource === 'online' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              online-soundboard.com
            </button>
            <button
              type="button"
              onClick={() => setBoardSource('solara')}
              className={`h-7 px-3 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                boardSource === 'solara' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Disc3 className="w-3.5 h-3.5" />
              <span>Solara (1,800 MP3s)</span>
            </button>
          </div>

          <div className="flex items-center gap-2 bg-[#111520] border border-white/[0.08] rounded-lg px-3 h-9">
            <Volume2 className="w-4 h-4 text-indigo-400 shrink-0" />
            <input
              type="range"
              aria-label="Soundboard volume"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              className="w-20 accent-indigo-500 cursor-pointer"
            />
            <span className="font-mono text-[11px] text-slate-400 w-8 text-right">
              {Math.round(volume * 100)}%
            </span>
          </div>

          <button
            type="button"
            onClick={() => setOverlapMode((v) => !v)}
            className={`h-9 px-3 rounded-lg text-xs font-semibold border flex items-center gap-1.5 transition-colors ${
              overlapMode
                ? 'bg-indigo-600/20 border-indigo-500/40 text-indigo-200'
                : 'bg-[#111520] border-white/[0.08] text-slate-400 hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{overlapMode ? 'Overlap: On' : 'Single Play'}</span>
          </button>

          <button
            type="button"
            onClick={stopAll}
            className="h-9 px-3.5 rounded-lg text-xs font-bold bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/30 text-rose-200 flex items-center gap-1.5 transition-colors"
          >
            <Square className="w-3 h-3 fill-current" />
            <span>Stop All</span>
          </button>
        </div>
      </div>

      {/* Search & Feed Filter Bar */}
      <div className="flex flex-col md:flex-row gap-3">
        <form onSubmit={handleSearchSubmit} className="relative flex-1 max-w-xl">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value);
              if (boardSource === 'online' && e.target.value === '' && activeQuery) setActiveQuery('');
            }}
            placeholder={
              boardSource === 'solara'
                ? 'Filter 1,800 Solara MP3 sounds...'
                : 'Search online-soundboard.com (e.g. vine boom, bruh, metal pipe, fnaf)...'
            }
            className="w-full h-10 pl-10 pr-24 rounded-lg bg-[#111520] border border-white/[0.09] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
          />
          {boardSource === 'online' && (
            <button
              type="submit"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 h-7 px-3 rounded-md bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white transition-colors"
            >
              Search
            </button>
          )}
        </form>

        {boardSource === 'online' && (
          <div className="flex items-center gap-1 bg-[#111520] border border-white/[0.08] rounded-lg p-1 self-start">
            {(
              [
                { id: 'all_time', label: 'Top All Time', icon: Trophy },
                { id: 'hot', label: 'Hot', icon: Flame },
                { id: 'recent', label: 'Recent', icon: Clock },
                { id: 'saved', label: `Saved (${savedSounds.length})`, icon: Heart },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveQuery('');
                  setSearchInput('');
                  setFeedMode(id);
                }}
                className={`h-8 px-3 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  feedMode === id && !activeQuery
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Category Filter Strip (online-soundboard.com) */}
      {boardSource === 'online' && !activeQuery && feedMode !== 'saved' && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {SB_CATEGORIES.map((c) => (
            <button
              key={c.id || 'all'}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                category === c.id
                  ? 'bg-white text-slate-950'
                  : 'bg-[#111520] text-slate-400 hover:text-white border border-white/[0.06]'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}

      {error && boardSource === 'online' && (
        <div className="p-4 rounded-xl bg-rose-950/30 border border-rose-500/30 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Solara 1,800 MP3 Pad Grid */}
      {boardSource === 'solara' ? (
        loading ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
            {Array.from({ length: 24 }).map((_, i) => (
              <div key={i} className="h-20 rounded-xl bg-[#111520] animate-pulse" />
            ))}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
              {filteredSolara.slice(0, solaraVisible).map((s) => {
                const key = `solara-${s.id}`;
                const isPlaying = playingKeys.has(key);
                const isBusy = loadingAudioKey === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => playUrl(key, `/api/soundboard/solara${s.path}`)}
                    className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition-all ${
                      isPlaying
                        ? 'bg-indigo-950/50 border-indigo-400 ring-2 ring-indigo-500/30'
                        : 'bg-[#111520] border-white/[0.07] hover:border-indigo-500/50'
                    }`}
                  >
                    <div
                      className="w-8 h-8 rounded-lg shrink-0 flex items-center justify-center text-white"
                      style={{ backgroundColor: s.color || '#4f46e5' }}
                    >
                      {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Volume2 className="w-4 h-4" />}
                    </div>
                    <span className="text-xs font-bold text-slate-100 line-clamp-2 leading-tight">
                      {s.title}
                    </span>
                  </button>
                );
              })}
            </div>
            {solaraVisible < filteredSolara.length && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={() => setSolaraVisible((n) => n + 72)}
                  className="h-10 px-6 rounded-lg bg-[#111520] hover:bg-[#192030] border border-white/[0.1] text-sm font-semibold text-white"
                >
                  Load More ({(filteredSolara.length - solaraVisible).toLocaleString()} remaining)
                </button>
              </div>
            )}
          </>
        )
      ) : loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5">
          {Array.from({ length: 18 }).map((_, i) => (
            <div key={i} className="h-36 rounded-xl bg-[#111520] border border-white/[0.05] animate-pulse" />
          ))}
        </div>
      ) : sounds.length === 0 ? (
        <div className="py-16 text-center bg-[#111520] border border-white/[0.06] rounded-2xl">
          <p className="text-slate-300 font-semibold">No sound clips found.</p>
          <p className="text-xs text-slate-500 mt-1">
            {feedMode === 'saved'
              ? 'Click the heart icon on any sound pad to save it here.'
              : 'Try a different keyword or switch back to Top All Time.'}
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5">
            {sounds.map((sound) => {
              const key = `online-${sound.id}`;
              const isPlaying = playingKeys.has(key);
              const isBusy = loadingAudioKey === key;
              const isSaved = savedIdSet.has(sound.id);
              const previewUrl = sound.preview ? `/api/soundboard/preview/${sound.preview}` : null;

              return (
                <div
                  key={sound.id}
                  className={`group relative rounded-xl overflow-hidden border transition-all ${
                    isPlaying
                      ? 'bg-indigo-950/40 border-indigo-400 ring-2 ring-indigo-500/30'
                      : 'bg-[#111520] border-white/[0.07] hover:border-indigo-500/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => playUrl(key, `/api/soundboard/audio/${sound.id}`)}
                    className="w-full text-left flex flex-col focus:outline-none"
                  >
                    <div className="relative h-24 w-full bg-[#0c0f17] overflow-hidden">
                      {previewUrl ? (
                        <img
                          src={previewUrl}
                          alt={sound.title}
                          loading="lazy"
                          decoding="async"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).style.display = 'none';
                          }}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                      ) : null}

                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent flex items-center justify-center">
                        <div
                          className={`w-9 h-9 rounded-full flex items-center justify-center transition-transform ${
                            isPlaying
                              ? 'bg-indigo-500 text-white scale-110'
                              : 'bg-black/60 text-white group-hover:bg-indigo-600'
                          }`}
                        >
                          {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Volume2 className="w-4 h-4" />}
                        </div>
                      </div>
                    </div>

                    <div className="p-2.5 space-y-0.5">
                      <p className="text-xs font-bold text-slate-100 truncate">{sound.title}</p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {formatTaps(sound.taps) || sound.category}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSaveSound(sound);
                    }}
                    aria-label={isSaved ? `Remove ${sound.title} from saved` : `Save ${sound.title}`}
                    className={`absolute top-2 right-2 w-7 h-7 rounded-lg flex items-center justify-center backdrop-blur-md transition-opacity ${
                      isSaved
                        ? 'bg-rose-500/90 text-white opacity-100'
                        : 'bg-black/55 text-slate-300 hover:text-white opacity-0 group-hover:opacity-100 focus:opacity-100'
                    }`}
                  >
                    <Heart className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
                  </button>
                </div>
              );
            })}
          </div>

          {hasMore && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={loadingMore}
                onClick={handleLoadMore}
                className="h-10 px-6 rounded-lg bg-[#111520] hover:bg-[#192030] border border-white/[0.1] text-sm font-semibold text-white flex items-center gap-2 transition-colors disabled:opacity-50"
              >
                {loadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{loadingMore ? 'Loading more sounds...' : 'Load More Sounds'}</span>
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
};
