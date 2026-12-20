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
  RefreshCw,
  Upload,
  X,
  Music,
  Image as ImageIcon,
  Trash2,
  Radio,
  Sparkles,
} from 'lucide-react';
import { useProfile } from '../contexts/ProfileContext';
import type { SoundboardItem } from '../utils/catalogUtils';

type FeedMode = 'all_time' | 'hot' | 'recent' | 'uploaded' | 'saved';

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

const UPLOAD_CATEGORIES = [
  { id: 'memes', label: 'Memes' },
  { id: 'games', label: 'Games' },
  { id: 'music', label: 'Music' },
  { id: 'movies', label: 'Movies' },
  { id: 'sfx', label: 'SFX' },
  { id: 'anime', label: 'Anime' },
  { id: 'reactions', label: 'Reactions' },
  { id: 'viral', label: 'Viral' },
  { id: 'custom', label: 'Custom' },
];

const FAVORITE_SOUNDS_KEY = 'studymath_fav_sounds_v1';
const AUTO_REFRESH_INTERVAL_MS = 12_000;
const MAX_UPLOAD_AUDIO_BYTES = 15 * 1024 * 1024;
const MAX_UPLOAD_IMAGE_BYTES = 3 * 1024 * 1024;

function getSoundKey(sound: SoundboardItem): string {
  if (sound.source === 'custom' || String(sound.id).startsWith('c_')) {
    return `custom-${sound.id}`;
  }
  return `online-${sound.id}`;
}

function isCustomSound(sound: SoundboardItem): boolean {
  return sound.source === 'custom' || String(sound.id).startsWith('c_');
}

function getPreviewUrl(sound: SoundboardItem): string | null {
  if (!sound.preview) return null;
  if (isCustomSound(sound)) {
    return sound.preview.startsWith('/api/soundboard/custom/') ? sound.preview : null;
  }
  return `/api/soundboard/preview/${sound.preview}`;
}

function getAudioUrl(sound: SoundboardItem): string {
  if (isCustomSound(sound)) {
    return `/api/soundboard/custom/${encodeURIComponent(String(sound.id))}/audio`;
  }
  return `/api/soundboard/audio/${sound.id}`;
}

function dedupeSounds(list: SoundboardItem[]): SoundboardItem[] {
  const seen = new Set<string>();
  const out: SoundboardItem[] = [];
  for (const item of list) {
    const k = getSoundKey(item);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(item);
  }
  return out;
}

function mergeIncomingAtTop(
  prev: SoundboardItem[],
  incomingTop: SoundboardItem[]
): { next: SoundboardItem[]; addedCount: number } {
  const incomingMap = new Map<string, SoundboardItem>();
  for (const s of incomingTop) {
    incomingMap.set(getSoundKey(s), s);
  }

  const prevKeys = new Set(prev.map(getSoundKey));
  const brandNew: SoundboardItem[] = [];
  for (const s of incomingTop) {
    const k = getSoundKey(s);
    if (!prevKeys.has(k)) {
      brandNew.push(s);
      prevKeys.add(k);
    }
  }

  const updatedExisting = prev.map((item) => {
    const fresh = incomingMap.get(getSoundKey(item));
    return fresh ? { ...item, ...fresh } : item;
  });

  return {
    next: [...brandNew, ...updatedExisting],
    addedCount: brandNew.length,
  };
}

