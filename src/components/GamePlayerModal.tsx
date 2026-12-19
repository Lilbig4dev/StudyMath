import React, { useState, useRef, useEffect } from 'react';
import {
  ArrowLeft,
  Maximize2,
  X,
  RotateCw,
  Heart,
  ExternalLink,
  Layers,
} from 'lucide-react';
import { buildGameHostUrl, type CatalogItem, type SourceKey } from '../utils/catalogUtils';
import { openAboutBlankCloak } from '../utils/cloakManager';
import type { PlayerProfile } from '../utils/profileUtils';
import { STELLITE_RDR_HASH, STELLITE_RDR_LOCK_CSS } from '../utils/htmlRewriter';

interface GamePlayerModalProps {
  item: CatalogItem | null;
  preferredSource?: SourceKey;
  isFavorite: boolean;
  onToggleFavorite: (id: string) => void;
  onClose: () => void;
  profile?: PlayerProfile;
}

export const GamePlayerModal: React.FC<GamePlayerModalProps> = ({
  item,
  preferredSource,
  isFavorite,
  onToggleFavorite,
  onClose,
  profile,
}) => {
  const [sourceIndex, setSourceIndex] = useState(0);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const nativeFsActiveRef = useRef(false);

  const getNativeFullscreenElement = (): Element | null => {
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

  useEffect(() => {
    const matchedIdx =
      item && preferredSource
        ? item.sources.findIndex((src) => src.s === preferredSource)
        : -1;
    setSourceIndex(matchedIdx >= 0 ? matchedIdx : 0);
    setReloadNonce(0);
    setIsLoading(true);
    setIsFullscreen(false);
    nativeFsActiveRef.current = false;
  }, [item, preferredSource]);

  // Lock background page scrolling while game modal is open
  useEffect(() => {
    if (!item) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [item]);

  // Live-sync StudyMath username to Gilla if the user updates their profile while playing
  useEffect(() => {
    if (!item || !profile) return;
    const currentSource = item.sources[sourceIndex] || item.sources[0];
    if (currentSource?.s !== 'gilla' || !iframeRef.current?.contentWindow) return;
    try {
      iframeRef.current.contentWindow.postMessage(
        { type: 'studymath:profile', username: profile.username },
        window.location.origin
      );
    } catch {
      // ignore
    }
  }, [item, sourceIndex, profile?.username]);

  // For Stellite (Red Dead Redemption), keep logo.svg bytes unmodified so its boot
  // integrity check and ServiceWorker registration succeed cleanly, then enforce
  // Red-Dead-only UI locks & /host/stellite iframe/fetch routing from the same-origin parent.
  useEffect(() => {
    if (!item) return;
    const currentSource = item.sources[sourceIndex] || item.sources[0];
    if (currentSource?.s !== 'stellite') return;

    let cancelled = false;
    let observer: MutationObserver | null = null;
    let attachedWin: (Window & typeof globalThis) | null = null;

    const rwVirtualPath = (u: string): string => {
      if (typeof u !== 'string') return u;
      if (u.startsWith('/') && !u.startsWith('//') && !u.startsWith('/host/') && !u.startsWith('/api/')) {
        return `/host/stellite${u}`;
      }
      return u;
    };

    const isGamesNavControl = (el: Element | null): boolean => {
      if (!el || el.nodeType !== 1) return false;
      const btn = el.closest('a,button,[role="button"]');
      if (!btn) return false;
      if (btn.closest('aside,nav,.rail,.bar,.player > .bar')) return true;
      const href = String(btn.getAttribute('href') || '');
      if (href && ((href.startsWith('#') && href !== STELLITE_RDR_HASH) || href === '/')) return true;
      const txt = String(btn.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (txt === 'games' || txt === 'back to games' || txt.includes('back to games') || txt.includes('ctrl k')) {
        return true;
      }
      const aria = String(btn.getAttribute('aria-label') || '').toLowerCase();
      if (aria.includes('games') || aria.includes('search')) return true;
      return false;
    };

    const enforceDomLock = (doc: Document) => {
      try {
        if (!doc.querySelector('style[data-studymath-rdr-lock="1"]')) {
          const styleEl = doc.createElementNS('http://www.w3.org/1999/xhtml', 'style');
          styleEl.setAttribute('data-studymath-rdr-lock', '1');
          styleEl.textContent = STELLITE_RDR_LOCK_CSS;
          const target =
            doc.head ||
            doc.querySelector('foreignObject > html > head') ||
            doc.querySelector('foreignObject > html') ||
            doc.body ||
            doc.documentElement;
          target?.appendChild(styleEl);
        }

        const els = doc.querySelectorAll('aside,nav,.rail,.skip-link,[role="dialog"],.player > .bar,a,button');
        for (let i = 0; i < els.length; i++) {
          const el = els[i] as HTMLElement;
          const tag = el.tagName.toLowerCase();
          if (tag === 'a' || tag === 'button') {
            if (isGamesNavControl(el)) {
              el.style.setProperty('display', 'none', 'important');
              el.setAttribute('aria-hidden', 'true');
            }
          } else {
            el.style.setProperty('display', 'none', 'important');
          }
        }

        // Also ensure any dynamically inserted virtual gex-frame stays inside /host/stellite/ scope
        const gexFrames = doc.querySelectorAll('iframe.gex-frame, iframe[src^="/"]');
        for (let i = 0; i < gexFrames.length; i++) {
          const fr = gexFrames[i] as HTMLIFrameElement;
          const curSrc = fr.getAttribute('src');
          if (curSrc && curSrc.startsWith('/') && !curSrc.startsWith('/host/') && !curSrc.startsWith('//')) {
            fr.setAttribute('src', `/host/stellite${curSrc}`);
          }
        }
      } catch {
        // ignore transient SVG mount errors
      }
    };

    const attachToFrameWindow = () => {
      if (cancelled) return;
      const win = iframeRef.current?.contentWindow as (Window & typeof globalThis & { __smRdrLocked?: boolean }) | null;
      const doc = iframeRef.current?.contentDocument;
      if (!win || !doc || !doc.documentElement) return;

      enforceDomLock(doc);

      if (attachedWin !== win || !win.__smRdrLocked) {
        attachedWin = win;
        win.__smRdrLocked = true;

        try {
          if (win.location.hash !== STELLITE_RDR_HASH) {
            win.location.hash = STELLITE_RDR_HASH;
          }
        } catch {
          // ignore
        }

        win.addEventListener(
          'hashchange',
          (e) => {
            if (win.location.hash !== STELLITE_RDR_HASH) {
              e.stopImmediatePropagation();
              win.location.hash = STELLITE_RDR_HASH;
            }
          },
          true
        );

        win.addEventListener(
          'keydown',
          (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
              e.preventDefault();
              e.stopImmediatePropagation();
            }
          },
          true
        );

        doc.addEventListener(
          'click',
          (e) => {
            if (isGamesNavControl(e.target as Element | null)) {
              e.preventDefault();
              e.stopImmediatePropagation();
            }
          },
          true
        );

        // Route virtual /d72be11c.../xbox360/index.html iframe & setAttribute calls into /host/stellite/ scope
        try {
          const ifrProto = (win as unknown as { HTMLIFrameElement: typeof HTMLIFrameElement }).HTMLIFrameElement?.prototype;
          const desc = ifrProto ? Object.getOwnPropertyDescriptor(ifrProto, 'src') : null;
          if (desc && desc.set && ifrProto) {
            Object.defineProperty(ifrProto, 'src', {
              get() {
                return desc.get?.call(this);
              },
              set(v: string) {
                desc.set?.call(this, rwVirtualPath(v));
              },
              configurable: true,
            });
          }
          const elProto = (win as unknown as { Element: typeof Element }).Element?.prototype;
          const origSetAttr = elProto?.setAttribute;
          if (elProto && origSetAttr) {
            elProto.setAttribute = function (k: string, v: string) {
              if (k === 'src' && typeof v === 'string' && this instanceof (win as unknown as { HTMLIFrameElement: typeof HTMLIFrameElement }).HTMLIFrameElement) {
                v = rwVirtualPath(v);
              }
              return origSetAttr.call(this, k, v);
            };
          }
        } catch {
          // ignore
        }

        try {
          observer?.disconnect();
          observer = new MutationObserver(() => enforceDomLock(doc));
          observer.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
        } catch {
          // ignore
        }
      }
    };

    const timer = window.setInterval(attachToFrameWindow, 120);
    attachToFrameWindow();

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      observer?.disconnect();
    };
  }, [item, sourceIndex, reloadNonce]);

  useEffect(() => {
    const onFsChange = () => {
      const activeNative = Boolean(getNativeFullscreenElement());
      if (activeNative) {
        nativeFsActiveRef.current = true;
        setIsFullscreen(true);
      } else if (nativeFsActiveRef.current) {
        nativeFsActiveRef.current = false;
        setIsFullscreen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen && !getNativeFullscreenElement()) {
        setIsFullscreen(false);
      }
    };
    const onMessage = (e: MessageEvent) => {
      if (
        e.origin === window.location.origin &&
        e.data &&
        typeof e.data === 'object' &&
        (e.data as { type?: string }).type === 'studymath:source-unavailable' &&
        item &&
        sourceIndex + 1 < item.sources.length
      ) {
        setIsLoading(true);
        setSourceIndex((idx) => idx + 1);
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
  }, [item, sourceIndex, isFullscreen]);

  if (!item) return null;

  const activeSource = item.sources[sourceIndex] || item.sources[0];
  const hostUrl = buildGameHostUrl(activeSource.s, activeSource.p);
  const frameSrc = (() => {
    if (reloadNonce <= 0) return hostUrl;
    const hashIdx = hostUrl.indexOf('#');
    const base = hashIdx >= 0 ? hostUrl.slice(0, hashIdx) : hostUrl;
    const hash = hashIdx >= 0 ? hostUrl.slice(hashIdx) : '';
    return `${base}${base.includes('?') ? '&' : '?'}_r=${reloadNonce}${hash}`;
  })();

  const requestNativeFullscreen = async (el: HTMLElement | null): Promise<boolean> => {
    if (!el) return false;
    const target = el as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
      webkitEnterFullscreen?: () => void;
      mozRequestFullScreen?: () => Promise<void> | void;
      msRequestFullscreen?: () => Promise<void> | void;
    };
    try {
      if (typeof target.requestFullscreen === 'function') {
        await target.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
        return true;
      }
      if (typeof target.webkitRequestFullscreen === 'function') {
        await target.webkitRequestFullscreen();
        return true;
      }
      if (typeof target.mozRequestFullScreen === 'function') {
        await target.mozRequestFullScreen();
        return true;
      }
      if (typeof target.msRequestFullscreen === 'function') {
        await target.msRequestFullscreen();
        return true;
      }
    } catch {
      // Fallback to immersive viewport fullscreen below (e.g., iOS Safari or restricted iframe)
    }
    return false;
  };

  const exitNativeFullscreen = async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      mozFullScreenElement?: Element | null;
      msFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
      mozCancelFullScreen?: () => Promise<void> | void;
      msExitFullscreen?: () => Promise<void> | void;
    };
    try {
      if (doc.fullscreenElement && typeof doc.exitFullscreen === 'function') {
        await doc.exitFullscreen();
      } else if (doc.webkitFullscreenElement && typeof doc.webkitExitFullscreen === 'function') {
        await doc.webkitExitFullscreen();
      } else if (doc.mozFullScreenElement && typeof doc.mozCancelFullScreen === 'function') {
        await doc.mozCancelFullScreen();
      } else if (doc.msFullscreenElement && typeof doc.msExitFullscreen === 'function') {
        await doc.msExitFullscreen();
      }
    } catch {
      // ignore
    }
  };

  const handleToggleFullscreen = async () => {
    if (!isFullscreen) {
      // Always activate full-bleed viewport mode immediately (works on iOS Safari, Android, and iframes)
      setIsFullscreen(true);
      const enteredStage = await requestNativeFullscreen(stageRef.current);
      if (enteredStage) {
        nativeFsActiveRef.current = true;
      } else {
        const enteredFrame = await requestNativeFullscreen(iframeRef.current);
        if (enteredFrame) {
          nativeFsActiveRef.current = true;
        } else {
          // Nudge mobile browser chrome out of view when native Fullscreen API is unavailable
          try {
            window.scrollTo(0, 1);
          } catch {
            // ignore
          }
        }
      }
    } else {
      nativeFsActiveRef.current = false;
      setIsFullscreen(false);
      await exitNativeFullscreen();
    }
  };

  const handleClose = () => {
    if (getNativeFullscreenElement()) {
      void exitNativeFullscreen();
    }
    nativeFsActiveRef.current = false;
    setIsFullscreen(false);
    onClose();
  };

  const handleReload = () => {
    setIsLoading(true);
    setReloadNonce((n) => n + 1);
  };

  const handleSwitchSource = (idx: number) => {
    if (idx === sourceIndex) return;
    setIsLoading(true);
    setSourceIndex(idx);
    setReloadNonce(0);
  };

  const handleLaunchCloak = () => {
    const absUrl = new URL(hostUrl, window.location.origin).toString();
    openAboutBlankCloak(absUrl, 'Classes');
  };

  return (
    <div
      ref={stageRef}
      className="fixed inset-0 z-50 h-[100dvh] w-[100dvw] bg-[#05070b] flex flex-col overflow-hidden"
      role="dialog"
      aria-label={`Playing ${item.title}`}
      data-fullscreen={isFullscreen ? 'true' : 'false'}
    >
      {/* Slim Player Header (hidden in fullscreen so game fills 100% of mobile & desktop screen) */}
      {!isFullscreen && (
        <div className="min-h-13 py-1.5 px-3 sm:px-5 bg-[#0d111a] border-b border-white/[0.08] flex items-center justify-between gap-2 sm:gap-3 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={handleClose}
              className="h-9 sm:h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 hover:text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>

            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white truncate">{item.title}</h2>
              <p className="text-[11px] text-slate-400 truncate">
                {item.cat} · Imported from {activeSource.l}
              </p>
            </div>
          </div>

          {/* Source Selector + Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {item.sources.length > 1 && (
              <div className="flex items-center gap-1.5 bg-[#090b10] border border-white/[0.08] rounded-lg px-2 h-9 sm:h-8 max-w-[130px] sm:max-w-none">
                <Layers className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <select
                  aria-label="Select imported source"
                  value={sourceIndex}
                  onChange={(e) => handleSwitchSource(Number(e.target.value))}
                  className="bg-transparent text-xs font-semibold text-slate-200 focus:outline-none cursor-pointer truncate w-full"
                >
                  {item.sources.map((src, idx) => (
                    <option key={`${src.s}-${src.p}`} value={idx} className="bg-[#0d111a] text-white">
                      {src.l} ({src.sub})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={handleReload}
              title="Reload game"
              aria-label="Reload game"
              className="w-9 h-9 sm:w-8 sm:h-8 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-slate-300 hover:text-white flex items-center justify-center transition-colors"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => onToggleFavorite(item.id)}
              title={isFavorite ? 'Remove favorite' : 'Add to favorites'}
              aria-label={isFavorite ? 'Remove favorite' : 'Add to favorites'}
              className={`w-9 h-9 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center transition-colors ${
                isFavorite
                  ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                  : 'bg-white/[0.05] hover:bg-white/[0.1] text-slate-300 hover:text-white'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${isFavorite ? 'fill-current' : ''}`} />
            </button>

            <button
              type="button"
              onClick={handleLaunchCloak}
              title="Open in about:blank stealth tab"
              className="hidden sm:flex h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-slate-300 hover:text-white text-xs font-semibold items-center gap-1.5 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Cloak Tab</span>
            </button>

            <button
              type="button"
              onClick={handleToggleFullscreen}
              title="Enter fullscreen"
              aria-label="Enter fullscreen"
              className="h-9 sm:h-8 px-3 sm:px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Fullscreen</span>
            </button>
          </div>
        </div>
      )}

      {/* Full-Bleed Imported Game Stage */}
      <div className="relative flex-1 bg-black overflow-hidden">
        {isFullscreen && (
          <button
            type="button"
            onClick={handleToggleFullscreen}
            title="Exit fullscreen"
            aria-label="Exit fullscreen"
            className="fixed top-[max(0.5rem,env(safe-area-inset-top))] right-[max(0.5rem,env(safe-area-inset-right))] z-30 w-9 h-9 rounded-full bg-black/65 hover:bg-black/85 active:bg-black text-white border border-white/20 backdrop-blur-md shadow-lg flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        {isLoading && (
          <div className="absolute inset-0 z-10 bg-[#07090f] flex flex-col items-center justify-center gap-3 pointer-events-none">
            <div className="w-8 h-8 rounded-full border-2 border-indigo-500/30 border-t-indigo-400 animate-spin" />
            <p className="text-xs font-medium text-slate-300">
              Loading {item.title} from {activeSource.l}...
            </p>
          </div>
        )}

        <iframe
          ref={iframeRef}
          key={`${item.id}-${sourceIndex}-${reloadNonce}`}
          src={frameSrc}
          title={item.title}
          onLoad={() => {
            setIsLoading(false);
            try {
              iframeRef.current?.focus();
            } catch {
              // ignore focus error
            }
            if (activeSource.s === 'gilla' && profile) {
              const sendProfileMsg = () => {
                try {
                  iframeRef.current?.contentWindow?.postMessage(
                    { type: 'studymath:profile', username: profile.username },
                    window.location.origin
                  );
                } catch {
                  // ignore
                }
              };
              sendProfileMsg();
              window.setTimeout(sendProfileMsg, 1200);
            }
          }}
          sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-forms allow-popups allow-modals"
          allow="fullscreen; autoplay; gamepad; clipboard-read; clipboard-write; xr-spatial-tracking; microphone; cross-origin-isolated"
          className="w-full h-full border-0 block bg-black"
        />
      </div>
    </div>
  );
};
