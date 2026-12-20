/**
 * Pure TypeScript minimal ZIP builder (STORE / method 0 with standard CRC-32).
 * Used to package user-uploaded DOS .exe / .com / .bat files and .jsdos/dosbox.conf
 * into a valid .jsdos archive completely client-side with zero extra dependencies.
 */

export interface ZipEntryInput {
  name: string;
  data: Uint8Array;
}

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.byteLength; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeU16(view: DataView, offset: number, val: number): void {
  view.setUint16(offset, val & 0xffff, true);
}

function writeU32(view: DataView, offset: number, val: number): void {
  view.setUint32(offset, val >>> 0, true);
}

function sanitizeZipPath(raw: string): string {
  return raw
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .join('/');
}

export function buildZipArchive(entries: ZipEntryInput[]): Uint8Array {
  const encoder = new TextEncoder();
  const prepared = entries
    .map((entry) => {
      const safeName = sanitizeZipPath(entry.name);
      const nameBytes = encoder.encode(safeName);
      return {
        safeName,
        nameBytes,
        data: entry.data,
        crc: crc32(entry.data),
      };
    })
    .filter((e) => e.nameBytes.byteLength > 0);

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const item of prepared) {
    const localHeader = new Uint8Array(30 + item.nameBytes.byteLength);
    const lView = new DataView(localHeader.buffer);
    writeU32(lView, 0, 0x04034b50); // Local file header signature
    writeU16(lView, 4, 20); // Version needed (2.0)
    writeU16(lView, 6, 0x0800); // UTF-8 flag
    writeU16(lView, 8, 0); // Method: STORE (0)
    writeU16(lView, 10, 0); // Mod time
    writeU16(lView, 12, 0x5421); // Mod date
    writeU32(lView, 14, item.crc);
    writeU32(lView, 18, item.data.byteLength);
    writeU32(lView, 22, item.data.byteLength);
    writeU16(lView, 26, item.nameBytes.byteLength);
    writeU16(lView, 28, 0); // Extra len
    localHeader.set(item.nameBytes, 30);

    localParts.push(localHeader, item.data);

    const centralHeader = new Uint8Array(46 + item.nameBytes.byteLength);
    const cView = new DataView(centralHeader.buffer);
    writeU32(cView, 0, 0x02014b50); // Central dir header signature
    writeU16(cView, 4, 20); // Version made by
    writeU16(cView, 6, 20); // Version needed
    writeU16(cView, 8, 0x0800); // UTF-8 flag
    writeU16(cView, 10, 0); // Method: STORE (0)
    writeU16(cView, 12, 0); // Mod time
    writeU16(cView, 14, 0x5421); // Mod date
    writeU32(cView, 16, item.crc);
    writeU32(cView, 20, item.data.byteLength);
    writeU32(cView, 24, item.data.byteLength);
    writeU16(cView, 28, item.nameBytes.byteLength);
    writeU16(cView, 30, 0); // Extra len
    writeU16(cView, 32, 0); // Comment len
    writeU16(cView, 34, 0); // Disk number
    writeU16(cView, 36, 0); // Internal attrs
    writeU32(cView, 38, 0); // External attrs
    writeU32(cView, 42, offset); // Relative offset of local header
    centralHeader.set(item.nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.byteLength + item.data.byteLength;
  }

  let centralSize = 0;
  for (const part of centralParts) centralSize += part.byteLength;

  const endRecord = new Uint8Array(22);
  const eView = new DataView(endRecord.buffer);
  writeU32(eView, 0, 0x06054b50); // End of central directory signature
  writeU16(eView, 4, 0); // Disk number
  writeU16(eView, 6, 0); // Start disk
  writeU16(eView, 8, prepared.length);
  writeU16(eView, 10, prepared.length);
  writeU32(eView, 3 + 9, centralSize); // offset 12
  writeU32(eView, 16, offset); // Central dir start offset
  writeU16(eView, 20, 0); // Comment length

  const totalSize = offset + centralSize + endRecord.byteLength;
  const out = new Uint8Array(totalSize);
  let cursor = 0;
  for (const part of localParts) {
    out.set(part, cursor);
    cursor += part.byteLength;
  }
  for (const part of centralParts) {
    out.set(part, cursor);
    cursor += part.byteLength;
  }
  out.set(endRecord, cursor);
  return out;
}

export function buildJsDosBundle(
  dosBoxConf: string,
  files: ZipEntryInput[]
): Uint8Array {
  const encoder = new TextEncoder();
  return buildZipArchive([
    { name: '.jsdos/dosbox.conf', data: encoder.encode(dosBoxConf) },
    ...files,
  ]);
}
