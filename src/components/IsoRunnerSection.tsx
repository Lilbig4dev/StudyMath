import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Disc3,
  Upload,
  Smartphone,
  Monitor,
  Gamepad2,
  Maximize2,
  X,
  RotateCcw,
  Trash2,
  Play,
  ExternalLink,
  Cpu,
  HardDrive,
  AlertTriangle,
} from 'lucide-react';
import {
  ACCEPTED_CONSOLE_EXTENSIONS,
  CONSOLE_DEFINITIONS,
  detectConsoleFromFile,
  detectDeviceControlMode,
  getConsoleDefinition,
  getControlBindings,
  type ConsoleCoreId,
  type DeviceControlMode,
  type KeyBindingSpec,
  type PcKeyScheme,
} from '../utils/consoleDetector';
import {
  deleteConsoleRom,
  listSavedConsoleRoms,
  saveConsoleRom,
  type SavedConsoleRom,
} from '../utils/isoLibraryDb';

const KEY_SCHEME_STORAGE = 'studymath_iso_pc_key_scheme_v1';

interface ActiveRomSession {
  id: string;
  title: string;
  fileName: string;
  core: ConsoleCoreId;
  sizeBytes: number;
  blob: Blob;
  savedInDb: boolean;
  detectionNote: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function stripExt(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

export const IsoRunnerSection: React.FC = () => {
  const [savedRoms, setSavedRoms] = useState<SavedConsoleRom[]>([]);
  const [loadingDb, setLoadingDb] = useState(true);
  const [activeRom, setActiveRom] = useState<ActiveRomSession | null>(null);
  const [biosFile, setBiosFile] = useState<{ name: string; blob: Blob } | null>(null);
  const [previewConsoleId, setPreviewConsoleId] = useState<ConsoleCoreId>('psx');

  // Device detection + manual override
  const [detectedDevice, setDetectedDevice] = useState<DeviceControlMode>(() =>
    detectDeviceControlMode()
  );
  const [manualControlMode, setManualControlMode] = useState<DeviceControlMode | null>(null);
  const controlMode: DeviceControlMode = manualControlMode ?? detectedDevice;

  // PC controls preset + live USB/Bluetooth gamepad state
  const [pcKeyScheme, setPcKeyScheme] = useState<PcKeyScheme>(() => {
    try {
      const saved = localStorage.getItem(KEY_SCHEME_STORAGE);
      return saved === 'wasd' ? 'wasd' : 'arrows';
    } catch {
      return 'arrows';
    }
  });
  const [connectedGamepadName, setConnectedGamepadName] = useState<string | null>(null);

  // Mobile native overlay toggle vs StudyMath handheld pad
  const [useNativeTouchOverlay, setUseNativeTouchOverlay] = useState(false);

  // Emulator frame & session tracking
  const [bootNonce, setBootNonce] = useState(0);
  const [emuStatus, setEmuStatus] = useState<'idle' | 'loading' | 'running' | 'error'>('idle');
  const [emuError, setEmuError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pressedIds, setPressedIds] = useState<Record<number, boolean>>({});

  const stageRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const biosInputRef = useRef<HTMLInputElement | null>(null);
  const pendingBootRef = useRef(false);

  const activeConsole = useMemo(
    () => getConsoleDefinition(activeRom?.core || previewConsoleId),
    [activeRom?.core, previewConsoleId]
  );

  const { ejsControls, specs } = useMemo(
    () => getControlBindings(pcKeyScheme, activeConsole.layout),
    [pcKeyScheme, activeConsole.layout]
  );

  const specById = useMemo(() => {
    const map = new Map<number, KeyBindingSpec>();
    for (const spec of specs) {
      map.set(spec.id, spec);
    }
    return map;
  }, [specs]);

  useEffect(() => {
    let cancelled = false;
    listSavedConsoleRoms().then((items) => {
      if (!cancelled) {
        setSavedRoms(items);
        setLoadingDb(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const updateDevice = () => {
      setDetectedDevice(detectDeviceControlMode());
    };
    const mq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(pointer: coarse)')
        : null;
    mq?.addEventListener?.('change', updateDevice);
    window.addEventListener('resize', updateDevice);
    return () => {
      mq?.removeEventListener?.('change', updateDevice);
      window.removeEventListener('resize', updateDevice);
    };
  }, []);

  useEffect(() => {
    const refreshGamepads = () => {
      if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return;
      const pads = Array.from(navigator.getGamepads()).filter(
        (g): g is Gamepad => Boolean(g && g.connected)
      );
      setConnectedGamepadName(pads.length > 0 ? pads[0].id : null);
    };
    refreshGamepads();
    window.addEventListener('gamepadconnected', refreshGamepads);
    window.addEventListener('gamepaddisconnected', refreshGamepads);
    return () => {
      window.removeEventListener('gamepadconnected', refreshGamepads);
      window.removeEventListener('gamepaddisconnected', refreshGamepads);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(KEY_SCHEME_STORAGE, pcKeyScheme);
    } catch {
      // ignore
    }
  }, [pcKeyScheme]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const postToPlayer = useCallback((payload: Record<string, unknown>) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(payload, window.location.origin);
  }, []);

  const sendRomBoot = useCallback(() => {
    if (!activeRom) return;
    const def = getConsoleDefinition(activeRom.core);
    if (def.engine !== 'emulatorjs') return;
    setEmuStatus('loading');
    setEmuError(null);
    postToPlayer({
      type: 'studymath:boot-rom',
      title: activeRom.title,
      fileName: activeRom.fileName,
      core: activeRom.core,
      romBlob: activeRom.blob,
      biosBlob: biosFile?.blob || null,
      defaultControls: ejsControls,
      isMobileMode: controlMode === 'mobile',
      hideBuiltInGamepad: !useNativeTouchOverlay,
    });
  }, [activeRom, biosFile, controlMode, ejsControls, postToPlayer, useNativeTouchOverlay]);

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      const data = ev.data as { type?: string; message?: string } | null;
      if (!data || typeof data.type !== 'string') return;

      if (data.type === 'studymath:emu-ready') {
        if (pendingBootRef.current) {
          pendingBootRef.current = false;
          sendRomBoot();
        }
      } else if (data.type === 'studymath:emu-started') {
        setEmuStatus('running');
        setEmuError(null);
      } else if (data.type === 'studymath:emu-error') {
        setEmuStatus('error');
        setEmuError(data.message || 'Emulator encountered an error loading this file.');
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [sendRomBoot]);

  useEffect(() => {
    if (emuStatus === 'running' || emuStatus === 'loading') {
      postToPlayer({
        type: 'studymath:control-mode',
        isMobileMode: controlMode === 'mobile',
        nativeOverlay: useNativeTouchOverlay,
      });
    }
  }, [controlMode, emuStatus, postToPlayer, useNativeTouchOverlay]);

  useEffect(() => {
    if (emuStatus === 'running' || emuStatus === 'loading') {
      postToPlayer({
        type: 'studymath:set-controls',
        defaultControls: ejsControls,
      });
    }
  }, [ejsControls, emuStatus, postToPlayer]);

  const launchRomSession = useCallback((session: ActiveRomSession) => {
    setActiveRom(session);
    setPreviewConsoleId(session.core);
    setPressedIds({});
    const def = getConsoleDefinition(session.core);
    if (def.engine !== 'emulatorjs') {
      setEmuStatus('idle');
      setEmuError(null);
      pendingBootRef.current = false;
    } else {
      setEmuStatus('loading');
      setEmuError(null);
      pendingBootRef.current = true;
      setBootNonce((n) => n + 1);
    }
  }, []);

  const handleImportFile = useCallback(
    async (file: File) => {
      let headerBytes: Uint8Array | null = null;
      try {
        // Read first ~68KB so both ISO-9660 (0x8000) and Xbox XGD (0x10000) headers are inspected
        const slice = file.slice(0, 0x11000);
        headerBytes = new Uint8Array(await slice.arrayBuffer());
      } catch {
        headerBytes = null;
      }

      const detected = detectConsoleFromFile(file.name, headerBytes, file.size);
      const def = getConsoleDefinition(detected.core);
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const title = stripExt(file.name);

      let savedInDb = false;
      if (def.engine === 'emulatorjs') {
        const record: SavedConsoleRom = {
          id,
          title,
          fileName: file.name,
          core: detected.core,
          sizeBytes: file.size,
          addedAt: Date.now(),
          blob: file,
        };
        savedInDb = await saveConsoleRom(record);
        if (savedInDb) {
          setSavedRoms((prev) => [record, ...prev.filter((item) => item.id !== id)]);
        }
      }

      launchRomSession({
        id,
        title,
        fileName: file.name,
        core: detected.core,
        sizeBytes: file.size,
        blob: file,
        savedInDb,
        detectionNote: detected.reason,
      });
    },
    [launchRomSession]
  );

  const handleSelectSavedRom = (item: SavedConsoleRom) => {
    const def = getConsoleDefinition(item.core);
    launchRomSession({
      id: item.id,
      title: item.title,
      fileName: item.fileName,
      core: item.core,
      sizeBytes: item.sizeBytes,
      blob: item.blob,
      savedInDb: true,
      detectionNote: `Loaded saved ${def.name} image from local browser storage.`,
    });
  };

  const handleDeleteSavedRom = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    await deleteConsoleRom(id);
    setSavedRoms((prev) => prev.filter((item) => item.id !== id));
    if (activeRom?.id === id) {
      setActiveRom(null);
      setEmuStatus('idle');
    }
  };

  const handleCoreSwitch = async (nextCore: ConsoleCoreId) => {
    setPreviewConsoleId(nextCore);
    if (!activeRom || activeRom.core === nextCore) return;
    const def = getConsoleDefinition(nextCore);
    const updated: ActiveRomSession = {
      ...activeRom,
      core: nextCore,
      detectionNote: def.notes || `Switched console core to ${def.name}.`,
    };
    if (activeRom.savedInDb && def.engine === 'emulatorjs') {
      const record: SavedConsoleRom = {
        id: updated.id,
        title: updated.title,
        fileName: updated.fileName,
        core: nextCore,
        sizeBytes: updated.sizeBytes,
        addedAt: Date.now(),
        blob: updated.blob,
      };
      await saveConsoleRom(record);
      setSavedRoms((prev) => prev.map((r) => (r.id === record.id ? record : r)));
    }
    launchRomSession(updated);
  };

  const handleToggleFullscreen = async () => {
    if (!stageRef.current) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await stageRef.current.requestFullscreen();
      }
    } catch {
      setIsFullscreen((v) => !v);
    }
  };

  const handleVirtualButton = useCallback(
    (inputId: number, down: boolean) => {
      setPressedIds((prev) => {
        if (Boolean(prev[inputId]) === down) return prev;
        return { ...prev, [inputId]: down };
      });
      const spec = specById.get(inputId);
      postToPlayer({
        type: 'studymath:sim-input',
        index: inputId,
        key: spec?.key || '',
        code: spec?.code || '',
        keyCode: spec?.keyCode || 0,
        down,
      });
    },
    [postToPlayer, specById]
  );

  const renderTouchButton = (
    inputId: number,
    label: string,
    extraClass: string,
    ariaName?: string
  ) => {
    const active = Boolean(pressedIds[inputId]);
    return (
      <button
        type="button"
        aria-label={ariaName || label}
        onPointerDown={(e) => {
          e.preventDefault();
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
          handleVirtualButton(inputId, true);
        }}
        onPointerUp={(e) => {
          e.preventDefault();
          handleVirtualButton(inputId, false);
        }}
        onPointerCancel={() => handleVirtualButton(inputId, false)}
        onContextMenu={(e) => e.preventDefault()}
        className={`touch-none select-none font-bold transition-transform active:scale-95 ${
          active ? 'brightness-125 scale-95 ring-2 ring-indigo-400/70' : ''
        } ${extraClass}`}
      >
        {label}
      </button>
    );
  };

  const renderMobileControllerDeck = (floatingOverlay: boolean) => {
    const isPs = activeConsole.layout === 'playstation';
    const isXbox = activeConsole.layout === 'xbox';
    const isSega6 = activeConsole.layout === 'sega6';
    const isN64 = activeConsole.layout === 'nintendo64';
    const isTwoBtn = activeConsole.layout === 'nintendo2';

    const bottomLabel = isPs ? '✕' : isXbox ? 'A' : isSega6 ? 'B' : isN64 ? 'A' : 'B';
    const rightLabel = isPs ? '○' : isXbox ? 'B' : isSega6 ? 'C' : isN64 ? 'B' : 'A';
    const leftLabel = isPs ? '□' : isXbox ? 'X' : isSega6 ? 'A' : isN64 ? 'C←' : 'Y';
    const topLabel = isPs ? '△' : isXbox ? 'Y' : isSega6 ? 'X' : isN64 ? 'C↑' : 'X';

    const l1Label = isXbox ? 'LB' : isSega6 ? 'Y' : 'L1';
    const r1Label = isXbox ? 'RB' : isSega6 ? 'Z' : 'R1';
    const l2Label = isXbox ? 'LT' : isN64 ? 'Z' : isSega6 ? 'L' : 'L2';
    const r2Label = isXbox ? 'RT' : isN64 ? 'C→' : isSega6 ? 'R' : 'R2';

    const baseBtn = floatingOverlay
      ? 'bg-slate-900/70 backdrop-blur-md border border-white/25 text-white shadow-lg'
      : 'bg-[#1a2032] hover:bg-[#222a40] border border-white/[0.14] text-slate-100 shadow-md';

    return (
      <div
        className={
          floatingOverlay
            ? 'pointer-events-none absolute inset-x-0 bottom-0 top-12 z-20 flex flex-col justify-between p-3 sm:p-5'
            : 'rounded-xl bg-[#0e121c] border border-white/[0.08] p-3 sm:p-4 space-y-3'
        }
      >
        <div className="pointer-events-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-[60px]">
            {!isTwoBtn && (
              <>
                {renderTouchButton(12, l2Label, `${baseBtn} h-8 px-3 rounded-lg text-xs`, `${l2Label} trigger`)}
                {renderTouchButton(10, l1Label, `${baseBtn} h-8 px-3.5 rounded-lg text-xs`, `${l1Label} bumper`)}
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {renderTouchButton(2, isXbox ? 'BACK' : 'SELECT', `${baseBtn} h-7 px-2.5 rounded-md text-[10px] tracking-wider`, 'Select')}
            {renderTouchButton(3, 'START', `${baseBtn} h-7 px-3 rounded-md text-[10px] tracking-wider bg-indigo-600/80 border-indigo-400/40 text-white`, 'Start')}
          </div>

          <div className="flex items-center justify-end gap-1.5 min-w-[60px]">
            {!isTwoBtn && (
              <>
                {renderTouchButton(11, r1Label, `${baseBtn} h-8 px-3.5 rounded-lg text-xs`, `${r1Label} bumper`)}
                {renderTouchButton(13, r2Label, `${baseBtn} h-8 px-3 rounded-lg text-xs`, `${r2Label} trigger`)}
              </>
            )}
          </div>
        </div>

        <div className="pointer-events-auto flex items-center justify-between gap-4 pt-1">
          <div className="grid grid-cols-3 gap-1 w-[132px] h-[132px] shrink-0">
            <div />
            {renderTouchButton(4, '▲', `${baseBtn} rounded-t-xl rounded-b-sm flex items-center justify-center text-sm`, 'D-Pad Up')}
            <div />
            {renderTouchButton(6, '◀', `${baseBtn} rounded-l-xl rounded-r-sm flex items-center justify-center text-sm`, 'D-Pad Left')}
            <div className="rounded-sm bg-slate-800/60 border border-white/[0.06] flex items-center justify-center">
              <div className="w-3 h-3 rounded-full bg-white/10" />
            </div>
            {renderTouchButton(7, '▶', `${baseBtn} rounded-r-xl rounded-l-sm flex items-center justify-center text-sm`, 'D-Pad Right')}
            <div />
            {renderTouchButton(5, '▼', `${baseBtn} rounded-b-xl rounded-t-sm flex items-center justify-center text-sm`, 'D-Pad Down')}
            <div />
          </div>

          {!floatingOverlay && (
            <div className="hidden sm:flex flex-col items-center text-center gap-1 text-slate-400">
              <Smartphone className="w-4 h-4 text-indigo-400" />
              <span className="text-[11px] font-semibold text-slate-300">
                {activeConsole.shortName} Touch Pad
              </span>
              <span className="text-[11px] text-slate-500">Multi-touch active</span>
            </div>
          )}

          {isTwoBtn ? (
            <div className="flex items-center gap-3 w-[136px] h-[132px] justify-end pr-1 shrink-0">
              {renderTouchButton(
                8,
                bottomLabel,
                `${baseBtn} w-14 h-14 mt-6 rounded-full flex items-center justify-center text-lg text-rose-300`,
                `${bottomLabel} button`
              )}
              {renderTouchButton(
                0,
                rightLabel,
                `${baseBtn} w-14 h-14 -mt-6 rounded-full flex items-center justify-center text-lg text-rose-300`,
                `${rightLabel} button`
              )}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-1.5 w-[144px] h-[138px] shrink-0">
              <div />
              {renderTouchButton(
                1,
                topLabel,
                `${baseBtn} rounded-full flex items-center justify-center text-base ${
                  isPs ? 'text-emerald-300' : 'text-amber-300'
                }`,
                `${topLabel} button`
              )}
              <div />
              {renderTouchButton(
                9,
                leftLabel,
                `${baseBtn} rounded-full flex items-center justify-center text-base ${
                  isPs ? 'text-fuchsia-300' : isXbox ? 'text-sky-300' : 'text-emerald-300'
                }`,
                `${leftLabel} button`
              )}
              <div />
              {renderTouchButton(
                0,
                rightLabel,
                `${baseBtn} rounded-full flex items-center justify-center text-base text-rose-300`,
                `${rightLabel} button`
              )}
              <div />
              {renderTouchButton(
                8,
                bottomLabel,
                `${baseBtn} rounded-full flex items-center justify-center text-base ${
                  isXbox ? 'text-emerald-300' : 'text-sky-300'
                }`,
                `${bottomLabel} button`
              )}
              <div />
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderPcControlsBar = () => {
    return (
      <div className="rounded-xl bg-[#111520] border border-white/[0.08] p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Monitor className="w-4 h-4 text-indigo-400 shrink-0" />
            <div className="flex items-center gap-2 text-xs">
              <span className="font-bold text-white">PC Keyboard & Gamepad</span>
              <span className="text-slate-600">·</span>
              {connectedGamepadName ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Gamepad Connected ({connectedGamepadName.slice(0, 26)})
                </span>
              ) : (
                <span className="text-slate-400">Plug in any USB/Bluetooth controller (Xbox/PS/Switch) or use keyboard</span>
              )}
            </div>
          </div>

          <div className="inline-flex items-center rounded-lg bg-[#090b10] border border-white/[0.08] p-0.5">
            <button
              type="button"
              onClick={() => setPcKeyScheme('arrows')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                pcKeyScheme === 'arrows'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Arrow Keys
            </button>
            <button
              type="button"
              onClick={() => setPcKeyScheme('wasd')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                pcKeyScheme === 'wasd'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              WASD
            </button>
          </div>
        </div>

        <div
          className={`grid grid-cols-2 sm:grid-cols-4 gap-2 ${
            activeConsole.layout === 'nintendo2' ? 'md:grid-cols-5' : 'md:grid-cols-7'
          }`}
        >
          {(activeConsole.layout === 'nintendo2'
            ? [
                { name: 'Move', keys: pcKeyScheme === 'wasd' ? 'W A S D' : '↑ ↓ ← →' },
                {
                  name: specById.get(8)?.label || 'B',
                  keys: specById.get(8)?.displayKey || 'Z',
                },
                {
                  name: specById.get(0)?.label || 'A',
                  keys: specById.get(0)?.displayKey || 'X',
                },
                {
                  name: 'Select',
                  keys: specById.get(2)?.displayKey || 'V',
                },
                {
                  name: 'Start',
                  keys: specById.get(3)?.displayKey || 'Enter',
                },
              ]
            : [
                { name: 'Move', keys: pcKeyScheme === 'wasd' ? 'W A S D' : '↑ ↓ ← →' },
                {
                  name: specById.get(8)?.label || 'Action 1',
                  keys: specById.get(8)?.displayKey || 'Z',
                },
                {
                  name: specById.get(0)?.label || 'Action 2',
                  keys: specById.get(0)?.displayKey || 'X',
                },
                {
                  name: specById.get(9)?.label || 'Action 3',
                  keys: specById.get(9)?.displayKey || 'A',
                },
                {
                  name: specById.get(1)?.label || 'Action 4',
                  keys: specById.get(1)?.displayKey || 'S',
                },
                {
                  name: `${specById.get(10)?.label || 'L1'} / ${specById.get(11)?.label || 'R1'}`,
                  keys: `${specById.get(10)?.displayKey || 'Q'} / ${specById.get(11)?.displayKey || 'E'}`,
                },
                {
                  name: 'Start / Select',
                  keys: `${specById.get(3)?.displayKey || 'Enter'} / ${specById.get(2)?.displayKey || 'V'}`,
                },
              ]
          ).map((item) => (
            <div
              key={item.name}
              className="rounded-lg bg-[#090b10] border border-white/[0.06] px-2.5 py-2 flex flex-col gap-0.5"
            >
              <span className="text-[11px] text-slate-400 truncate">{item.name}</span>
              <span className="text-xs font-mono font-bold text-indigo-300 truncate">
                {item.keys}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const browserPlayableConsoles = useMemo(
    () => CONSOLE_DEFINITIONS.filter((c) => c.engine !== 'desktop-only'),
    []
  );
  const desktopOnlyConsoles = useMemo(
    () => CONSOLE_DEFINITIONS.filter((c) => c.engine === 'desktop-only'),
    []
  );

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header + Auto-Detected Device Controls Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Disc3 className="w-6 h-6 text-indigo-400 shrink-0" />
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              Add ISO File
            </h1>
          </div>
          <p className="text-sm text-slate-400 mt-1">
            Load disc images & ROMs across {browserPlayableConsoles.length} browser-playable consoles (PS1, PS2, PSP, GameCube/Wii, 3DS, Switch, Vita, N64, DS, GBA, SNES, NES, Sega, Atari, Arcade & DOS) with automatic Mobile & PC controls.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="text-xs text-slate-400 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#111520] border border-white/[0.07]">
            <Cpu className="w-3.5 h-3.5 text-indigo-400" />
            <span>
              Detected:{' '}
              <strong className="text-slate-100">
                {detectedDevice === 'mobile' ? 'Mobile' : 'PC'}
              </strong>
            </span>
          </div>

          <div
            role="group"
            aria-label="Controller layout mode"
            className="inline-flex items-center rounded-lg bg-[#111520] border border-white/[0.09] p-1"
          >
            <button
              type="button"
              onClick={() => setManualControlMode('pc')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                controlMode === 'pc'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>PC Controls</span>
            </button>
            <button
              type="button"
              onClick={() => setManualControlMode('mobile')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                controlMode === 'mobile'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Mobile Touch</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Split: Upload + Saved Library | Active Console Stage */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left Rail */}
        <div
          className={`xl:col-span-4 space-y-4 ${
            activeRom ? 'order-2 xl:order-1' : 'order-1'
          }`}
        >
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleImportFile(file);
            }}
            className={`rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
              isDragging
                ? 'border-indigo-400 bg-indigo-950/30'
                : 'border-white/[0.12] bg-[#111520] hover:border-indigo-500/60'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_CONSOLE_EXTENSIONS}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImportFile(file);
                e.target.value = '';
              }}
            />

            <div className="w-11 h-11 rounded-xl bg-indigo-600/20 border border-indigo-500/30 text-indigo-400 flex items-center justify-center mx-auto mb-3">
              <Upload className="w-5 h-5" />
            </div>

            <h2 className="text-sm font-bold text-white">Drop ISO or ROM File</h2>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              Detects <span className="text-slate-200">.iso, .cso, .bin/.cue, .chd, .3ds, .nsp, .rvz, .nds, .n64, .gba, .sfc, .nes, .md, .zip, .xex, .xbe</span>
            </p>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-4 w-full h-10 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white transition-colors flex items-center justify-center gap-2"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Choose ISO / ROM File</span>
            </button>

            <div className="mt-3 pt-3 border-t border-white/[0.07] flex items-center justify-between gap-2 text-xs">
              <input
                ref={biosInputRef}
                type="file"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) setBiosFile({ name: f.name, blob: f });
                  e.target.value = '';
                }}
              />
              <span className="text-slate-400 truncate">
                {biosFile ? `BIOS: ${biosFile.name}` : 'Optional BIOS (PS1 / Saturn / 3DO)'}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {biosFile && (
                  <button
                    type="button"
                    onClick={() => setBiosFile(null)}
                    className="text-rose-400 hover:text-rose-300 font-semibold"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => biosInputRef.current?.click()}
                  className="px-2.5 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 font-semibold"
                >
                  {biosFile ? 'Replace' : 'Add BIOS'}
                </button>
              </div>
            </div>
          </div>

          {/* Built-in Next-Gen Web WASM Consoles Quick Launcher */}
          <div className="rounded-2xl bg-[#111520] border border-white/[0.08] p-4 space-y-2.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Next-Gen WebAssembly Consoles
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-1.5">
              {CONSOLE_DEFINITIONS.filter((c) => c.engine === 'web-tool').map((tool) => (
                <a
                  key={tool.id}
                  href={tool.toolUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#090b10] hover:bg-[#161c2c] border border-white/[0.06] hover:border-indigo-500/40 transition-colors text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-bold text-white block truncate">{tool.name}</span>
                    <span className="text-[11px] text-slate-400">{tool.toolLabel}</span>
                  </div>
                  <ExternalLink className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                </a>
              ))}
            </div>
          </div>

          {/* Saved ISOs & ROMs Library */}
          <div className="rounded-2xl bg-[#111520] border border-white/[0.08] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-indigo-400" />
                <h2 className="text-sm font-bold text-white">Saved Console Library</h2>
              </div>
              <span className="text-xs font-mono text-slate-400">{savedRoms.length}</span>
            </div>

            {loadingDb ? (
              <p className="text-xs text-slate-500 py-4 text-center">Loading saved games...</p>
            ) : savedRoms.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center leading-relaxed">
                Uploaded ISOs and ROMs stay saved in your browser so you can replay them anytime.
              </p>
            ) : (
              <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                {savedRoms.map((item) => {
                  const def = getConsoleDefinition(item.core);
                  const isCurrent = activeRom?.id === item.id;
                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleSelectSavedRom(item)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectSavedRom(item);
                        }
                      }}
                      className={`w-full text-left p-2.5 rounded-xl border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        isCurrent
                          ? 'bg-indigo-600/15 border-indigo-500/50'
                          : 'bg-[#090b10] border-white/[0.06] hover:border-white/[0.15]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-white truncate">{item.title}</p>
                        <p className="text-[11px] text-slate-400 truncate">
                          {def.shortName} · {formatBytes(item.sizeBytes)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="w-7 h-7 rounded-lg bg-indigo-600/20 text-indigo-300 flex items-center justify-center">
                          <Play className="w-3.5 h-3.5 fill-current" />
                        </span>
                        <button
                          type="button"
                          aria-label={`Delete ${item.title}`}
                          onClick={(e) => void handleDeleteSavedRom(e, item.id)}
                          className="w-7 h-7 rounded-lg hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Stage: Emulator Player + Adaptive Controls */}
        <div
          className={`xl:col-span-8 space-y-4 ${
            activeRom ? 'order-1 xl:order-2' : 'order-2'
          }`}
        >
          <div
            ref={stageRef}
            className={`relative bg-[#07090e] overflow-hidden flex flex-col ${
              isFullscreen
                ? 'fixed inset-0 z-50 w-screen h-screen rounded-none border-none'
                : 'rounded-2xl border border-white/[0.09]'
            }`}
          >
            {/* Stage Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#111520] border-b border-white/[0.08] shrink-0">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <Gamepad2 className="w-4 h-4 text-indigo-400 shrink-0" />
                <span className="text-xs sm:text-sm font-bold text-white truncate">
                  {activeRom ? activeRom.title : 'Console Bay'}
                </span>
                {activeRom && (
                  <span className="hidden sm:inline text-xs text-slate-400 shrink-0">
                    · {formatBytes(activeRom.sizeBytes)}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <select
                  aria-label="Console system"
                  value={activeConsole.id}
                  onChange={(e) => void handleCoreSwitch(e.target.value as ConsoleCoreId)}
                  className="h-8 min-w-0 max-w-[175px] sm:max-w-none px-2.5 rounded-lg bg-[#090b10] border border-white/[0.1] text-xs font-semibold text-slate-100 focus:outline-none focus:border-indigo-500"
                >
                  <optgroup label="Browser Instant Cores (31 Consoles)" className="bg-[#090b10]">
                    {CONSOLE_DEFINITIONS.filter((c) => c.engine === 'emulatorjs').map((def) => (
                      <option key={def.id} value={def.id} className="bg-[#090b10]">
                        {def.name}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Dedicated WebAssembly Engines (5 Consoles)" className="bg-[#090b10]">
                    {CONSOLE_DEFINITIONS.filter((c) => c.engine === 'web-tool').map((def) => (
                      <option key={def.id} value={def.id} className="bg-[#090b10]">
                        {def.name}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Desktop-Only Consoles (Detection & Controls)" className="bg-[#090b10]">
                    {desktopOnlyConsoles.map((def) => (
                      <option key={def.id} value={def.id} className="bg-[#090b10]">
                        {def.name}
                      </option>
                    ))}
                  </optgroup>
                </select>

                {activeRom?.savedInDb && activeConsole.engine === 'emulatorjs' && activeConsole.requiresThreads && (
                  <a
                    href={`/emu-player?romId=${encodeURIComponent(activeRom.id)}&core=${encodeURIComponent(
                      activeRom.core
                    )}&mobile=${controlMode === 'mobile' ? '1' : '0'}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open isolated multi-threaded tab"
                    className="h-8 px-2.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/30 text-amber-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Threaded Tab</span>
                  </a>
                )}

                {activeRom && activeConsole.engine === 'emulatorjs' && (
                  <button
                    type="button"
                    onClick={() => launchRomSession(activeRom)}
                    title="Restart console"
                    className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Restart</span>
                  </button>
                )}

                {!isFullscreen ? (
                  <button
                    type="button"
                    onClick={() => void handleToggleFullscreen()}
                    aria-label="Enter fullscreen"
                    className="h-8 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white flex items-center gap-1.5 transition-colors"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Fullscreen</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleToggleFullscreen()}
                    aria-label="Exit fullscreen"
                    title="Exit Fullscreen"
                    className="w-8 h-8 rounded-full bg-white/[0.12] hover:bg-white/[0.22] text-white flex items-center justify-center transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Viewport */}
            <div
              className={`relative w-full bg-[#07090e] ${
                isFullscreen
                  ? 'flex-1 min-h-0'
                  : 'aspect-[16/10] sm:aspect-video max-h-[470px] min-h-[240px]'
              }`}
            >
              {activeConsole.engine === 'desktop-only' ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-300">
                    <AlertTriangle className="w-6 h-6" />
                  </div>
                  <p className="text-base font-bold text-white">
                    {activeConsole.shortName} Requires Desktop {activeConsole.nativeAppName}
                  </p>
                  <p className="text-xs text-slate-300 max-w-lg leading-relaxed">
                    {activeConsole.notes}
                  </p>
                  {activeRom && (
                    <button
                      type="button"
                      onClick={() => void handleCoreSwitch('psx')}
                      className="h-9 px-4 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white transition-colors"
                    >
                      Try Booting with PlayStation / Another Core Instead
                    </button>
                  )}
                </div>
              ) : activeConsole.engine === 'web-tool' ? (
                !activeConsole.requiresThreads && activeConsole.toolUrl ? (
                  <iframe
                    src={activeConsole.toolUrl}
                    title={activeConsole.name}
                    allow="autoplay; fullscreen; gamepad; cross-origin-isolated"
                    className="w-full h-full border-0 block"
                  />
                ) : (
                  <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-indigo-600/20 border border-indigo-500/35 flex items-center justify-center text-indigo-300">
                      <Cpu className="w-6 h-6" />
                    </div>
                    <p className="text-base font-bold text-white">
                      {activeConsole.name} ({activeConsole.toolLabel})
                    </p>
                    <p className="text-xs text-slate-300 max-w-lg leading-relaxed">
                      {activeConsole.notes}
                    </p>
                    {activeConsole.toolUrl && (
                      <a
                        href={activeConsole.toolUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-10 px-5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white flex items-center gap-2 transition-colors"
                      >
                        <ExternalLink className="w-4 h-4" />
                        <span>Launch {activeConsole.toolLabel}</span>
                      </a>
                    )}
                  </div>
                )
              ) : !activeRom ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
                  <div className="w-14 h-14 rounded-2xl bg-indigo-600/15 border border-indigo-500/25 flex items-center justify-center mb-3 text-indigo-400">
                    <Disc3 className="w-7 h-7" />
                  </div>
                  <p className="text-base font-bold text-white">No Console File Loaded</p>
                  <p className="text-xs text-slate-400 max-w-md mt-1 leading-relaxed">
                    Upload any <code className="text-slate-200 font-mono">.iso</code> or console ROM on the left, or pick a console from the dropdown above. StudyMath adapts controls automatically for Mobile and PC.
                  </p>
                </div>
              ) : (
                <iframe
                  key={`${activeRom.id}-${activeRom.core}-${bootNonce}`}
                  ref={iframeRef}
                  src="/emu-player"
                  title={`${activeRom.title} Console Emulator`}
                  allow="autoplay; fullscreen; gamepad; cross-origin-isolated"
                  className="w-full h-full border-0 block"
                />
              )}

              {/* Fullscreen Floating Mobile Touch Pad */}
              {isFullscreen &&
                activeRom &&
                activeConsole.engine === 'emulatorjs' &&
                controlMode === 'mobile' &&
                !useNativeTouchOverlay &&
                renderMobileControllerDeck(true)}
            </div>

            {(activeRom || activeConsole.engine !== 'emulatorjs') && (
              <div className="px-3.5 py-2 bg-[#0d111a] border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span className="truncate">
                  {activeRom ? activeRom.detectionNote : activeConsole.notes || `${activeConsole.name} ready.`}
                </span>
                {activeConsole.engine === 'web-tool' && !activeConsole.requiresThreads && activeConsole.toolUrl && (
                  <a
                    href={activeConsole.toolUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-indigo-400 hover:text-indigo-300 font-semibold flex items-center gap-1 shrink-0"
                  >
                    <span>Open Full Tab</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {activeRom && controlMode === 'mobile' && activeConsole.engine === 'emulatorjs' && (
                  <button
                    type="button"
                    onClick={() => setUseNativeTouchOverlay((v) => !v)}
                    className="text-indigo-400 hover:text-indigo-300 font-semibold shrink-0"
                  >
                    {useNativeTouchOverlay ? 'Use StudyMath Handheld Deck' : 'Toggle Built-in Screen Overlay'}
                  </button>
                )}
              </div>
            )}

            {emuError && (
              <div className="px-3.5 py-2 bg-rose-950/60 border-t border-rose-500/30 text-xs text-rose-200">
                {emuError}
              </div>
            )}
          </div>

          {/* Device-Adaptive Controller Surface */}
          {!isFullscreen &&
            (controlMode === 'mobile' ? renderMobileControllerDeck(false) : renderPcControlsBar())}
        </div>
      </div>
    </section>
  );
};
