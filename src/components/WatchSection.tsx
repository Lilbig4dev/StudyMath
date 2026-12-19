import React, { useState, useEffect, useMemo } from 'react';
import {
  PlayCircle,
  Link2,
  X,
  Repeat,
  Trash2,
  Play,
  ExternalLink,
  History,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import {
  buildTikTokEmbedUrl,
  buildYouTubeEmbedUrl,
  parseVideoLink,
  type ParsedVideoLink,
  type VideoAspect,
  type VideoPlatform,
} from '../utils/videoLinkParser';

const WATCH_HISTORY_STORAGE = 'studymath_watch_history_v1';

interface WatchedVideoItem {
  key: string; // `${platform}:${id}`
  platform: VideoPlatform;
  kind: ParsedVideoLink['kind'];
  aspect: VideoAspect;
  id: string;
  title: string;
  author: string;
  canonicalUrl: string;
  thumbnailUrl: string | null;
  startSeconds?: number;
  watchedAt: number;
}

function platformLabel(item: { platform: VideoPlatform; kind: ParsedVideoLink['kind'] }): string {
  if (item.platform === 'tiktok') return 'TikTok';
  if (item.kind === 'short') return 'YouTube Shorts';
  if (item.kind === 'playlist') return 'YouTube Playlist';
  return 'YouTube';
}

export const WatchSection: React.FC = () => {
  const [urlInput, setUrlInput] = useState('');
  const [resolving, setResolving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeVideo, setActiveVideo] = useState<WatchedVideoItem | null>(null);
  const [useAltEmbed, setUseAltEmbed] = useState(false);
  const [loopEnabled, setLoopEnabled] = useState(false);

  const [history, setHistory] = useState<WatchedVideoItem[]>(() => {
    try {
      const raw = localStorage.getItem(WATCH_HISTORY_STORAGE);
      return raw ? (JSON.parse(raw) as WatchedVideoItem[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(WATCH_HISTORY_STORAGE, JSON.stringify(history));
    } catch {
      // ignore
    }
  }, [history]);

  const currentEmbedSrc = useMemo(() => {
    if (!activeVideo) return '';
    if (activeVideo.platform === 'youtube') {
      return buildYouTubeEmbedUrl(activeVideo.id, {
        noCookie: !useAltEmbed,
        startSeconds: activeVideo.startSeconds,
        loop: loopEnabled,
        isPlaylist: activeVideo.kind === 'playlist',
      });
    }
    if (useAltEmbed) {
      return `https://www.tiktok.com/embed/v2/${encodeURIComponent(activeVideo.id)}`;
    }
    return buildTikTokEmbedUrl(activeVideo.id, { loop: loopEnabled });
  }, [activeVideo, loopEnabled, useAltEmbed]);

  const upsertHistory = (item: WatchedVideoItem) => {
    setHistory((prev) => [item, ...prev.filter((x) => x.key !== item.key)].slice(0, 30));
  };

  const enrichMetadata = async (base: WatchedVideoItem) => {
    try {
      const res = await fetch(`/api/video/resolve?url=${encodeURIComponent(base.canonicalUrl)}`);
      if (!res.ok) return;
      const meta = (await res.json()) as {
        title?: string;
        author?: string;
        thumbnailUrl?: string | null;
      };
      const enriched: WatchedVideoItem = {
        ...base,
        title: meta.title || base.title,
        author: meta.author || base.author,
        thumbnailUrl: meta.thumbnailUrl ?? base.thumbnailUrl,
      };
      setActiveVideo((curr) => (curr?.key === enriched.key ? enriched : curr));
      setHistory((prev) => prev.map((x) => (x.key === enriched.key ? enriched : x)));
    } catch {
      // keep base metadata
    }
  };

  const handleLoadUrl = async (rawValue?: string) => {
    const targetInput = (rawValue ?? urlInput).trim();
    if (!targetInput) {
      setErrorMsg('Paste a YouTube or TikTok link first.');
      return;
    }

    setErrorMsg(null);
    setUseAltEmbed(false);

    const parsed = parseVideoLink(targetInput);
    if (!parsed) {
      setErrorMsg('Enter a valid YouTube, YouTube Shorts, or TikTok link.');
      return;
    }

    if (parsed.needsServerResolve) {
      setResolving(true);
      try {
        const res = await fetch(`/api/video/resolve?url=${encodeURIComponent(parsed.canonicalUrl)}`);
        const data = (await res.json()) as Partial<ParsedVideoLink> & {
          error?: string;
          title?: string;
          author?: string;
          thumbnailUrl?: string | null;
        };
        if (!res.ok || !data.id || !data.platform) {
          setErrorMsg(data.error || 'Could not resolve that short link.');
          return;
        }
        const item: WatchedVideoItem = {
          key: `${data.platform}:${data.id}`,
          platform: data.platform,
          kind: data.kind || 'video',
          aspect: data.aspect || 'portrait',
          id: data.id,
          title: data.title || `TikTok Video (${data.id})`,
          author: data.author || 'TikTok',
          canonicalUrl: data.canonicalUrl || parsed.canonicalUrl,
          thumbnailUrl: data.thumbnailUrl ?? null,
          watchedAt: Date.now(),
        };
        setActiveVideo(item);
        upsertHistory(item);
      } catch {
        setErrorMsg('Network error resolving short video link.');
      } finally {
        setResolving(false);
      }
      return;
    }

    const immediate: WatchedVideoItem = {
      key: `${parsed.platform}:${parsed.id}`,
      platform: parsed.platform,
      kind: parsed.kind,
      aspect: parsed.aspect,
      id: parsed.id,
      title:
        parsed.platform === 'youtube'
          ? parsed.kind === 'playlist'
            ? 'YouTube Playlist'
            : `YouTube Video (${parsed.id})`
          : `TikTok Video (${parsed.id})`,
      author: parsed.platform === 'youtube' ? 'YouTube' : 'TikTok',
      canonicalUrl: parsed.canonicalUrl,
      thumbnailUrl:
        parsed.platform === 'youtube' && parsed.kind !== 'playlist'
          ? `https://i.ytimg.com/vi/${encodeURIComponent(parsed.id)}/hqdefault.jpg`
          : null,
      startSeconds: parsed.startSeconds,
      watchedAt: Date.now(),
    };

    setActiveVideo(immediate);
    upsertHistory(immediate);
    void enrichMetadata(immediate);
  };

  const handleSelectHistory = (item: WatchedVideoItem) => {
    setErrorMsg(null);
    setUseAltEmbed(false);
    setActiveVideo({ ...item, watchedAt: Date.now() });
    setUrlInput(item.canonicalUrl);
  };

  const handleDeleteHistory = (e: React.MouseEvent, key: string) => {
    e.stopPropagation();
    setHistory((prev) => prev.filter((x) => x.key !== key));
    if (activeVideo?.key === key) {
      setActiveVideo(null);
    }
  };

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header + URL Paste Form */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <PlayCircle className="w-6 h-6 text-indigo-400 shrink-0" />
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              Watch Video
            </h1>
          </div>
          <p className="text-sm text-slate-400 mt-1">
            Paste any YouTube, YouTube Shorts, Playlist, or TikTok link to watch in a clean, ad-free theater player.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleLoadUrl();
          }}
          className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full lg:w-[560px]"
        >
          <div className="relative flex-1">
            <Link2 className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="Paste YouTube or TikTok link (youtube.com, youtu.be, tiktok.com...)"
              aria-label="YouTube or TikTok link"
              className="w-full h-10 pl-10 pr-8 rounded-lg bg-[#111520] border border-white/[0.1] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
            />
            {urlInput && (
              <button
                type="button"
                aria-label="Clear link"
                onClick={() => {
                  setUrlInput('');
                  setErrorMsg(null);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={resolving}
            className="h-10 px-5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-xs font-bold text-white flex items-center justify-center gap-2 transition-colors shrink-0"
          >
            {resolving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            <span>{resolving ? 'Loading...' : 'Watch'}</span>
          </button>
        </form>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-500/35 text-xs text-rose-200 flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Main Split: Theater Left | History Right */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Video Theater Stage */}
        <div className="xl:col-span-8 space-y-3">
          <div className="relative bg-[#07090e] overflow-hidden flex flex-col rounded-2xl border border-white/[0.09]">
            {/* Stage Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#111520] border-b border-white/[0.08] shrink-0">
              <div className="min-w-0 flex-1 flex items-center gap-2">
                <span className="text-xs sm:text-sm font-bold text-white truncate">
                  {activeVideo ? activeVideo.title : 'Ad-Free Video Theater'}
                </span>
                {activeVideo && (
                  <span className="hidden sm:inline text-xs text-slate-400 truncate shrink-0">
                    · {activeVideo.author} · {platformLabel(activeVideo)}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {activeVideo && (
                  <>
                    <button
                      type="button"
                      onClick={() => setLoopEnabled((v) => !v)}
                      title="Loop playback"
                      className={`h-8 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                        loopEnabled
                          ? 'bg-indigo-600/30 border border-indigo-400/50 text-indigo-200'
                          : 'bg-white/[0.06] hover:bg-white/[0.12] text-slate-300'
                      }`}
                    >
                      <Repeat className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Loop</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setUseAltEmbed((v) => !v)}
                      title="Switch player mode if blocked"
                      className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-slate-200 transition-colors"
                    >
                      {activeVideo.platform === 'youtube'
                        ? useAltEmbed
                          ? 'Standard Embed'
                          : 'No-Cookie Embed'
                        : useAltEmbed
                        ? 'Classic Embed'
                        : 'Clean Player'}
                    </button>

                    <a
                      href={activeVideo.canonicalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open original video"
                      className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Original</span>
                    </a>
                  </>
                )}

              </div>
            </div>

            {/* Viewport */}
            <div
              className={`relative w-full bg-[#05070b] flex items-center justify-center ${
                activeVideo ? 'sm:min-h-[420px]' : 'min-h-[300px] sm:min-h-[420px]'
              }`}
            >
              {!activeVideo ? (
                <div className="p-6 text-center max-w-md space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-indigo-600/15 border border-indigo-500/25 text-indigo-400 flex items-center justify-center mx-auto">
                    <PlayCircle className="w-7 h-7" />
                  </div>
                  <h2 className="text-base font-bold text-white">Ready to Play Any Video Link</h2>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Paste a YouTube watch link, <code className="text-slate-200 font-mono">youtu.be</code> share link, YouTube Shorts, YouTube Playlist, or TikTok link (<code className="text-slate-200 font-mono">tiktok.com</code> / <code className="text-slate-200 font-mono">vm.tiktok.com</code>) above.
                  </p>
                </div>
              ) : activeVideo.aspect === 'portrait' ? (
                <div className="w-full max-w-[380px] aspect-[9/16] max-h-[600px] my-3 rounded-xl overflow-hidden border border-white/[0.08] bg-black">
                  <iframe
                    key={`${activeVideo.key}-${useAltEmbed}-${loopEnabled}`}
                    src={currentEmbedSrc}
                    title={activeVideo.title}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                    referrerPolicy="strict-origin-when-cross-origin"
                    {...({ credentialless: '' } as Record<string, string>)}
                    className="w-full h-full border-0 block"
                  />
                </div>
              ) : (
                <div className="w-full aspect-video bg-black">
                  <iframe
                    key={`${activeVideo.key}-${useAltEmbed}-${loopEnabled}`}
                    src={currentEmbedSrc}
                    title={activeVideo.title}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                    referrerPolicy="strict-origin-when-cross-origin"
                    {...({ credentialless: '' } as Record<string, string>)}
                    className="w-full h-full border-0 block"
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Rail: Saved Watch History */}
        <div className="xl:col-span-4 rounded-2xl bg-[#111520] border border-white/[0.08] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-indigo-400" />
              <h2 className="text-sm font-bold text-white">Watch History</h2>
            </div>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setHistory([]);
                }}
                className="text-xs font-semibold text-slate-400 hover:text-rose-300 transition-colors"
              >
                Clear All
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center leading-relaxed">
              Videos you paste appear here so you can jump back in with one click.
            </p>
          ) : (
            <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
              {history.map((item) => {
                const isCurrent = activeVideo?.key === item.key;
                return (
                  <div
                    key={item.key}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleSelectHistory(item)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleSelectHistory(item);
                      }
                    }}
                    className={`w-full text-left p-2 rounded-xl border transition-colors cursor-pointer flex items-center gap-2.5 ${
                      isCurrent
                        ? 'bg-indigo-600/15 border-indigo-500/50'
                        : 'bg-[#090b10] border-white/[0.06] hover:border-white/[0.15]'
                    }`}
                  >
                    <div className="w-16 h-10 rounded-lg bg-[#161c2c] overflow-hidden shrink-0 flex items-center justify-center">
                      {item.thumbnailUrl ? (
                        <img
                          src={item.thumbnailUrl}
                          alt={item.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <PlayCircle className="w-4 h-4 text-indigo-400" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-white truncate">{item.title}</p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {platformLabel(item)} · {item.author}
                      </p>
                    </div>

                    <button
                      type="button"
                      aria-label={`Remove ${item.title}`}
                      onClick={(e) => handleDeleteHistory(e, item.key)}
                      className="w-7 h-7 rounded-lg hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 flex items-center justify-center shrink-0 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
