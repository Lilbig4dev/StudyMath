import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Cpu,
  Upload,
  FolderOpen,
  Play,
  Maximize2,
  RotateCw,
  Trash2,
  X,
  Download,
  Search,
  AlertTriangle,
  CheckCircle2,
  Info,
  ChevronDown,
  ChevronUp,
  Layers,
  Terminal,
  ExternalLink,
  Gamepad2,
} from 'lucide-react';
import {
  buildDosBoxConfig,
  cleanExeTitle,
  inspectExeBytes,
  inspectExeFile,
  type ExeInspectionResult,
  type ExeRunnerEngine,
} from '../utils/exeInspector';
import { buildJsDosBundle, type ZipEntryInput } from '../utils/zipBuilder';
import {
  deleteExeEntry,
  listSavedExeEntries,
  saveExeEntry,
  type SavedExeEntry,
} from '../utils/exeLibraryDb';
import { formatBytes } from '../utils/customHtmlRunner';
import { UniversalControlsOverlay } from './UniversalControlsOverlay';
import { detectTouchDevice } from '../utils/universalControls';

interface ExeRunnerSectionProps {
  onSearchCatalog?: (query: string) => void;
  onLaunchHtmlFile?: (file: File) => void;
}

interface PendingFolderImport {
  folderName: string;
  files: File[];
  exeChoices: string[];
  selectedExe: string;
  htmlEntry: string | null;
}

interface BuiltinWineApp {
  prog: string;
  label: string;
  desc: string;
}

const BUILTIN_WINE_APPS: BuiltinWineApp[] = [
  { prog: 'winemine.exe', label: 'Minesweeper', desc: 'Classic Win64 game' },
  { prog: 'doom.exe -iwad Z:\\home\\username\\doom1.wad', label: 'DOOM (Wine64)', desc: 'Shareware WAD' },
  { prog: 'glcube.exe', label: 'glcube (OpenGL)', desc: 'WebGL2 3D test' },
  { prog: 'winefile.exe', label: 'File Manager', desc: 'Browse C:\\ & Z:\\' },
  { prog: 'notepad.exe', label: 'Notepad', desc: 'Windows editor' },
  { prog: 'taskmgr.exe', label: 'Task Manager', desc: 'Live Wine64 processes' },
];

const RUNNER_OPTIONS: { id: ExeRunnerEngine; label: string; short: string }[] = [
  { id: 'boxedwine64', label: 'Boxedwine64 (Win32 / Win64 Wine)', short: 'Wine64' },
  { id: 'dosbox', label: 'js-dos v8 (DOSBox)', short: 'DOSBox' },
  { id: 'dosbox-x', label: 'js-dos v8 (DOSBox-X)', short: 'DOSBox-X' },
];

