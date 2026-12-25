const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const EOCD_MIN_SIZE = 22;
const MAX_COMMENT_SIZE = 65535;
export const DEFAULT_MAX_ENTRY_BYTES = 100 * 1024 * 1024;
export const DEFAULT_MAX_TOTAL_BYTES = 1024 * 1024 * 1024;
export const DEFAULT_MAX_ENTRIES = 50_000;

function decodeUtf8(bytes) {
  return new TextDecoder('utf-8').decode(bytes);
}

function isSafeEntryName(name) {
  if (!name) return false;
  if (name.includes('..')) return false;
  if (name.startsWith('/') || name.startsWith('\\')) return false;
  if (/^[a-zA-Z]:/.test(name)) return false;
  return true;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function findEndOfCentralDirectory(view, byteLength) {
  const minOffset = Math.max(0, byteLength - EOCD_MIN_SIZE - MAX_COMMENT_SIZE);
  for (let offset = byteLength - EOCD_MIN_SIZE; offset >= minOffset; offset -= 1) {
    if (view.getUint32(offset, true) === EOCD_SIGNATURE) {
      const commentLength = view.getUint16(offset + 20, true);
      if (commentLength === byteLength - (offset + EOCD_MIN_SIZE)) {
        return offset;
      }
    }
  }
  return -1;
}

async function inflateRaw(compressed, maxBytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot decompress DEFLATE entries.');
  }
  const stream = new Blob([compressed])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('ZIP entry exceeds maximum uncompressed size limit.');
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Minimal ZIP reader for .elbook packages.
 * @param {ArrayBuffer | Uint8Array} input
 * @param {{ maxEntryBytes?: number; maxTotalBytes?: number; maxEntries?: number }} [options]
 * @returns {Promise<Map<string, Uint8Array>>}
 */
export async function readZip(input, options = {}) {
  const maxEntryBytes =
    Number.isFinite(options.maxEntryBytes) && options.maxEntryBytes > 0
      ? options.maxEntryBytes
      : DEFAULT_MAX_ENTRY_BYTES;
  const maxTotalBytes =
    Number.isFinite(options.maxTotalBytes) && options.maxTotalBytes > 0
      ? options.maxTotalBytes
      : DEFAULT_MAX_TOTAL_BYTES;
  const maxEntries =
    Number.isFinite(options.maxEntries) && options.maxEntries > 0
      ? options.maxEntries
      : DEFAULT_MAX_ENTRIES;

  const arrayBuffer =
    input instanceof Uint8Array
      ? input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength)
      : input;
  if (!(arrayBuffer instanceof ArrayBuffer)) {
    throw new Error('readZip expects an ArrayBuffer or Uint8Array.');
  }
  const bytes = new Uint8Array(arrayBuffer);
  if (bytes.length < EOCD_MIN_SIZE) {
    throw new Error('Not a valid ZIP file (too small).');
  }
  const view = new DataView(arrayBuffer);

  const eocdOffset = findEndOfCentralDirectory(view, bytes.length);
  if (eocdOffset < 0) {
    throw new Error('Not a valid ZIP file (end of central directory not found).');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralDirSize = view.getUint32(eocdOffset + 12, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);

  if (
    totalEntries === 0xffff ||
    centralDirOffset === 0xffffffff ||
    centralDirSize === 0xffffffff
  ) {
    throw new Error('ZIP64 archives are not supported.');
  }
  if (totalEntries > maxEntries) {
    throw new Error('ZIP archive exceeds maximum entry count limit.');
  }
  const centralDirEnd = centralDirOffset + centralDirSize;
  if (centralDirEnd > eocdOffset) {
    throw new Error('Corrupt ZIP file (central directory out of bounds).');
  }

  const seenNames = new Set();
  const parsedEntries = [];
  const localRanges = [];
  let declaredTotalBytes = 0;
  let pointer = centralDirOffset;

  for (let i = 0; i < totalEntries; i += 1) {
    if (
      pointer + 46 > centralDirEnd ||
      view.getUint32(pointer, true) !== CENTRAL_DIRECTORY_SIGNATURE
    ) {
      throw new Error('Corrupt ZIP file (bad central directory entry).');
    }

    const flags = view.getUint16(pointer + 8, true);
    if ((flags & 0x0001) !== 0) {
      throw new Error('Encrypted ZIP entries are not supported.');
    }
    const method = view.getUint16(pointer + 10, true);
    const expectedCrc = view.getUint32(pointer + 16, true);
    const compressedSize = view.getUint32(pointer + 20, true);
    const uncompressedSize = view.getUint32(pointer + 24, true);
    const nameLength = view.getUint16(pointer + 28, true);
    const extraLength = view.getUint16(pointer + 30, true);
    const commentLength = view.getUint16(pointer + 32, true);
    const localHeaderOffset = view.getUint32(pointer + 42, true);

    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff
    ) {
      throw new Error('ZIP64 archives are not supported.');
    }
    if (uncompressedSize > maxEntryBytes) {
      throw new Error('ZIP entry exceeds maximum uncompressed size limit.');
    }
    declaredTotalBytes += uncompressedSize;
    if (declaredTotalBytes > maxTotalBytes) {
      throw new Error('ZIP archive exceeds maximum total uncompressed size limit.');
    }

    const nameStart = pointer + 46;
    const nameEnd = nameStart + nameLength;
    const nextPointer = nameEnd + extraLength + commentLength;
    if (nextPointer > centralDirEnd) {
      throw new Error('Corrupt ZIP file (entry out of central directory bounds).');
    }
    const name = decodeUtf8(bytes.subarray(nameStart, nameEnd));
    if (name.includes('..') || name.startsWith('/')) {
      throw new Error(`Unsafe path in ZIP entry: ${name}`);
    }
    if (!isSafeEntryName(name)) {
      throw new Error(`Invalid ZIP entry name: ${name}`);
    }
    if (seenNames.has(name)) {
      throw new Error(`Duplicate ZIP entry name: ${name}`);
    }
    seenNames.add(name);

    pointer = nextPointer;

    if (
      localHeaderOffset + 30 > centralDirOffset ||
      view.getUint32(localHeaderOffset, true) !== LOCAL_HEADER_SIGNATURE
    ) {
      throw new Error(`Corrupt ZIP file (bad local header for ${name}).`);
    }
    const localFlags = view.getUint16(localHeaderOffset + 6, true);
    if ((localFlags & 0x0001) !== 0) {
      throw new Error('Encrypted ZIP entries are not supported.');
    }
    const localNameLength = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLength = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > centralDirOffset) {
      throw new Error(`Corrupt ZIP file (data out of bounds for ${name}).`);
    }

    localRanges.push({ start: localHeaderOffset, end: dataEnd });
    parsedEntries.push({
      name,
      method,
      expectedCrc,
      compressedSize,
      uncompressedSize,
      dataStart,
      dataEnd,
    });
  }

  localRanges.sort((a, b) => a.start - b.start);
  for (let i = 1; i < localRanges.length; i += 1) {
    if (localRanges[i - 1].end > localRanges[i].start) {
      throw new Error('Corrupt ZIP file (overlapping local entries).');
    }
  }

  const entries = new Map();
  let totalExtracted = 0;

  for (const entry of parsedEntries) {
    const raw = bytes.subarray(entry.dataStart, entry.dataEnd);
    const remainingBudget = maxTotalBytes - totalExtracted;
    const entryBudget = Math.min(maxEntryBytes, remainingBudget);

    let data;
    if (entry.method === 0) {
      if (entry.compressedSize !== entry.uncompressedSize) {
        throw new Error(`Corrupt ZIP file (size mismatch for ${entry.name}).`);
      }
      if (raw.byteLength > entryBudget) {
        throw new Error('ZIP entry exceeds maximum uncompressed size limit.');
      }
      data = raw.slice();
    } else if (entry.method === 8) {
      try {
        data = await inflateRaw(raw, entryBudget);
      } catch (err) {
        throw new Error(
          `Could not decompress ZIP entry ${entry.name}: ${err && err.message ? err.message : err}`,
        );
      }
      if (data.byteLength !== entry.uncompressedSize) {
        throw new Error(`Corrupt ZIP file (size mismatch for ${entry.name}).`);
      }
    } else {
      throw new Error(`Unsupported ZIP compression method ${entry.method} for ${entry.name}.`);
    }

    totalExtracted += data.byteLength;
    if (totalExtracted > maxTotalBytes) {
      throw new Error('ZIP archive exceeds maximum total uncompressed size limit.');
    }

    if (crc32(data) !== entry.expectedCrc) {
      throw new Error(`Corrupt ZIP file (CRC mismatch for ${entry.name}).`);
    }

    entries.set(entry.name, data);
  }

  return entries;
}