function formatTaps(n: number): string {
  if (!n || n <= 0) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M plays`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K plays`;
  return `${n} plays`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

export const Soundboard: React.FC = () => {
  const { user, authHeaders } = useProfile();

  const [feedMode, setFeedMode] = useState<FeedMode>('all_time');
  const [category, setCategory] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');

  const [onlineSounds, setOnlineSounds] = useState<SoundboardItem[]>([]);
  const [customSounds, setCustomSounds] = useState<SoundboardItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [newBadgeCount, setNewBadgeCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const [volume, setVolume] = useState(0.85);
  const [overlapMode, setOverlapMode] = useState(true);
  const [playingKeys, setPlayingKeys] = useState<Set<string>>(new Set());
  const [loadingAudioKey, setLoadingAudioKey] = useState<string | null>(null);

  // Upload modal state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadCategory, setUploadCategory] = useState('memes');
  const [uploadAudioFile, setUploadAudioFile] = useState<File | null>(null);
  const [uploadImageFile, setUploadImageFile] = useState<File | null>(null);
  const [uploadPreviewUrl, setUploadPreviewUrl] = useState<string | null>(null);
  const [uploadSubmitting, setUploadSubmitting] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [savedSounds, setSavedSounds] = useState<SoundboardItem[]>(() => {
    try {
      const raw = localStorage.getItem(FAVORITE_SOUNDS_KEY);
      return raw ? (JSON.parse(raw) as SoundboardItem[]) : [];
    } catch {
      return [];
    }
  });

  const activeAudiosRef = useRef<Set<HTMLAudioElement>>(new Set());
  const activeWebSourcesRef = useRef<
    Set<{ source: AudioBufferSourceNode; gain: GainNode; key: string }>
  >(new Set());
  const activeSoundControllersRef = useRef<Set<{ key: string; stop: () => void }>>(new Set());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const decodedAudioCacheRef = useRef<Map<string, AudioBuffer>>(new Map());
  const activeKeyCountsRef = useRef<Map<string, number>>(new Map());
  const seedCacheRef = useRef<{ all_time: SoundboardItem[]; hot: SoundboardItem[] } | null>(null);
  const requestSeqRef = useRef(0);
  const onlineSoundsRef = useRef<SoundboardItem[]>(onlineSounds);
  onlineSoundsRef.current = onlineSounds;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const feedStateRef = useRef({
    feedMode,
    category,
    activeQuery,
    autoRefresh,
  });
  feedStateRef.current = { feedMode, category, activeQuery, autoRefresh };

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
    for (const entry of activeWebSourcesRef.current) {
      entry.gain.gain.value = volume;
    }
  }, [volume]);

  useEffect(() => {
    return () => {
      for (const ctrl of Array.from(activeSoundControllersRef.current)) {
        ctrl.stop();
      }
      activeSoundControllersRef.current.clear();
      for (const audio of activeAudiosRef.current) {
        audio.pause();
        audio.src = '';
      }
      activeAudiosRef.current.clear();
      for (const entry of activeWebSourcesRef.current) {
        try {
          entry.source.stop();
          entry.source.disconnect();
          entry.gain.disconnect();
        } catch {
          // ignore
        }
      }
      activeWebSourcesRef.current.clear();
      activeKeyCountsRef.current.clear();
      try {
        void audioCtxRef.current?.close();
      } catch {
        // ignore
      }
    };
  }, []);

  useEffect(() => {
    if (!uploadImageFile) {
      setUploadPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(uploadImageFile);
    setUploadPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [uploadImageFile]);

  const stopSound = useCallback((key: string) => {
    for (const ctrl of Array.from(activeSoundControllersRef.current)) {
      if (ctrl.key === key) {
        ctrl.stop();
      }
    }
  }, []);

  const stopAll = useCallback(() => {
    for (const ctrl of Array.from(activeSoundControllersRef.current)) {
      ctrl.stop();
    }
    activeSoundControllersRef.current.clear();
    for (const audio of activeAudiosRef.current) {
      audio.pause();
      audio.currentTime = 0;
    }
    activeAudiosRef.current.clear();
    for (const entry of activeWebSourcesRef.current) {
      try {
        entry.source.stop();
        entry.source.disconnect();
        entry.gain.disconnect();
      } catch {
        // ignore
      }
    }
    activeWebSourcesRef.current.clear();
    activeKeyCountsRef.current.clear();
    setPlayingKeys(new Set());
    setLoadingAudioKey(null);
  }, []);

  const fetchCustomSounds = useCallback(async () => {
    try {
      const res = await fetch('/api/soundboard/custom', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { sounds?: SoundboardItem[] };
      if (Array.isArray(data.sounds)) {
        setCustomSounds(dedupeSounds(data.sounds));
      }
    } catch {
      // ignore transient error
    }
  }, []);

  const fetchUpstreamPage = useCallback(
    async (opts: {
      mode: FeedMode;
      cat: string;
      query: string;
      cursor: string | null;
      append: boolean;
      quiet?: boolean;
    }) => {
      const seq = ++requestSeqRef.current;

      if (opts.mode === 'saved' || opts.mode === 'uploaded') {
        if (!opts.query) {
          setLoading(false);
          setRefreshing(false);
          setLoadingMore(false);
          setHasMore(false);
          setNextCursor(null);
          setError(null);
          return;
        }
      }

      if (opts.append) setLoadingMore(true);
      else if (opts.quiet) setRefreshing(true);
      else setLoading(true);
      if (!opts.quiet) setError(null);

      try {
        let currentCursor = opts.cursor;
        let hops = 0;
        let pageHasMore = false;
        let pageNextCursor: string | null = null;
        let collectedBatch: SoundboardItem[] = [];

        // If appending and upstream happens to yield only already-seen items at a boundary,
        // automatically advance up to 2 cursor hops so Load More always brings fresh sounds.
        do {
          let url: string;
          if (opts.query) {
            const filter = opts.mode === 'hot' || opts.mode === 'recent' ? opts.mode : 'all_time';
            const cursorParam = currentCursor ? `&cursor=${encodeURIComponent(currentCursor)}` : '';
            url = `/api/soundboard/search?q=${encodeURIComponent(opts.query)}&filter=${filter}${cursorParam}`;
          } else {
            const filter = opts.mode === 'hot' || opts.mode === 'recent' ? opts.mode : 'all_time';
            const catParam = opts.cat ? `&category=${encodeURIComponent(opts.cat)}` : '';
            const cursorParam = currentCursor ? `&cursor=${encodeURIComponent(currentCursor)}` : '';
            url = `/api/soundboard/feed?filter=${filter}${catParam}${cursorParam}`;
          }

          const res = await fetch(url, { cache: 'no-store' });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = (await res.json()) as {
            hasMore: boolean;
            nextCursor: string | null;
            sounds: SoundboardItem[];
          };

          if (seq !== requestSeqRef.current) return;

          pageHasMore = Boolean(data.hasMore) && Boolean(data.nextCursor);
          pageNextCursor = data.nextCursor || null;
          collectedBatch = collectedBatch.concat(
            Array.isArray(data.sounds) ? data.sounds.map((s) => ({ ...s, source: 'online' as const })) : []
          );
          currentCursor = pageNextCursor;
          hops++;

          if (!opts.append) break;

          // Check whether collectedBatch brings at least one unseen sound vs current list
          const prevKeys = new Set(onlineSoundsRef.current.map(getSoundKey));
          const hasNew = collectedBatch.some((item) => !prevKeys.has(getSoundKey(item)));
          if (hasNew || !pageHasMore || !currentCursor) break;
        } while (hops < 3);

        if (seq !== requestSeqRef.current) return;

        const cleanBatch = dedupeSounds(collectedBatch);

        if (opts.append) {
          setOnlineSounds((prev) => dedupeSounds([...prev, ...cleanBatch]));
          setNextCursor(pageNextCursor);
          setHasMore(pageHasMore && cleanBatch.length > 0);
        } else if (opts.quiet) {
          // Non-destructive top refresh: keep existing Load More pages & prepend new top sounds
          setOnlineSounds((prev) => {
            if (prev.length === 0) return cleanBatch;
            const { next, addedCount } = mergeIncomingAtTop(prev, cleanBatch);
            if (addedCount > 0) setNewBadgeCount((c) => c + addedCount);
            return next;
          });
          setNextCursor((prevCur) => prevCur ?? pageNextCursor);
          setHasMore((prevMore) => prevMore || pageHasMore);
        } else {
          setOnlineSounds(cleanBatch);
          setNextCursor(pageNextCursor);
          setHasMore(pageHasMore && cleanBatch.length > 0);
          setNewBadgeCount(0);
        }
      } catch {
        if (seq !== requestSeqRef.current) return;
        // Fallback to offline seed ONLY if non-append initial load fails with empty list
        if (
          !opts.append &&
          !opts.quiet &&
          !opts.query &&
          !opts.cat &&
          (opts.mode === 'all_time' || opts.mode === 'hot')
        ) {
          try {
            if (!seedCacheRef.current) {
              const seedRes = await fetch('/data/soundboard-seed.json');
              if (seedRes.ok) seedCacheRef.current = await seedRes.json();
            }
            const fallbackList = seedCacheRef.current?.[opts.mode];
            if (fallbackList && fallbackList.length > 0) {
              setOnlineSounds(fallbackList.map((s) => ({ ...s, source: 'online' as const })));
              setHasMore(false);
              setNextCursor(null);
              return;
            }
          } catch {
            // ignore
          }
        }
        if (!opts.quiet) {
          setError('Could not load sounds from online-soundboard.com. Try refreshing in a moment.');
        }
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
          setLoadingMore(false);
        }
      }
    },
    []
  );

  // Initial & filter-change load
  useEffect(() => {
    setNextCursor(null);
    setNewBadgeCount(0);
    void fetchCustomSounds();
    if (feedMode === 'saved' || (feedMode === 'uploaded' && !activeQuery)) {
      setLoading(false);
      setHasMore(false);
      setError(null);
      return;
    }
    void fetchUpstreamPage({
      mode: feedMode,
      cat: category,
      query: activeQuery,
      cursor: null,
      append: false,
    });
  }, [feedMode, category, activeQuery, fetchCustomSounds, fetchUpstreamPage]);

  // Real-time WebSocket connection (/soundboard-ws) for instant new sounds & community uploads
  useEffect(() => {
    let closed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const connect = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/soundboard-ws`);

      ws.onopen = () => {
        attempt = 0;
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data || '')) as {
            type?: string;
            sound?: SoundboardItem;
            sounds?: SoundboardItem[];
            id?: string;
            taps?: number;
          };

          if (msg.type === 'soundboard:custom_added' && msg.sound) {
            const added: SoundboardItem = { ...msg.sound, source: 'custom' };
            setCustomSounds((prev) => dedupeSounds([added, ...prev]));
          } else if (msg.type === 'soundboard:custom_deleted' && msg.id) {
            setCustomSounds((prev) => prev.filter((s) => String(s.id) !== msg.id));
            setSavedSounds((prev) => prev.filter((s) => String(s.id) !== msg.id));
          } else if (msg.type === 'soundboard:custom_tap' && msg.id && typeof msg.taps === 'number') {
            setCustomSounds((prev) =>
              prev.map((s) => (String(s.id) === msg.id ? { ...s, taps: msg.taps! } : s))
            );
          } else if (msg.type === 'soundboard:upstream_new' && Array.isArray(msg.sounds)) {
            const state = feedStateRef.current;
            if (!state.autoRefresh || state.activeQuery) return;
            if (state.feedMode !== 'recent' && state.feedMode !== 'all_time' && state.feedMode !== 'hot') {
              return;
            }
            const matching = msg.sounds
              .filter((s) => !state.category || s.category.toLowerCase() === state.category)
              .map((s) => ({ ...s, source: 'online' as const }));
            if (matching.length === 0) return;

            setOnlineSounds((prev) => {
              const { next, addedCount } = mergeIncomingAtTop(prev, matching);
              if (addedCount > 0) setNewBadgeCount((c) => c + addedCount);
              return next;
            });
          }
        } catch {
          // ignore malformed event
        }
      };

      ws.onclose = () => {
        if (!closed) {
          const delay = Math.min(10_000, 1000 * Math.pow(1.6, attempt++));
          reconnectTimer = setTimeout(connect, delay);
        }
      };

      ws.onerror = () => {
        try {
          ws?.close();
        } catch {
          // ignore
        }
      };
    };

    connect();

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      try {
        ws?.close();
      } catch {
        // ignore
      }
    };
  }, []);

  // Periodic live auto-refresh while Soundboard is visible & autoRefresh is on
  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void fetchCustomSounds();
      const state = feedStateRef.current;
      if (state.feedMode === 'saved' || (state.feedMode === 'uploaded' && !state.activeQuery)) return;
      void fetchUpstreamPage({
        mode: state.feedMode,
        cat: state.category,
        query: state.activeQuery,
        cursor: null,
        append: false,
        quiet: true,
      });
    }, AUTO_REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [autoRefresh, fetchCustomSounds, fetchUpstreamPage]);

  const handleManualRefresh = () => {
    setNewBadgeCount(0);
    setRefreshing(true);
    void fetchCustomSounds();
    if (feedMode === 'saved' || (feedMode === 'uploaded' && !activeQuery)) {
      setTimeout(() => setRefreshing(false), 300);
      return;
    }
    setNextCursor(null);
    void fetchUpstreamPage({
      mode: feedMode,
      cat: category,
      query: activeQuery,
      cursor: null,
      append: false,
      quiet: onlineSounds.length > 0,
    });
  };

  const getUnlockedAudioContext = (): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      audioCtxRef.current = new AudioCtx();
    }
    if (audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  };

  const incrementPlayingKey = (key: string) => {
    const nextCount = (activeKeyCountsRef.current.get(key) || 0) + 1;
    activeKeyCountsRef.current.set(key, nextCount);
    setPlayingKeys((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  };

  const decrementPlayingKey = (key: string) => {
    const curr = activeKeyCountsRef.current.get(key) || 0;
    if (curr <= 1) {
      activeKeyCountsRef.current.delete(key);
      setPlayingKeys((prev) => {
        if (!prev.has(key)) return prev;
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    } else {
      activeKeyCountsRef.current.set(key, curr - 1);
    }
  };

  const playSound = (sound: SoundboardItem) => {
    const key = getSoundKey(sound);
    const audioUrl = getAudioUrl(sound);
    if (!overlapMode) stopAll();
    setLoadingAudioKey(key);

    // Unlock Web Audio API synchronously during the click/tap gesture for mobile/iOS reliability
    const ctx = getUnlockedAudioContext();

    const audio = new Audio(audioUrl);
    audio.preload = 'auto';
    audio.setAttribute('playsinline', '');
    audio.volume = volumeRef.current;
    activeAudiosRef.current.add(audio);

    const startedAt = performance.now();
    let tapRecorded = false;
    let fallbackTriggered = false;
    let elementMarkedPlaying = false;
    let cleanedUp = false;
    let stoppedByUser = false;
    let webEntry: { source: AudioBufferSourceNode; gain: GainNode; key: string } | null = null;

    const recordCustomTapOnce = () => {
      if (!tapRecorded && isCustomSound(sound)) {
        tapRecorded = true;
        void fetch(`/api/soundboard/custom/${encodeURIComponent(String(sound.id))}/tap`, {
          method: 'POST',
          credentials: 'include',
          headers: authHeaders(),
        }).catch(() => {});
      }
    };

    const cleanupHtmlAudio = (removeController: boolean) => {
      if (!cleanedUp) {
        cleanedUp = true;
        activeAudiosRef.current.delete(audio);
        if (elementMarkedPlaying) {
          elementMarkedPlaying = false;
          decrementPlayingKey(key);
        }
        setLoadingAudioKey((curr) => (curr === key ? null : curr));
      }
      if (removeController) {
        activeSoundControllersRef.current.delete(controller);
      }
    };

    const controller = {
      key,
      stop: () => {
        if (stoppedByUser) return;
        stoppedByUser = true;
        activeSoundControllersRef.current.delete(controller);
        try {
          audio.pause();
          audio.currentTime = 0;
        } catch {
          // ignore
        }
        cleanupHtmlAudio(true);
        if (webEntry) {
          const entryToStop = webEntry;
          webEntry = null;
          activeWebSourcesRef.current.delete(entryToStop);
          decrementPlayingKey(key);
          try {
            entryToStop.source.onended = null;
            entryToStop.source.stop();
            entryToStop.source.disconnect();
            entryToStop.gain.disconnect();
          } catch {
            // ignore
          }
        }
        setLoadingAudioKey((curr) => (curr === key ? null : curr));
      },
    };
    activeSoundControllersRef.current.add(controller);

    const playViaWebAudioFallback = async () => {
      if (fallbackTriggered || stoppedByUser) return;
      fallbackTriggered = true;
      cleanupHtmlAudio(false);

      if (!ctx) {
        activeSoundControllersRef.current.delete(controller);
        return;
      }
      setLoadingAudioKey(key);
      try {
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        if (stoppedByUser) return;

        let decoded = decodedAudioCacheRef.current.get(audioUrl);
        if (!decoded) {
          const res = await fetch(audioUrl, { credentials: 'include' });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const arrayBuf = await res.arrayBuffer();
          if (stoppedByUser) return;
          decoded = await ctx.decodeAudioData(arrayBuf);
          if (decodedAudioCacheRef.current.size >= 40) {
            const oldest = decodedAudioCacheRef.current.keys().next().value;
            if (oldest) decodedAudioCacheRef.current.delete(oldest);
          }
          decodedAudioCacheRef.current.set(audioUrl, decoded);
        }
        if (stoppedByUser) return;

        const source = ctx.createBufferSource();
        const gain = ctx.createGain();
        gain.gain.value = volumeRef.current;
        source.buffer = decoded;
        source.connect(gain);
        gain.connect(ctx.destination);

        const entry = { source, gain, key };
        webEntry = entry;
        activeWebSourcesRef.current.add(entry);
        incrementPlayingKey(key);
        setLoadingAudioKey((curr) => (curr === key ? null : curr));
        recordCustomTapOnce();

        source.onended = () => {
          activeSoundControllersRef.current.delete(controller);
          if (webEntry === entry) {
            webEntry = null;
            activeWebSourcesRef.current.delete(entry);
            decrementPlayingKey(key);
          }
          try {
            source.disconnect();
            gain.disconnect();
          } catch {
            // ignore
          }
        };

        source.start(0);
      } catch {
        activeSoundControllersRef.current.delete(controller);
        setLoadingAudioKey((curr) => (curr === key ? null : curr));
      }
    };

    audio.addEventListener('playing', () => {
      if (stoppedByUser || fallbackTriggered || cleanedUp) return;
      setLoadingAudioKey((curr) => (curr === key ? null : curr));
      if (!elementMarkedPlaying) {
        elementMarkedPlaying = true;
        incrementPlayingKey(key);
      }
      recordCustomTapOnce();
    });

    audio.addEventListener('ended', () => {
      if (stoppedByUser) return;
      // If browser ended immediately in a few ms with no playback progress, retry via Web Audio
      if (!fallbackTriggered && audio.currentTime === 0 && performance.now() - startedAt < 80) {
        void playViaWebAudioFallback();
        return;
      }
      cleanupHtmlAudio(true);
    });

    audio.addEventListener('error', () => {
      if (stoppedByUser) return;
      void playViaWebAudioFallback();
    });

    audio.play().catch((err: unknown) => {
      if (stoppedByUser) return;
      if (err instanceof Error && err.name === 'AbortError' && cleanedUp) return;
      void playViaWebAudioFallback();
    });
  };

  const toggleSaveSound = (sound: SoundboardItem) => {
    const key = getSoundKey(sound);
    setSavedSounds((prev) => {
      const exists = prev.some((s) => getSoundKey(s) === key);
      if (exists) return prev.filter((s) => getSoundKey(s) !== key);
      return [sound, ...prev];
    });
  };

  const handleDeleteCustom = async (sound: SoundboardItem) => {
    try {
      const res = await fetch(`/api/soundboard/custom/${encodeURIComponent(String(sound.id))}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: authHeaders(),
      });
      if (res.ok) {
        setCustomSounds((prev) => prev.filter((s) => String(s.id) !== String(sound.id)));
        setSavedSounds((prev) => prev.filter((s) => getSoundKey(s) !== getSoundKey(sound)));
      }
    } catch {
      // ignore
    }
  };

  const handleAudioFilePick = (file: File | null) => {
    setUploadError(null);
    if (!file) {
      setUploadAudioFile(null);
      return;
    }
    if (file.size > MAX_UPLOAD_AUDIO_BYTES) {
      setUploadError('Audio file is too large (15 MB max).');
      return;
    }
    setUploadAudioFile(file);
    if (!uploadTitle.trim()) {
      const base = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      setUploadTitle(base.slice(0, 80));
    }
  };

  const handleImageFilePick = (file: File | null) => {
    setUploadError(null);
    if (!file) {
      setUploadImageFile(null);
      return;
    }
    if (file.size > MAX_UPLOAD_IMAGE_BYTES) {
      setUploadError('Cover image must be under 3 MB.');
      return;
    }
    setUploadImageFile(file);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError(null);
    if (!uploadAudioFile) {
      setUploadError('Please pick an audio file (MP3, WAV, OGG, M4A, AAC, FLAC, or WebM).');
      return;
    }
    const title = uploadTitle.trim();
    if (!title) {
      setUploadError('Please give your sound a name.');
      return;
    }

    setUploadSubmitting(true);
    try {
      const audioDataUrl = await readFileAsDataUrl(uploadAudioFile);
      const imageDataUrl = uploadImageFile ? await readFileAsDataUrl(uploadImageFile) : undefined;

      const res = await fetch('/api/soundboard/custom', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify({
          title,
          category: uploadCategory,
          audioDataUrl,
          imageDataUrl,
        }),
      });
      const data = (await res.json()) as { sound?: SoundboardItem; error?: string };
      if (!res.ok || !data.sound) {
        setUploadError(data.error || 'Upload failed.');
        return;
      }

      const uploaded: SoundboardItem = { ...data.sound, source: 'custom' };
      setCustomSounds((prev) => dedupeSounds([uploaded, ...prev]));
      setUploadTitle('');
      setUploadAudioFile(null);
      setUploadImageFile(null);
      setUploadOpen(false);
    } catch {
      setUploadError('Upload failed. Please try a different audio file.');
    } finally {
      setUploadSubmitting(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveQuery(searchInput.trim());
  };

  const handleLoadMore = () => {
    if (!nextCursor || loadingMore) return;
    void fetchUpstreamPage({
      mode: feedMode,
      cat: category,
      query: activeQuery,
      cursor: nextCursor,
      append: true,
    });
  };

  const filteredCustomSounds = useMemo(() => {
    const q = activeQuery.trim().toLowerCase();
    const cat = category.trim().toLowerCase();
    return customSounds.filter((s) => {
      if (cat && !activeQuery && s.category.toLowerCase() !== cat) return false;
      if (q && !s.title.toLowerCase().includes(q) && !s.username.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [customSounds, category, activeQuery]);

  const displayedSounds = useMemo(() => {
    if (feedMode === 'saved' && !activeQuery) {
      return dedupeSounds(savedSounds);
    }
    if (feedMode === 'uploaded' && !activeQuery) {
      return dedupeSounds(filteredCustomSounds);
    }
    if (activeQuery || feedMode === 'recent') {
      // Show matching community uploads first, followed by live online-soundboard results
      return dedupeSounds([...filteredCustomSounds, ...onlineSounds]);
    }
    return dedupeSounds(onlineSounds);
  }, [feedMode, activeQuery, savedSounds, filteredCustomSounds, onlineSounds]);

  const savedKeySet = useMemo(() => new Set(savedSounds.map(getSoundKey)), [savedSounds]);

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-5">
      {/* Header + Playback & Sync Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              Soundboard
            </h1>
            {newBadgeCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setNewBadgeCount(0);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-xs font-bold text-emerald-300 hover:bg-emerald-500/30 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>+{newBadgeCount} new</span>
              </button>
            )}
          </div>
          <p className="text-sm text-slate-400 mt-1">
            Live sound clips from online-soundboard.com plus community sound uploads
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setUploadError(null);
              setUploadOpen(true);
            }}
            className="h-9 px-3.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white flex items-center gap-1.5 transition-colors shadow-lg shadow-indigo-600/20"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Sound</span>
          </button>

          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={refreshing || loading}
            className="h-9 px-3 rounded-lg text-xs font-semibold bg-[#111520] hover:bg-[#182032] border border-white/[0.09] text-slate-200 flex items-center gap-1.5 transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-indigo-400' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`h-9 px-3 rounded-lg text-xs font-semibold border flex items-center gap-1.5 transition-colors ${
              autoRefresh
                ? 'bg-emerald-600/15 border-emerald-500/40 text-emerald-200'
                : 'bg-[#111520] border-white/[0.08] text-slate-400 hover:text-white'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>{autoRefresh ? 'Auto-Sync: On' : 'Auto-Sync: Off'}</span>
          </button>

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
              if (e.target.value === '' && activeQuery) setActiveQuery('');
            }}
            placeholder="Search online-soundboard.com & uploads (e.g. vine boom, bruh, metal pipe)..."
            className="w-full h-10 pl-10 pr-24 rounded-lg bg-[#111520] border border-white/[0.09] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
          />
          <button
            type="submit"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 h-7 px-3 rounded-md bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white transition-colors"
          >
            Search
          </button>
        </form>

        <div className="flex items-center flex-wrap gap-1 bg-[#111520] border border-white/[0.08] rounded-lg p-1 self-start">
          {(
            [
              { id: 'all_time', label: 'Top All Time', icon: Trophy },
              { id: 'hot', label: 'Hot', icon: Flame },
              { id: 'recent', label: 'Recent', icon: Clock },
              { id: 'uploaded', label: `Uploaded (${customSounds.length})`, icon: Upload },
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
      </div>

      {/* Category Filter Strip */}
      {!activeQuery && feedMode !== 'saved' && (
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

      {error && (
        <div className="p-4 rounded-xl bg-rose-950/30 border border-rose-500/30 text-sm text-rose-200 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={handleManualRefresh}
            className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-xs font-semibold text-white shrink-0"
          >
            Try Again
          </button>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5">
          {Array.from({ length: 18 }).map((_, i) => (
            <div key={i} className="h-36 rounded-xl bg-[#111520] border border-white/[0.05] animate-pulse" />
          ))}
        </div>
      ) : displayedSounds.length === 0 ? (
        <div className="py-16 text-center bg-[#111520] border border-white/[0.06] rounded-2xl">
          <p className="text-slate-300 font-semibold">No sound clips found.</p>
          <p className="text-xs text-slate-500 mt-1">
            {feedMode === 'saved'
              ? 'Click the heart icon on any sound pad to save it here.'
              : feedMode === 'uploaded'
                ? 'Be the first to upload a custom sound! Click Upload Sound above.'
                : 'Try a different keyword or switch back to Top All Time.'}
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5">
            {displayedSounds.map((sound) => {
              const key = getSoundKey(sound);
              const isPlaying = playingKeys.has(key);
              const isBusy = loadingAudioKey === key;
              const isSaved = savedKeySet.has(key);
              const isUploaded = isCustomSound(sound);
              const previewUrl = getPreviewUrl(sound);
              const canDelete =
                isUploaded &&
                Boolean(user && (user.isOwner || (sound.userKey && sound.userKey === user.userKey)));

              return (
                <div
                  key={key}
                  className={`group relative rounded-xl overflow-hidden border transition-all ${
                    isPlaying
                      ? 'bg-indigo-950/40 border-indigo-400 ring-2 ring-indigo-500/30'
                      : 'bg-[#111520] border-white/[0.07] hover:border-indigo-500/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => playSound(sound)}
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
                      ) : isUploaded ? (
                        <div className="w-full h-full bg-gradient-to-br from-indigo-950/60 via-[#121628] to-purple-950/40 flex items-center justify-center">
                          <Music className="w-8 h-8 text-indigo-400/40" />
                        </div>
                      ) : null}

                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent flex items-center justify-center">
                        {!isPlaying && !isBusy && (
                          <div className="w-9 h-9 rounded-full flex items-center justify-center transition-transform bg-black/60 text-white group-hover:bg-indigo-600">
                            <Volume2 className="w-4 h-4" />
                          </div>
                        )}
                      </div>

                      {isUploaded && (
                        <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-indigo-600/90 text-[10px] font-bold text-white uppercase tracking-wide">
                          Uploaded
                        </span>
                      )}
                    </div>

                    <div className="p-2.5 space-y-0.5">
                      <p className="text-xs font-bold text-slate-100 truncate">{sound.title}</p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {isUploaded
                          ? `by ${sound.username}${sound.taps > 0 ? ` · ${formatTaps(sound.taps)}` : ''}`
                          : formatTaps(sound.taps) || sound.category}
                      </p>
                    </div>
                  </button>

                  {(isPlaying || isBusy) && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        stopSound(key);
                      }}
                      aria-label={`Stop ${sound.title}`}
                      className="absolute inset-x-0 top-0 h-24 z-10 flex items-center justify-center bg-black/45 hover:bg-black/55 transition-colors focus:outline-none"
                    >
                      <span className="px-3.5 py-2 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-rose-950/70 ring-2 ring-white/25">
                        {isBusy && !isPlaying ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Square className="w-3 h-3 fill-current" />
                        )}
                        <span>Stop</span>
                      </span>
                    </button>
                  )}

                  <div className="absolute top-2 right-2 z-20 flex items-center gap-1">
                    {canDelete && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteCustom(sound);
                        }}
                        aria-label={`Delete ${sound.title}`}
                        className="w-7 h-7 rounded-lg flex items-center justify-center bg-black/65 hover:bg-rose-600 text-slate-200 hover:text-white opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity backdrop-blur-md"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSaveSound(sound);
                      }}
                      aria-label={isSaved ? `Remove ${sound.title} from saved` : `Save ${sound.title}`}
                      className={`w-7 h-7 rounded-lg flex items-center justify-center backdrop-blur-md transition-opacity ${
                        isSaved
                          ? 'bg-rose-500/90 text-white opacity-100'
                          : 'bg-black/55 text-slate-300 hover:text-white opacity-0 group-hover:opacity-100 focus:opacity-100'
                      }`}
                    >
                      <Heart className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {hasMore && (activeQuery || (feedMode !== 'saved' && feedMode !== 'uploaded')) && (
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

      {/* Upload Custom Sound Modal */}
      {uploadOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !uploadSubmitting && setUploadOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#111520] border border-white/[0.1] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08]">
              <div className="flex items-center gap-2">
                <Upload className="w-4 h-4 text-indigo-400" />
                <h2 className="text-base font-bold text-white">Upload Your Own Sound</h2>
              </div>
              <button
                type="button"
                onClick={() => !uploadSubmitting && setUploadOpen(false)}
                aria-label="Close upload dialog"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/[0.06]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleUploadSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Audio File (MP3, WAV, OGG, M4A, AAC, FLAC, WebM · 15 MB max)
                </label>
                <label className="flex items-center gap-3 p-3 rounded-xl bg-[#0c0f17] border border-dashed border-white/[0.15] hover:border-indigo-500/60 cursor-pointer transition-colors">
                  <Music className="w-5 h-5 text-indigo-400 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-slate-200 truncate">
                      {uploadAudioFile ? uploadAudioFile.name : 'Choose an audio file...'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {uploadAudioFile
                        ? `${(uploadAudioFile.size / 1024).toFixed(1)} KB`
                        : 'Saved on the server so everyone hears it live'}
                    </p>
                  </div>
                  <input
                    type="file"
                    accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac,.flac,.webm"
                    onChange={(e) => handleAudioFilePick(e.target.files?.[0] || null)}
                    className="sr-only"
                  />
                </label>
              </div>

              <div>
                <label htmlFor="sb-upload-title" className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Sound Name
                </label>
                <input
                  id="sb-upload-title"
                  type="text"
                  maxLength={80}
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  placeholder="e.g. Custom Vine Boom"
                  className="w-full h-10 px-3 rounded-lg bg-[#0c0f17] border border-white/[0.1] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="sb-upload-cat" className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Category
                  </label>
                  <select
                    id="sb-upload-cat"
                    value={uploadCategory}
                    onChange={(e) => setUploadCategory(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg bg-[#0c0f17] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-indigo-500"
                  >
                    {UPLOAD_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Cover Art (Optional)
                  </label>
                  <label className="h-10 px-3 rounded-lg bg-[#0c0f17] border border-white/[0.1] hover:border-indigo-500/60 flex items-center gap-2 cursor-pointer transition-colors">
                    {uploadPreviewUrl ? (
                      <img
                        src={uploadPreviewUrl}
                        alt="Cover preview"
                        className="w-6 h-6 rounded object-cover shrink-0"
                      />
                    ) : (
                      <ImageIcon className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span className="text-xs text-slate-300 truncate">
                      {uploadImageFile ? uploadImageFile.name : 'Pick image'}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => handleImageFilePick(e.target.files?.[0] || null)}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>

              {uploadError && (
                <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200">
                  {uploadError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={uploadSubmitting}
                  onClick={() => setUploadOpen(false)}
                  className="h-9 px-4 rounded-lg text-xs font-semibold text-slate-300 hover:text-white bg-white/[0.05] hover:bg-white/[0.08]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uploadSubmitting}
                  className="h-9 px-4 rounded-lg text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 flex items-center gap-1.5 disabled:opacity-60"
                >
                  {uploadSubmitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Uploading...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-3.5 h-3.5" />
                      <span>Publish Sound</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};
