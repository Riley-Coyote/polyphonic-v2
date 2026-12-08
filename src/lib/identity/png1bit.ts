/**
 * Pure-JS, zero-dependency, synchronous 1-bit indexed PLTE PNG encoder
 * (bitDepth=1, colorType=3) + PNG `tEXt` metadata chunk injector/reader.
 *
 * Uses pure-JS RFC 1950 / RFC 1951 zlib compression (fast LZ77 + fixed
 * Huffman coding with automatic fallback to uncompressed stored blocks) so
 * it runs synchronously in every browser and in Vitest/Node with zero
 * `node:zlib` and zero `Buffer` dependency.
 */

export type RgbTriplet = readonly [r: number, g: number, b: number];
export type Palette2 = readonly [ground: RgbTriplet, ink: RgbTriplet];

export interface PngTextChunkInput {
  keyword: string;
  text: string;
}

export interface ParsedPngChunk {
  type: string;
  offset: number;
  length: number;
  data: Uint8Array;
  crcValid: boolean;
}

export interface PngHeader {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
}

export interface ParsedPngTextChunk {
  type: 'tEXt' | 'iTXt';
  keyword: string;
  text: string;
}

export interface EncodeIndexed1BitPngOptions {
  width: number;
  height: number;
  bits: Uint8Array;
  palette?: Palette2;
  textChunks?: readonly PngTextChunkInput[];
}

export const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

export const DEFAULT_1BIT_PALETTE: Palette2 = Object.freeze([
  Object.freeze([8, 9, 11] as const), // #08090b
  Object.freeze([236, 235, 232] as const), // #ecebe8
]);

const MAX_OUTPUT_PIXELS = 4096 * 4096;
const MAX_STORED_BLOCK = 65535;
const ADLER_MOD = 65521;
const ADLER_NMAX = 5552;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let bit = 0; bit < 8; bit++) {
    c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return c >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function adler32(bytes: Uint8Array): number {
  let s1 = 1;
  let s2 = 0;
  let i = 0;
  const len = bytes.length;
  while (i < len) {
    const end = Math.min(i + ADLER_NMAX, len);
    for (; i < end; i++) {
      s1 += bytes[i];
      s2 += s1;
    }
    s1 %= ADLER_MOD;
    s2 %= ADLER_MOD;
  }
  return ((s2 << 16) | s1) >>> 0;
}

function writeU32BE(buf: Uint8Array, offset: number, value: number): void {
  buf[offset] = (value >>> 24) & 0xff;
  buf[offset + 1] = (value >>> 16) & 0xff;
  buf[offset + 2] = (value >>> 8) & 0xff;
  buf[offset + 3] = value & 0xff;
}

function readU32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] << 24) |
      (buf[offset + 1] << 16) |
      (buf[offset + 2] << 8) |
      buf[offset + 3]) >>>
    0
  );
}

function encodeLatin1(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 0xff;
  }
  return out;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

/* --------------------------------------------------------------------------
 * Pure-JS synchronous RFC 1950 / RFC 1951 zlib deflate
 * -------------------------------------------------------------------------- */

function reverseBits(value: number, bits: number): number {
  let v = value;
  let r = 0;
  for (let i = 0; i < bits; i++) {
    r = (r << 1) | (v & 1);
    v >>>= 1;
  }
  return r;
}

const FIXED_LIT_CODES = new Uint16Array(288);
const FIXED_LIT_LENGTHS = new Uint8Array(288);
for (let s = 0; s <= 143; s++) {
  FIXED_LIT_CODES[s] = reverseBits(0x30 + s, 8);
  FIXED_LIT_LENGTHS[s] = 8;
}
for (let s = 144; s <= 255; s++) {
  FIXED_LIT_CODES[s] = reverseBits(0x190 + (s - 144), 9);
  FIXED_LIT_LENGTHS[s] = 9;
}
for (let s = 256; s <= 279; s++) {
  FIXED_LIT_CODES[s] = reverseBits(s - 256, 7);
  FIXED_LIT_LENGTHS[s] = 7;
}
for (let s = 280; s <= 287; s++) {
  FIXED_LIT_CODES[s] = reverseBits(0xc0 + (s - 280), 8);
  FIXED_LIT_LENGTHS[s] = 8;
}

