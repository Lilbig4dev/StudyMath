export type ConsoleCoreId =
  | 'psx'
  | 'psp'
  | 'ps2'
  | 'ps3'
  | 'xbox360'
  | 'xbox'
  | 'dolphin'
  | '3ds'
  | 'switch'
  | 'vita'
  | 'n64'
  | 'nds'
  | 'gba'
  | 'gb'
  | 'snes'
  | 'nes'
  | 'vb'
  | 'segaMD'
  | 'segaCD'
  | 'sega32x'
  | 'segaSaturn'
  | 'segaMS'
  | 'segaGG'
  | 'dreamcast'
  | '3do'
  | 'pce'
  | 'pcfx'
  | 'atari7800'
  | 'atari5200'
  | 'atari2600'
  | 'jaguar'
  | 'lynx'
  | 'ws'
  | 'ngp'
  | 'coleco'
  | 'arcade'
  | 'mame'
  | 'dos'
  | 'amiga'
  | 'c64';

export type ConsoleEngineKind = 'emulatorjs' | 'web-tool' | 'desktop-only';

export type ControllerLayoutKind =
  | 'playstation'
  | 'xbox'
  | 'nintendo64'
  | 'nintendo4'
  | 'nintendo2'
  | 'sega6';

export type DeviceControlMode = 'mobile' | 'pc';
export type PcKeyScheme = 'arrows' | 'wasd';

export interface ConsoleDefinition {
  id: ConsoleCoreId;
  name: string;
  shortName: string;
  engine: ConsoleEngineKind;
  extensions: string[];
  layout: ControllerLayoutKind;
  requiresThreads?: boolean;
  toolUrl?: string;
  toolLabel?: string;
  nativeAppName?: string;
  notes?: string;
}

