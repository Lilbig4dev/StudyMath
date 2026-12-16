import React, { useState, useEffect } from 'react';
import { Search, Film, Tv, Play, ArrowLeft, Star } from 'lucide-react';
import type { MovieItem } from '../utils/catalogUtils';

interface MovieRow {
  key: string;
  name: string;
  items: MovieItem[];
}

export const MoviesHub: React.FC = () => {
  const [mediaType, setMediaType] = useState<'movie' | 'tv'>('movie');
  const [rows, setRows] = useState<MovieRow[]>([]);
  const [searchResults, setSearchResults] = useState<MovieItem[] | null>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);

  const [watching, setWatching] = useState<MovieItem | null>(null);
  const [serverIdx, setServerIdx] = useState(0);
  const [season, setSeason] = useState(1);
  const [episode, setEpisode] = useState(1);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setSearchResults(null);
    fetch(`/api/movies/home?type=${mediaType}`)
      .then((r) => (r.ok ? r.json() : { rows: [] }))
      .then((data: { rows?: MovieRow[] }) => {
        if (!cancelled) setRows(data.rows || []);
      })
      .catch(() => {
        if (!cancelled) setRows([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mediaType]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) {
      setSearchResults(null);
      return;
    }
    setLoading(true);
    try {
      const r = await fetch(`/api/movies/search?type=${mediaType}&q=${encodeURIComponent(q)}`);
      const data = (await r.json()) as { items?: MovieItem[] };
      setSearchResults(data.items || []);
    } catch {
      setSearchResults([]);
    } finally {
      setLoading(false);
    }
  };

  const openWatch = (item: MovieItem) => {
    setWatching(item);
    setServerIdx(0);
    setSeason(1);
    setEpisode(1);
  };

  const watchUrl = watching
    ? `/host/boba/api/watch/go/${serverIdx}/${watching.type}/${watching.id}${
        watching.type === 'tv' ? `/${season}/${episode}` : ''
      }?c=6366f1`
    : '';

  const renderCard = (item: MovieItem) => {
    const posterUrl = item.poster ? `https://image.tmdb.org/t/p/w342${item.poster}` : null;
    return (
      <button
        key={`${item.type}-${item.id}`}
        type="button"
        onClick={() => openWatch(item)}
        className="group text-left bg-[#111520] border border-white/[0.07] hover:border-indigo-500/50 rounded-xl overflow-hidden transition-all hover:-translate-y-0.5 flex flex-col"
      >
        <div className="relative aspect-[2/3] w-full bg-[#0c0f17] overflow-hidden">
          {posterUrl ? (
            <img
              src={posterUrl}
              alt={item.name}
              loading="lazy"
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-slate-600">
              <Film className="w-8 h-8" />
            </div>
          )}
          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/45 transition-colors flex items-center justify-center">
            <div className="w-11 h-11 rounded-full bg-indigo-600 text-white flex items-center justify-center opacity-0 scale-90 group-hover:opacity-100 group-hover:scale-100 transition-all shadow-lg">
              <Play className="w-5 h-5 fill-current ml-0.5" />
            </div>
          </div>
        </div>

        <div className="p-2.5 space-y-0.5">
          <h3 className="text-xs font-bold text-slate-100 truncate">{item.name}</h3>
          <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <span>{item.year || '—'}</span>
            {item.score && (
              <>
                <span>·</span>
                <span className="inline-flex items-center gap-0.5 text-amber-300 font-mono">
                  <Star className="w-3 h-3 fill-current" />
                  {item.score}
                </span>
              </>
            )}
          </p>
        </div>
      </button>
    );
  };

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            Movies &amp; TV
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Catalog &amp; multi-server player imported from Boba, Cinera, and TTT
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <form onSubmit={handleSearch} className="relative sm:w-80">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (e.target.value === '' && searchResults !== null) setSearchResults(null);
              }}
              placeholder={`Search ${mediaType === 'tv' ? 'TV shows' : 'movies'}...`}
              className="w-full h-10 pl-10 pr-20 rounded-lg bg-[#111520] border border-white/[0.09] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
            />
            <button
              type="submit"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 h-7 px-3 rounded-md bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
            >
              Search
            </button>
          </form>

          <div className="flex items-center gap-1 bg-[#111520] border border-white/[0.08] rounded-lg p-1 self-start">
            <button
              type="button"
              onClick={() => setMediaType('movie')}
              className={`h-8 px-3 rounded-md text-xs font-semibold flex items-center gap-1.5 ${
                mediaType === 'movie' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Film className="w-3.5 h-3.5" />
              <span>Movies</span>
            </button>
            <button
              type="button"
              onClick={() => setMediaType('tv')}
              className={`h-8 px-3 rounded-md text-xs font-semibold flex items-center gap-1.5 ${
                mediaType === 'tv' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Tv className="w-3.5 h-3.5" />
              <span>TV Shows</span>
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-4">
          {Array.from({ length: 18 }).map((_, i) => (
            <div key={i} className="aspect-[2/3] rounded-xl bg-[#111520] border border-white/[0.05] animate-pulse" />
          ))}
        </div>
      ) : searchResults !== null ? (
        searchResults.length === 0 ? (
          <div className="py-16 text-center bg-[#111520] border border-white/[0.07] rounded-2xl">
            <p className="text-slate-200 font-semibold">No titles found.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-4">
            {searchResults.map(renderCard)}
          </div>
        )
      ) : (
        <div className="space-y-8">
          {rows.map((row) => (
            <div key={row.key} className="space-y-3">
              <h2 className="text-lg font-bold text-white">{row.name}</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-4">
                {(row.items || []).slice(0, 12).map(renderCard)}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Full-Screen Watch Modal */}
      {watching && (
        <div className="fixed inset-0 z-50 bg-[#05070b] flex flex-col">
          <div className="h-13 px-4 bg-[#0d111a] border-b border-white/[0.08] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setWatching(null)}
                className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-white flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-white truncate">{watching.name}</h2>
                <p className="text-[11px] text-slate-400 truncate">
                  {watching.type === 'tv' ? `Season ${season}, Episode ${episode}` : watching.year}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {watching.type === 'tv' && (
                <div className="flex items-center gap-1.5 text-xs">
                  <label className="text-slate-400">S</label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={season}
                    onChange={(e) => setSeason(Math.max(1, Number(e.target.value) || 1))}
                    className="w-12 h-8 px-2 rounded bg-[#090b10] border border-white/[0.1] text-white font-mono"
                  />
                  <label className="text-slate-400">E</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={episode}
                    onChange={(e) => setEpisode(Math.max(1, Number(e.target.value) || 1))}
                    className="w-12 h-8 px-2 rounded bg-[#090b10] border border-white/[0.1] text-white font-mono"
                  />
                </div>
              )}

              <select
                aria-label="Select stream server"
                value={serverIdx}
                onChange={(e) => setServerIdx(Number(e.target.value))}
                className="h-8 px-2.5 rounded-lg bg-[#090b10] border border-white/[0.1] text-xs font-semibold text-slate-200"
              >
                <option value={0}>Server 1</option>
                <option value={1}>Server 2</option>
                <option value={2}>Server 3</option>
              </select>
            </div>
          </div>

          <div className="flex-1 bg-black">
            <iframe
              key={watchUrl}
              src={watchUrl}
              title={watching.name}
              sandbox="allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-presentation"
              allow="fullscreen; autoplay"
              className="w-full h-full border-0 block"
            />
          </div>
        </div>
      )}
    </section>
  );
};
