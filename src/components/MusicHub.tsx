import React, { useState, useEffect, useRef } from 'react';
import { Search, Play, Pause, Volume2, Music, SkipForward, SkipBack, Loader2 } from 'lucide-react';
import type { MusicTrack } from '../utils/catalogUtils';

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const MusicHub: React.FC = () => {
  const [source, setSource] = useState<'solara' | 'strobeeri'>('solara');
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [activeSearch, setActiveSearch] = useState('');

  const [currentTrack, setCurrentTrack] = useState<MusicTrack | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.8);

  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const url = activeSearch
      ? `/api/music/search?q=${encodeURIComponent(activeSearch)}`
      : `/api/music/discover?source=${source}`;

    fetch(url)
      .then((r) => (r.ok ? r.json() : { tracks: [] }))
      .then((data: { tracks?: MusicTrack[] }) => {
        if (!cancelled) setTracks(data.tracks || []);
      })
      .catch(() => {
        if (!cancelled) setTracks([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [source, activeSearch]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = volume;
    }
  }, [volume]);

  const playTrack = (track: MusicTrack) => {
    setCurrentTrack(track);
    setBuffering(true);
    setCurrentTime(0);
    setDuration(track.duration || 0);
    setIsPlaying(true);
  };

  const togglePlayPause = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
      setIsPlaying(true);
    } else {
      el.pause();
      setIsPlaying(false);
    }
  };

  const playRelative = (delta: number) => {
    if (!currentTrack || tracks.length === 0) return;
    const idx = tracks.findIndex((t) => t.id === currentTrack.id);
    if (idx < 0) return;
    const nextIdx = (idx + delta + tracks.length) % tracks.length;
    playTrack(tracks[nextIdx]);
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveSearch(query.trim());
  };

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6 pb-28">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            Music Player
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Live streaming audio imported from Solara &amp; Strobeeri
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
                if (e.target.value === '' && activeSearch) setActiveSearch('');
              }}
              placeholder="Search tracks or artists..."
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
              onClick={() => {
                setActiveSearch('');
                setQuery('');
                setSource('solara');
              }}
              className={`h-8 px-3 rounded-md text-xs font-semibold transition-colors ${
                source === 'solara' && !activeSearch
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Solara Feed
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveSearch('');
                setQuery('');
                setSource('strobeeri');
              }}
              className={`h-8 px-3 rounded-md text-xs font-semibold transition-colors ${
                source === 'strobeeri' && !activeSearch
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Strobeeri Feed
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="h-20 rounded-xl bg-[#111520] border border-white/[0.05] animate-pulse" />
          ))}
        </div>
      ) : tracks.length === 0 ? (
        <div className="py-16 text-center bg-[#111520] border border-white/[0.07] rounded-2xl">
          <p className="text-slate-200 font-semibold">No tracks found.</p>
          <p className="text-xs text-slate-500 mt-1">Try another search query or switch music feed.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {tracks.map((track) => {
            const active = currentTrack?.id === track.id;
            return (
              <button
                key={`${track.source}-${track.id}`}
                type="button"
                onClick={() => (active ? togglePlayPause() : playTrack(track))}
                className={`group flex items-center gap-3 p-3 rounded-xl border text-left transition-all ${
                  active
                    ? 'bg-indigo-950/40 border-indigo-500/60'
                    : 'bg-[#111520] border-white/[0.07] hover:border-indigo-500/40'
                }`}
              >
                <div className="relative w-14 h-14 rounded-lg bg-[#0c0f17] overflow-hidden shrink-0 flex items-center justify-center">
                  {track.artwork ? (
                    <img
                      src={track.artwork}
                      alt={track.title}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Music className="w-5 h-5 text-slate-500" />
                  )}
                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                    {active && isPlaying ? (
                      <Pause className="w-5 h-5 text-white fill-current" />
                    ) : (
                      <Play className="w-5 h-5 text-white fill-current ml-0.5" />
                    )}
                  </div>
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-100 truncate">{track.title}</p>
                  <p className="text-xs text-slate-400 truncate mt-0.5">{track.artist}</p>
                  <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                    {formatTime(track.duration)} · {track.source}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Persistent Audio Player Bar */}
      {currentTrack && (
        <div className="fixed bottom-0 inset-x-0 z-40 bg-[#0d111a]/95 backdrop-blur-md border-t border-white/[0.1] px-4 py-3">
          <audio
            ref={audioRef}
            key={`${currentTrack.source}-${currentTrack.id}`}
            src={`/api/music/stream/${currentTrack.source}/${encodeURIComponent(currentTrack.id)}`}
            autoPlay
            onPlaying={() => {
              setBuffering(false);
              setIsPlaying(true);
            }}
            onPause={() => setIsPlaying(false)}
            onWaiting={() => setBuffering(true)}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => {
              if (Number.isFinite(e.currentTarget.duration)) {
                setDuration(e.currentTarget.duration);
              }
            }}
            onEnded={() => playRelative(1)}
          />

          <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center gap-4">
            <div className="flex items-center gap-3 min-w-0 w-full sm:w-72">
              <div className="w-11 h-11 rounded-lg bg-[#141926] overflow-hidden shrink-0 flex items-center justify-center">
                {currentTrack.artwork ? (
                  <img src={currentTrack.artwork} alt={currentTrack.title} className="w-full h-full object-cover" />
                ) : (
                  <Music className="w-4 h-4 text-slate-400" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-white truncate">{currentTrack.title}</p>
                <p className="text-[11px] text-slate-400 truncate">{currentTrack.artist}</p>
              </div>
            </div>

            <div className="flex-1 flex flex-col items-center gap-1.5 w-full">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => playRelative(-1)}
                  aria-label="Previous track"
                  className="text-slate-400 hover:text-white"
                >
                  <SkipBack className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={togglePlayPause}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="w-9 h-9 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white flex items-center justify-center"
                >
                  {buffering ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => playRelative(1)}
                  aria-label="Next track"
                  className="text-slate-400 hover:text-white"
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              </div>

              <div className="w-full max-w-xl flex items-center gap-2">
                <span className="font-mono text-[10px] text-slate-400 w-9 text-right">
                  {formatTime(currentTime)}
                </span>
                <input
                  type="range"
                  aria-label="Seek track"
                  min={0}
                  max={Math.max(1, duration)}
                  value={Math.min(currentTime, Math.max(1, duration))}
                  onChange={(e) => {
                    const t = Number(e.target.value);
                    setCurrentTime(t);
                    if (audioRef.current) audioRef.current.currentTime = t;
                  }}
                  className="flex-1 accent-indigo-500 cursor-pointer h-1"
                />
                <span className="font-mono text-[10px] text-slate-400 w-9">
                  {formatTime(duration)}
                </span>
              </div>
            </div>

            <div className="hidden sm:flex items-center gap-2 w-36 justify-end">
              <Volume2 className="w-4 h-4 text-slate-400" />
              <input
                type="range"
                aria-label="Music volume"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                className="w-24 accent-indigo-500 cursor-pointer"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