export const CONSOLE_DEFINITIONS: ConsoleDefinition[] = [
  {
    id: 'psx',
    name: 'PlayStation (PS1)',
    shortName: 'PS1',
    engine: 'emulatorjs',
    extensions: ['.iso', '.bin', '.cue', '.chd', '.pbp', '.img', '.mdf'],
    layout: 'playstation',
    notes: 'Supports .iso, .bin/.cue, .chd, and .pbp PS1 games directly in-browser.',
  },
  {
    id: 'psp',
    name: 'PlayStation Portable (PSP)',
    shortName: 'PSP',
    engine: 'emulatorjs',
    extensions: ['.iso', '.cso'],
    layout: 'playstation',
    requiresThreads: true,
    notes: 'Runs via WebAssembly PPSSPP (click Threaded Tab if prompted for threads).',
  },
  {
    id: 'ps2',
    name: 'PlayStation 2 (PS2)',
    shortName: 'PS2',
    engine: 'web-tool',
    extensions: ['.iso', '.bin', '.cue', '.chd', '.cso', '.isz'],
    layout: 'playstation',
    toolUrl: '/host/truffled/tools/playjs/index.html',
    toolLabel: 'Play!.js PS2 Engine',
    notes: 'Runs in browser WebAssembly via Play!.js — load your PS2 disc image directly inside Play!.js.',
  },
  {
    id: 'dolphin',
    name: 'Nintendo GameCube / Wii',
    shortName: 'GameCube / Wii',
    engine: 'web-tool',
    extensions: ['.iso', '.gcm', '.rvz', '.wbfs', '.wad', '.ciso'],
    layout: 'nintendo4',
    requiresThreads: true,
    toolUrl: '/host/truffled/tools/dolphin/index.html',
    toolLabel: 'Dolphin WASM',
    notes: 'Open in Threaded Dolphin Tab (uses SharedArrayBuffer) to boot GameCube and Wii discs.',
  },
  {
    id: '3ds',
    name: 'Nintendo 3DS',
    shortName: '3DS',
    engine: 'web-tool',
    extensions: ['.3ds', '.cci', '.zcci', '.cia'],
    layout: 'nintendo4',
    requiresThreads: true,
    toolUrl: '/host/truffled/tools/axa/index.html',
    toolLabel: 'Azahar 3DS WASM',
    notes: 'Open in Threaded Azahar Tab (uses SharedArrayBuffer) to run .3ds / .cci / .zcci ROMs.',
  },
  {
    id: 'switch',
    name: 'Nintendo Switch',
    shortName: 'Switch',
    engine: 'web-tool',
    extensions: ['.nsp', '.xci', '.nro'],
    layout: 'nintendo4',
    requiresThreads: true,
    toolUrl: '/host/truffled/tools/eden/index.html',
    toolLabel: 'Eden Switch WASM',
    notes: 'Open in Threaded Eden Tab (requires SharedArrayBuffer & WebGL2/WebGPU).',
  },
  {
    id: 'vita',
    name: 'PlayStation Vita',
    shortName: 'PS Vita',
    engine: 'web-tool',
    extensions: ['.vpk'],
    layout: 'playstation',
    requiresThreads: true,
    toolUrl: '/host/truffled/tools/vita3k/Vita3K.html',
    toolLabel: 'Vita3K WASM',
    notes: 'Open in Threaded Vita3K Tab (requires SharedArrayBuffer) to run .vpk packages.',
  },
  {
    id: 'n64',
    name: 'Nintendo 64',
    shortName: 'N64',
    engine: 'emulatorjs',
    extensions: ['.n64', '.z64', '.v64'],
    layout: 'nintendo64',
  },
  {
    id: 'nds',
    name: 'Nintendo DS',
    shortName: 'NDS',
    engine: 'emulatorjs',
    extensions: ['.nds'],
    layout: 'nintendo4',
  },
  {
    id: 'gba',
    name: 'Game Boy Advance',
    shortName: 'GBA',
    engine: 'emulatorjs',
    extensions: ['.gba'],
    layout: 'nintendo4',
  },
  {
    id: 'gb',
    name: 'Game Boy / Color',
    shortName: 'GB / GBC',
    engine: 'emulatorjs',
    extensions: ['.gb', '.gbc'],
    layout: 'nintendo2',
  },
  {
    id: 'snes',
    name: 'Super Nintendo (SNES)',
    shortName: 'SNES',
    engine: 'emulatorjs',
    extensions: ['.sfc', '.smc'],
    layout: 'nintendo4',
  },
  {
    id: 'nes',
    name: 'Nintendo Entertainment System (NES)',
    shortName: 'NES',
    engine: 'emulatorjs',
    extensions: ['.nes', '.fds'],
    layout: 'nintendo2',
  },
  {
    id: 'vb',
    name: 'Nintendo Virtual Boy',
    shortName: 'Virtual Boy',
    engine: 'emulatorjs',
    extensions: ['.vb', '.vboy'],
    layout: 'nintendo4',
  },
  {
    id: 'segaMD',
    name: 'Sega Genesis / Mega Drive',
    shortName: 'Genesis',
    engine: 'emulatorjs',
    extensions: ['.md', '.gen', '.smd'],
    layout: 'sega6',
  },
  {
    id: 'segaCD',
    name: 'Sega CD / Mega-CD',
    shortName: 'Sega CD',
    engine: 'emulatorjs',
    extensions: ['.iso', '.bin', '.cue', '.chd'],
    layout: 'sega6',
  },
  {
    id: 'sega32x',
    name: 'Sega 32X',
    shortName: 'Sega 32X',
    engine: 'emulatorjs',
    extensions: ['.32x'],
    layout: 'sega6',
  },
  {
    id: 'segaSaturn',
    name: 'Sega Saturn',
    shortName: 'Saturn',
    engine: 'emulatorjs',
    extensions: ['.iso', '.bin', '.cue', '.chd'],
    layout: 'sega6',
  },
  {
    id: 'segaMS',
    name: 'Sega Master System',
    shortName: 'Master System',
    engine: 'emulatorjs',
    extensions: ['.sms'],
    layout: 'nintendo2',
  },
  {
    id: 'segaGG',
    name: 'Sega Game Gear',
    shortName: 'Game Gear',
    engine: 'emulatorjs',
    extensions: ['.gg'],
    layout: 'nintendo2',
  },
  {
    id: '3do',
    name: '3DO Interactive',
    shortName: '3DO',
    engine: 'emulatorjs',
    extensions: ['.iso', '.bin', '.cue', '.chd'],
    layout: 'playstation',
  },
  {
    id: 'pce',
    name: 'TurboGrafx-16 / PC Engine',
    shortName: 'PC Engine',
    engine: 'emulatorjs',
    extensions: ['.pce', '.cue', '.chd', '.sgx'],
    layout: 'nintendo2',
  },
  {
    id: 'pcfx',
    name: 'NEC PC-FX',
    shortName: 'PC-FX',
    engine: 'emulatorjs',
    extensions: ['.cue', '.chd', '.toc'],
    layout: 'sega6',
  },
  {
    id: 'atari7800',
    name: 'Atari 7800',
    shortName: 'Atari 7800',
    engine: 'emulatorjs',
    extensions: ['.a78'],
    layout: 'nintendo2',
  },
  {
    id: 'atari5200',
    name: 'Atari 5200',
    shortName: 'Atari 5200',
    engine: 'emulatorjs',
    extensions: ['.a52'],
    layout: 'nintendo2',
  },
  {
    id: 'atari2600',
    name: 'Atari 2600',
    shortName: 'Atari 2600',
    engine: 'emulatorjs',
    extensions: ['.a26'],
    layout: 'nintendo2',
  },
  {
    id: 'jaguar',
    name: 'Atari Jaguar',
    shortName: 'Jaguar',
    engine: 'emulatorjs',
    extensions: ['.j64', '.jag'],
    layout: 'sega6',
  },
  {
    id: 'lynx',
    name: 'Atari Lynx',
    shortName: 'Lynx',
    engine: 'emulatorjs',
    extensions: ['.lnx'],
    layout: 'nintendo2',
  },
  {
    id: 'ws',
    name: 'Bandai WonderSwan / Color',
    shortName: 'WonderSwan',
    engine: 'emulatorjs',
    extensions: ['.ws', '.wsc'],
    layout: 'nintendo4',
  },
  {
    id: 'ngp',
    name: 'Neo Geo Pocket / Color',
    shortName: 'NGP',
    engine: 'emulatorjs',
    extensions: ['.ngp', '.ngc'],
    layout: 'nintendo2',
  },
  {
    id: 'coleco',
    name: 'ColecoVision',
    shortName: 'ColecoVision',
    engine: 'emulatorjs',
    extensions: ['.col'],
    layout: 'nintendo2',
  },
  {
    id: 'arcade',
    name: 'Arcade (FBNeo / CPS1 / CPS2 / Neo Geo)',
    shortName: 'Arcade FBNeo',
    engine: 'emulatorjs',
    extensions: ['.zip'],
    layout: 'sega6',
  },
  {
    id: 'mame',
    name: 'Arcade (MAME 2003+)',
    shortName: 'MAME',
    engine: 'emulatorjs',
    extensions: ['.zip'],
    layout: 'sega6',
  },
  {
    id: 'dos',
    name: 'MS-DOS PC Games',
    shortName: 'DOSBox',
    engine: 'emulatorjs',
    extensions: ['.dosz', '.exe', '.com', '.bat'],
    layout: 'nintendo4',
    requiresThreads: true,
  },
  {
    id: 'amiga',
    name: 'Commodore Amiga',
    shortName: 'Amiga',
    engine: 'emulatorjs',
    extensions: ['.adf', '.hdf', '.lha', '.dms'],
    layout: 'nintendo2',
  },
  {
    id: 'c64',
    name: 'Commodore 64',
    shortName: 'C64',
    engine: 'emulatorjs',
    extensions: ['.d64', '.t64', '.prg', '.crt'],
    layout: 'nintendo2',
  },
  {
    id: 'xbox360',
    name: 'Xbox 360 (Desktop Xenia Required)',
    shortName: 'Xbox 360',
    engine: 'desktop-only',
    extensions: ['.xex', '.god', '.xiso'],
    layout: 'xbox',
    nativeAppName: 'Xenia',
    notes:
      'Xbox 360 games require native desktop GPU/PowerPC translation (Xenia on Windows/Linux). No browser WebAssembly Xbox 360 runtime exists yet.',
  },
  {
    id: 'xbox',
    name: 'Original Xbox (Desktop xemu Required)',
    shortName: 'Xbox',
    engine: 'desktop-only',
    extensions: ['.xbe', '.xiso'],
    layout: 'xbox',
    nativeAppName: 'xemu',
    notes:
      'Original Xbox games require native x86/NV2A emulation via xemu on desktop. No browser WebAssembly Original Xbox runtime exists yet.',
  },
  {
    id: 'ps3',
    name: 'PlayStation 3 (Desktop RPCS3 Required)',
    shortName: 'PS3',
    engine: 'desktop-only',
    extensions: ['.pkg'],
    layout: 'playstation',
    nativeAppName: 'RPCS3',
    notes:
      'PlayStation 3 games require native Cell/RSX desktop emulation via RPCS3. No browser WebAssembly PS3 runtime exists yet.',
  },
  {
    id: 'dreamcast',
    name: 'Sega Dreamcast (Desktop Flycast Recommended)',
    shortName: 'Dreamcast',
    engine: 'desktop-only',
    extensions: ['.cdi', '.gdi'],
    layout: 'xbox',
    nativeAppName: 'Flycast',
    notes:
      'Dreamcast WebAssembly core is not hosted on the web CDN. Open .cdi/.gdi images with Flycast on desktop or mobile native.',
  },
];

