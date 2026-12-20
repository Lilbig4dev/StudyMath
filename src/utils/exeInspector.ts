export type ExeFormat =
  | 'dos-mz'
  | 'dos-com'
  | 'dos-bat'
  | 'win16-ne'
  | 'dos-le'
  | 'win32-pe'
  | 'win64-pe'
  | 'win-arm64'
  | 'msi'
  | 'zip'
  | 'unknown';

export type ExeEngineId =
  | 'unity'
  | 'unreal'
  | 'godot'
  | 'gamemaker'
  | 'rpgmaker'
  | 'electron'
  | 'renpy'
  | 'source'
  | 'dotnet'
  | 'dos-extender'
  | 'installer'
  | 'native-win'
  | 'dos'
  | 'web-export'
  | 'unknown';

export type GraphicsApi =
  | 'DirectX 12'
  | 'DirectX 11'
  | 'DirectX 10'
  | 'DirectX 9'
  | 'DirectX / DirectDraw'
  | 'Vulkan'
  | 'OpenGL'
  | 'SDL'
  | 'WebGL / HTML5'
  | 'GDI / Console / Software';

export type ExeRunnerEngine = 'boxedwine64' | 'dosbox' | 'dosbox-x' | 'html-webgl';

export type CompatibilityLevel = 'great' | 'experimental' | 'limited';

export interface ExeInspectionResult {
  fileName: string;
  sizeBytes: number;
  format: ExeFormat;
  formatLabel: string;
  architecture: string;
  subsystem: string;
  is64Bit: boolean;
  isDotNet: boolean;
  engine: ExeEngineId;
  engineLabel: string;
  graphicsApi: GraphicsApi;
  sections: string[];
  detectedDlls: string[];
  recommendedRunner: ExeRunnerEngine;
  compatibility: CompatibilityLevel;
  compatibilitySummary: string;
  missingCompanions: string[];
  warnings: string[];
  searchSuggestion: string;
}

const MAX_SCAN_BYTES = 8 * 1024 * 1024; // Scan up to 8 MB (head + tail window) so huge games stay instant
const HEAD_SCAN_BYTES = 4 * 1024 * 1024;
const TAIL_SCAN_BYTES = 4 * 1024 * 1024;

function readUint16LE(bytes: Uint8Array, offset: number): number {
  if (offset + 2 > bytes.byteLength) return 0;
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  if (offset + 4 > bytes.byteLength) return 0;
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function decodeAsciiRange(bytes: Uint8Array, start: number, len: number): string {
  const end = Math.min(bytes.byteLength, start + len);
  let out = '';
  for (let i = start; i < end; i++) {
    const ch = bytes[i];
    if (ch === 0) break;
    if (ch >= 32 && ch <= 126) out += String.fromCharCode(ch);
  }
  return out;
}

/**
 * Extracts printable ASCII text runs from a bounded slice of binary bytes
 * to identify engine markers, DLL names, and graphics APIs fast.
 */
function buildSearchableText(bytes: Uint8Array): string {
  if (bytes.byteLength <= MAX_SCAN_BYTES) {
    return decodePrintable(bytes);
  }
  const head = decodePrintable(bytes.subarray(0, HEAD_SCAN_BYTES));
  const tail = decodePrintable(bytes.subarray(bytes.byteLength - TAIL_SCAN_BYTES));
  return `${head}\n${tail}`;
}

function decodePrintable(slice: Uint8Array): string {
  const chunks: string[] = [];
  let current = '';
  for (let i = 0; i < slice.length; i++) {
    const b = slice[i];
    // Only skip single NULs when part of an interleaved UTF-16LE ASCII sequence
    if (b >= 32 && b <= 126) {
      current += String.fromCharCode(b);
    } else if (
      b === 0 &&
      i > 0 &&
      i + 1 < slice.length &&
      slice[i - 1] >= 32 &&
      slice[i - 1] <= 126 &&
      slice[i + 1] >= 32 &&
      slice[i + 1] <= 126 &&
      ((i >= 2 && slice[i - 2] === 0) || (i + 2 < slice.length && slice[i + 2] === 0))
    ) {
      continue;
    } else {
      if (current.length >= 4) {
        chunks.push(current);
      }
      current = '';
    }
  }
  if (current.length >= 4) chunks.push(current);
  return chunks.join('\n');
}

function extractDllNames(text: string): string[] {
  const matches = text.match(/\b[a-zA-Z0-9._-]{3,40}\.dll\b/gi) || [];
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const m of matches) {
    const lower = m.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    ordered.push(lower);
    if (ordered.length >= 24) break;
  }
  return ordered;
}