const FIXED_DIST_CODES = new Uint8Array(30);
for (let d = 0; d < 30; d++) {
  FIXED_DIST_CODES[d] = reverseBits(d, 5);
}

const LEN_BASE = new Uint16Array([
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59,
  67, 83, 99, 115, 131, 163, 195, 227, 258,
]);
const LEN_EXTRA = new Uint8Array([
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4,
  5, 5, 5, 5, 0,
]);

const DIST_BASE = new Uint16Array([
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513,
  769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
]);
const DIST_EXTRA = new Uint8Array([
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10,
  11, 11, 12, 12, 13, 13,
]);

function lengthCodeIndex(len: number): number {
  if (len === 258) return 28;
  for (let i = 27; i >= 0; i--) {
    if (len >= LEN_BASE[i]) return i;
  }
  return 0;
}

function distCodeIndex(dist: number): number {
  let lo = 0;
  let hi = 29;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (DIST_BASE[mid] <= dist) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Wrap raw bytes in an uncompressed RFC 1950 zlib stream using RFC 1951
 * stored blocks (BTYPE=00). Always succeeds synchronously in zero deps.
 */
export function deflateZlibStored(raw: Uint8Array): Uint8Array {
  const numBlocks = Math.max(1, Math.ceil(raw.length / MAX_STORED_BLOCK));
  const out = new Uint8Array(2 + raw.length + numBlocks * 5 + 4);
  // CMF=0x78 (deflate, 32K window), FLG=0x01 (check bits: 0x7801 % 31 === 0)
  out[0] = 0x78;
  out[1] = 0x01;

  let srcPos = 0;
  let dstPos = 2;
  for (let b = 0; b < numBlocks; b++) {
    const remaining = raw.length - srcPos;
    const blockLen = Math.min(remaining, MAX_STORED_BLOCK);
    const isFinal = b === numBlocks - 1 ? 1 : 0;
    const nlen = (~blockLen) & 0xffff;
    out[dstPos++] = isFinal; // BFINAL | (BTYPE=00 << 1)
    out[dstPos++] = blockLen & 0xff;
    out[dstPos++] = (blockLen >>> 8) & 0xff;
    out[dstPos++] = nlen & 0xff;
    out[dstPos++] = (nlen >>> 8) & 0xff;
    if (blockLen > 0) {
      out.set(raw.subarray(srcPos, srcPos + blockLen), dstPos);
      srcPos += blockLen;
      dstPos += blockLen;
    }
  }

  writeU32BE(out, dstPos, adler32(raw));
  return out;
}

/**
 * Synchronous RFC 1950 zlib compression using LZ77 hash chains + RFC 1951
 * fixed Huffman coding (`BTYPE=01`), automatically falling back to stored
 * blocks if the stream would expand beyond uncompressed size.
 */
export function deflateZlibSync(raw: Uint8Array): Uint8Array {
  const n = raw.length;
  if (n < 16) {
    return deflateZlibStored(raw);
  }

  const storedSize = 2 + n + Math.ceil(n / MAX_STORED_BLOCK) * 5 + 4;
  // Allocate headroom slightly above stored size; abort early to stored if exceeded.
  const cap = storedSize + 32;
  const out = new Uint8Array(cap);
  // CMF=0x78, FLG=0x5e (fast compression, 0x785e % 31 === 0)
  out[0] = 0x78;
  out[1] = 0x5e;

  let bytePos = 2;
  let bitBuf = 0;
  let bitCount = 0;
  let overflow = false;

  const pushBits = (val: number, count: number): void => {
    bitBuf |= val << bitCount;
    bitCount += count;
    while (bitCount >= 8) {
      if (bytePos + 4 >= storedSize) {
        overflow = true;
        return;
      }
      out[bytePos++] = bitBuf & 0xff;
      bitBuf >>>= 8;
      bitCount -= 8;
    }
  };

  // BFINAL = 1 (1 bit), BTYPE = 01 (fixed Huffman, 2 bits -> 0b01 -> combined 0b011 = 3)
  pushBits(3, 3);

  const HASH_BITS = 14;
  const HASH_SIZE = 1 << HASH_BITS;
  const HASH_MASK = HASH_SIZE - 1;
  const WINDOW = 32768;
  const WINDOW_MASK = WINDOW - 1;
  const MAX_CHAIN = 24;
  const MAX_MATCH = 258;

  const head = new Int32Array(HASH_SIZE).fill(-1);
  const prev = new Int32Array(WINDOW).fill(-1);

  const hash3 = (idx: number): number =>
    (((raw[idx] << 10) ^ (raw[idx + 1] << 5) ^ raw[idx + 2]) * 2654435761) >>> (32 - HASH_BITS);

  const insert = (idx: number): number => {
    const h = hash3(idx) & HASH_MASK;
    const p = head[h];
    prev[idx & WINDOW_MASK] = p;
    head[h] = idx;
    return p;
  };

  let i = 0;
  while (i < n && !overflow) {
    let bestLen = 0;
    let bestDist = 0;

    if (i + 2 < n) {
      let cand = insert(i);
      const minPos = Math.max(0, i - WINDOW);
      const maxLen = Math.min(MAX_MATCH, n - i);
      let chain = 0;
      while (cand >= minPos && chain++ < MAX_CHAIN) {
        if (
          raw[cand + bestLen] === raw[i + bestLen] &&
          raw[cand] === raw[i] &&
          raw[cand + 1] === raw[i + 1] &&
          raw[cand + 2] === raw[i + 2]
        ) {
          let mLen = 3;
          while (mLen < maxLen && raw[cand + mLen] === raw[i + mLen]) {
            mLen++;
          }
          if (mLen > bestLen) {
            bestLen = mLen;
            bestDist = i - cand;
            if (bestLen === maxLen) break;
          }
        }
        const nextCand = prev[cand & WINDOW_MASK];
        if (nextCand >= cand) break;
        cand = nextCand;
      }
    }

    if (bestLen >= 3) {
      const li = lengthCodeIndex(bestLen);
      const lSym = 257 + li;
      pushBits(FIXED_LIT_CODES[lSym], FIXED_LIT_LENGTHS[lSym]);
      if (LEN_EXTRA[li] > 0) {
        pushBits(bestLen - LEN_BASE[li], LEN_EXTRA[li]);
      }

      const di = distCodeIndex(bestDist);
      pushBits(FIXED_DIST_CODES[di], 5);
      if (DIST_EXTRA[di] > 0) {
        pushBits(bestDist - DIST_BASE[di], DIST_EXTRA[di]);
      }

      const endInsert = Math.min(i + bestLen, n - 2);
      for (let k = i + 1; k < endInsert; k++) {
        insert(k);
      }
      i += bestLen;
    } else {
      const lit = raw[i++];
      pushBits(FIXED_LIT_CODES[lit], FIXED_LIT_LENGTHS[lit]);
    }
  }

  // End-of-block symbol (256)
  if (!overflow) {
    pushBits(FIXED_LIT_CODES[256], FIXED_LIT_LENGTHS[256]);
    if (bitCount > 0) {
      if (bytePos + 4 >= storedSize) {
        overflow = true;
      } else {
        out[bytePos++] = bitBuf & 0xff;
      }
    }
  }

  if (overflow || bytePos + 4 >= storedSize) {
    return deflateZlibStored(raw);
  }

  writeU32BE(out, bytePos, adler32(raw));
  return out.subarray(0, bytePos + 4);
}

/* --------------------------------------------------------------------------
 * PNG chunk helpers & 1-bit PLTE encoder
 * -------------------------------------------------------------------------- */

export function pngChunk(type: string, data: Uint8Array | ArrayLike<number>): Uint8Array {
  if (typeof type !== 'string' || type.length !== 4) {
    throw new Error('PNG chunk type must be 4 ASCII characters');
  }
  const body = data instanceof Uint8Array ? data : new Uint8Array(data);
  const out = new Uint8Array(body.length + 12);
  writeU32BE(out, 0, body.length);
  out[4] = type.charCodeAt(0) & 0xff;
  out[5] = type.charCodeAt(1) & 0xff;
  out[6] = type.charCodeAt(2) & 0xff;
  out[7] = type.charCodeAt(3) & 0xff;
  out.set(body, 8);
  const crc = crc32(out.subarray(4, 8 + body.length));
  writeU32BE(out, 8 + body.length, crc);
  return out;
}

function buildTextChunk(keyword: string, text: string): Uint8Array {
  // PNG spec: keyword is 1..79 Latin-1 bytes without NUL
  const cleanKey = String(keyword || 'Comment')
    .split('\0')
    .join('')
    .trim()
    .slice(0, 79);
  const keyBytes = encodeLatin1(cleanKey || 'Comment');
  const valBytes = encodeLatin1(String(text ?? '').split('\0').join(''));
  const data = new Uint8Array(keyBytes.length + 1 + valBytes.length);
  data.set(keyBytes, 0);
  data[keyBytes.length] = 0;
  data.set(valBytes, keyBytes.length + 1);
  return pngChunk('tEXt', data);
}

function pack1BitScanlines(width: number, height: number, bits: Uint8Array): Uint8Array {
  const rowBytes = (width + 7) >> 3;
  const raw = new Uint8Array(height * (rowBytes + 1));
  for (let y = 0; y < height; y++) {
    const rowOff = y * (rowBytes + 1);
    raw[rowOff] = 0; // filter None
    const srcRow = y * width;
    for (let x = 0; x < width; x++) {
      if (bits[srcRow + x]) {
        raw[rowOff + 1 + (x >> 3)] |= 1 << (7 - (x & 7));
      }
    }
  }
  return raw;
}

function assembleIndexed1BitPng(
  width: number,
  height: number,
  palette: Palette2,
  compressed: Uint8Array,
  textChunks: readonly PngTextChunkInput[],
): Uint8Array {
  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, width);
  writeU32BE(ihdr, 4, height);
  ihdr[8] = 1; // 1-bit indexed
  ihdr[9] = 3; // PLTE palette

  const plte = new Uint8Array([
    palette[0][0] & 0xff,
    palette[0][1] & 0xff,
    palette[0][2] & 0xff,
    palette[1][0] & 0xff,
    palette[1][1] & 0xff,
    palette[1][2] & 0xff,
  ]);

  const parts: Uint8Array[] = [
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('PLTE', plte),
    pngChunk('IDAT', compressed),
    ...textChunks.map((t) => buildTextChunk(t.keyword, t.text)),
    pngChunk('IEND', new Uint8Array(0)),
  ];
  return concatBytes(parts);
}