export const ACCEPTED_CONSOLE_EXTENSIONS = Array.from(
  new Set(CONSOLE_DEFINITIONS.flatMap((c) => c.extensions))
).join(',');

export function getConsoleDefinition(id: ConsoleCoreId): ConsoleDefinition {
  return CONSOLE_DEFINITIONS.find((c) => c.id === id) || CONSOLE_DEFINITIONS[0];
}

export interface DetectedConsoleResult {
  core: ConsoleCoreId;
  confidence: 'header' | 'extension' | 'fallback';
  reason: string;
}

/**
 * Detects the best matching console core using binary header magic bytes
 * (first ~68KB covers ISO-9660 volume descriptors + XGD sector 32 + ROM headers)
 * plus file extension, size, and filename hints.
 */
export function detectConsoleFromFile(
  fileName: string,
  headerBytes?: Uint8Array | null,
  fileSizeBytes?: number
): DetectedConsoleResult {
  const lower = fileName.trim().toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  const ext = dotIdx >= 0 ? lower.slice(dotIdx) : '';

  // 1. Inspect binary disc / executable headers
  if (headerBytes && headerBytes.byteLength >= 16) {
    // Xbox 360 XEX2 executable at 0x0
    if (
      headerBytes[0] === 0x58 &&
      headerBytes[1] === 0x45 &&
      headerBytes[2] === 0x58 &&
      headerBytes[3] === 0x32
    ) {
      return {
        core: 'xbox360',
        confidence: 'header',
        reason: 'Detected Xbox 360 XEX2 executable header (requires Xenia on desktop PC).',
      };
    }

    // Original Xbox XBE executable at 0x0
    if (
      headerBytes[0] === 0x58 &&
      headerBytes[1] === 0x42 &&
      headerBytes[2] === 0x45 &&
      headerBytes[3] === 0x48
    ) {
      return {
        core: 'xbox',
        confidence: 'header',
        reason: 'Detected Original Xbox XBE executable header (requires xemu on desktop PC).',
      };
    }

    // GameCube magic at 0x1C: 0xC2339F3D
    if (
      headerBytes.byteLength >= 32 &&
      headerBytes[0x1c] === 0xc2 &&
      headerBytes[0x1d] === 0x33 &&
      headerBytes[0x1e] === 0x9f &&
      headerBytes[0x1f] === 0x3d
    ) {
      return {
        core: 'dolphin',
        confidence: 'header',
        reason: 'Detected Nintendo GameCube disc image header (runs in Dolphin WASM).',
      };
    }

    // Wii magic at 0x18: 0x5D1C9EA3
    if (
      headerBytes.byteLength >= 32 &&
      headerBytes[0x18] === 0x5d &&
      headerBytes[0x19] === 0x1c &&
      headerBytes[0x1a] === 0x9e &&
      headerBytes[0x1b] === 0xa3
    ) {
      return {
        core: 'dolphin',
        confidence: 'header',
        reason: 'Detected Nintendo Wii disc image header (runs in Dolphin WASM).',
      };
    }

    // Extract readable ASCII across header window (up to ~68KB to catch XGD at 0x10000 & ISO-9660 at 0x8000)
    const sliceLen = Math.min(headerBytes.byteLength, 0x11000);
    let ascii = '';
    for (let i = 0; i < sliceLen; i++) {
      const code = headerBytes[i];
      ascii += code >= 32 && code <= 126 ? String.fromCharCode(code) : ' ';
    }

    if (ascii.includes('MICROSOFT*XBOX*MEDIA')) {
      const looksLike360 =
        /(?:^|[^a-z0-9])(xbox ?360|x360|xb360|xgd2|xgd3)(?:$|[^a-z0-9])/.test(lower) ||
        (typeof fileSizeBytes === 'number' && fileSizeBytes > 4_800_000_000);
      return {
        core: looksLike360 ? 'xbox360' : 'xbox',
        confidence: 'header',
        reason: looksLike360
          ? 'Detected Xbox 360 disc media header (requires Xenia on desktop PC).'
          : 'Detected Xbox disc media header (Xbox 360 uses Xenia; Original Xbox uses xemu on desktop).',
      };
    }
    if (ascii.includes('PS3VOLUME') || ascii.includes('PlayStation3')) {
      return {
        core: 'ps3',
        confidence: 'header',
        reason: 'Detected PlayStation 3 disc header (requires RPCS3 on desktop PC).',
      };
    }
    if (
      ascii.includes('PSP GAME') ||
      ascii.includes('UMD VIDEO') ||
      ascii.includes('ULUS') ||
      ascii.includes('ULES') ||
      ascii.includes('NPJH')
    ) {
      return {
        core: 'psp',
        confidence: 'header',
        reason: 'Detected PlayStation Portable (PSP) UMD header.',
      };
    }
    if (ascii.includes('SEGA SEGASATURN')) {
      return {
        core: 'segaSaturn',
        confidence: 'header',
        reason: 'Detected Sega Saturn disc header.',
      };
    }
    if (ascii.includes('SEGA SEGAKATANA')) {
      return {
        core: 'dreamcast',
        confidence: 'header',
        reason: 'Detected Sega Dreamcast disc header.',
      };
    }
    if (ascii.includes('SEGADISCSYSTEM')) {
      return {
        core: 'segaCD',
        confidence: 'header',
        reason: 'Detected Sega CD disc header.',
      };
    }
    if (ascii.includes('SEGA 32X')) {
      return {
        core: 'sega32x',
        confidence: 'header',
        reason: 'Detected Sega 32X ROM header.',
      };
    }
    if (ascii.includes('PLAYSTATION')) {
      // DVD-sized PlayStation ISOs (>740MB) or PS2 keywords route to Play.js PS2
      if ((typeof fileSizeBytes === 'number' && fileSizeBytes > 740 * 1024 * 1024) || /\bps2\b/.test(lower)) {
        return {
          core: 'ps2',
          confidence: 'header',
          reason: 'Detected PlayStation 2 (PS2) DVD disc image.',
        };
      }
      return {
        core: 'psx',
        confidence: 'header',
        reason: 'Detected PlayStation (PS1) ISO-9660 disc header.',
      };
    }
  }

  // 2. Unambiguous file extensions
  if (ext === '.xex' || ext === '.god') {
    return { core: 'xbox360', confidence: 'extension', reason: 'Xbox 360 package/executable (requires Xenia on desktop PC).' };
  }
  if (ext === '.xbe') {
    return { core: 'xbox', confidence: 'extension', reason: 'Original Xbox executable (requires xemu on desktop PC).' };
  }
  if (ext === '.xiso') {
    return {
      core: /\b(360|x360)\b/.test(lower) ? 'xbox360' : 'xbox',
      confidence: 'extension',
      reason: 'Xbox XISO disc image (Xbox 360 uses Xenia; Original Xbox uses xemu on desktop).',
    };
  }
  if (ext === '.pkg') return { core: 'ps3', confidence: 'extension', reason: 'PlayStation 3 package (requires RPCS3 on desktop PC).' };
  if (ext === '.isz') return { core: 'ps2', confidence: 'extension', reason: 'PlayStation 2 compressed disc image.' };
  if (ext === '.cso') return { core: 'psp', confidence: 'extension', reason: 'CSO compressed PSP image.' };
  if (ext === '.pbp') return { core: 'psx', confidence: 'extension', reason: 'PlayStation EBOOT PBP.' };
  if (ext === '.rvz' || ext === '.wbfs' || ext === '.gcm' || ext === '.wad' || ext === '.ciso') {
    return { core: 'dolphin', confidence: 'extension', reason: 'Nintendo GameCube / Wii image (runs in Dolphin WASM).' };
  }
  if (ext === '.3ds' || ext === '.cci' || ext === '.zcci' || ext === '.cia') {
    return { core: '3ds', confidence: 'extension', reason: 'Nintendo 3DS ROM (runs in Azahar WASM).' };
  }
  if (ext === '.nsp' || ext === '.xci' || ext === '.nro') {
    return { core: 'switch', confidence: 'extension', reason: 'Nintendo Switch image (runs in Eden WASM).' };
  }
  if (ext === '.vpk') return { core: 'vita', confidence: 'extension', reason: 'PlayStation Vita package (runs in Vita3K WASM).' };
  if (ext === '.nds') return { core: 'nds', confidence: 'extension', reason: 'Nintendo DS ROM.' };
  if (ext === '.gba') return { core: 'gba', confidence: 'extension', reason: 'Game Boy Advance ROM.' };
  if (ext === '.gb' || ext === '.gbc') return { core: 'gb', confidence: 'extension', reason: 'Game Boy / Color ROM.' };
  if (ext === '.n64' || ext === '.z64' || ext === '.v64') return { core: 'n64', confidence: 'extension', reason: 'Nintendo 64 ROM.' };
  if (ext === '.sfc' || ext === '.smc') return { core: 'snes', confidence: 'extension', reason: 'Super Nintendo ROM.' };
  if (ext === '.nes' || ext === '.fds') return { core: 'nes', confidence: 'extension', reason: 'Nintendo NES ROM.' };
  if (ext === '.vb' || ext === '.vboy') return { core: 'vb', confidence: 'extension', reason: 'Nintendo Virtual Boy ROM.' };
  if (ext === '.32x') return { core: 'sega32x', confidence: 'extension', reason: 'Sega 32X ROM.' };
  if (ext === '.md' || ext === '.gen' || ext === '.smd') return { core: 'segaMD', confidence: 'extension', reason: 'Sega Genesis ROM.' };
  if (ext === '.sms') return { core: 'segaMS', confidence: 'extension', reason: 'Sega Master System ROM.' };
  if (ext === '.gg') return { core: 'segaGG', confidence: 'extension', reason: 'Sega Game Gear ROM.' };
  if (ext === '.pce' || ext === '.sgx') return { core: 'pce', confidence: 'extension', reason: 'TurboGrafx-16 / PC Engine ROM.' };
  if (ext === '.toc') return { core: 'pcfx', confidence: 'extension', reason: 'NEC PC-FX disc image.' };
  if (ext === '.a78') return { core: 'atari7800', confidence: 'extension', reason: 'Atari 7800 ROM.' };
  if (ext === '.a52') return { core: 'atari5200', confidence: 'extension', reason: 'Atari 5200 ROM.' };
  if (ext === '.a26') return { core: 'atari2600', confidence: 'extension', reason: 'Atari 2600 ROM.' };
  if (ext === '.j64' || ext === '.jag') return { core: 'jaguar', confidence: 'extension', reason: 'Atari Jaguar ROM.' };
  if (ext === '.lnx') return { core: 'lynx', confidence: 'extension', reason: 'Atari Lynx ROM.' };
  if (ext === '.ws' || ext === '.wsc') return { core: 'ws', confidence: 'extension', reason: 'Bandai WonderSwan ROM.' };
  if (ext === '.ngp' || ext === '.ngc') return { core: 'ngp', confidence: 'extension', reason: 'Neo Geo Pocket ROM.' };
  if (ext === '.col') return { core: 'coleco', confidence: 'extension', reason: 'ColecoVision ROM.' };
  if (ext === '.cdi' || ext === '.gdi') return { core: 'dreamcast', confidence: 'extension', reason: 'Sega Dreamcast disc image.' };
  if (ext === '.dosz' || ext === '.exe' || ext === '.com' || ext === '.bat') return { core: 'dos', confidence: 'extension', reason: 'MS-DOS package.' };
  if (ext === '.adf' || ext === '.hdf' || ext === '.lha' || ext === '.dms') return { core: 'amiga', confidence: 'extension', reason: 'Commodore Amiga disk image.' };
  if (ext === '.d64' || ext === '.t64' || ext === '.prg' || ext === '.crt') return { core: 'c64', confidence: 'extension', reason: 'Commodore 64 disk image.' };
  if (ext === '.zip') return { core: 'arcade', confidence: 'extension', reason: 'ZIP archive (switch between Arcade FBNeo / MAME if needed).' };

  // 3. Filename hints for ambiguous .iso / .bin / .cue / .chd
  if (/(?:^|[^a-z0-9])(xbox ?360|x360|xb360)(?:$|[^a-z0-9])/.test(lower)) {
    return { core: 'xbox360', confidence: 'extension', reason: 'Matched Xbox 360 from filename (requires Xenia on desktop PC).' };
  }
  if (/(?:^|[^a-z0-9])(xbox)(?:$|[^a-z0-9])/.test(lower)) {
    return { core: 'xbox', confidence: 'extension', reason: 'Matched Original Xbox from filename (requires xemu on desktop PC).' };
  }
  if (/(?:^|[^a-z0-9])(ps3|playstation ?3)(?:$|[^a-z0-9])/.test(lower)) {
    return { core: 'ps3', confidence: 'extension', reason: 'Matched PS3 from filename (requires RPCS3 on desktop PC).' };
  }
  if (/(?:^|[^a-z0-9])(ps2|playstation ?2)(?:$|[^a-z0-9])/.test(lower)) {
    return { core: 'ps2', confidence: 'extension', reason: 'Matched PlayStation 2 (PS2) from filename.' };
  }
  if (/(?:^|[^a-z0-9])(gamecube|wii|gc)(?:$|[^a-z0-9])/.test(lower)) {
    return { core: 'dolphin', confidence: 'extension', reason: 'Matched GameCube / Wii from filename (runs in Dolphin WASM).' };
  }
  if (/(?:^|[^a-z0-9])(psp|ppsspp|umd)(?:$|[^a-z0-9])/.test(lower)) {
    return { core: 'psp', confidence: 'extension', reason: 'Matched PSP hint from filename.' };
  }
  if (/(?:^|[^a-z0-9])(saturn)(?:$|[^a-z0-9])/.test(lower)) {
    return { core: 'segaSaturn', confidence: 'extension', reason: 'Matched Sega Saturn hint from filename.' };
  }
  if (/(?:^|[^a-z0-9])(sega ?cd|megacd)(?:$|[^a-z0-9])/.test(lower)) {
    return { core: 'segaCD', confidence: 'extension', reason: 'Matched Sega CD hint from filename.' };
  }
  if (/(?:^|[^a-z0-9])(dreamcast|dc)(?:$|[^a-z0-9])/.test(lower)) {
    return { core: 'dreamcast', confidence: 'extension', reason: 'Matched Dreamcast hint from filename.' };
  }
  if (/(?:^|[^a-z0-9])(3do)(?:$|[^a-z0-9])/.test(lower)) {
    return { core: '3do', confidence: 'extension', reason: 'Matched 3DO hint from filename.' };
  }

  return {
    core: 'psx',
    confidence: 'fallback',
    reason: 'Defaulted disc image to PlayStation (PS1) — switch console above if needed.',
  };
}

