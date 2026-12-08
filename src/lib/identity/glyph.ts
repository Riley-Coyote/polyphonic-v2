/**
 * Deterministic symmetric 7x7 identity glyph lattice generator,
 * 5x7 monochrome bitmap engraving font rasterizer, and FNV-1a 6-char
 * fingerprint helper.
 *
 * Byte-for-byte algorithmic port of `polyphonic-imessage/src/media/glyph.mjs`
 * so web cards and iMessage cards yield pixel-identical 7x7 glyphs.
 */

export type GlyphSymmetry = 'mirror' | 'rot2';

export interface IdentityGlyph {
  readonly cells: Uint8Array;
  readonly edge: number;
  readonly symmetry: GlyphSymmetry;
  readonly lit: number;
}

export interface StampGlyphOptions {
  x: number;
  y: number;
  size: number;
  corner?: number;
  value?: number;
  moat?: number;
  moatValue?: number;
}

export type TextAlign = 'left' | 'center' | 'right';

export interface DrawText5x7Options {
  x: number;
  y: number;
  scale?: number;
  tracking?: number;
  value?: number;
  align?: TextAlign;
  bold?: boolean;
}

export const GLYPH_N = 7;
export const AREA = GLYPH_N * GLYPH_N;
export const MIN_LIT = 17;
export const MAX_LIT = 23;
const MAX_LOOSE_ENDS = 4;
const P_MIN = 0.38;
const P_SPAN = 0.1;
const DRAW_CAP = 150_000;
const RELAXED_CAP = 40_000;

const inBounds = (x: number, y: number): boolean =>
  x >= 0 && y >= 0 && x < GLYPH_N && y < GLYPH_N;

function orbitsFor(symmetry: GlyphSymmetry): Int32Array[] {
  const partner = (x: number, y: number): [number, number] =>
    symmetry === 'mirror'
      ? [GLYPH_N - 1 - x, y]
      : [GLYPH_N - 1 - x, GLYPH_N - 1 - y];
  const claimed = new Uint8Array(AREA);
  const out: Int32Array[] = [];
  for (let y = 0; y < GLYPH_N; y++) {
    for (let x = 0; x < GLYPH_N; x++) {
      const here = y * GLYPH_N + x;
      if (claimed[here]) continue;
      const [px, py] = partner(x, y);
      const there = py * GLYPH_N + px;
      claimed[here] = 1;
      claimed[there] = 1;
      out.push(here === there ? Int32Array.of(here) : Int32Array.of(here, there));
    }
  }
  return out;
}

const ORBITS: Record<GlyphSymmetry, Int32Array[]> = {
  mirror: orbitsFor('mirror'),
  rot2: orbitsFor('rot2'),
};

