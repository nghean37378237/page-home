/**
 * Pure TypeScript, zero-dependency PKZIP (STORED method 0) archive builder.
 * Ideal for bundling already-compressed PNG/JPEG collages instantaneously with zero quality loss.
 */

export interface ZipEntryInput {
  /** Path inside archive, e.g. "01_3-right-hero_2026-12-06.png" or "Bai_Viet_3x4/01_...png" */
  name: string;
  data: Uint8Array;
  lastModified?: Date;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function encodeDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

export function sanitizeZipEntryPath(rawPath: string): string {
  const parts = rawPath
    .replace(/\\/g, '/')
    .split('/')
    .map((seg) => seg.replace(/[<>:"|?*\x00-\x1f]+/g, '_').trim())
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..');
  return parts.length > 0 ? parts.join('/') : 'image.png';
}

export function buildBatchEntryFilename(
  index1Based: number,
  presetId: string,
  dateStr: string,
  folderPrefix?: string
): string {
  const padded = String(Math.max(1, index1Based)).padStart(2, '0');
  const safePreset = (presetId || 'mau').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const safeDate = (dateStr || 'export').replace(/[^0-9-]+/g, '');
  const baseName = `${padded}_${safePreset}_${safeDate}.png`;
  return folderPrefix ? sanitizeZipEntryPath(`${folderPrefix}/${baseName}`) : baseName;
}

export function buildBatchZipFilename(
  scope: 'post' | 'story' | 'all',
  count: number,
  dateStr: string
): string {
  const safeDate = (dateStr || new Date().toISOString().slice(0, 10)).replace(/[^0-9-]+/g, '');
  if (scope === 'post') {
    return `Bo_${count}_Anh_Bai_Viet_${safeDate}.zip`;
  }
  if (scope === 'story') {
    return `Bo_${count}_Anh_Story_${safeDate}.zip`;
  }
  return `Bo_Tat_Ca_${count}_Mau_Anh_${safeDate}.zip`;
}

/**
 * Encodes all entries into a standard PKZIP Uint8Array buffer (STORED method 0, UTF-8 names).
 */
export function buildZipBytes(entries: ZipEntryInput[]): Uint8Array {
  const textEncoder = new TextEncoder();
  const seenNames = new Map<string, number>();

  const prepared = entries.map((entry) => {
    let cleanName = sanitizeZipEntryPath(entry.name);
    const prevCount = seenNames.get(cleanName) || 0;
    seenNames.set(cleanName, prevCount + 1);
    if (prevCount > 0) {
      const dotIdx = cleanName.lastIndexOf('.');
      cleanName =
        dotIdx > 0
          ? `${cleanName.slice(0, dotIdx)}_${prevCount + 1}${cleanName.slice(dotIdx)}`
          : `${cleanName}_${prevCount + 1}`;
    }

    const nameBytes = textEncoder.encode(cleanName);
    const data = entry.data;
    const crc = computeCrc32(data);
    const { dosTime, dosDate } = encodeDosDateTime(entry.lastModified || new Date());

    return { nameBytes, data, crc, dosTime, dosDate, localHeaderOffset: 0 };
  });

  let totalLocalSize = 0;
  let totalCentralSize = 0;
  for (const item of prepared) {
    item.localHeaderOffset = totalLocalSize;
    totalLocalSize += 30 + item.nameBytes.length + item.data.length;
    totalCentralSize += 46 + item.nameBytes.length;
  }

  const eocdSize = 22;
  const out = new Uint8Array(totalLocalSize + totalCentralSize + eocdSize);
  const view = new DataView(out.buffer);
  let offset = 0;

  // 1. Local file headers + raw payloads
  for (const item of prepared) {
    view.setUint32(offset, 0x04034b50, true); // Local file header signature
    view.setUint16(offset + 4, 20, true); // Version needed to extract (2.0)
    view.setUint16(offset + 6, 0x0800, true); // UTF-8 filename flag
    view.setUint16(offset + 8, 0, true); // Compression method: 0 (STORED)
    view.setUint16(offset + 10, item.dosTime, true);
    view.setUint16(offset + 12, item.dosDate, true);
    view.setUint32(offset + 14, item.crc, true);
    view.setUint32(offset + 18, item.data.length, true); // Compressed size
    view.setUint32(offset + 22, item.data.length, true); // Uncompressed size
    view.setUint16(offset + 26, item.nameBytes.length, true);
    view.setUint16(offset + 28, 0, true); // Extra field length
    out.set(item.nameBytes, offset + 30);
    offset += 30 + item.nameBytes.length;
    out.set(item.data, offset);
    offset += item.data.length;
  }

  const centralDirOffset = offset;

  // 2. Central directory headers
  for (const item of prepared) {
    view.setUint32(offset, 0x02014b50, true); // Central directory signature
    view.setUint16(offset + 4, 20, true); // Version made by
    view.setUint16(offset + 6, 20, true); // Version needed
    view.setUint16(offset + 8, 0x0800, true); // UTF-8 flag
    view.setUint16(offset + 10, 0, true); // Compression: STORED
    view.setUint16(offset + 12, item.dosTime, true);
    view.setUint16(offset + 14, item.dosDate, true);
    view.setUint32(offset + 16, item.crc, true);
    view.setUint32(offset + 20, item.data.length, true);
    view.setUint32(offset + 24, item.data.length, true);
    view.setUint16(offset + 28, item.nameBytes.length, true);
    view.setUint16(offset + 30, 0, true); // Extra field length
    view.setUint16(offset + 32, 0, true); // File comment length
    view.setUint16(offset + 34, 0, true); // Disk number start
    view.setUint16(offset + 36, 0, true); // Internal file attributes
    view.setUint32(offset + 38, 0, true); // External file attributes
    view.setUint32(offset + 42, item.localHeaderOffset, true);
    out.set(item.nameBytes, offset + 46);
    offset += 46 + item.nameBytes.length;
  }

  // 3. End of central directory record (EOCD)
  view.setUint32(offset, 0x06054b50, true); // EOCD signature
  view.setUint16(offset + 4, 0, true); // Number of this disk
  view.setUint16(offset + 6, 0, true); // Disk with start of central directory
  view.setUint16(offset + 8, prepared.length, true); // Entries on this disk
  view.setUint16(offset + 10, prepared.length, true); // Total entries
  view.setUint32(offset + 12, totalCentralSize, true); // Size of central directory
  view.setUint32(offset + 16, centralDirOffset, true); // Offset of central directory
  view.setUint16(offset + 20, 0, true); // Comment length

  return out;
}

export function buildZipBlob(entries: ZipEntryInput[]): Blob {
  const bytes = buildZipBytes(entries);
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'application/zip' });
}
