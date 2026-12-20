import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface CustomSoundRecord {
  id: string;
  title: string;
  category: string;
  username: string;
  userKey: string;
  taps: number;
  createdAt: string;
  audioFile: string;
  audioMime: string;
  previewFile: string | null;
  previewMime: string | null;
}

export interface CustomSoundPublic {
  id: string;
  source: 'custom';
  title: string;
  category: string;
  preview: string;
  username: string;
  userKey: string;
  taps: number;
  createdAt: string;
}

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), 'data');
const MAX_AUDIO_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_IMAGE_BYTES = 3 * 1024 * 1024; // 3 MB
const MAX_TITLE_LEN = 80;

const ALLOWED_AUDIO_MIMES = new Map<string, string>([
  ['audio/mpeg', '.mp3'],
  ['audio/mp3', '.mp3'],
  ['audio/wav', '.wav'],
  ['audio/x-wav', '.wav'],
  ['audio/wave', '.wav'],
  ['audio/ogg', '.ogg'],
  ['application/ogg', '.ogg'],
  ['audio/mp4', '.m4a'],
  ['audio/x-m4a', '.m4a'],
  ['audio/aac', '.aac'],
  ['audio/webm', '.webm'],
  ['audio/flac', '.flac'],
]);

const ALLOWED_IMAGE_MIMES = new Map<string, string>([
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['image/jpg', '.jpg'],
  ['image/webp', '.webp'],
]);

const ALLOWED_CATEGORIES = new Set([
  'memes',
  'games',
  'music',
  'movies',
  'sfx',
  'anime',
  'reactions',
  'viral',
  'custom',
]);

function detectAudioMimeFromMagic(buf: Buffer, declaredMime: string): string | null {
  if (buf.length < 4) return null;
  // ID3 tag (MP3)
  if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) return 'audio/mpeg';
  // MPEG audio frame sync (MP3 / ADTS AAC)
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) {
    if (declaredMime.includes('aac')) return 'audio/aac';
    return 'audio/mpeg';
  }
  // RIFF....WAVE (WAV)
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return 'audio/wav';
  }
  // OggS (OGG)
  if (buf.subarray(0, 4).toString('ascii') === 'OggS') return 'audio/ogg';
  // fLaC (FLAC)
  if (buf.subarray(0, 4).toString('ascii') === 'fLaC') return 'audio/flac';
  // MP4 / M4A (....ftyp)
  if (buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp') return 'audio/mp4';
  // EBML / WebM
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'audio/webm';
  return null;
}

function detectImageMimeFromMagic(buf: Buffer): string | null {
  if (buf.length < 4) return null;
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  // WEBP (RIFF....WEBP)
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function parseDataUrlOrBase64(input: unknown): { mime: string; buffer: Buffer } | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  const match = trimmed.match(/^data:([a-zA-Z0-9.+\-\/]+)(?:;[^,]*)?;base64,([A-Za-z0-9+/=\r\n]+)$/);
  if (!match) return null;

  const mime = match[1].toLowerCase();
  const base64 = match[2].replace(/\s+/g, '');
  try {
    const buffer = Buffer.from(base64, 'base64');
    if (buffer.length === 0) return null;
    return { mime, buffer };
  } catch {
    return null;
  }
}

export class SoundboardStore {
  private readonly metaPath: string;
  private readonly uploadsDir: string;
  private records: CustomSoundRecord[] = [];