function seeded(input: unknown): () => number {
  const str = String(input);
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

const scratch = new Uint8Array(AREA);
const visited = new Uint8Array(AREA);
const frontier = new Int32Array(AREA);

function rimsCovered(cells: Uint8Array): boolean {
  let top = 0;
  let bottom = 0;
  let left = 0;
  let right = 0;
  for (let i = 0; i < GLYPH_N; i++) {
    top |= cells[i];
    bottom |= cells[(GLYPH_N - 1) * GLYPH_N + i];
    left |= cells[i * GLYPH_N];
    right |= cells[i * GLYPH_N + GLYPH_N - 1];
  }
  return Boolean(top && bottom && left && right);
}

function noSolidQuad(cells: Uint8Array): boolean {
  for (let y = 0; y < GLYPH_N - 1; y++) {
    const row = y * GLYPH_N;
    for (let x = 0; x < GLYPH_N - 1; x++) {
      if (
        cells[row + x] &&
        cells[row + x + 1] &&
        cells[row + GLYPH_N + x] &&
        cells[row + GLYPH_N + x + 1]
      ) {
        return false;
      }
    }
  }
  return true;
}

function looseEndCount(cells: Uint8Array, stopAt = Number.MAX_SAFE_INTEGER): number {
  let ends = 0;
  for (let y = 0; y < GLYPH_N; y++) {
    for (let x = 0; x < GLYPH_N; x++) {
      const i = y * GLYPH_N + x;
      if (!cells[i]) continue;
      let degree = 0;
      if (x > 0 && cells[i - 1]) degree++;
      if (x < GLYPH_N - 1 && cells[i + 1]) degree++;
      if (y > 0 && cells[i - GLYPH_N]) degree++;
      if (y < GLYPH_N - 1 && cells[i + GLYPH_N]) degree++;
      if (degree === 1) {
        ends++;
        if (ends > stopAt) return ends;
      }
    }
  }
  return ends;
}

function isOnePiece(cells: Uint8Array, lit: number): boolean {
  let start = -1;
  for (let i = 0; i < AREA; i++) {
    if (cells[i]) {
      start = i;
      break;
    }
  }
  if (start < 0) return false;
  visited.fill(0);
  let top = 0;
  frontier[top++] = start;
  visited[start] = 1;
  let reached = 0;
  while (top) {
    const k = frontier[--top];
    reached++;
    const x = k % GLYPH_N;
    const y = (k / GLYPH_N) | 0;
    if (x > 0 && cells[k - 1] && !visited[k - 1]) {
      visited[k - 1] = 1;
      frontier[top++] = k - 1;
    }
    if (x < GLYPH_N - 1 && cells[k + 1] && !visited[k + 1]) {
      visited[k + 1] = 1;
      frontier[top++] = k + 1;
    }
    if (y > 0 && cells[k - GLYPH_N] && !visited[k - GLYPH_N]) {
      visited[k - GLYPH_N] = 1;
      frontier[top++] = k - GLYPH_N;
    }
    if (y < GLYPH_N - 1 && cells[k + GLYPH_N] && !visited[k + GLYPH_N]) {
      visited[k + GLYPH_N] = 1;
      frontier[top++] = k + GLYPH_N;
    }
  }
  return reached === lit;
}

function propose(orbits: Int32Array[], p: number, rnd: () => number): number {
  scratch.fill(0);
  let lit = 0;
  for (let i = 0; i < orbits.length; i++) {
    if (rnd() >= p) continue;
    const orbit = orbits[i];
    for (let k = 0; k < orbit.length; k++) scratch[orbit[k]] = 1;
    lit += orbit.length;
  }
  return lit;
}

function search(
  orbits: Int32Array[],
  rnd: () => number,
  cap: number,
  requireTidy: boolean,
): Uint8Array | null {
  for (let draw = 0; draw < cap; draw++) {
    const lit = propose(orbits, P_MIN + rnd() * P_SPAN, rnd);
    if (lit < MIN_LIT || lit > MAX_LIT) continue;
    if (!rimsCovered(scratch)) continue;
    if (!noSolidQuad(scratch)) continue;
    if (requireTidy && looseEndCount(scratch, MAX_LOOSE_ENDS) > MAX_LOOSE_ENDS) continue;
    if (!isOnePiece(scratch, lit)) continue;
    return scratch.slice();
  }
  return null;
}

const glyphCache = new Map<string, IdentityGlyph>();
const CACHE_LIMIT = 4096;

/**
 * Generate a deterministic symmetric 7x7 connected lattice glyph for `seed`.
 */
export function identityGlyph(seed: string | number): IdentityGlyph {
  const key = String(seed);
  const hit = glyphCache.get(key);
  if (hit) return hit;

  const rnd = seeded(key);
  const symmetry: GlyphSymmetry = rnd() < 0.5 ? 'mirror' : 'rot2';
  const orbits = ORBITS[symmetry];
  const cells =
    search(orbits, rnd, DRAW_CAP, true) ??
    search(orbits, rnd, RELAXED_CAP, false);

  if (!cells) {
    const fallback = new Uint8Array(AREA);
    for (let i = 0; i < GLYPH_N; i++) {
      fallback[i * GLYPH_N + 3] = 1;
      fallback[3 * GLYPH_N + i] = 1;
    }
    return { cells: fallback, edge: GLYPH_N, symmetry, lit: GLYPH_N * 2 - 1 };
  }

  let lit = 0;
  for (let i = 0; i < AREA; i++) lit += cells[i];
  const glyph: IdentityGlyph = { cells, edge: GLYPH_N, symmetry, lit };
  if (glyphCache.size >= CACHE_LIMIT) glyphCache.clear();
  glyphCache.set(key, glyph);
  return glyph;
}

export function glyphLit(glyph: IdentityGlyph, x: number, y: number): boolean {
  return inBounds(x, y) && glyph.cells[y * GLYPH_N + x] === 1;
}

/**
 * Convert a 7x7 lattice glyph to a joined SVG path (`viewBox="0 0 7 7"`),
 * rounding only outer corners facing empty space.
 */
export function glyphToSvgPath(glyph: IdentityGlyph, corner = 0.3): string {
  const parts: string[] = [];
  for (let y = 0; y < glyph.edge; y++) {
    for (let x = 0; x < glyph.edge; x++) {
      if (!glyphLit(glyph, x, y)) continue;
      const n = glyphLit(glyph, x, y - 1);
      const s = glyphLit(glyph, x, y + 1);
      const w = glyphLit(glyph, x - 1, y);
      const e = glyphLit(glyph, x + 1, y);
      const tl = !n && !w ? corner : 0;
      const tr = !n && !e ? corner : 0;
      const br = !s && !e ? corner : 0;
      const bl = !s && !w ? corner : 0;
      const x0 = x;
      const y0 = y;
      const x1 = x + 1;
      const y1 = y + 1;
      parts.push(
        `M${x0 + tl} ${y0}` +
          `H${x1 - tr}` +
          (tr ? `A${tr} ${tr} 0 0 1 ${x1} ${y0 + tr}` : '') +
          `V${y1 - br}` +
          (br ? `A${br} ${br} 0 0 1 ${x1 - br} ${y1}` : '') +
          `H${x0 + bl}` +
          (bl ? `A${bl} ${bl} 0 0 1 ${x0} ${y1 - bl}` : '') +
          `V${y0 + tl}` +
          (tl ? `A${tl} ${tl} 0 0 1 ${x0 + tl} ${y0}` : '') +
          'Z',
      );
    }
  }
  return parts.join(' ');
}

/**
 * Rasterize a joined 7x7 identity glyph directly onto a 1-bit pixel buffer,
 * rounding only outer corners exposed to empty space. Supports an optional
 * dark moat outline around lit cells for crisp separation over dithered mist.
 */
export function stampGlyphBits(
  bits: Uint8Array,
  width: number,
  height: number,
  glyph: IdentityGlyph,
  { x, y, size, corner = 0.28, value = 1, moat = 0, moatValue = 0 }: StampGlyphOptions,
): void {
  const edge = glyph.edge;
  const cellPx = size / edge;
  const minX = Math.max(0, Math.floor(x - moat));
  const maxX = Math.min(width - 1, Math.ceil(x + size + moat));
  const minY = Math.max(0, Math.floor(y - moat));
  const maxY = Math.min(height - 1, Math.ceil(y + size + moat));

  const isInsideCell = (cx: number, cy: number, u: number, v: number, pad = 0): boolean => {
    if (!glyphLit(glyph, cx, cy)) return false;
    const n = glyphLit(glyph, cx, cy - 1);
    const s = glyphLit(glyph, cx, cy + 1);
    const w = glyphLit(glyph, cx - 1, cy);
    const e = glyphLit(glyph, cx + 1, cy);
    const r = corner + pad;
    const lo = -pad;
    const hi = 1 + pad;
    if (u < lo || u > hi || v < lo || v > hi) return false;
    if (!n && !w && u < lo + r && v < lo + r) {
      const dx = lo + r - u;
      const dy = lo + r - v;
      if (dx * dx + dy * dy > r * r) return false;
    }
    if (!n && !e && u > hi - r && v < lo + r) {
      const dx = u - (hi - r);
      const dy = lo + r - v;
      if (dx * dx + dy * dy > r * r) return false;
    }
    if (!s && !e && u > hi - r && v > hi - r) {
      const dx = u - (hi - r);
      const dy = v - (hi - r);
      if (dx * dx + dy * dy > r * r) return false;
    }
    if (!s && !w && u < lo + r && v > hi - r) {
      const dx = lo + r - u;
      const dy = v - (hi - r);
      if (dx * dx + dy * dy > r * r) return false;
    }
    return true;
  };

  if (moat > 0) {
    const pad = moat / cellPx;
    for (let py = minY; py <= maxY; py++) {
      const gy = (py + 0.5 - y) / cellPx;
      const cy0 = Math.floor(gy);
      for (let px = minX; px <= maxX; px++) {
        const gx = (px + 0.5 - x) / cellPx;
        const cx0 = Math.floor(gx);
        let hit = false;
        for (let dy = -1; dy <= 1 && !hit; dy++) {
          for (let dx = -1; dx <= 1 && !hit; dx++) {
            const cx = cx0 + dx;
            const cy = cy0 + dy;
            if (isInsideCell(cx, cy, gx - cx, gy - cy, pad)) {
              hit = true;
            }
          }
        }
        if (hit) bits[py * width + px] = moatValue;
      }
    }
  }

  const gMinX = Math.max(0, Math.floor(x));
  const gMaxX = Math.min(width - 1, Math.ceil(x + size));
  const gMinY = Math.max(0, Math.floor(y));
  const gMaxY = Math.min(height - 1, Math.ceil(y + size));

  for (let py = gMinY; py <= gMaxY; py++) {
    const gy = (py + 0.5 - y) / cellPx;
    const cy = Math.floor(gy);
    if (cy < 0 || cy >= edge) continue;
    const v = gy - cy;
    for (let px = gMinX; px <= gMaxX; px++) {
      const gx = (px + 0.5 - x) / cellPx;
      const cx = Math.floor(gx);
      if (cx < 0 || cx >= edge) continue;
      const u = gx - cx;
      if (isInsideCell(cx, cy, u, v, 0)) {
        bits[py * width + px] = value;
      }
    }
  }
}

/**
 * Deterministic 6-character uppercase hex fingerprint via 32-bit FNV-1a
 * (matches `polyphonic-imessage/src/media/cipher-card.mjs`).
 */
export function fingerprintFromSeed(seed: string | number | null | undefined): string {
  const s = String(seed || '0000');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 6);
}