/**
 * Auto-detects whether the current browser is a Mobile/Touch device or Desktop PC.
 */
export function detectDeviceControlMode(env?: {
  userAgent?: string;
  maxTouchPoints?: number;
  coarsePointer?: boolean;
}): DeviceControlMode {
  const ua =
    env?.userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const touchPoints =
    env?.maxTouchPoints ??
    (typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0);
  const coarse =
    env?.coarsePointer ??
    (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : false);

  if (coarse && touchPoints > 0) return 'mobile';
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet/i.test(ua)) {
    return 'mobile';
  }
  return 'pc';
}

export interface KeyBindingSpec {
  id: number; // EmulatorJS / RetroArch input index
  label: string;
  key: string;
  code: string;
  keyCode: number;
  displayKey: string;
}

/**
 * Generates clean Player-1 keyboard bindings for EmulatorJS (both Arrows and WASD layouts)
 * plus matching KeyBindingSpec entries for UI legends and virtual touch button dispatch.
 */
export function getControlBindings(
  scheme: PcKeyScheme,
  layout: ControllerLayoutKind
): {
  ejsControls: Record<number, Record<number, { value: string; value2: string }>>;
  specs: KeyBindingSpec[];
} {
  const isWasd = scheme === 'wasd';

  const up = isWasd
    ? { ejsVal: 'w', key: 'w', code: 'KeyW', keyCode: 87, display: 'W' }
    : { ejsVal: 'up arrow', key: 'ArrowUp', code: 'ArrowUp', keyCode: 38, display: '↑' };
  const down = isWasd
    ? { ejsVal: 's', key: 's', code: 'KeyS', keyCode: 83, display: 'S' }
    : { ejsVal: 'down arrow', key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, display: '↓' };
  const left = isWasd
    ? { ejsVal: 'a', key: 'a', code: 'KeyA', keyCode: 65, display: 'A' }
    : { ejsVal: 'left arrow', key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37, display: '←' };
  const right = isWasd
    ? { ejsVal: 'd', key: 'd', code: 'KeyD', keyCode: 68, display: 'D' }
    : { ejsVal: 'right arrow', key: 'ArrowRight', code: 'ArrowRight', keyCode: 39, display: '→' };

  const btnBottom = isWasd
    ? { ejsVal: 'k', key: 'k', code: 'KeyK', keyCode: 75, display: 'K' }
    : { ejsVal: 'z', key: 'z', code: 'KeyZ', keyCode: 90, display: 'Z' };
  const btnRight = isWasd
    ? { ejsVal: 'l', key: 'l', code: 'KeyL', keyCode: 76, display: 'L' }
    : { ejsVal: 'x', key: 'x', code: 'KeyX', keyCode: 88, display: 'X' };
  const btnLeft = isWasd
    ? { ejsVal: 'j', key: 'j', code: 'KeyJ', keyCode: 74, display: 'J' }
    : { ejsVal: 'a', key: 'a', code: 'KeyA', keyCode: 65, display: 'A' };
  const btnTop = isWasd
    ? { ejsVal: 'i', key: 'i', code: 'KeyI', keyCode: 73, display: 'I' }
    : { ejsVal: 's', key: 's', code: 'KeyS', keyCode: 83, display: 'S' };

  const selectBtn = isWasd
    ? { ejsVal: 'shift', key: 'Shift', code: 'ShiftRight', keyCode: 16, display: 'Shift' }
    : { ejsVal: 'v', key: 'v', code: 'KeyV', keyCode: 86, display: 'V' };
  const startBtn = { ejsVal: 'enter', key: 'Enter', code: 'Enter', keyCode: 13, display: 'Enter' };

  const l1 = isWasd
    ? { ejsVal: 'u', key: 'u', code: 'KeyU', keyCode: 85, display: 'U' }
    : { ejsVal: 'q', key: 'q', code: 'KeyQ', keyCode: 81, display: 'Q' };
  const r1 = isWasd
    ? { ejsVal: 'o', key: 'o', code: 'KeyO', keyCode: 79, display: 'O' }
    : { ejsVal: 'e', key: 'e', code: 'KeyE', keyCode: 69, display: 'E' };
  const l2 = { ejsVal: 'tab', key: 'Tab', code: 'Tab', keyCode: 9, display: 'Tab' };
  const r2 = isWasd
    ? { ejsVal: 'p', key: 'p', code: 'KeyP', keyCode: 80, display: 'P' }
    : { ejsVal: 'r', key: 'r', code: 'KeyR', keyCode: 82, display: 'R' };

  const labels =
    layout === 'playstation'
      ? { bottom: 'Cross (✕)', right: 'Circle (○)', left: 'Square (□)', top: 'Triangle (△)', l1: 'L1', r1: 'R1', l2: 'L2', r2: 'R2' }
      : layout === 'xbox'
      ? { bottom: 'A', right: 'B', left: 'X', top: 'Y', l1: 'LB', r1: 'RB', l2: 'LT', r2: 'RT' }
      : layout === 'nintendo64'
      ? { bottom: 'A', right: 'B', left: 'C-Left', top: 'C-Up', l1: 'L', r1: 'R', l2: 'Z', r2: 'C-Right' }
      : layout === 'sega6'
      ? { bottom: 'B', right: 'C', left: 'A', top: 'X', l1: 'Y', r1: 'Z', l2: 'L', r2: 'R' }
      : layout === 'nintendo2'
      ? { bottom: 'B', right: 'A', left: 'Y', top: 'X', l1: 'L', r1: 'R', l2: 'L2', r2: 'R2' }
      : { bottom: 'B', right: 'A', left: 'Y', top: 'X', l1: 'L', r1: 'R', l2: 'ZL', r2: 'ZR' };

  const ejsControls = {
    0: {
      0: { value: btnRight.ejsVal, value2: 'BUTTON_2' },
      1: { value: btnTop.ejsVal, value2: 'BUTTON_4' },
      2: { value: selectBtn.ejsVal, value2: 'SELECT' },
      3: { value: startBtn.ejsVal, value2: 'START' },
      4: { value: up.ejsVal, value2: 'DPAD_UP' },
      5: { value: down.ejsVal, value2: 'DPAD_DOWN' },
      6: { value: left.ejsVal, value2: 'DPAD_LEFT' },
      7: { value: right.ejsVal, value2: 'DPAD_RIGHT' },
      8: { value: btnBottom.ejsVal, value2: 'BUTTON_1' },
      9: { value: btnLeft.ejsVal, value2: 'BUTTON_3' },
      10: { value: l1.ejsVal, value2: 'LEFT_TOP_SHOULDER' },
      11: { value: r1.ejsVal, value2: 'RIGHT_TOP_SHOULDER' },
      12: { value: l2.ejsVal, value2: 'LEFT_BOTTOM_SHOULDER' },
      13: { value: r2.ejsVal, value2: 'RIGHT_BOTTOM_SHOULDER' },
      14: { value: '', value2: 'LEFT_STICK' },
      15: { value: '', value2: 'RIGHT_STICK' },
      16: { value: 'h', value2: 'LEFT_STICK_X:+1' },
      17: { value: 'f', value2: 'LEFT_STICK_X:-1' },
      18: { value: 'g', value2: 'LEFT_STICK_Y:+1' },
      19: { value: 't', value2: 'LEFT_STICK_Y:-1' },
    },
    1: {},
    2: {},
    3: {},
  };

  const specs: KeyBindingSpec[] = [
    { id: 4, label: 'Up', key: up.key, code: up.code, keyCode: up.keyCode, displayKey: up.display },
    { id: 5, label: 'Down', key: down.key, code: down.code, keyCode: down.keyCode, displayKey: down.display },
    { id: 6, label: 'Left', key: left.key, code: left.code, keyCode: left.keyCode, displayKey: left.display },
    { id: 7, label: 'Right', key: right.key, code: right.code, keyCode: right.keyCode, displayKey: right.display },
    { id: 8, label: labels.bottom, key: btnBottom.key, code: btnBottom.code, keyCode: btnBottom.keyCode, displayKey: btnBottom.display },
    { id: 0, label: labels.right, key: btnRight.key, code: btnRight.code, keyCode: btnRight.keyCode, displayKey: btnRight.display },
    { id: 9, label: labels.left, key: btnLeft.key, code: btnLeft.code, keyCode: btnLeft.keyCode, displayKey: btnLeft.display },
    { id: 1, label: labels.top, key: btnTop.key, code: btnTop.code, keyCode: btnTop.keyCode, displayKey: btnTop.display },
    { id: 10, label: labels.l1, key: l1.key, code: l1.code, keyCode: l1.keyCode, displayKey: l1.display },
    { id: 11, label: labels.r1, key: r1.key, code: r1.code, keyCode: r1.keyCode, displayKey: r1.display },
    { id: 12, label: labels.l2, key: l2.key, code: l2.code, keyCode: l2.keyCode, displayKey: l2.display },
    { id: 13, label: labels.r2, key: r2.key, code: r2.code, keyCode: r2.keyCode, displayKey: r2.display },
    { id: 2, label: 'Select', key: selectBtn.key, code: selectBtn.code, keyCode: selectBtn.keyCode, displayKey: selectBtn.display },
    { id: 3, label: 'Start', key: startBtn.key, code: startBtn.code, keyCode: startBtn.keyCode, displayKey: startBtn.display },
  ];

  return { ejsControls, specs };
}
