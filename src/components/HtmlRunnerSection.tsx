import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileCode2,
  Upload,
  Play,
  Maximize2,
  RotateCw,
  Trash2,
  X,
  Download,
  ExternalLink,
  Search,
  Code2,
  FolderOpen,
  Gamepad2,
} from 'lucide-react';
import {
  extractHtmlTitle,
  formatBytes,
  prepareEmbeddedHtml,
  sanitizeOptionalBaseUrl,
  type EmbeddedHtmlGame,
} from '../utils/customHtmlRunner';
import { deleteHtmlGame, listSavedHtmlGames, saveHtmlGame } from '../utils/customHtmlDb';
import { openAboutBlankCloak } from '../utils/cloakManager';
import { UniversalControlsOverlay } from './UniversalControlsOverlay';
import { detectTouchDevice } from '../utils/universalControls';

export const HtmlRunnerSection: React.FC = () => {
  const [savedGames, setSavedGames] = useState<EmbeddedHtmlGame[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(true);
  const [inputMode, setInputMode] = useState<'file' | 'paste'>('file');

  // Form / Paste State
  const [customTitle, setCustomTitle] = useState('');
  const [baseUrlInput, setBaseUrlInput] = useState('');
  const [pastedHtml, setPastedHtml] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Active Embedded Player State
  const [activeGame, setActiveGame] = useState<EmbeddedHtmlGame | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState<boolean>(() => detectTouchDevice());

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const nativeFsActiveRef = useRef(false);

  // Load saved HTML games from IndexedDB on mount
  useEffect(() => {
    let cancelled = false;
    listSavedHtmlGames()
      .then((items) => {
        if (!cancelled) {
          setSavedGames(items);
          setLoadingLibrary(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadingLibrary(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Build Blob URL for the active HTML game so external // URLs, audio, WebGL,
  // PointerLock, localStorage, and full HTML documents work cleanly.
  const activeBlobUrl = useMemo(() => {
    if (!activeGame) return null;
    const processed = prepareEmbeddedHtml(activeGame.html, { baseUrl: activeGame.baseUrl });
    const blob = new Blob([processed], { type: 'text/html;charset=utf-8' });
    return URL.createObjectURL(blob);
  }, [activeGame, reloadNonce]);

  useEffect(() => {
    return () => {
      if (activeBlobUrl) URL.revokeObjectURL(activeBlobUrl);
    };
  }, [activeBlobUrl]);

  // Fullscreen & Escape handlers
  useEffect(() => {
    const getNativeFs = () => {
      const doc = document as Document & {
        webkitFullscreenElement?: Element | null;
        mozFullScreenElement?: Element | null;
        msFullscreenElement?: Element | null;
      };
      return (
        doc.fullscreenElement ||
        doc.webkitFullscreenElement ||
        doc.mozFullScreenElement ||
        doc.msFullscreenElement ||
        null
      );
    };

    const onFsChange = () => {
      const activeNative = Boolean(getNativeFs());
      if (activeNative) {
        nativeFsActiveRef.current = true;
        setIsFullscreen(true);
      } else if (nativeFsActiveRef.current) {
        nativeFsActiveRef.current = false;
        setIsFullscreen(false);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen && !getNativeFs()) {
        setIsFullscreen(false);
      }
    };

    const onMessage = (ev: MessageEvent) => {
      if (ev.source !== iframeRef.current?.contentWindow) return;
      const data = ev.data;
      if (!data || typeof data !== 'object') return;
      const type = (data as { type?: string }).type;
      if (type === 'studymath:request-fullscreen') {
        if (!isFullscreen) {
          void handleToggleFullscreen();
        }
      } else if (type === 'studymath:exit-fullscreen') {
        if (isFullscreen) {
          void handleToggleFullscreen();
        }
      }
    };

    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('message', onMessage);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('message', onMessage);
    };
  }, [isFullscreen]);

  const registerAndLaunchHtml = async (rawHtml: string, fileName: string, overrideTitle?: string) => {
    setErrorMsg(null);
    const trimmedHtml = rawHtml.trim();
    if (!trimmedHtml) {
      setErrorMsg('That HTML file or snippet is empty.');
      return;
    }

    const baseCheck = sanitizeOptionalBaseUrl(baseUrlInput);
    if (!baseCheck.ok) {
      setErrorMsg(baseCheck.error);
      return;
    }

    const title = (overrideTitle || customTitle).trim() || extractHtmlTitle(trimmedHtml, fileName);
    const now = Date.now();
    const entry: EmbeddedHtmlGame = {
      id: `html-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      title,
      fileName,
      html: trimmedHtml,
      baseUrl: baseCheck.value,
      sizeBytes: new Blob([trimmedHtml]).size,
      addedAt: now,
      lastPlayedAt: now,
    };

    await saveHtmlGame(entry);
    setSavedGames((prev) => [entry, ...prev.filter((g) => g.id !== entry.id)]);
    setActiveGame(entry);
    setReloadNonce(0);
    setCustomTitle('');
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setErrorMsg(null);

    const fileArray = Array.from(files);
    const validFiles = fileArray.filter((f) => /\.(html?|xhtml|xml)$/i.test(f.name) || f.type.includes('html'));
    if (validFiles.length === 0) {
      setErrorMsg('Please select an .html, .htm, .xhtml, or .xml game file.');
      return;
    }

    let firstEntry: EmbeddedHtmlGame | null = null;
    const baseCheck = sanitizeOptionalBaseUrl(baseUrlInput);
    if (!baseCheck.ok) {
      setErrorMsg(baseCheck.error);
      return;
    }

    const added: EmbeddedHtmlGame[] = [];
    for (const file of validFiles) {
      try {
        const text = await file.text();
        if (!text.trim()) continue;
        const now = Date.now();
        const title =
          validFiles.length === 1 && customTitle.trim()
            ? customTitle.trim()
            : extractHtmlTitle(text, file.name);
        const entry: EmbeddedHtmlGame = {
          id: `html-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
          title,
          fileName: file.name,
          html: text,
          baseUrl: baseCheck.value,
          sizeBytes: file.size || new Blob([text]).size,
          addedAt: now,
          lastPlayedAt: null,
        };
        await saveHtmlGame(entry);
        added.push(entry);
        if (!firstEntry) firstEntry = entry;
      } catch {
        setErrorMsg(`Could not read "${file.name}".`);
      }
    }

    if (added.length > 0) {
      setSavedGames((prev) => [...added.reverse(), ...prev]);
      if (firstEntry) {
        firstEntry.lastPlayedAt = Date.now();
        await saveHtmlGame(firstEntry);
        setActiveGame(firstEntry);
        setReloadNonce(0);
        setCustomTitle('');
      }
    }
  };

  const handlePasteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await registerAndLaunchHtml(pastedHtml, 'pasted-game.html', customTitle);
    if (pastedHtml.trim()) {
      setPastedHtml('');
    }
  };

  const handlePlaySaved = async (game: EmbeddedHtmlGame) => {
    const updated = { ...game, lastPlayedAt: Date.now() };
    await saveHtmlGame(updated);
    setSavedGames((prev) => prev.map((g) => (g.id === game.id ? updated : g)));
    setActiveGame(updated);
    setReloadNonce(0);
  };

  const handleDeleteSaved = async (id: string) => {
    await deleteHtmlGame(id);
    setSavedGames((prev) => prev.filter((g) => g.id !== id));
    if (activeGame?.id === id) {
      setActiveGame(null);
      setIsFullscreen(false);
    }
  };

  const handleDownloadHtml = (game: EmbeddedHtmlGame) => {
    const blob = new Blob([game.html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = game.fileName.endsWith('.html') ? game.fileName : `${game.title}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleToggleFullscreen = async () => {
    if (!isFullscreen) {
      setIsFullscreen(true);
      const el = stageRef.current as (HTMLDivElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      }) | null;
      try {
        if (el?.requestFullscreen) {
          await el.requestFullscreen();
          nativeFsActiveRef.current = true;
        } else if (el?.webkitRequestFullscreen) {
          await el.webkitRequestFullscreen();
          nativeFsActiveRef.current = true;
        }
      } catch {
        // Viewport fallback stays active cleanly
      }
    } else {
      nativeFsActiveRef.current = false;
      setIsFullscreen(false);
      const doc = document as Document & {
        webkitExitFullscreen?: () => Promise<void> | void;
      };
      try {
        if (doc.fullscreenElement) await doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      } catch {
        // ignore
      }
    }
  };

  const filteredGames = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return savedGames;
    return savedGames.filter(
      (g) =>
        g.title.toLowerCase().includes(q) ||
        g.fileName.toLowerCase().includes(q)
    );
  }, [savedGames, searchQuery]);

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            Add HTML File
          </h1>
          <p className="text-sm text-slate-400 mt-1 max-w-2xl">
            Upload any single-file HTML game or paste HTML code to embed and play it fullscreen with WebGL, audio, keyboard controls, and offline saving.
          </p>
        </div>

        {/* Segmented Mode Toggle */}
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#111520] border border-white/[0.08] self-start lg:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setInputMode('file')}
            className={`px-3.5 py-2 rounded-md text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition-colors ${
              inputMode === 'file'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload File</span>
          </button>
          <button
            type="button"
            onClick={() => setInputMode('paste')}
            className={`px-3.5 py-2 rounded-md text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition-colors ${
              inputMode === 'paste'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>Paste HTML Code</span>
          </button>
        </div>
      </div>

      {/* Live Embedded Player Stage */}
      {activeGame && activeBlobUrl && (
        <div
          ref={stageRef}
          className={
            isFullscreen
              ? 'fixed inset-0 z-[9990] h-[100dvh] w-[100dvw] bg-black flex flex-col overflow-hidden'
              : 'rounded-2xl bg-[#0d111a] border border-white/[0.1] overflow-hidden flex flex-col'
          }
        >
          {!isFullscreen && (
            <div className="px-4 py-3 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3 bg-[#111520]">
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-white truncate">
                  {activeGame.title}
                </h2>
                <div className="flex items-center gap-2 text-xs text-slate-400 font-mono tabular-nums truncate">
                  <span>{activeGame.fileName}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatBytes(activeGame.sizeBytes)}</span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setReloadNonce((n) => n + 1)}
                  title="Restart embedded HTML"
                  className="h-9 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Reload</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleDownloadHtml(activeGame)}
                  title="Download HTML file"
                  className="h-9 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Download</span>
                </button>

                <button
                  type="button"
                  onClick={() => openAboutBlankCloak(activeBlobUrl, 'Classes')}
                  title="Open in about:blank tab"
                  className="hidden sm:flex h-9 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 text-xs font-semibold items-center gap-1.5 whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Cloak Tab</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowControls((v) => !v)}
                  title="Universal mobile touch & Bluetooth controller settings"
                  className={`h-9 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap ${
                    showControls
                      ? 'bg-indigo-600/25 border border-indigo-400/50 text-indigo-200'
                      : 'bg-white/[0.06] hover:bg-white/[0.12] text-slate-200'
                  }`}
                >
                  <Gamepad2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Controls</span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleFullscreen}
                  className="h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Fullscreen</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveGame(null);
                    setIsFullscreen(false);
                  }}
                  aria-label="Close embedded player"
                  title="Close player"
                  className="w-9 h-9 rounded-lg bg-white/[0.06] hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {isFullscreen && (
            <button
              type="button"
              onClick={() => void handleToggleFullscreen()}
              title="Exit fullscreen"
              aria-label="Exit fullscreen"
              className="fixed top-[max(0.75rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))] z-[9999] pointer-events-auto w-11 h-11 rounded-full bg-black/85 hover:bg-black active:bg-neutral-900 text-white border border-white/40 backdrop-blur-md shadow-2xl flex items-center justify-center transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          )}

          <div className={isFullscreen ? 'relative z-0 flex-1 min-h-0 w-full h-full bg-black' : 'relative z-0 h-[68vh] min-h-[420px] bg-black'}>
            <UniversalControlsOverlay
              iframeRef={iframeRef}
              isFullscreen={isFullscreen}
              defaultPreset="dpad"
              defaultMoveScheme="wasd"
              showPanel={showControls}
              onTogglePanel={() => setShowControls((v) => !v)}
            />

            <iframe
              ref={iframeRef}
              key={`${activeGame.id}-${reloadNonce}`}
              src={activeBlobUrl}
              title={activeGame.title}
              onLoad={() => {
                try {
                  iframeRef.current?.focus();
                } catch {
                  // ignore
                }
              }}
              sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-forms"
              allow="fullscreen; autoplay; gamepad; clipboard-read; clipboard-write; xr-spatial-tracking; microphone; accelerometer; gyroscope; cross-origin-isolated"
              className="w-full h-full border-0 block bg-black"
            />
          </div>
        </div>
      )}

      {/* Upload / Paste Workspace Panel */}
      <div className="rounded-2xl bg-[#111520] border border-white/[0.08] p-5 sm:p-6 space-y-4">
        {errorMsg && (
          <div className="px-4 py-2.5 rounded-lg bg-rose-950/40 border border-rose-500/30 text-xs font-medium text-rose-200 flex items-center justify-between gap-2">
            <span>{errorMsg}</span>
            <button type="button" onClick={() => setErrorMsg(null)} className="text-rose-300 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Optional Metadata Inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="html-game-title" className="block text-xs font-semibold text-slate-300 mb-1.5">
              Title (Optional)
            </label>
            <input
              id="html-game-title"
              type="text"
              maxLength={80}
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="Auto-detected from HTML file if blank"
              className="w-full h-10 px-3.5 rounded-lg bg-[#090b10] border border-white/[0.09] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label htmlFor="html-base-url" className="block text-xs font-semibold text-slate-300 mb-1.5">
              Base Asset URL (Optional, for external assets)
            </label>
            <input
              id="html-base-url"
              type="url"
              value={baseUrlInput}
              onChange={(e) => setBaseUrlInput(e.target.value)}
              placeholder="https://example.com/game-assets/"
              className="w-full h-10 px-3.5 rounded-lg bg-[#090b10] border border-white/[0.09] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        {inputMode === 'file' ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              void handleFilesSelected(e.dataTransfer.files);
            }}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`cursor-pointer rounded-xl border-2 border-dashed p-8 sm:p-10 text-center transition-colors ${
              isDragging
                ? 'border-indigo-400 bg-indigo-500/10'
                : 'border-white/[0.14] hover:border-indigo-500/60 bg-[#090b10]/60'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".html,.htm,.xhtml,.xml,text/html"
              onChange={(e) => {
                void handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />

            <div className="w-12 h-12 rounded-xl bg-indigo-600/20 border border-indigo-500/30 text-indigo-400 flex items-center justify-center mx-auto mb-3">
              <FileCode2 className="w-6 h-6" />
            </div>

            <p className="text-sm sm:text-base font-bold text-white">
              Drop your HTML game file here, or click to browse
            </p>
            <p className="text-xs text-slate-400 mt-1">
              Supports single-file HTML5 games, Unity/Godot/Construct exports, and Google Sites Module XML files
            </p>

            <div className="mt-4">
              <span className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white">
                <FolderOpen className="w-3.5 h-3.5" />
                <span>Choose HTML File</span>
              </span>
            </div>
          </div>
        ) : (
          <form onSubmit={handlePasteSubmit} className="space-y-3">
            <div>
              <label htmlFor="html-paste-code" className="block text-xs font-semibold text-slate-300 mb-1.5">
                HTML Document Source
              </label>
              <textarea
                id="html-paste-code"
                rows={9}
                value={pastedHtml}
                onChange={(e) => setPastedHtml(e.target.value)}
                placeholder="<!doctype html><html>...paste complete HTML game code here...</html>"
                className="w-full p-3.5 rounded-xl bg-[#090b10] border border-white/[0.1] font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              {pastedHtml && (
                <button
                  type="button"
                  onClick={() => setPastedHtml('')}
                  className="h-10 px-4 rounded-lg text-xs font-semibold text-slate-300 hover:text-white"
                >
                  Clear
                </button>
              )}
              <button
                type="submit"
                className="h-10 px-5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white flex items-center gap-2 whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Embed &amp; Play HTML</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Saved Embedded HTML Library */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-white">
              Saved HTML Files ({savedGames.length})
            </h2>
            <p className="text-xs text-slate-400">
              Stored locally in your browser so your added HTML games stay ready offline.
            </p>
          </div>

          {savedGames.length > 0 && (
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter saved HTML files..."
                className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#111520] border border-white/[0.09] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>
          )}
        </div>

        {loadingLibrary ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="h-28 rounded-xl bg-[#111520] border border-white/[0.06] animate-pulse" />
            ))}
          </div>
        ) : filteredGames.length === 0 ? (
          <div className="py-12 px-4 text-center rounded-2xl bg-[#111520] border border-white/[0.07]">
            <p className="text-sm font-semibold text-slate-200">
              {savedGames.length === 0
                ? 'No HTML files embedded yet.'
                : 'No saved HTML files match your filter.'}
            </p>
            <p className="text-xs text-slate-400 mt-1">
              {savedGames.length === 0
                ? 'Drop an .html game file or paste HTML code above to embed and play it.'
                : 'Clear your search filter to see all saved HTML games.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredGames.map((game) => {
              const isActive = activeGame?.id === game.id;
              return (
                <div
                  key={game.id}
                  className={`rounded-xl p-4 bg-[#111520] border transition-colors flex flex-col justify-between gap-3 ${
                    isActive ? 'border-indigo-500' : 'border-white/[0.08] hover:border-white/[0.16]'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-sm font-bold text-white truncate">{game.title}</h3>
                    <div className="flex items-center gap-2 text-xs text-slate-400 font-mono tabular-nums truncate">
                      <span className="truncate">{game.fileName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="shrink-0">{formatBytes(game.sizeBytes)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="shrink-0">
                        {new Date(game.addedAt).toLocaleDateString()}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                    <button
                      type="button"
                      onClick={() => void handlePlaySaved(game)}
                      className="h-8 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>{isActive ? 'Playing' : 'Play'}</span>
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleDownloadHtml(game)}
                        title="Download HTML"
                        aria-label={`Download ${game.title}`}
                        className="w-8 h-8 rounded-lg hover:bg-white/[0.08] text-slate-400 hover:text-white flex items-center justify-center"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleDeleteSaved(game.id)}
                        title="Remove HTML file"
                        aria-label={`Delete ${game.title}`}
                        className="w-8 h-8 rounded-lg hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