/**
 * 5x7 monochrome bitmap engraving face (adapted verbatim from `glyph.mjs`,
 * extended with `@`, `_`, `·`, `|`, `(`, `)` for companion-card metadata).
 */
export const FONT: Readonly<Record<string, string>> = Object.freeze({
  A: '01110,10001,10001,11111,10001,10001,10001',
  B: '11110,10001,10001,11110,10001,10001,11110',
  C: '01110,10001,10000,10000,10000,10001,01110',
  D: '11110,10001,10001,10001,10001,10001,11110',
  E: '11111,10000,10000,11110,10000,10000,11111',
  F: '11111,10000,10000,11110,10000,10000,10000',
  G: '01110,10001,10000,10111,10001,10001,01111',
  H: '10001,10001,10001,11111,10001,10001,10001',
  I: '11111,00100,00100,00100,00100,00100,11111',
  J: '00111,00010,00010,00010,00010,10010,01100',
  K: '10001,10010,10100,11000,10100,10010,10001',
  L: '10000,10000,10000,10000,10000,10000,11111',
  M: '10001,11011,10101,10101,10001,10001,10001',
  N: '10001,11001,10101,10011,10001,10001,10001',
  O: '01110,10001,10001,10001,10001,10001,01110',
  P: '11110,10001,10001,11110,10000,10000,10000',
  Q: '01110,10001,10001,10001,10101,10010,01101',
  R: '11110,10001,10001,11110,10100,10010,10001',
  S: '01111,10000,10000,01110,00001,00001,11110',
  T: '11111,00100,00100,00100,00100,00100,00100',
  U: '10001,10001,10001,10001,10001,10001,01110',
  V: '10001,10001,10001,10001,01010,01010,00100',
  W: '10001,10001,10001,10101,10101,11011,10001',
  X: '10001,01010,01010,00100,01010,01010,10001',
  Y: '10001,10001,01010,00100,00100,00100,00100',
  Z: '11111,00001,00010,00100,01000,10000,11111',
  0: '01110,10001,10011,10101,11001,10001,01110',
  1: '00100,01100,00100,00100,00100,00100,01110',
  2: '01110,10001,00001,00010,00100,01000,11111',
  3: '11111,00010,00100,00010,00001,10001,01110',
  4: '00010,00110,01010,10010,11111,00010,00010',
  5: '11111,10000,11110,00001,00001,10001,01110',
  6: '00110,01000,10000,11110,10001,10001,01110',
  7: '11111,00001,00010,00100,01000,01000,01000',
  8: '01110,10001,10001,01110,10001,10001,01110',
  9: '01110,10001,10001,01111,00001,00010,01100',
  '-': '00000,00000,00000,11111,00000,00000,00000',
  '.': '00000,00000,00000,00000,00000,01100,01100',
  ':': '00000,01100,01100,00000,01100,01100,00000',
  '/': '00001,00010,00010,00100,01000,01000,10000',
  '+': '00000,00100,00100,11111,00100,00100,00000',
  '>': '01000,00100,00010,00001,00010,00100,01000',
  '?': '01110,10001,00001,00110,00100,00000,00100',
  '!': '00100,00100,00100,00100,00100,00000,00100',
  "'": '00100,00100,00000,00000,00000,00000,00000',
  ',': '00000,00000,00000,00000,01100,01100,01000',
  '%': '11001,11010,00010,00100,01000,01011,10011',
  '×': '00000,10001,01010,00100,01010,10001,00000',
  '@': '01110,10001,10111,10101,10111,10000,01110',
  '_': '00000,00000,00000,00000,00000,00000,11111',
  '·': '00000,00000,01100,01100,00000,00000,00000',
  '|': '00100,00100,00100,00100,00100,00100,00100',
  '(': '00010,00100,01000,01000,01000,00100,00010',
  ')': '01000,00100,00010,00010,00010,00100,01000',
  ' ': '00000,00000,00000,00000,00000,00000,00000',
});