export const ExeRunnerSection: React.FC<ExeRunnerSectionProps> = ({
  onSearchCatalog,
  onLaunchHtmlFile,
}) => {
  const [savedEntries, setSavedEntries] = useState<SavedExeEntry[]>([]);
  const [loadingDb, setLoadingDb] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Currently staged / inspected file or folder
  const [stagedFile, setStagedFile] = useState<File | null>(null);
  const [stagedFolder, setStagedFolder] = useState<PendingFolderImport | null>(null);
  const [inspection, setInspection] = useState<ExeInspectionResult | null>(null);
  const [selectedRunner, setSelectedRunner] = useState<ExeRunnerEngine>('boxedwine64');
  const [cliArgs, setCliArgs] = useState('');
  const [showTechDetails, setShowTechDetails] = useState(false);

  // Active live player state
  const [activeRunner, setActiveRunner] = useState<ExeRunnerEngine | null>(null);
  const [activeTitle, setActiveTitle] = useState('');
  const [activeIframeSrc, setActiveIframeSrc] = useState<string | null>(null);
  const [activeEntryId, setActiveEntryId] = useState<string | null>(null);
  const [bw64Ready, setBw64Ready] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState<boolean>(() => detectTouchDevice());

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const nativeFsActiveRef = useRef(false);
  const isFullscreenRef = useRef(false);

  // Pending payloads to hand off to same-origin runner iframe once ready
  const pendingDosBundleRef = useRef<{ bytes: Uint8Array; backend: 'dosbox' | 'dosbox-x'; title: string } | null>(null);
  const pendingBw64ImportRef = useRef<{ file?: File; folderFiles?: File[]; folderName?: string; sent?: boolean } | null>(null);
  const bw64NoRangeFallbackRef = useRef(false);
  const activeEntryRef = useRef<string | null>(null);

  useEffect(() => {
    activeEntryRef.current = activeEntryId;
  }, [activeEntryId]);

  useEffect(() => {
    isFullscreenRef.current = isFullscreen;
  }, [isFullscreen]);

  useEffect(() => {
    let cancelled = false;
    listSavedExeEntries().then((items) => {
      if (!cancelled) {
        setSavedEntries(items);
        setLoadingDb(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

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
        isFullscreenRef.current = true;
        setIsFullscreen(true);
        syncIframeFullscreen(true);
      } else if (nativeFsActiveRef.current) {
        nativeFsActiveRef.current = false;
        isFullscreenRef.current = false;
        setIsFullscreen(false);
        syncIframeFullscreen(false);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreenRef.current && !getNativeFs()) {
        void exitFullscreen();
      }
    };

    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    syncIframeFullscreen(isFullscreen);
  }, [isFullscreen, activeIframeSrc]);

  // Listen to same-origin messages from /dos-exe-player and /host/boxedwine64/
  const deliverPendingBw64Payload = () => {
    const payload = pendingBw64ImportRef.current;
    const win = iframeRef.current?.contentWindow as
      | (Window & {
          bw64ImportFile?: (file: File) => void;
          bw64ImportFolderInput?: (fakeInput: { files: File[]; value: string }) => void;
          document?: Document;
        })
      | null;
    if (!payload || payload.sent || !win) return;

    try {
      const argsInput = win.document?.getElementById('exeArgs') as HTMLInputElement | null;
      if (argsInput) argsInput.value = cliArgs.trim();

      if (payload.folderFiles && payload.folderFiles.length > 0 && typeof win.bw64ImportFolderInput === 'function') {
        payload.sent = true;
        win.bw64ImportFolderInput({ files: payload.folderFiles, value: '' });
        setStatusNotice(`Sent folder "${payload.folderName || 'App'}" to Wine64 — launching inside C:\\Apps.`);
      } else if (payload.file && typeof win.bw64ImportFile === 'function') {
        payload.sent = true;
        win.bw64ImportFile(payload.file);
        setStatusNotice(`Sent "${payload.file.name}" directly into Wine64.`);
      }
    } catch {
      setStatusNotice('Wine64 is ready — click "Send File to Wine64" or use the upload button inside the player.');
    }
  };

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      const data = ev.data;
      if (!data || typeof data !== 'object') return;
      const type = (data as { type?: string }).type;

      if (type === 'studymath:dos-listener-ready') {
        const pending = pendingDosBundleRef.current;
        const win = iframeRef.current?.contentWindow;
        if (pending && win) {
          win.postMessage(
            {
              type: 'studymath:dos-launch',
              bundleBytes: pending.bytes,
              backend: pending.backend,
              title: pending.title,
            },
            window.location.origin
          );
          setStatusNotice(`Booting ${pending.title} in ${pending.backend === 'dosbox-x' ? 'DOSBox-X' : 'DOSBox'}...`);
        }
      } else if (type === 'studymath:dos-ready') {
        setStatusNotice(null);
      } else if (type === 'studymath:dos-error') {
        const err = (data as { error?: string }).error || 'Failed to start DOSBox.';
        setErrorMsg(err);
      } else if (type === 'studymath:bw64-ready') {
        setBw64Ready(true);
        deliverPendingBw64Payload();
        syncIframeFullscreen(isFullscreenRef.current);
      } else if (type === 'studymath:request-fullscreen') {
        void enterFullscreen();
      } else if (type === 'studymath:exit-fullscreen') {
        void exitFullscreen();
      } else if (type === 'studymath:bw64-range-failed') {
        if (!bw64NoRangeFallbackRef.current) {
          bw64NoRangeFallbackRef.current = true;
          setBw64Ready(false);
          if (pendingBw64ImportRef.current) pendingBw64ImportRef.current.sent = false;
          setReloadNonce((n) => n + 1);
          setActiveIframeSrc((prev) => {
            if (!prev || !prev.includes('/host/boxedwine64/')) return prev;
            try {
              const u = new URL(prev, window.location.origin);
              u.searchParams.set('lazy', '0');
              u.searchParams.set('wine32', '0');
              u.searchParams.set('_r', String(Date.now()));
              return `${u.pathname}${u.search}`;
            } catch {
              return prev;
            }
          });
          setStatusNotice(
            'This host proxy interrupted partial Range downloads — switched Boxedwine64 to full-download mode automatically.'
          );
        }
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  });

  const handleSingleFile = async (file: File) => {
    setErrorMsg(null);
    setStatusNotice(null);
    setStagedFolder(null);
    setStagedFile(file);
    try {
      const info = await inspectExeFile(file);
      setInspection(info);
      if (info.recommendedRunner === 'dosbox' || info.recommendedRunner === 'dosbox-x') {
        setSelectedRunner(info.recommendedRunner);
      } else {
        setSelectedRunner('boxedwine64');
      }
      setShowTechDetails(false);
    } catch {
      setErrorMsg(`Could not inspect "${file.name}".`);
    }
  };

  const handleFolderSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    setStatusNotice(null);
    const files = Array.from(fileList);
    const relPaths = files.map((f) => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name);
    const folderName = relPaths[0]?.split('/')[0] || 'Imported App';
    const exeChoices = files
      .map((f, idx) => ({ f, rel: relPaths[idx] }))
      .filter(({ f }) => /\.(?:exe|com|bat)$/i.test(f.name))
      .map(({ rel }) => rel);

    const htmlEntry =
      relPaths.find((p) => /(?:^|\/)index\.html?$/i.test(p)) || null;

    setStagedFile(null);
    setStagedFolder({
      folderName,
      files,
      exeChoices,
      selectedExe: exeChoices[0] || '',
      htmlEntry,
    });

    if (exeChoices.length > 0) {
      const primaryIdx = relPaths.indexOf(exeChoices[0]);
      const primaryFile = files[primaryIdx >= 0 ? primaryIdx : 0];
      const info = await inspectExeFile(primaryFile, relPaths);
      setInspection(info);
      setSelectedRunner(
        info.recommendedRunner === 'dosbox' || info.recommendedRunner === 'dosbox-x'
          ? info.recommendedRunner
          : 'boxedwine64'
      );
    } else if (htmlEntry) {
      const synthetic = inspectExeBytes(`${folderName}.zip`, new Uint8Array([0x50, 0x4b, 0x03, 0x04]), 0, relPaths);
      setInspection(synthetic);
      setSelectedRunner('html-webgl');
    } else {
      setInspection(null);
      setErrorMsg(`No .exe, .com, .bat, or index.html found inside "${folderName}".`);
    }
  };

  const persistStagedFile = async (file: File, info: ExeInspectionResult, runner: ExeRunnerEngine) => {
    // Cap IndexedDB auto-save at 250 MB so browser storage stays healthy
    if (file.size > 250 * 1024 * 1024) return null;
    const now = Date.now();
    const entry: SavedExeEntry = {
      id: `exe-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      title: cleanExeTitle(file.name),
      fileName: file.name,
      sizeBytes: file.size,
      addedAt: now,
      lastPlayedAt: now,
      runner,
      args: cliArgs.trim(),
      inspection: info,
      blob: file,
    };
    const saved = await saveExeEntry(entry);
    if (saved) {
      setSavedEntries((prev) => [entry, ...prev.filter((x) => x.id !== entry.id)]);
      return entry;
    }
    return null;
  };

  const launchInDosBox = async (
    filesToPack: ZipEntryInput[],
    entryPath: string,
    title: string,
    backend: 'dosbox' | 'dosbox-x',
    args: string,
    cycles: 'auto' | 'max' = 'auto'
  ) => {
    const conf = buildDosBoxConfig(entryPath, { args, cycles, memsize: 32 });
    const bundleBytes = buildJsDosBundle(conf, filesToPack);
    pendingDosBundleRef.current = { bytes: bundleBytes, backend, title };
    pendingBw64ImportRef.current = null;
    setActiveTitle(title);
    setActiveRunner(backend);
    setBw64Ready(false);
    setReloadNonce((n) => n + 1);
    setActiveIframeSrc(`/dos-exe-player?_r=${Date.now()}`);
    setStatusNotice(`Starting ${backend === 'dosbox-x' ? 'DOSBox-X' : 'DOSBox'} engine...`);
  };

  const launchInBoxedWine = (
    title: string,
    options: { file?: File; folderFiles?: File[]; folderName?: string; builtinProg?: string }
  ) => {
    pendingDosBundleRef.current = null;
    if (options.file || (options.folderFiles && options.folderFiles.length > 0)) {
      pendingBw64ImportRef.current = {
        file: options.file,
        folderFiles: options.folderFiles,
        folderName: options.folderName,
        sent: false,
      };
    } else {
      pendingBw64ImportRef.current = null;
    }

    if (activeRunner === 'boxedwine64' && bw64Ready) {
      if (options.builtinProg) {
        try {
          const win = iframeRef.current?.contentWindow as (Window & { launchApp?: (prog: string) => void }) | null;
          if (win && typeof win.launchApp === 'function') {
            setActiveTitle(title);
            win.launchApp(options.builtinProg);
            setStatusNotice(`Switched live Wine64 session to ${title}.`);
            return;
          }
        } catch {
          // fall through to clean boot
        }
      } else {
        deliverPendingBw64Payload();
        return;
      }
    }

    const prog = options.builtinProg || 'winefile.exe';
    bw64NoRangeFallbackRef.current = false;
    setActiveTitle(title);
    setActiveRunner('boxedwine64');
    setBw64Ready(false);
    setReloadNonce((n) => n + 1);
    setActiveIframeSrc(`/host/boxedwine64/Boxedwine64/wine64.html?chunked=1&p=${encodeURIComponent(prog)}&_r=${Date.now()}`);
    setStatusNotice(
      options.builtinProg
        ? `Booting ${title} in Boxedwine64 (cached runtime & lazy rootfs)...`
        : 'Booting Boxedwine64 (Wine64 x86/x64 WASM) — your file will auto-launch once Wine64 is ready.'
    );
  };

  const handleLaunchStaged = async (overrideRunner?: ExeRunnerEngine) => {
    setErrorMsg(null);
    const runner = overrideRunner ?? selectedRunner;

    if (stagedFolder) {
      const targetExeRel = stagedFolder.selectedExe;
      if (runner === 'dosbox' || runner === 'dosbox-x') {
        if (!targetExeRel) {
          setErrorMsg('Choose an executable inside the folder to run in DOSBox.');
          return;
        }
        const strippedPrefix = `${stagedFolder.folderName}/`;
        const entries: ZipEntryInput[] = [];
        for (const f of stagedFolder.files) {
          const fullRel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
          const rel = fullRel.startsWith(strippedPrefix) ? fullRel.slice(strippedPrefix.length) : fullRel;
          entries.push({ name: rel, data: new Uint8Array(await f.arrayBuffer()) });
        }
        const entryPath = targetExeRel.startsWith(strippedPrefix)
          ? targetExeRel.slice(strippedPrefix.length)
          : targetExeRel;
        await launchInDosBox(
          entries,
          entryPath,
          stagedFolder.folderName,
          runner,
          cliArgs,
          inspection?.engine === 'dos-extender' ? 'max' : 'auto'
        );
        return;
      }

      if (runner === 'html-webgl') {
        if (stagedFolder.htmlEntry) {
          const htmlFile = stagedFolder.files.find((f) => {
            const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
            return rel === stagedFolder.htmlEntry;
          });
          if (htmlFile && onLaunchHtmlFile) {
            onLaunchHtmlFile(htmlFile);
            return;
          }
        }
        setErrorMsg('This folder is an HTML5 / WebGL build without an .exe. Open its index.html in the Add HTML File tab.');
        return;
      }

      launchInBoxedWine(stagedFolder.folderName, {
        folderFiles: stagedFolder.files,
        folderName: stagedFolder.folderName,
      });
      return;
    }

    if (!stagedFile || !inspection) {
      setErrorMsg('Drop or choose an .exe, .com, .bat, .zip, or game folder first.');
      return;
    }

    const saved = await persistStagedFile(stagedFile, inspection, runner);
    setActiveEntryId(saved?.id ?? null);

    if (runner === 'dosbox' || runner === 'dosbox-x') {
      if (inspection.format === 'zip') {
        // Send user's ZIP straight to /dos-exe-player if it's already a .jsdos/zip archive
        const rawBytes = new Uint8Array(await stagedFile.arrayBuffer());
        pendingDosBundleRef.current = {
          bytes: rawBytes,
          backend: runner,
          title: cleanExeTitle(stagedFile.name),
        };
        pendingBw64ImportRef.current = null;
        setActiveTitle(cleanExeTitle(stagedFile.name));
        setActiveRunner(runner);
        setReloadNonce((n) => n + 1);
        setActiveIframeSrc(`/dos-exe-player?_r=${Date.now()}`);
        setStatusNotice(`Starting ${cleanExeTitle(stagedFile.name)} in ${runner === 'dosbox-x' ? 'DOSBox-X' : 'DOSBox'}...`);
        return;
      }

      const bytes = new Uint8Array(await stagedFile.arrayBuffer());
      await launchInDosBox(
        [{ name: stagedFile.name, data: bytes }],
        stagedFile.name,
        cleanExeTitle(stagedFile.name),
        runner,
        cliArgs,
        inspection.engine === 'dos-extender' ? 'max' : 'auto'
      );
      return;
    }

    launchInBoxedWine(cleanExeTitle(stagedFile.name), { file: stagedFile });
  };

  const handlePlaySaved = async (entry: SavedExeEntry) => {
    const file = new File([entry.blob], entry.fileName, { type: entry.blob.type || 'application/octet-stream' });
    setStagedFile(file);
    setStagedFolder(null);
    setInspection(entry.inspection);
    setSelectedRunner(entry.runner);
    setCliArgs(entry.args || '');
    setActiveEntryId(entry.id);

    const updated = { ...entry, lastPlayedAt: Date.now() };
    await saveExeEntry(updated);
    setSavedEntries((prev) => prev.map((x) => (x.id === entry.id ? updated : x)));

    if (entry.runner === 'dosbox' || entry.runner === 'dosbox-x') {
      const bytes = new Uint8Array(await file.arrayBuffer());
      await launchInDosBox(
        [{ name: entry.fileName, data: bytes }],
        entry.fileName,
        entry.title,
        entry.runner,
        entry.args || '',
        entry.inspection.engine === 'dos-extender' ? 'max' : 'auto'
      );
    } else {
      launchInBoxedWine(entry.title, { file });
    }
  };

  const handleDeleteSaved = async (id: string) => {
    await deleteExeEntry(id);
    setSavedEntries((prev) => prev.filter((x) => x.id !== id));
    if (activeEntryId === id) {
      setActiveEntryId(null);
    }
  };

  const handleDownloadSaved = (entry: SavedExeEntry) => {
    const url = URL.createObjectURL(entry.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = entry.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const syncIframeFullscreen = (active: boolean) => {
    try {
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'studymath:set-fullscreen', active },
        window.location.origin
      );
    } catch {
      // ignore
    }
  };

  const enterFullscreen = async () => {
    isFullscreenRef.current = true;
    setIsFullscreen(true);
    syncIframeFullscreen(true);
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
      // viewport fallback stays active (e.g. iOS Safari / Chrome on iPhone or cross-task activation)
    }
  };

  const exitFullscreen = async () => {
    nativeFsActiveRef.current = false;
    isFullscreenRef.current = false;
    setIsFullscreen(false);
    syncIframeFullscreen(false);
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    try {
      if (doc.fullscreenElement && doc.exitFullscreen) await doc.exitFullscreen();
      else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
    } catch {
      // ignore
    }
  };

  const handleToggleFullscreen = async () => {
    if (!isFullscreenRef.current) {
      await enterFullscreen();
    } else {
      await exitFullscreen();
    }
  };

  const filteredSaved = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return savedEntries;
    return savedEntries.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.fileName.toLowerCase().includes(q) ||
        item.inspection.engineLabel.toLowerCase().includes(q)
    );
  }, [savedEntries, searchQuery]);

  const compatibilityStyle = (level: ExeInspectionResult['compatibility']) => {
    if (level === 'great') {
      return {
        wrap: 'bg-emerald-950/35 border-emerald-500/30 text-emerald-200',
        icon: CheckCircle2,
        label: 'Ready to run in browser',
      };
    }
    if (level === 'experimental') {
      return {
        wrap: 'bg-amber-950/35 border-amber-500/30 text-amber-200',
        icon: Info,
        label: 'Experimental in-browser support',
      };
    }
    return {
      wrap: 'bg-rose-950/35 border-rose-500/30 text-rose-200',
      icon: AlertTriangle,
      label: 'Limited browser compatibility',
    };
  };

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            Add EXE File
          </h1>
          <p className="text-sm text-slate-400 mt-1 max-w-3xl">
            Open DOS, Windows 32-bit, and Windows 64-bit <code className="text-slate-200">.exe</code> files, <code className="text-slate-200">.zip</code> archives, or full game folders right in your browser using <strong className="text-slate-200">Boxedwine64</strong> (Wine64 + WebGL2) and <strong className="text-slate-200">js-dos v8</strong> (DOSBox / DOSBox-X). Includes real PE/Unity/Unreal header inspection.
          </p>
        </div>

        <button
          type="button"
          onClick={() => launchInBoxedWine('Wine64 File Manager', { builtinProg: 'winefile.exe' })}
          className="h-10 px-4 rounded-lg bg-[#111520] hover:bg-[#192030] border border-white/[0.1] text-xs font-semibold text-white flex items-center gap-2 self-start lg:self-auto whitespace-nowrap transition-colors"
        >
          <Terminal className="w-4 h-4 text-indigo-400" />
          <span>Launch Wine64 Sandbox</span>
        </button>
      </div>

      {/* Live EXE Emulator Stage */}
      {activeIframeSrc && activeRunner && (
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
                  {activeTitle}
                </h2>
                <div className="flex items-center gap-2 text-xs text-slate-400 font-mono truncate">
                  <span>
                    {activeRunner === 'boxedwine64'
                      ? 'Boxedwine64 (Wine64 WASM)'
                      : activeRunner === 'dosbox-x'
                        ? 'js-dos v8 (DOSBox-X)'
                        : 'js-dos v8 (DOSBox)'}
                  </span>
                  {statusNotice && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-indigo-300 truncate">{statusNotice}</span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {activeRunner === 'boxedwine64' && (stagedFile || stagedFolder) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (pendingBw64ImportRef.current) pendingBw64ImportRef.current.sent = false;
                      else if (stagedFolder) {
                        pendingBw64ImportRef.current = {
                          folderFiles: stagedFolder.files,
                          folderName: stagedFolder.folderName,
                          sent: false,
                        };
                      } else if (stagedFile) {
                        pendingBw64ImportRef.current = { file: stagedFile, sent: false };
                      }
                      deliverPendingBw64Payload();
                    }}
                    className="h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Send File to Wine64</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (pendingBw64ImportRef.current) pendingBw64ImportRef.current.sent = false;
                    setBw64Ready(false);
                    setReloadNonce((n) => n + 1);
                    setActiveIframeSrc((prev) =>
                      prev ? prev.replace(/([?&])_r=\d+/, `$1_r=${Date.now()}`) : prev
                    );
                  }}
                  title="Restart emulator"
                  className="h-9 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Reload</span>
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
                  onClick={() => void handleToggleFullscreen()}
                  className="h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Fullscreen</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    void exitFullscreen();
                    setActiveIframeSrc(null);
                    setActiveRunner(null);
                    setStatusNotice(null);
                    setBw64Ready(false);
                  }}
                  aria-label="Close EXE player"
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
              onClick={() => void exitFullscreen()}
              title="Exit fullscreen"
              aria-label="Exit fullscreen"
              className="fixed top-[max(0.75rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))] z-[9999] pointer-events-auto w-11 h-11 rounded-full bg-black/85 hover:bg-black active:bg-neutral-900 text-white border border-white/40 backdrop-blur-md shadow-2xl flex items-center justify-center transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          )}

          <div className={isFullscreen ? 'relative z-0 flex-1 min-h-0 w-full h-full bg-black' : 'relative z-0 h-[70vh] min-h-[460px] bg-black'}>
            <UniversalControlsOverlay
              iframeRef={iframeRef}
              isFullscreen={isFullscreen}
              defaultPreset={activeRunner === 'boxedwine64' && !/doom/i.test(activeTitle) ? 'mouse' : 'dual-stick'}
              defaultMoveScheme={activeRunner === 'dosbox' || activeRunner === 'dosbox-x' || /doom/i.test(activeTitle) ? 'strafe' : 'wasd'}
              defaultTurnMode="yaw-only"
              defaultFireMode={activeRunner === 'dosbox' || activeRunner === 'dosbox-x' || /doom/i.test(activeTitle) ? 'lmb-ctrl' : 'lmb'}
              showPanel={showControls}
              onTogglePanel={() => setShowControls((v) => !v)}
            />

            <iframe
              ref={iframeRef}
              key={`${activeRunner}-${reloadNonce}`}
              src={activeIframeSrc}
              title={activeTitle}
              onLoad={() => {
                syncIframeFullscreen(isFullscreenRef.current);
                try {
                  iframeRef.current?.focus();
                } catch {
                  // ignore
                }
              }}
              sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-forms allow-downloads allow-modals"
              allow="fullscreen; autoplay; gamepad; clipboard-read; clipboard-write; xr-spatial-tracking; microphone; cross-origin-isolated"
              className="w-full h-full border-0 block bg-black"
            />
          </div>
        </div>
      )}

      {/* Upload / Dropzone Panel */}
      <div className="rounded-2xl bg-[#111520] border border-white/[0.08] p-5 sm:p-6 space-y-5">
        {errorMsg && (
          <div className="px-4 py-2.5 rounded-lg bg-rose-950/40 border border-rose-500/30 text-xs font-medium text-rose-200 flex items-center justify-between gap-2">
            <span>{errorMsg}</span>
            <button type="button" onClick={() => setErrorMsg(null)} aria-label="Dismiss error" className="text-rose-300 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) void handleSingleFile(dropped);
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
          className={`cursor-pointer rounded-xl border-2 border-dashed p-7 sm:p-10 text-center transition-colors ${
            isDragging
              ? 'border-indigo-400 bg-indigo-500/10'
              : 'border-white/[0.14] hover:border-indigo-500/60 bg-[#090b10]/60'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".exe,.com,.bat,.cmd,.msi,.zip,application/x-msdownload,application/zip,application/octet-stream"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleSingleFile(f);
              e.target.value = '';
            }}
            className="hidden"
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            webkitdirectory=""
            onChange={(e) => {
              void handleFolderSelected(e.target.files);
              e.target.value = '';
            }}
            className="hidden"
          />

          <div className="w-12 h-12 rounded-xl bg-indigo-600/20 border border-indigo-500/30 text-indigo-400 flex items-center justify-center mx-auto mb-3">
            <Cpu className="w-6 h-6" />
          </div>

          <p className="text-sm sm:text-base font-bold text-white">
            Drop any .exe, .com, .bat, or .zip game file here
          </p>
          <p className="text-xs text-slate-400 mt-1 max-w-xl mx-auto">
            Stays 100% on your device — inspected locally for DOS (MZ/DOS4GW), Win32 (PE32), Win64 (PE32+), Unity, Unreal, Godot, DirectX, OpenGL, and .NET headers.
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <span className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white">
              <Upload className="w-3.5 h-3.5" />
              <span>Choose EXE / ZIP</span>
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                folderInputRef.current?.click();
              }}
              className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-bold text-white"
            >
              <FolderOpen className="w-3.5 h-3.5 text-indigo-300" />
              <span>Import Game Folder</span>
            </button>
          </div>
        </div>

        {/* Binary Inspection & Launch Controls */}
        {inspection && (stagedFile || stagedFolder) && (
          <div className="rounded-xl bg-[#090b10] border border-white/[0.1] p-4 sm:p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-bold text-white truncate">
                    {stagedFolder ? stagedFolder.folderName : inspection.fileName}
                  </h2>
                  <span className="text-xs font-mono text-slate-400">
                    {stagedFolder
                      ? `${stagedFolder.files.length} files`
                      : formatBytes(inspection.sizeBytes)}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  {inspection.formatLabel} · {inspection.architecture} · {inspection.engineLabel} · {inspection.graphicsApi}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleLaunchStaged()}
                  className="h-10 px-5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-2 whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>
                    {selectedRunner === 'boxedwine64'
                      ? 'Run in Wine64'
                      : selectedRunner === 'dosbox-x'
                        ? 'Run in DOSBox-X'
                        : selectedRunner === 'html-webgl'
                          ? 'Open HTML5 Build'
                          : 'Run in DOSBox'}
                  </span>
                </button>

                {onSearchCatalog && (
                  <button
                    type="button"
                    onClick={() => onSearchCatalog(inspection.searchSuggestion)}
                    className="h-10 px-3.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.09] text-xs font-semibold text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-indigo-300" />
                    <span>Find Web Port</span>
                  </button>
                )}
              </div>
            </div>

            {/* Compatibility Banner */}
            {(() => {
              const style = compatibilityStyle(inspection.compatibility);
              const StatusIcon = style.icon;
              return (
                <div className={`rounded-lg border p-3.5 flex items-start gap-2.5 text-xs ${style.wrap}`}>
                  <StatusIcon className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-bold">{style.label}</p>
                    <p className="leading-relaxed opacity-90">{inspection.compatibilitySummary}</p>
                    {inspection.warnings.map((w, idx) => (
                      <p key={idx} className="leading-relaxed font-medium">
                        • {w}
                      </p>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Folder executable picker */}
            {stagedFolder && stagedFolder.exeChoices.length > 1 && (
              <div>
                <label htmlFor="exe-folder-entry" className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Launcher Executable Inside Folder
                </label>
                <select
                  id="exe-folder-entry"
                  value={stagedFolder.selectedExe}
                  onChange={async (e) => {
                    const nextExe = e.target.value;
                    setStagedFolder((prev) => (prev ? { ...prev, selectedExe: nextExe } : prev));
                    const relPaths = stagedFolder.files.map(
                      (f) => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name
                    );
                    const idx = relPaths.indexOf(nextExe);
                    if (idx >= 0) {
                      const info = await inspectExeFile(stagedFolder.files[idx], relPaths);
                      setInspection(info);
                    }
                  }}
                  className="w-full h-10 px-3 rounded-lg bg-[#111520] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-indigo-500"
                >
                  {stagedFolder.exeChoices.map((exe) => (
                    <option key={exe} value={exe} className="bg-[#111520]">
                      {exe}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Engine & CLI Args */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="exe-runner-select" className="flex items-center gap-1.5 text-xs font-semibold text-slate-300 mb-1.5">
                  <Layers className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Runtime Engine</span>
                </label>
                <select
                  id="exe-runner-select"
                  value={selectedRunner}
                  onChange={(e) => setSelectedRunner(e.target.value as ExeRunnerEngine)}
                  className="w-full h-10 px-3 rounded-lg bg-[#111520] border border-white/[0.1] text-xs font-semibold text-white focus:outline-none focus:border-indigo-500"
                >
                  {RUNNER_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id} className="bg-[#111520]">
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="exe-cli-args" className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Launch Arguments (Optional)
                </label>
                <input
                  id="exe-cli-args"
                  type="text"
                  value={cliArgs}
                  onChange={(e) => setCliArgs(e.target.value)}
                  placeholder="e.g. -windowed -nosound -iwad doom1.wad"
                  className="w-full h-10 px-3 rounded-lg bg-[#111520] border border-white/[0.1] text-xs font-mono text-white placeholder:text-slate-600 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            {/* Metadata Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="rounded-lg bg-[#111520] border border-white/[0.06] p-2.5">
                <span className="text-slate-500 block">Format</span>
                <span className="text-slate-200 font-semibold">{inspection.formatLabel}</span>
              </div>
              <div className="rounded-lg bg-[#111520] border border-white/[0.06] p-2.5">
                <span className="text-slate-500 block">Subsystem</span>
                <span className="text-slate-200 font-semibold">{inspection.subsystem}</span>
              </div>
              <div className="rounded-lg bg-[#111520] border border-white/[0.06] p-2.5">
                <span className="text-slate-500 block">Engine</span>
                <span className="text-slate-200 font-semibold">{inspection.engineLabel}</span>
              </div>
              <div className="rounded-lg bg-[#111520] border border-white/[0.06] p-2.5">
                <span className="text-slate-500 block">Graphics</span>
                <span className="text-slate-200 font-semibold">{inspection.graphicsApi}</span>
              </div>
            </div>

            {/* Collapsible PE Technical Details */}
            {(inspection.sections.length > 0 || inspection.detectedDlls.length > 0) && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowTechDetails((v) => !v)}
                  className="text-xs font-semibold text-slate-400 hover:text-white flex items-center gap-1.5"
                >
                  {showTechDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  <span>
                    {showTechDetails ? 'Hide' : 'Show'} Binary Sections &amp; Detected DLLs ({inspection.detectedDlls.length})
                  </span>
                </button>
                {showTechDetails && (
                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    {inspection.sections.length > 0 && (
                      <div className="rounded-lg bg-[#111520] border border-white/[0.06] p-3">
                        <p className="text-slate-400 font-semibold mb-1.5">PE Sections</p>
                        <p className="font-mono text-slate-200 break-words">
                          {inspection.sections.join(', ')}
                        </p>
                      </div>
                    )}
                    {inspection.detectedDlls.length > 0 && (
                      <div className="rounded-lg bg-[#111520] border border-white/[0.06] p-3">
                        <p className="text-slate-400 font-semibold mb-1.5">Referenced Libraries (DLLs)</p>
                        <p className="font-mono text-slate-200 break-words">
                          {inspection.detectedDlls.join(', ')}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Built-in Wine64 Quick Launchers */}
      <div className="space-y-3">
        <div>
          <h2 className="text-lg font-extrabold text-white">Built-in Windows Test Apps (Wine64)</h2>
          <p className="text-xs text-slate-400">
            Test the real in-browser x86_64 Wine64 emulator immediately — no file upload needed.
          </p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {BUILTIN_WINE_APPS.map((app) => (
            <button
              key={app.prog}
              type="button"
              onClick={() => launchInBoxedWine(app.label, { builtinProg: app.prog })}
              className="rounded-xl p-3.5 text-left bg-[#111520] hover:bg-[#182032] border border-white/[0.08] hover:border-indigo-500/50 transition-colors group"
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <Gamepad2 className="w-4 h-4 text-indigo-400 group-hover:text-indigo-300" />
                <span className="text-[10px] font-mono text-slate-500 uppercase">exe</span>
              </div>
              <p className="text-xs font-bold text-white truncate">{app.label}</p>
              <p className="text-[11px] text-slate-400 truncate mt-0.5">{app.desc}</p>
            </button>
          ))}
        </div>
      </div>

      {/* Saved EXE Library */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-white">
              Saved EXE Files ({savedEntries.length})
            </h2>
            <p className="text-xs text-slate-400">
              Stored locally in your browser (IndexedDB, up to 250 MB per file).
            </p>
          </div>

          {savedEntries.length > 0 && (
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter saved EXE files..."
                className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#111520] border border-white/[0.09] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>
          )}
        </div>

        {loadingDb ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="h-28 rounded-xl bg-[#111520] border border-white/[0.06] animate-pulse" />
            ))}
          </div>
        ) : filteredSaved.length === 0 ? (
          <div className="py-12 px-4 text-center rounded-2xl bg-[#111520] border border-white/[0.07]">
            <p className="text-sm font-semibold text-slate-200">
              {savedEntries.length === 0
                ? 'No EXE files added yet.'
                : 'No saved EXE files match your filter.'}
            </p>
            <p className="text-xs text-slate-400 mt-1">
              {savedEntries.length === 0
                ? 'Drop a DOS or Windows .exe above, import a game folder, or try a built-in Wine64 app.'
                : 'Clear your search filter to view all saved executables.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredSaved.map((entry) => (
              <div
                key={entry.id}
                className={`rounded-xl p-4 bg-[#111520] border transition-colors flex flex-col justify-between gap-3 ${
                  activeEntryId === entry.id
                    ? 'border-indigo-500'
                    : 'border-white/[0.08] hover:border-white/[0.16]'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <h3 className="text-sm font-bold text-white truncate">{entry.title}</h3>
                  <div className="flex items-center gap-2 text-xs text-slate-400 font-mono truncate">
                    <span className="truncate">{entry.fileName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0">{formatBytes(entry.sizeBytes)}</span>
                  </div>
                  <p className="text-[11px] text-slate-500 truncate">
                    {entry.inspection.formatLabel} · {entry.inspection.engineLabel}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => void handlePlaySaved(entry)}
                    className="h-8 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>{activeEntryId === entry.id ? 'Loaded' : 'Launch'}</span>
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleDownloadSaved(entry)}
                      title="Download EXE"
                      aria-label={`Download ${entry.title}`}
                      className="w-8 h-8 rounded-lg hover:bg-white/[0.08] text-slate-400 hover:text-white flex items-center justify-center"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSaved(entry.id)}
                      title="Remove EXE file"
                      aria-label={`Delete ${entry.title}`}
                      className="w-8 h-8 rounded-lg hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