/**
 * Synchronously encode a 1-bit indexed monochrome PNG (`colorType=3`, `bitDepth=1`,
 * 2-entry `PLTE`). Works identically in browsers and Node/Vitest without `node:zlib`.
 */
export function encodeIndexed1BitPNG({
  width,
  height,
  bits,
  palette = DEFAULT_1BIT_PALETTE,
  textChunks = [],
}: EncodeIndexed1BitPngOptions): Uint8Array {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height > MAX_OUTPUT_PIXELS ||
    bits.length !== width * height
  ) {
    throw new Error('Invalid 1-bit PNG dimensions');
  }
  const raw = pack1BitScanlines(width, height, bits);
  const compressed = deflateZlibSync(raw);
  return assembleIndexed1BitPng(width, height, palette, compressed, textChunks);
}

/**
 * Async variant using Web `CompressionStream('deflate')` when available,
 * falling back cleanly to synchronous pure-JS `deflateZlibSync`.
 */
export async function encodeIndexed1BitPNGAsync(
  opts: EncodeIndexed1BitPngOptions,
): Promise<Uint8Array> {
  const { width, height, bits, palette = DEFAULT_1BIT_PALETTE, textChunks = [] } = opts;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height > MAX_OUTPUT_PIXELS ||
    bits.length !== width * height
  ) {
    throw new Error('Invalid 1-bit PNG dimensions');
  }
  const raw = pack1BitScanlines(width, height, bits);
  if (typeof globalThis.CompressionStream === 'function') {
    try {
      const cs = new globalThis.CompressionStream('deflate');
      const writer = cs.writable.getWriter();
      const writePromise = writer.write(new Uint8Array(raw)).then(() => writer.close());
      const reader = cs.readable.getReader();
      const chunks: Uint8Array[] = [];
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) chunks.push(value);
      }
      await writePromise;
      return assembleIndexed1BitPng(width, height, palette, concatBytes(chunks), textChunks);
    } catch {
      // Fall through to synchronous pure-JS deflate
    }
  }
  return assembleIndexed1BitPng(width, height, palette, deflateZlibSync(raw), textChunks);
}