export function cleanExeTitle(fileName: string): string {
  return (
    fileName
      .replace(/^.*[/\\]/, '')
      .replace(/\.(?:exe|com|bat|cmd|msi|zip)$/i, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+(?:win(?:32|64)|x(?:86|64)|setup|installer|portable|shipping)$/i, '')
      .trim() || 'Executable'
  );
}

function subsystemLabel(code: number): string {
  switch (code) {
    case 1:
      return 'Native';
    case 2:
      return 'Windows GUI';
    case 3:
      return 'Windows Console';
    case 5:
      return 'OS/2 Console';
    case 7:
      return 'POSIX Console';
    case 9:
      return 'Windows CE GUI';
    case 10:
      return 'EFI Application';
    case 16:
      return 'Windows Boot';
    default:
      return `Subsystem ${code}`;
  }
}

export function inspectExeBytes(
  fileName: string,
  bytes: Uint8Array,
  totalFileSize?: number,
  companionNames: string[] = []
): ExeInspectionResult {
  const sizeBytes = totalFileSize ?? bytes.byteLength;
  const lowerName = fileName.toLowerCase();
  const companionLower = companionNames.map((n) => n.toLowerCase());
  const searchSuggestion = cleanExeTitle(fileName);

  const hasCompanion = (pattern: RegExp) =>
    companionLower.some((name) => pattern.test(name));

  // ZIP archives
  if (
    lowerName.endsWith('.zip') ||
    (bytes.byteLength >= 4 &&
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      (bytes[2] === 0x03 || bytes[2] === 0x05))
  ) {
    const hasHtml = hasCompanion(/(?:^|\/)index\.html?$/);
    return {
      fileName,
      sizeBytes,
      format: 'zip',
      formatLabel: 'ZIP Archive',
      architecture: 'Archive Package',
      subsystem: 'Bundled Files',
      is64Bit: false,
      isDotNet: false,
      engine: hasHtml ? 'web-export' : 'unknown',
      engineLabel: hasHtml ? 'HTML5 / WebGL Package' : 'Windows / DOS Game Archive',
      graphicsApi: hasHtml ? 'WebGL / HTML5' : 'GDI / Console / Software',
      sections: [],
      detectedDlls: [],
      recommendedRunner: hasHtml ? 'html-webgl' : 'boxedwine64',
      compatibility: hasHtml ? 'great' : 'experimental',
      compatibilitySummary: hasHtml
        ? 'Contains an index.html entry — ready to launch directly in the HTML5/WebGL runner.'
        : 'ZIP archive ready to import into Boxedwine64 (Windows 32/64-bit) or js-dos v8 (DOS).',
      missingCompanions: [],
      warnings: [],
      searchSuggestion,
    };
  }

  // DOS .BAT / .CMD script
  if (lowerName.endsWith('.bat') || lowerName.endsWith('.cmd')) {
    return {
      fileName,
      sizeBytes,
      format: 'dos-bat',
      formatLabel: 'Batch Script (.bat / .cmd)',
      architecture: 'DOS / Windows Shell',
      subsystem: 'Command Script',
      is64Bit: false,
      isDotNet: false,
      engine: 'dos',
      engineLabel: 'DOS Batch Script',
      graphicsApi: 'GDI / Console / Software',
      sections: [],
      detectedDlls: [],
      recommendedRunner: 'dosbox',
      compatibility: 'great',
      compatibilitySummary: 'Runs directly inside js-dos v8 (DOSBox).',
      missingCompanions: [],
      warnings: [],
      searchSuggestion,
    };
  }

  // DOS .COM executable
  if (lowerName.endsWith('.com') && !(bytes.byteLength >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a)) {
    return {
      fileName,
      sizeBytes,
      format: 'dos-com',
      formatLabel: '16-bit DOS COM',
      architecture: 'x86 16-bit Real Mode',
      subsystem: 'DOS Console / VGA',
      is64Bit: false,
      isDotNet: false,
      engine: 'dos',
      engineLabel: 'DOS Program',
      graphicsApi: 'GDI / Console / Software',
      sections: [],
      detectedDlls: [],
      recommendedRunner: 'dosbox',
      compatibility: 'great',
      compatibilitySummary: 'Classic 16-bit DOS .COM program — runs natively in js-dos v8.',
      missingCompanions: [],
      warnings: [],
      searchSuggestion,
    };
  }

  // MSI installer (OLE2 Compound Document magic D0 CF 11 E0)
  if (
    lowerName.endsWith('.msi') ||
    (bytes.byteLength >= 4 &&
      bytes[0] === 0xd0 &&
      bytes[1] === 0xcf &&
      bytes[2] === 0x11 &&
      bytes[3] === 0xe0)
  ) {
    return {
      fileName,
      sizeBytes,
      format: 'msi',
      formatLabel: 'Windows Installer (.msi)',
      architecture: 'MSI Package',
      subsystem: 'Installer Database',
      is64Bit: false,
      isDotNet: false,
      engine: 'installer',
      engineLabel: 'Windows MSI Installer',
      graphicsApi: 'GDI / Console / Software',
      sections: [],
      detectedDlls: [],
      recommendedRunner: 'boxedwine64',
      compatibility: 'limited',
      compatibilitySummary:
        'Boxedwine64 supports setup.exe installers, but .msi installer databases are not yet fully supported in-browser.',
      missingCompanions: [],
      warnings: ['Extract the .msi contents to a folder or .zip first, then drop the folder here.'],
      searchSuggestion,
    };
  }

  const isMz = bytes.byteLength >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a; // 'MZ'
  if (!isMz) {
    return {
      fileName,
      sizeBytes,
      format: 'unknown',
      formatLabel: 'Unrecognized Binary',
      architecture: 'Unknown',
      subsystem: 'Unknown',
      is64Bit: false,
      isDotNet: false,
      engine: 'unknown',
      engineLabel: 'Unknown File Type',
      graphicsApi: 'GDI / Console / Software',
      sections: [],
      detectedDlls: [],
      recommendedRunner: 'boxedwine64',
      compatibility: 'limited',
      compatibilitySummary:
        'No DOS (MZ) or Windows (PE) header detected. Make sure this is a valid .exe, .com, .bat, or .zip file.',
      missingCompanions: [],
      warnings: ['File does not start with an MZ/PE executable signature.'],
      searchSuggestion,
    };
  }

  // Locate extended header offset e_lfanew at 0x3C
  const lfanew = bytes.byteLength >= 0x40 ? readUint32LE(bytes, 0x3c) : 0;
  const hasValidExtOffset = lfanew >= 0x40 && lfanew + 4 <= bytes.byteLength;
  const sig0 = hasValidExtOffset ? bytes[lfanew] : 0;
  const sig1 = hasValidExtOffset ? bytes[lfanew + 1] : 0;
  const sig2 = hasValidExtOffset ? bytes[lfanew + 2] : 0;
  const sig3 = hasValidExtOffset ? bytes[lfanew + 3] : 0;

  const printable = buildSearchableText(bytes);
  const lowerText = printable.toLowerCase();
  const detectedDlls = extractDllNames(printable);

  // Win16 NE header ('NE')
  if (sig0 === 0x4e && sig1 === 0x45) {
    return {
      fileName,
      sizeBytes,
      format: 'win16-ne',
      formatLabel: '16-bit Windows (NE)',
      architecture: 'x86 16-bit (Win16)',
      subsystem: 'Windows 3.x GUI',
      is64Bit: false,
      isDotNet: false,
      engine: 'native-win',
      engineLabel: 'Windows 3.x App',
      graphicsApi: 'GDI / Console / Software',
      sections: [],
      detectedDlls,
      recommendedRunner: 'dosbox-x',
      compatibility: 'experimental',
      compatibilitySummary:
        '16-bit Windows 3.1 (NE) executable. Try DOSBox-X or Boxedwine64 (32-bit compatibility).',
      missingCompanions: [],
      warnings: [],
      searchSuggestion,
    };
  }

  // Linear Executable ('LE' or 'LX') — DOS4GW / DOS32A protected-mode DOS games
  if (sig0 === 0x4c && (sig1 === 0x45 || sig1 === 0x58)) {
    return {
      fileName,
      sizeBytes,
      format: 'dos-le',
      formatLabel: '32-bit DOS Protected Mode (LE/LX)',
      architecture: 'x86 32-bit (DOS4GW / DPMI)',
      subsystem: 'DOS Extender',
      is64Bit: false,
      isDotNet: false,
      engine: 'dos-extender',
      engineLabel: 'DOS4GW / DOS32A Game',
      graphicsApi: 'GDI / Console / Software',
      sections: [],
      detectedDlls,
      recommendedRunner: 'dosbox',
      compatibility: 'great',
      compatibilitySummary:
        'Protected-mode DOS executable — runs natively in js-dos v8 (DOSBox / DOSBox-X).',
      missingCompanions: [],
      warnings:
        companionNames.length === 0
          ? ['If this game needs data files or DOS4GW.EXE, upload its entire folder or .zip archive.']
          : [],
      searchSuggestion,
    };
  }

  // Check PE\0\0 header
  const isPe = sig0 === 0x50 && sig1 === 0x45 && sig2 === 0x00 && sig3 === 0x00;
  if (!isPe) {
    const isDosExtender =
      lowerText.includes('dos4gw') ||
      lowerText.includes('dos/4gw') ||
      lowerText.includes('dos32a') ||
      lowerText.includes('cwsdpmi') ||
      lowerText.includes('djgpp');
    return {
      fileName,
      sizeBytes,
      format: 'dos-mz',
      formatLabel: isDosExtender ? 'DOS Protected-Mode (MZ + Extender)' : '16-bit DOS (MZ)',
      architecture: isDosExtender ? 'x86 32-bit (DPMI / DOS4GW)' : 'x86 16-bit Real Mode',
      subsystem: 'DOS Console / VGA / Sound Blaster',
      is64Bit: false,
      isDotNet: false,
      engine: isDosExtender ? 'dos-extender' : 'dos',
      engineLabel: isDosExtender ? 'DOS Extender Game' : 'Classic DOS Executable',
      graphicsApi: 'GDI / Console / Software',
      sections: [],
      detectedDlls: [],
      recommendedRunner: 'dosbox',
      compatibility: 'great',
      compatibilitySummary:
        'Classic DOS executable — runs directly in your browser using js-dos v8 (DOSBox).',
      missingCompanions: [],
      warnings:
        companionNames.length === 0 && sizeBytes < 2 * 1024 * 1024
          ? ['If this game requires .WAD, .DAT, or asset files, drop the full folder or .zip instead.']
          : [],
      searchSuggestion,
    };
  }

  // Parse COFF File Header (20 bytes after PE\0\0)
  const coffOff = lfanew + 4;
  const machine = readUint16LE(bytes, coffOff);
  const numSections = readUint16LE(bytes, coffOff + 2);
  const optHeaderSize = readUint16LE(bytes, coffOff + 16);
  const optOff = coffOff + 20;
  const optMagic = readUint16LE(bytes, optOff);

  const isPePlus = optMagic === 0x020b || machine === 0x8664 || machine === 0xaa64;
  const isArm64 = machine === 0xaa64;

  let format: ExeFormat = 'win32-pe';
  let formatLabel = '32-bit Windows (PE32)';
  let architecture = 'x86 32-bit (i386)';
  if (isArm64) {
    format = 'win-arm64';
    formatLabel = '64-bit Windows (ARM64 PE32+)';
    architecture = 'ARM64 (aarch64)';
  } else if (isPePlus) {
    format = 'win64-pe';
    formatLabel = '64-bit Windows (PE32+)';
    architecture = 'x86-64 (AMD64)';
  }

  // Subsystem code sits at optionalHeader + 68 for both PE32 and PE32+
  const subsystemCode = readUint16LE(bytes, optOff + 68);
  const subsystem = subsystemLabel(subsystemCode);

  // Number of data directories: PE32 @ optOff+92, PE32+ @ optOff+108
  const dataDirCountOff = isPePlus ? optOff + 108 : optOff + 92;
  const dataDirStart = isPePlus ? optOff + 112 : optOff + 96;
  const numDataDirs = readUint32LE(bytes, dataDirCountOff);
  // CLR Runtime Header is DataDirectory[14] (index 14 * 8 = 112)
  const clrRva = numDataDirs > 14 ? readUint32LE(bytes, dataDirStart + 14 * 8) : 0;
  const isDotNet = clrRva > 0 || detectedDlls.includes('mscoree.dll');

  // Parse section table names
  const sections: string[] = [];
  const secTableOff = optOff + optHeaderSize;
  const safeNumSections = Math.min(numSections, 32);
  for (let i = 0; i < safeNumSections; i++) {
    const secName = decodeAsciiRange(bytes, secTableOff + i * 40, 8).trim();
    if (secName) sections.push(secName);
  }

  // Detect engine from DLLs, companion files, and binary strings
  const hasUnitySignal =
    detectedDlls.includes('unityplayer.dll') ||
    lowerText.includes('unityplayer.dll') ||
    lowerText.includes('unityengine') ||
    lowerText.includes('unity_data') ||
    hasCompanion(/unityplayer\.dll$/i) ||
    hasCompanion(/_data\//i);

  const hasUnrealSignal =
    lowerText.includes('unrealengine') ||
    lowerText.includes('ue4game') ||
    lowerText.includes('ue5game') ||
    lowerText.includes('epicgames') ||
    lowerText.includes('fengine') ||
    hasCompanion(/\.pak$/i) ||
    hasCompanion(/binaries\/win64\//i);

  const hasGodotSignal =
    lowerText.includes('godot engine') ||
    lowerText.includes('godot_export') ||
    hasCompanion(/\.pck$/i);

  const hasGameMakerSignal =
    lowerText.includes('gamemaker') ||
    lowerText.includes('yoyo games') ||
    hasCompanion(/data\.win$/i);

  const hasRpgMakerSignal =
    lowerText.includes('rpgvxace') ||
    lowerText.includes('rpgmaker') ||
    hasCompanion(/game\.rgss/i) ||
    hasCompanion(/nw\.dll$/i);

  const hasElectronSignal =
    lowerText.includes('electron.exe') ||
    lowerText.includes('chrome_elf.dll') ||
    detectedDlls.includes('chrome_elf.dll');

  const hasRenpySignal =
    lowerText.includes('renpy') || hasCompanion(/renpy\//i);

  const hasSourceSignal =
    lowerText.includes('tier0.dll') ||
    lowerText.includes('vstdlib.dll') ||
    detectedDlls.includes('tier0.dll');

  const hasInstallerSignal =
    lowerText.includes('nullsoft install system') ||
    lowerText.includes('inno setup') ||
    lowerText.includes('installshield') ||
    /setup|install/i.test(lowerName);

  let engine: ExeEngineId = 'native-win';
  let engineLabel = isPePlus ? 'Windows 64-bit App' : 'Windows 32-bit App';
  if (hasUnitySignal) {
    engine = 'unity';
    engineLabel = 'Unity Engine';
  } else if (hasUnrealSignal) {
    engine = 'unreal';
    engineLabel = 'Unreal Engine';
  } else if (hasGodotSignal) {
    engine = 'godot';
    engineLabel = 'Godot Engine';
  } else if (hasGameMakerSignal) {
    engine = 'gamemaker';
    engineLabel = 'GameMaker Studio';
  } else if (hasRpgMakerSignal) {
    engine = 'rpgmaker';
    engineLabel = 'RPG Maker';
  } else if (hasElectronSignal) {
    engine = 'electron';
    engineLabel = 'Electron / Chromium App';
  } else if (hasRenpySignal) {
    engine = 'renpy';
    engineLabel = "Ren'Py Visual Novel";
  } else if (hasSourceSignal) {
    engine = 'source';
    engineLabel = 'Source Engine';
  } else if (isDotNet) {
    engine = 'dotnet';
    engineLabel = '.NET / C# Application';
  } else if (hasInstallerSignal) {
    engine = 'installer';
    engineLabel = 'Windows Installer (setup.exe)';
  }

  // Detect Graphics API
  let graphicsApi: GraphicsApi = 'GDI / Console / Software';
  if (detectedDlls.includes('d3d12.dll') || lowerText.includes('d3d12.dll')) {
    graphicsApi = 'DirectX 12';
  } else if (detectedDlls.includes('vulkan-1.dll') || lowerText.includes('vulkan-1.dll')) {
    graphicsApi = 'Vulkan';
  } else if (detectedDlls.includes('d3d11.dll') || lowerText.includes('d3d11.dll')) {
    graphicsApi = 'DirectX 11';
  } else if (detectedDlls.includes('d3d10.dll') || lowerText.includes('d3d10.dll')) {
    graphicsApi = 'DirectX 10';
  } else if (detectedDlls.includes('d3d9.dll') || lowerText.includes('d3d9.dll')) {
    graphicsApi = 'DirectX 9';
  } else if (
    detectedDlls.includes('d3d8.dll') ||
    detectedDlls.includes('ddraw.dll') ||
    lowerText.includes('ddraw.dll')
  ) {
    graphicsApi = 'DirectX / DirectDraw';
  } else if (detectedDlls.includes('opengl32.dll') || lowerText.includes('opengl32.dll')) {
    graphicsApi = 'OpenGL';
  } else if (detectedDlls.includes('sdl2.dll') || detectedDlls.includes('sdl.dll')) {
    graphicsApi = 'SDL';
  }

  // Missing companion file checks when user uploaded only a single .exe
  const missingCompanions: string[] = [];
  const warnings: string[] = [];

  if (engine === 'unity') {
    if (!hasCompanion(/unityplayer\.dll$/i)) missingCompanions.push('UnityPlayer.dll');
    if (!hasCompanion(/_data\//i)) missingCompanions.push(`${cleanExeTitle(fileName)}_Data/`);
    if (!hasCompanion(/(?:gameassembly\.dll|monobleedingedge)/i)) {
      missingCompanions.push('MonoBleedingEdge/ or GameAssembly.dll');
    }
  } else if (engine === 'unreal') {
    if (!hasCompanion(/\.pak$/i)) missingCompanions.push('Content/Paks/*.pak');
    if (!hasCompanion(/engine\//i)) missingCompanions.push('Engine/ binaries & shaders');
  } else if (engine === 'godot' && !hasCompanion(/\.pck$/i) && sizeBytes < 120 * 1024 * 1024) {
    missingCompanions.push('game.pck');
  } else if (engine === 'gamemaker' && !hasCompanion(/data\.win$/i)) {
    missingCompanions.push('data.win');
  }

  let compatibility: CompatibilityLevel = 'experimental';
  let compatibilitySummary =
    'Runs in Boxedwine64 (Wine64 + x86/x64 WebAssembly emulator). Lightweight GUI, console, OpenGL, and portable apps work best.';

  if (isArm64) {
    compatibility = 'limited';
    compatibilitySummary =
      'ARM64 Windows binaries are not supported by the x86/x64 Boxedwine64 emulator.';
    warnings.push('Use an x86 (32-bit) or x86-64 (64-bit) build if available.');
  } else if (engine === 'unity' || engine === 'unreal') {
    compatibility = 'limited';
    compatibilitySummary =
      `${engineLabel} games use native Windows libraries${graphicsApi !== 'GDI / Console / Software' ? ` and ${graphicsApi}` : ''} plus large asset folders that exceed current browser Wine64/WebGL2 support. You can still try launching in Boxedwine64, upload the WebGL export (index.html), or search StudyMath for a web port.`;
    if (missingCompanions.length > 0) {
      warnings.push(
        `You uploaded only the launcher .exe — ${engineLabel} games require companion files (${missingCompanions.join(', ')}). Use "Import Game Folder" or drop a .zip.`
      );
    }
  } else if (graphicsApi === 'DirectX 12' || graphicsApi === 'DirectX 11' || graphicsApi === 'Vulkan') {
    compatibility = 'limited';
    compatibilitySummary =
      `Requires ${graphicsApi}, which is not yet hardware-accelerated in browser Wine64 (Boxedwine64 currently supports OpenGL/WebGL2 and basic Direct3D 9).`;
  } else if (isDotNet) {
    compatibility = 'limited';
    compatibilitySummary =
      '.NET / C# apps require the Windows .NET CLR runtime, which Boxedwine64 does not include yet.';
  } else if (engine === 'electron') {
    compatibility = 'limited';
    compatibilitySummary =
      'Electron apps embed a full Chromium engine and cannot run cleanly inside an in-browser Wine sandbox.';
  } else if (engine === 'installer') {
    compatibility = 'experimental';
    compatibilitySummary =
      'setup.exe installers can run inside Boxedwine64 and install into C:\\Apps, though heavy installers may be slow.';
  } else if (graphicsApi === 'DirectX 9' || graphicsApi === 'DirectX / DirectDraw') {
    compatibility = 'experimental';
    compatibilitySummary =
      `${graphicsApi} detected. Boxedwine64 translates D3D9 via wined3d to WebGL2 — simple demos work, though complex 3D games run slowly under CPU interpretation.`;
  } else if (sizeBytes > 256 * 1024 * 1024) {
    compatibility = 'limited';
    compatibilitySummary =
      'File exceeds Boxedwine64’s 256 MB single-EXE upload limit. Try a smaller portable build or zipped game under 256 MB.';
  }

  return {
    fileName,
    sizeBytes,
    format,
    formatLabel,
    architecture,
    subsystem,
    is64Bit: isPePlus,
    isDotNet,
    engine,
    engineLabel,
    graphicsApi,
    sections,
    detectedDlls,
    recommendedRunner: 'boxedwine64',
    compatibility,
    compatibilitySummary,
    missingCompanions,
    warnings,
    searchSuggestion,
  };
}

/**
 * Reads only the necessary binary window(s) of a File (never loads a multi-GB game into RAM)
 * and runs inspectExeBytes().
 */
export async function inspectExeFile(
  file: File,
  companionNames: string[] = []
): Promise<ExeInspectionResult> {
  if (file.size <= MAX_SCAN_BYTES) {
    const buf = await file.arrayBuffer();
    return inspectExeBytes(file.name, new Uint8Array(buf), file.size, companionNames);
  }
  const headBuf = new Uint8Array(await file.slice(0, HEAD_SCAN_BYTES).arrayBuffer());
  const tailBuf = new Uint8Array(
    await file.slice(Math.max(0, file.size - TAIL_SCAN_BYTES), file.size).arrayBuffer()
  );
  const combined = new Uint8Array(headBuf.byteLength + tailBuf.byteLength);
  combined.set(headBuf, 0);
  combined.set(tailBuf, headBuf.byteLength);
  return inspectExeBytes(file.name, combined, file.size, companionNames);
}

/**
 * Generates a DOSBox / js-dos v8 configuration file that mounts C:\ and auto-launches the EXE.
 */
export function buildDosBoxConfig(
  entryExePath: string,
  options: { args?: string; cycles?: 'auto' | 'max' | number; memsize?: number } = {}
): string {
  const normalized = entryExePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = normalized.split('/').filter(Boolean);
  const exeName = parts.pop() || 'GAME.EXE';
  const dirParts = parts;
  const cdLines = dirParts.map((d) => `cd ${d}`);
  const extraArgs = options.args?.trim() ? ` ${options.args.trim()}` : '';
  const cycles = options.cycles ?? 'auto';
  const memsize = options.memsize ?? 32;

  return `[dosbox]
memsize=${memsize}

[cpu]
core=auto
cputype=auto
cycles=${cycles}

[render]
frameskip=0
aspect=false

[mixer]
rate=44100
blocksize=512
prebuffer=20

[sblaster]
sbtype=sb16
sbbase=220
irq=7
dma=1
hdma=5

[autoexec]
@echo off
mount c .
c:
${cdLines.join('\n')}
${exeName}${extraArgs}
`;
}
