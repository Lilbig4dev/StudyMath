import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  RotateCw,
  Home,
  Plus,
  X,
  Search,
  Star,
  Maximize2,
  Minimize2,
  ExternalLink,
  Globe,
  Compass,
} from 'lucide-react';
import {
  DEFAULT_BROWSER_BOOKMARKS,
  FRAME_NODES,
  SEARCH_ENGINES,
  buildViewerFrameSrc,
  extractDomainLabel,
  getFaviconUrl,
  normalizeBrowserInput,
  type FrameEngineId,
  type SearchEngineId,
} from '../utils/browserProxyUtils';

const ARCH_LOGO_PATH = '/assets/aistudio/IMG_1299_32f6bc48.png';
const BOOKMARKS_STORAGE_KEY = 'lilbig4devs_browser_bookmarks_v2';
const ENGINE_STORAGE_KEY = 'lilbig4devs_browser_search_v2';
const MODE_STORAGE_KEY = 'lilbig4devs_browser_mode_v3';
const NODE_STORAGE_KEY = 'lilbig4devs_browser_node_v3';

interface BrowserBookmark {
  name: string;
  url: string;
}

interface BrowserTab {
  id: number;
  url: string | null;
  title: string;
  history: Array<string | null>;
  historyIndex: number;
  engine: FrameEngineId;
  loading: boolean;
  reloadKey: number;
}

function createInitialTab(id: number, engine: FrameEngineId): BrowserTab {
  return {
    id,
    url: null,
    title: 'New Tab',
    history: [null],
    historyIndex: 0,
    engine,
    loading: false,
    reloadKey: 0,
  };
}