export function measureText5x7(text: string, scale = 2, tracking = 1): number {
  const s = String(text || '').toUpperCase();
  if (s.length === 0) return 0;
  return s.length * 5 * scale + (s.length - 1) * tracking * scale;
}

/**
 * Draw crisp scaled 5x7 bitmap text onto a 1-bit pixel buffer.
 */
export function drawText5x7(
  bits: Uint8Array,
  width: number,
  height: number,
  text: string,
  { x, y, scale = 2, tracking = 1, value = 1, align = 'left', bold = false }: DrawText5x7Options,
): void {
  const s = String(text || '').toUpperCase();
  const totalW = measureText5x7(s, scale, tracking);
  let cursorX = Math.round(
    align === 'center' ? x - totalW / 2 : align === 'right' ? x - totalW : x,
  );
  const startY = Math.round(y);
  const advance = (5 + tracking) * scale;

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const pattern = FONT[ch] || FONT[' '];
    const rows = pattern.split(',');
    for (let r = 0; r < 7; r++) {
      const rowStr = rows[r];
      for (let c = 0; c < 5; c++) {
        if (rowStr[c] !== '1') continue;
        const bx = cursorX + c * scale;
        const by = startY + r * scale;
        const bw = bold ? scale + Math.max(1, scale >> 2) : scale;
        for (let sy = 0; sy < scale; sy++) {
          const py = by + sy;
          if (py < 0 || py >= height) continue;
          const rowOff = py * width;
          for (let sx = 0; sx < bw; sx++) {
            const px = bx + sx;
            if (px >= 0 && px < width) {
              bits[rowOff + px] = value;
            }
          }
        }
      }
    }
    cursorX += advance;
  }
}