export function isPng(bytes: unknown): bytes is Uint8Array {
  if (!(bytes instanceof Uint8Array) || bytes.length < 8) return false;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

export function parsePngChunks(bytes: Uint8Array): ParsedPngChunk[] {
  if (!isPng(bytes)) throw new Error('Not a valid PNG byte buffer');
  const out: ParsedPngChunk[] = [];
  let i = 8;
  while (i + 12 <= bytes.length) {
    const length = readU32BE(bytes, i);
    const type = String.fromCharCode(
      bytes[i + 4],
      bytes[i + 5],
      bytes[i + 6],
      bytes[i + 7],
    );
    const dataStart = i + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > bytes.length) break;
    const storedCrc = readU32BE(bytes, dataEnd);
    const computedCrc = crc32(bytes.subarray(i + 4, dataEnd));
    out.push({
      type,
      offset: i,
      length,
      data: bytes.subarray(dataStart, dataEnd),
      crcValid: storedCrc === computedCrc,
    });
    i = dataEnd + 4;
    if (type === 'IEND') break;
  }
  return out;
}

export function readPngHeader(bytes: Uint8Array): PngHeader {
  const chunks = parsePngChunks(bytes);
  const ihdr = chunks.find((c) => c.type === 'IHDR');
  if (!ihdr || ihdr.length < 13) throw new Error('Missing PNG IHDR chunk');
  return {
    width: readU32BE(ihdr.data, 0),
    height: readU32BE(ihdr.data, 4),
    bitDepth: ihdr.data[8],
    colorType: ihdr.data[9],
  };
}