export const BrowserSection: React.FC = () => {
  const nextTabIdRef = useRef(2);
  const frameRefs = useRef<Map<number, HTMLIFrameElement>>(new Map());
  const containerRef = useRef<HTMLElement | null>(null);
  const wasNativeFullscreenRef = useRef(false);

  const [defaultEngine, setDefaultEngine] = useState<FrameEngineId>(() => {
    try {
      const saved = localStorage.getItem(MODE_STORAGE_KEY);
      if (saved === 'primary' || saved === 'backup' || saved === 'edu') return saved;
      return 'backup';
    } catch {
      return 'backup';
    }
  });

  const [nodeUrl, setNodeUrl] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(NODE_STORAGE_KEY);
      return saved && FRAME_NODES.some((n) => n.url === saved) ? saved : FRAME_NODES[0].url;
    } catch {
      return FRAME_NODES[0].url;
    }
  });

  const [tabs, setTabs] = useState<BrowserTab[]>(() => [createInitialTab(1, defaultEngine)]);
  const [activeTabId, setActiveTabId] = useState<number>(1);
  const [addressInput, setAddressInput] = useState('');
  const [homeInput, setHomeInput] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [searchEngine, setSearchEngine] = useState<SearchEngineId>(() => {
    try {
      const saved = localStorage.getItem(ENGINE_STORAGE_KEY) as SearchEngineId | null;
      return saved && SEARCH_ENGINES.some((e) => e.id === saved) ? saved : 'google';
    } catch {
      return 'google';
    }
  });

  const [bookmarks, setBookmarks] = useState<BrowserBookmark[]>(() => {
    try {
      const raw = localStorage.getItem(BOOKMARKS_STORAGE_KEY);
      if (!raw) return DEFAULT_BROWSER_BOOKMARKS;
      const parsed = JSON.parse(raw) as BrowserBookmark[];
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_BROWSER_BOOKMARKS;
    } catch {
      return DEFAULT_BROWSER_BOOKMARKS;
    }
  });

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];

  useEffect(() => {
    try {
      localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(bookmarks));
    } catch {
      // ignore
    }
  }, [bookmarks]);

  useEffect(() => {
    try {
      localStorage.setItem(ENGINE_STORAGE_KEY, searchEngine);
    } catch {
      // ignore
    }
  }, [searchEngine]);

  useEffect(() => {
    try {
      localStorage.setItem(MODE_STORAGE_KEY, defaultEngine);
    } catch {
      // ignore
    }
  }, [defaultEngine]);

  useEffect(() => {
    try {
      localStorage.setItem(NODE_STORAGE_KEY, nodeUrl);
    } catch {
      // ignore
    }
  }, [nodeUrl]);

  useEffect(() => {
    setAddressInput(activeTab?.url ?? '');
  }, [activeTabId, activeTab?.url]);

  useEffect(() => {
    const onFullscreenChange = () => {
      const nativeActive = Boolean(document.fullscreenElement);
      if (nativeActive) {
        wasNativeFullscreenRef.current = true;
        setIsFullscreen(true);
      } else if (wasNativeFullscreenRef.current) {
        wasNativeFullscreenRef.current = false;
        setIsFullscreen(false);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
      }
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen]);

  const toggleFullscreen = () => {
    if (isFullscreen) {
      setIsFullscreen(false);
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    } else {
      setIsFullscreen(true);
      if (!document.fullscreenElement && containerRef.current?.requestFullscreen) {
        containerRef.current.requestFullscreen().catch(() => {});
      }
    }
  };

  // Listen for Axiom bridge postMessage events (e:ready, e:error, e:urlchange)
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const d = e.data;
      if (!d || typeof d !== 'object' || d.source !== 'e') return;

      if (d.type === 'e:ready') {
        setTabs((prev) =>
          prev.map((tab) => (tab.id === activeTabId ? { ...tab, loading: false } : tab))
        );
      } else if (d.type === 'e:error') {
        // Automatic fallback from Mode 1 to Mode 2 just like Axiom
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === activeTabId && tab.engine === 'primary'
              ? { ...tab, engine: 'backup', loading: true, reloadKey: tab.reloadKey + 1 }
              : { ...tab, loading: false }
          )
        );
      } else if (d.type === 'e:urlchange' && typeof d.url === 'string' && d.url) {
        const nextUrl = d.url;
        setTabs((prev) =>
          prev.map((tab) => {
            if (tab.id !== activeTabId) return tab;
            const currentAtCursor = tab.history[tab.historyIndex] ?? null;
            let nextHistory = tab.history;
            let nextIndex = tab.historyIndex;
            if (currentAtCursor !== nextUrl) {
              nextHistory = [...tab.history.slice(0, tab.historyIndex + 1), nextUrl].slice(-40);
              nextIndex = nextHistory.length - 1;
            }
            return {
              ...tab,
              url: nextUrl,
              title: extractDomainLabel(nextUrl),
              history: nextHistory,
              historyIndex: nextIndex,
              loading: false,
            };
          })
        );
        setAddressInput(nextUrl);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [activeTabId]);

  const sendBridgeCommand = (tabId: number, action: string, extra?: Record<string, unknown>) => {
    const frame = frameRefs.current.get(tabId);
    if (!frame?.contentWindow) return;
    try {
      frame.contentWindow.postMessage({ type: 'e:command', action, ...(extra || {}) }, '*');
    } catch {
      // ignore cross-origin postMessage errors
    }
  };

  const navigateActiveTab = (rawTarget: string) => {
    const normalized = normalizeBrowserInput(rawTarget, searchEngine);
    if (!normalized) return;

    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== activeTab.id) return tab;
        const nextHistory = [...tab.history.slice(0, tab.historyIndex + 1), normalized].slice(-40);
        return {
          ...tab,
          url: normalized,
          title: extractDomainLabel(normalized),
          history: nextHistory,
          historyIndex: nextHistory.length - 1,
          engine: defaultEngine,
          loading: true,
          reloadKey: tab.reloadKey + 1,
        };
      })
    );
    setAddressInput(normalized);
    setHomeInput('');
  };

  const handleNewTab = () => {
    const id = nextTabIdRef.current++;
    setTabs((prev) => [...prev, createInitialTab(id, defaultEngine)]);
    setActiveTabId(id);
    setAddressInput('');
    setHomeInput('');
  };

  const handleCloseTab = (e: React.MouseEvent, tabId: number) => {
    e.stopPropagation();
    setTabs((prev) => {
      if (prev.length === 1) {
        const fresh = createInitialTab(prev[0].id, defaultEngine);
        setActiveTabId(fresh.id);
        return [fresh];
      }
      const idx = prev.findIndex((t) => t.id === tabId);
      const nextList = prev.filter((t) => t.id !== tabId);
      if (tabId === activeTabId) {
        const fallback = nextList[Math.max(0, idx - 1)] || nextList[0];
        setActiveTabId(fallback.id);
      }
      return nextList;
    });
  };

  const handleBack = () => {
    if (!activeTab) return;
    if (activeTab.historyIndex > 0) {
      const nextIdx = activeTab.historyIndex - 1;
      const targetUrl = activeTab.history[nextIdx];
      setTabs((prev) =>
        prev.map((tab) =>
          tab.id === activeTab.id
            ? {
                ...tab,
                url: targetUrl,
                title: extractDomainLabel(targetUrl),
                historyIndex: nextIdx,
                loading: Boolean(targetUrl),
                reloadKey: tab.reloadKey + 1,
              }
            : tab
        )
      );
    } else if (activeTab.url) {
      sendBridgeCommand(activeTab.id, 'back');
    }
  };

  const handleForward = () => {
    if (!activeTab || activeTab.historyIndex >= activeTab.history.length - 1) return;
    const nextIdx = activeTab.historyIndex + 1;
    const targetUrl = activeTab.history[nextIdx];
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === activeTab.id
          ? {
              ...tab,
              url: targetUrl,
              title: extractDomainLabel(targetUrl),
              historyIndex: nextIdx,
              loading: Boolean(targetUrl),
              reloadKey: tab.reloadKey + 1,
            }
          : tab
      )
    );
  };

  const handleReload = () => {
    if (!activeTab || !activeTab.url) return;
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === activeTab.id
          ? { ...tab, loading: true, reloadKey: tab.reloadKey + 1 }
          : tab
      )
    );
  };

  const handleHome = () => {
    if (!activeTab) return;
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== activeTab.id) return tab;
        const nextHistory =
          tab.history[tab.historyIndex] === null
            ? tab.history
            : [...tab.history.slice(0, tab.historyIndex + 1), null].slice(-40);
        return {
          ...tab,
          url: null,
          title: 'New Tab',
          history: nextHistory,
          historyIndex: nextHistory.length - 1,
          loading: false,
        };
      })
    );
    setAddressInput('');
  };

  const handleChangeEngineMode = (nextEngine: FrameEngineId) => {
    setDefaultEngine(nextEngine);
    if (activeTab?.url) {
      setTabs((prev) =>
        prev.map((tab) =>
          tab.id === activeTab.id
            ? { ...tab, engine: nextEngine, loading: true, reloadKey: tab.reloadKey + 1 }
            : tab
        )
      );
    }
  };

  const handleChangeNode = (nextNode: string) => {
    setNodeUrl(nextNode);
    if (activeTab?.url) {
      setTabs((prev) =>
        prev.map((tab) =>
          tab.id === activeTab.id
            ? { ...tab, loading: true, reloadKey: tab.reloadKey + 1 }
            : tab
        )
      );
    }
  };

  const isCurrentBookmarked = Boolean(
    activeTab?.url && bookmarks.some((b) => b.url === activeTab.url)
  );

  const handleToggleBookmark = () => {
    if (!activeTab?.url) return;
    const targetUrl = activeTab.url;
    setBookmarks((prev) => {
      if (prev.some((b) => b.url === targetUrl)) {
        return prev.filter((b) => b.url !== targetUrl);
      }
      return [{ name: extractDomainLabel(targetUrl), url: targetUrl }, ...prev].slice(0, 16);
    });
  };

  const handleRemoveBookmark = (e: React.MouseEvent, url: string) => {
    e.stopPropagation();
    setBookmarks((prev) => prev.filter((b) => b.url !== url));
  };

  const canBack = Boolean(activeTab && activeTab.historyIndex > 0);
  const canForward = Boolean(activeTab && activeTab.historyIndex < activeTab.history.length - 1);

  return (
    <section
      ref={containerRef}
      data-fullscreen={isFullscreen ? 'true' : 'false'}
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 bg-[#030508] flex flex-col'
          : 'max-w-[1440px] mx-auto px-3 sm:px-6 py-4 sm:py-5'
      }
    >
      <div
        className={`flex flex-col bg-[#04070c] border border-[#1793d1]/30 shadow-[0_0_40px_rgba(23,147,209,0.12)] overflow-hidden ${
          isFullscreen ? 'flex-1 rounded-none border-0' : 'rounded-2xl h-[calc(100vh-108px)] min-h-[580px]'
        }`}
      >
        {/* Tab Strip */}
        <div className="flex items-center gap-1.5 px-2.5 pt-2 pb-1.5 bg-[#030508] border-b border-[#1793d1]/20 overflow-x-auto shrink-0">
          {!isFullscreen && (
            <div className="flex items-center gap-2 px-2 py-1 mr-1 shrink-0 select-none">
              <img
                src={ARCH_LOGO_PATH}
                alt="LILBIG4DEVS BROWSER"
                className="w-5 h-5 object-contain"
              />
              <span className="hidden md:inline text-xs font-extrabold tracking-wider text-[#38bdf8]">
                LILBIG4DEVS BROWSER
              </span>
            </div>
          )}

          <div className="flex items-center gap-1 flex-1 min-w-0 overflow-x-auto">
            {tabs.map((tab) => {
              const isActive = tab.id === activeTab?.id;
              const favicon = getFaviconUrl(tab.url);
              return (
                <div
                  key={tab.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setActiveTabId(tab.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveTabId(tab.id);
                    }
                  }}
                  title={tab.url || 'New Tab'}
                  className={`group flex items-center gap-2 h-8 px-2.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors max-w-[190px] min-w-[110px] shrink-0 ${
                    isActive
                      ? 'bg-[#0a1628] border-[#1793d1]/60 text-white shadow-[0_0_12px_rgba(23,147,209,0.2)]'
                      : 'bg-[#070b12] border-white/[0.06] text-slate-400 hover:text-slate-200 hover:border-[#1793d1]/30'
                  }`}
                >
                  {favicon ? (
                    <img src={favicon} alt="" className="w-3.5 h-3.5 rounded-sm shrink-0" />
                  ) : (
                    <img src={ARCH_LOGO_PATH} alt="" className="w-3.5 h-3.5 object-contain shrink-0" />
                  )}
                  <span className="truncate flex-1">{tab.title}</span>
                  <button
                    type="button"
                    aria-label={`Close tab ${tab.title}`}
                    onClick={(e) => handleCloseTab(e, tab.id)}
                    className="w-4 h-4 rounded flex items-center justify-center text-slate-400 hover:text-white hover:bg-[#1793d1]/30 shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}

            <button
              type="button"
              onClick={handleNewTab}
              title="New tab"
              aria-label="New tab"
              className="w-8 h-8 rounded-lg bg-[#070b12] hover:bg-[#0d1b2f] border border-[#1793d1]/25 text-[#38bdf8] flex items-center justify-center shrink-0 transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation & Address Toolbar */}
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-[#060b14] border-b border-[#1793d1]/20 shrink-0">
          {!isFullscreen && (
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleBack}
                disabled={!canBack}
                title="Back"
                aria-label="Back"
                className="w-8 h-8 rounded-lg bg-[#0a1220] hover:bg-[#102038] disabled:opacity-35 disabled:pointer-events-none border border-[#1793d1]/20 text-sky-200 flex items-center justify-center transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleForward}
                disabled={!canForward}
                title="Forward"
                aria-label="Forward"
                className="w-8 h-8 rounded-lg bg-[#0a1220] hover:bg-[#102038] disabled:opacity-35 disabled:pointer-events-none border border-[#1793d1]/20 text-sky-200 flex items-center justify-center transition-colors"
              >
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleReload}
                disabled={!activeTab?.url}
                title="Reload"
                aria-label="Reload"
                className="w-8 h-8 rounded-lg bg-[#0a1220] hover:bg-[#102038] disabled:opacity-35 disabled:pointer-events-none border border-[#1793d1]/20 text-sky-200 flex items-center justify-center transition-colors"
              >
                <RotateCw className={`w-3.5 h-3.5 ${activeTab?.loading ? 'animate-spin text-[#38bdf8]' : ''}`} />
              </button>
              <button
                type="button"
                onClick={handleHome}
                title="Browser Home"
                aria-label="Browser Home"
                className="w-8 h-8 rounded-lg bg-[#0a1220] hover:bg-[#102038] border border-[#1793d1]/20 text-sky-200 flex items-center justify-center transition-colors"
              >
                <Home className="w-4 h-4" />
              </button>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              navigateActiveTab(addressInput);
            }}
            className="flex items-center gap-1.5 flex-1 min-w-[200px]"
          >
            <div className="relative flex-1">
              <Compass className="w-3.5 h-3.5 text-[#1793d1] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={addressInput}
                onChange={(e) => setAddressInput(e.target.value)}
                placeholder="Search or enter a web address..."
                aria-label="Browser address bar"
                autoComplete="off"
                spellCheck={false}
                className="w-full h-9 pl-8 pr-8 rounded-lg bg-[#030508] border border-[#1793d1]/30 focus:border-[#1793d1] text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none transition-colors"
              />
              {addressInput && (
                <button
                  type="button"
                  aria-label="Clear address bar"
                  onClick={() => setAddressInput('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="submit"
              className="h-9 px-3.5 rounded-lg bg-[#1793d1] hover:bg-[#0ea5e9] text-xs font-bold text-white transition-colors shrink-0"
            >
              Go
            </button>
          </form>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isFullscreen && (
              <>
                <select
                  aria-label="Search engine"
                  title="Search engine"
                  value={searchEngine}
                  onChange={(e) => setSearchEngine(e.target.value as SearchEngineId)}
                  className="h-9 px-2.5 rounded-lg bg-[#0a1220] border border-[#1793d1]/25 text-xs font-semibold text-sky-100 focus:outline-none focus:border-[#1793d1] cursor-pointer"
                >
                  {SEARCH_ENGINES.map((engine) => (
                    <option key={engine.id} value={engine.id} className="bg-[#060b14]">
                      {engine.label}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Viewer mode"
                  title="Viewer mode"
                  value={activeTab?.engine || defaultEngine}
                  onChange={(e) => handleChangeEngineMode(e.target.value as FrameEngineId)}
                  className="h-9 px-2.5 rounded-lg bg-[#0a1220] border border-[#1793d1]/25 text-xs font-semibold text-sky-100 focus:outline-none focus:border-[#1793d1] cursor-pointer"
                >
                  <option value="backup" className="bg-[#060b14]">
                    Educationals Wisp
                  </option>
                  <option value="edu" className="bg-[#060b14]">
                    Educationals Direct
                  </option>
                  <option value="primary" className="bg-[#060b14]">
                    Legacy Scramjet
                  </option>
                </select>

                {(activeTab?.engine || defaultEngine) === 'backup' && (
                  <select
                    aria-label="Server node"
                    title="Server node"
                    value={nodeUrl}
                    onChange={(e) => handleChangeNode(e.target.value)}
                    className="h-9 px-2.5 rounded-lg bg-[#0a1220] border border-[#1793d1]/25 text-xs font-semibold text-sky-100 focus:outline-none focus:border-[#1793d1] cursor-pointer"
                  >
                    {FRAME_NODES.map((n) => (
                      <option key={n.id} value={n.url} className="bg-[#060b14]">
                        {n.label}
                      </option>
                    ))}
                  </select>
                )}

                {activeTab?.url && (
                  <>
                    <button
                      type="button"
                      onClick={handleToggleBookmark}
                      title={isCurrentBookmarked ? 'Remove bookmark' : 'Bookmark this page'}
                      aria-label={isCurrentBookmarked ? 'Remove bookmark' : 'Bookmark this page'}
                      className={`w-9 h-9 rounded-lg border flex items-center justify-center transition-colors ${
                        isCurrentBookmarked
                          ? 'bg-[#1793d1]/25 border-[#1793d1] text-[#38bdf8]'
                          : 'bg-[#0a1220] border-[#1793d1]/20 text-slate-300 hover:text-white hover:border-[#1793d1]/45'
                      }`}
                    >
                      <Star className={`w-4 h-4 ${isCurrentBookmarked ? 'fill-current' : ''}`} />
                    </button>

                    <a
                      href={activeTab.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open in new browser tab"
                      className="w-9 h-9 rounded-lg bg-[#0a1220] hover:bg-[#102038] border border-[#1793d1]/20 text-sky-200 flex items-center justify-center transition-colors"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  </>
                )}
              </>
            )}

            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Exit fullscreen' : 'Expand browser'}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Expand browser'}
              className={
                isFullscreen
                  ? 'w-9 h-9 rounded-lg bg-[#0a1220] hover:bg-[#1793d1]/25 border border-[#1793d1]/35 text-[#38bdf8] flex items-center justify-center transition-colors'
                  : 'h-9 px-2.5 rounded-lg bg-[#0a1220] hover:bg-[#1793d1]/25 border border-[#1793d1]/35 text-xs font-bold text-[#38bdf8] flex items-center gap-1.5 transition-colors'
              }
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              {!isFullscreen && <span className="hidden sm:inline">Expand</span>}
            </button>
          </div>
        </div>

        {/* Bookmarks Bar */}
        {!isFullscreen && (
          <div className="flex items-center gap-1.5 px-3 py-1.5 bg-[#04070d] border-b border-[#1793d1]/15 overflow-x-auto shrink-0">
            {bookmarks.map((b) => {
              const fav = getFaviconUrl(b.url);
              return (
                <div
                  key={b.url}
                  role="button"
                  tabIndex={0}
                  onClick={() => navigateActiveTab(b.url)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      navigateActiveTab(b.url);
                    }
                  }}
                  title={b.url}
                  className="group flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-[#09111e] hover:bg-[#0e1d33] border border-[#1793d1]/20 hover:border-[#1793d1]/50 text-[11px] font-semibold text-slate-200 cursor-pointer transition-colors shrink-0"
                >
                  {fav ? (
                    <img src={fav} alt="" className="w-3.5 h-3.5 rounded-sm shrink-0" />
                  ) : (
                    <Globe className="w-3 h-3 text-[#38bdf8] shrink-0" />
                  )}
                  <span>{b.name}</span>
                  <button
                    type="button"
                    aria-label={`Remove bookmark ${b.name}`}
                    onClick={(e) => handleRemoveBookmark(e, b.url)}
                    className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-white ml-0.5 transition-opacity"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Active Page Stage */}
        <div className="relative flex-1 bg-[#030508] overflow-hidden">
          {activeTab?.loading && (
            <div className="absolute top-0 left-0 right-0 h-0.5 bg-[#0a1220] z-20 overflow-hidden">
              <div className="h-full w-1/3 bg-[#1793d1] animate-pulse" />
            </div>
          )}

          {/* Home / New Tab Screen */}
          {!activeTab?.url && !isFullscreen && (
            <div className="absolute inset-0 z-10 flex flex-col items-center px-4 py-6 sm:py-8 overflow-y-auto bg-[radial-gradient(ellipse_65%_50%_at_50%_20%,rgba(23,147,209,0.22),transparent_65%),linear-gradient(180deg,#030508_0%,#050a14_100%)]">
              <div className="w-full max-w-xl text-center space-y-5 sm:space-y-6 my-auto">
                <div className="flex flex-col items-center gap-3">
                  <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-[#050b14] border border-[#1793d1]/40 shadow-[0_0_35px_rgba(23,147,209,0.28)] flex items-center justify-center p-3">
                    <img
                      src={ARCH_LOGO_PATH}
                      alt="LILBIG4DEVS BROWSER"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div>
                    <h1 className="text-3xl sm:text-5xl font-black tracking-tight bg-gradient-to-r from-white via-[#7dd3fc] to-[#1793d1] bg-clip-text text-transparent">
                      LILBIG4DEVS BROWSER
                    </h1>
                    <p className="text-xs sm:text-sm text-sky-200/70 mt-1.5 font-medium">
                      Arch Edition Web Browser · Fast Tabbed Viewer
                    </p>
                  </div>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    navigateActiveTab(homeInput);
                  }}
                  className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
                >
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-[#38bdf8] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={homeInput}
                      onChange={(e) => setHomeInput(e.target.value)}
                      placeholder="Type a URL or search the web..."
                      aria-label="Search or enter URL"
                      autoComplete="off"
                      spellCheck={false}
                      className="w-full h-12 pl-11 pr-4 rounded-xl bg-[#050a12]/90 border border-[#1793d1]/45 focus:border-[#38bdf8] text-sm text-white placeholder:text-slate-500 shadow-[0_12px_36px_rgba(0,0,0,0.6)] focus:outline-none transition-colors"
                    />
                  </div>
                  <button
                    type="submit"
                    className="h-12 px-6 rounded-xl bg-[#1793d1] hover:bg-[#0ea5e9] text-sm font-bold text-white shadow-[0_0_24px_rgba(23,147,209,0.4)] transition-colors shrink-0"
                  >
                    Browse
                  </button>
                </form>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
                  {bookmarks.slice(0, 6).map((b) => {
                    const fav = getFaviconUrl(b.url);
                    return (
                      <button
                        key={`home-${b.url}`}
                        type="button"
                        onClick={() => navigateActiveTab(b.url)}
                        className="flex items-center gap-2.5 p-3 rounded-xl bg-[#070e1a]/90 hover:bg-[#0c1a2e] border border-[#1793d1]/20 hover:border-[#1793d1]/60 text-left transition-colors"
                      >
                        <div className="w-8 h-8 rounded-lg bg-[#03060c] border border-[#1793d1]/25 flex items-center justify-center shrink-0">
                          {fav ? (
                            <img src={fav} alt="" className="w-4 h-4 rounded-sm" />
                          ) : (
                            <Globe className="w-4 h-4 text-[#38bdf8]" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white truncate">{b.name}</div>
                          <div className="text-[11px] text-sky-300/60 truncate">
                            {extractDomainLabel(b.url)}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Persistent per-tab frames matching Axiom's bridge */}
          {tabs.map((tab) => {
            if (!tab.url) return null;
            const isVisible = tab.id === activeTab?.id;
            const src = buildViewerFrameSrc(tab.url, tab.engine, nodeUrl);
            const iframeExtraProps =
              tab.engine === 'edu' ? ({ credentialless: '' } as Record<string, string>) : {};
            return (
              <iframe
                key={`${tab.id}-${tab.engine}-${nodeUrl}-${tab.reloadKey}`}
                ref={(el) => {
                  if (el) frameRefs.current.set(tab.id, el);
                  else frameRefs.current.delete(tab.id);
                }}
                src={src}
                title={tab.title}
                onLoad={() => {
                  setTabs((prev) =>
                    prev.map((t) => (t.id === tab.id ? { ...t, loading: false } : t))
                  );
                }}
                allow="fullscreen *; autoplay *; gamepad *; pointer-lock *; clipboard-read *; clipboard-write *; accelerometer *; gyroscope *; magnetometer *; camera *; microphone *; payment *; midi *; encrypted-media *; picture-in-picture *; display-capture *"
                referrerPolicy="no-referrer"
                {...iframeExtraProps}
                className={`w-full h-full border-0 bg-black ${isVisible ? 'block' : 'hidden'}`}
              />
            );
          })}
        </div>
      </div>
    </section>
  );
};