  constructor(dataDir = DEFAULT_DATA_DIR) {
    this.metaPath = path.resolve(dataDir, 'soundboard-custom.json');
    this.uploadsDir = path.resolve(dataDir, 'soundboard-uploads');
    fs.mkdirSync(this.uploadsDir, { recursive: true, mode: 0o700 });
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.metaPath)) return;
      const raw = fs.readFileSync(this.metaPath, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return;

      const valid: CustomSoundRecord[] = [];
      for (const item of parsed) {
        if (!item || typeof item !== 'object') continue;
        const r = item as Record<string, unknown>;
        const id = typeof r.id === 'string' ? r.id : '';
        const audioFile = typeof r.audioFile === 'string' ? r.audioFile : '';
        if (!/^c_[a-zA-Z0-9_-]{8,40}$/.test(id)) continue;
        if (!this.resolveSafeUploadPath(audioFile)) continue;
        valid.push({
          id,
          title: String(r.title || 'Custom Sound').slice(0, MAX_TITLE_LEN),
          category: ALLOWED_CATEGORIES.has(String(r.category || '')) ? String(r.category) : 'custom',
          username: String(r.username || 'Player').slice(0, 40),
          userKey: String(r.userKey || ''),
          taps: Math.max(0, Number(r.taps || 0)),
          createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date().toISOString(),
          audioFile,
          audioMime: ALLOWED_AUDIO_MIMES.has(String(r.audioMime || ''))
            ? String(r.audioMime)
            : 'audio/mpeg',
          previewFile:
            typeof r.previewFile === 'string' && this.resolveSafeUploadPath(r.previewFile)
              ? r.previewFile
              : null,
          previewMime:
            typeof r.previewMime === 'string' && ALLOWED_IMAGE_MIMES.has(r.previewMime)
              ? r.previewMime
              : null,
        });
      }
      this.records = valid;
    } catch {
      this.records = [];
    }
  }

  private saveToDisk(): void {
    const dir = path.dirname(this.metaPath);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmpPath = `${this.metaPath}.tmp.${process.pid}`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.records, null, 2), { mode: 0o600 });
    fs.renameSync(tmpPath, this.metaPath);
  }

  private resolveSafeUploadPath(fileName: string): string | null {
    if (!fileName || fileName.includes('/') || fileName.includes('\\') || fileName.includes('..')) {
      return null;
    }
    const resolved = path.resolve(this.uploadsDir, fileName);
    if (!resolved.startsWith(this.uploadsDir + path.sep)) {
      return null;
    }
    return resolved;
  }

  private toPublic(rec: CustomSoundRecord): CustomSoundPublic {
    return {
      id: rec.id,
      source: 'custom',
      title: rec.title,
      category: rec.category,
      preview: rec.previewFile ? `/api/soundboard/custom/${encodeURIComponent(rec.id)}/preview` : '',
      username: rec.username,
      userKey: rec.userKey,
      taps: rec.taps,
      createdAt: rec.createdAt,
    };
  }

  public list(opts?: { category?: string; query?: string }): CustomSoundPublic[] {
    const cat = opts?.category ? opts.category.toLowerCase() : '';
    const q = opts?.query ? opts.query.trim().toLowerCase() : '';
    return this.records
      .filter((r) => {
        if (cat && r.category !== cat) return false;
        if (q && !r.title.toLowerCase().includes(q) && !r.username.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .map((r) => this.toPublic(r));
  }

  public create(opts: {
    title: unknown;
    category: unknown;
    audioDataUrl: unknown;
    imageDataUrl?: unknown;
    username: string;
    userKey: string;
  }): { ok: true; sound: CustomSoundPublic } | { ok: false; status: number; error: string } {
    const cleanTitle = String(opts.title || '')
      .replace(/[\r\n\t]+/g, ' ')
      .trim()
      .slice(0, MAX_TITLE_LEN);
    if (!cleanTitle) {
      return { ok: false, status: 400, error: 'Please enter a title for your sound.' };
    }

    const rawCategory = String(opts.category || 'custom').trim().toLowerCase();
    const category = ALLOWED_CATEGORIES.has(rawCategory) ? rawCategory : 'custom';

    const parsedAudio = parseDataUrlOrBase64(opts.audioDataUrl);
    if (!parsedAudio) {
      return { ok: false, status: 400, error: 'Please choose a valid audio file (MP3, WAV, OGG, M4A, AAC, FLAC, or WEBM).' };
    }
    if (parsedAudio.buffer.byteLength > MAX_AUDIO_BYTES) {
      return { ok: false, status: 413, error: 'Audio file is too large (15 MB max).' };
    }

    if (!ALLOWED_AUDIO_MIMES.has(parsedAudio.mime)) {
      return { ok: false, status: 415, error: 'Unsupported audio format.' };
    }

    const detectedMime = detectAudioMimeFromMagic(parsedAudio.buffer, parsedAudio.mime);
    if (!detectedMime) {
      return {
        ok: false,
        status: 415,
        error: 'Audio file contents did not match a valid MP3, WAV, OGG, M4A, FLAC, or WEBM sound.',
      };
    }
    const audioExt = ALLOWED_AUDIO_MIMES.get(detectedMime) || '.mp3';

    let previewFile: string | null = null;
    let previewMime: string | null = null;
    let previewBuf: Buffer | null = null;

    if (opts.imageDataUrl !== undefined && opts.imageDataUrl !== null && String(opts.imageDataUrl).trim() !== '') {
      const parsedImg = parseDataUrlOrBase64(opts.imageDataUrl);
      if (!parsedImg) {
        return { ok: false, status: 400, error: 'Cover image must be a PNG, JPG, or WebP.' };
      }
      if (parsedImg.buffer.byteLength > MAX_IMAGE_BYTES) {
        return { ok: false, status: 413, error: 'Cover image is too large (3 MB max).' };
      }
      const detectedImg = detectImageMimeFromMagic(parsedImg.buffer);
      if (!detectedImg) {
        return { ok: false, status: 415, error: 'Cover image must be a valid PNG, JPEG, or WebP.' };
      }
      previewMime = detectedImg;
      previewBuf = parsedImg.buffer;
    }

    const id = `c_${crypto.randomBytes(8).toString('hex')}`;
    const audioFile = `${id}${audioExt}`;
    const audioDiskPath = this.resolveSafeUploadPath(audioFile);
    if (!audioDiskPath) {
      return { ok: false, status: 500, error: 'Invalid upload storage path.' };
    }
    fs.writeFileSync(audioDiskPath, parsedAudio.buffer, { mode: 0o600 });

    if (previewBuf && previewMime) {
      const imgExt = ALLOWED_IMAGE_MIMES.get(previewMime) || '.png';
      previewFile = `${id}_cover${imgExt}`;
      const imgDiskPath = this.resolveSafeUploadPath(previewFile);
      if (imgDiskPath) {
        fs.writeFileSync(imgDiskPath, previewBuf, { mode: 0o600 });
      } else {
        previewFile = null;
        previewMime = null;
      }
    }

    const record: CustomSoundRecord = {
      id,
      title: cleanTitle,
      category,
      username: String(opts.username || 'Player').slice(0, 40),
      userKey: String(opts.userKey || ''),
      taps: 0,
      createdAt: new Date().toISOString(),
      audioFile,
      audioMime: detectedMime,
      previewFile,
      previewMime,
    };

    this.records.unshift(record);
    this.saveToDisk();
    return { ok: true, sound: this.toPublic(record) };
  }

  public getAudioFile(id: string): { path: string; mime: string } | null {
    const rec = this.records.find((r) => r.id === id);
    if (!rec) return null;
    const diskPath = this.resolveSafeUploadPath(rec.audioFile);
    if (!diskPath || !fs.existsSync(diskPath)) return null;
    return { path: diskPath, mime: rec.audioMime };
  }

  public getPreviewFile(id: string): { path: string; mime: string } | null {
    const rec = this.records.find((r) => r.id === id);
    if (!rec || !rec.previewFile || !rec.previewMime) return null;
    const diskPath = this.resolveSafeUploadPath(rec.previewFile);
    if (!diskPath || !fs.existsSync(diskPath)) return null;
    return { path: diskPath, mime: rec.previewMime };
  }

  public recordTap(id: string): number | null {
    const rec = this.records.find((r) => r.id === id);
    if (!rec) return null;
    rec.taps = (rec.taps || 0) + 1;
    this.saveToDisk();
    return rec.taps;
  }

  public delete(
    id: string,
    actorUserKey: string,
    isOwner: boolean
  ): { ok: true } | { ok: false; status: number; error: string } {
    const idx = this.records.findIndex((r) => r.id === id);
    if (idx === -1) {
      return { ok: false, status: 404, error: 'Sound not found.' };
    }
    const rec = this.records[idx];
    if (!isOwner && rec.userKey !== actorUserKey) {
      return { ok: false, status: 403, error: 'You can only delete sounds you uploaded.' };
    }

    this.records.splice(idx, 1);
    this.saveToDisk();

    const audioPath = this.resolveSafeUploadPath(rec.audioFile);
    if (audioPath && fs.existsSync(audioPath)) {
      try {
        fs.unlinkSync(audioPath);
      } catch {
        // ignore
      }
    }
    if (rec.previewFile) {
      const previewPath = this.resolveSafeUploadPath(rec.previewFile);
      if (previewPath && fs.existsSync(previewPath)) {
        try {
          fs.unlinkSync(previewPath);
        } catch {
          // ignore
        }
      }
    }

    return { ok: true };
  }
}