/**
 * Insert a standard uncompressed Latin-1 PNG `tEXt` chunk right before `IEND`.
 */
export function addTextChunk(pngBytes: Uint8Array, keyword: string, text: string): Uint8Array {
  const chunks = parsePngChunks(pngBytes);
  const iend = chunks.find((c) => c.type === 'IEND');
  if (!iend) throw new Error('PNG missing IEND chunk');
  const chunk = buildTextChunk(keyword, text);
  const out = new Uint8Array(pngBytes.length + chunk.length);
  out.set(pngBytes.subarray(0, iend.offset), 0);
  out.set(chunk, iend.offset);
  out.set(pngBytes.subarray(iend.offset), iend.offset + chunk.length);
  return out;
}

/**
 * Read all `tEXt` (and uncompressed `iTXt`) chunks from a PNG buffer.
 */
export function readTextChunks(pngBytes: Uint8Array): ParsedPngTextChunk[] {
  const utf8 = new TextDecoder('utf-8');
  const latin1 = new TextDecoder('latin1');
  return parsePngChunks(pngBytes)
    .filter((c) => c.type === 'tEXt' || c.type === 'iTXt')
    .map((c) => {
      const d = c.data;
      const nul = d.indexOf(0);
      const keyword = latin1.decode(d.subarray(0, nul));
      if (c.type === 'tEXt') {
        return { type: 'tEXt' as const, keyword, text: latin1.decode(d.subarray(nul + 1)) };
      }
      const compressed = d[nul + 1];
      let p = nul + 3;
      p = d.indexOf(0, p) + 1;
      p = d.indexOf(0, p) + 1;
      return {
        type: 'iTXt' as const,
        keyword,
        text: compressed ? '(compressed iTXt)' : utf8.decode(d.subarray(p)),
      };
    });
}
