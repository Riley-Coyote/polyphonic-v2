/**
 * Deterministic "Contour Field" dot-matrix key signature for Polyphonic agents.
 *
 * Samples three seed-derived wave emitters across a 15×15 square micro-dot
 * lattice and emphasizes two smooth elevation bands so each agent's cryptographic
 * key produces permanent, balanced topographic dot ridges resting on a quiet
 * visible registration lattice.
 *
 * Pure browser- & worker-safe TypeScript with zero DOM or Node dependencies.
 */

export const CONTOUR_GRID_SIZE = 15;
export const CONTOUR_VIEWBOX = 100;

export interface ContourDot {
  /** Integer column index (`0..14`). */
  x: number;
  /** Integer row index (`0..14`). */
  y: number;
  /** Center X coordinate in `0..100` SVG viewBox space. */
  cx: number;
  /** Center Y coordinate in `0..100` SVG viewBox space. */
  cy: number;
  /** Optical circle radius in `0..100` SVG viewBox space. */
  r: number;
  /** Circle ink opacity (`latticeAlpha..0.94`). */
  opacity: number;
  /** Normalized elevation contour ridge weight (`0..1`). */
  weight: number;
}

export interface ContourFieldOptions {
  /** Target rendered pixel edge length (used solely for small-size optical radius lift). */
  displaySize?: number;
  /** Resting opacity of unemphasized registration lattice pins (default `0.13`). */
  latticeAlpha?: number;
}

export interface ContourCanvasOptions extends ContourFieldOptions {
  /** Ink hex or CSS fill color (e.g. `#141517` on cotton paper, `#f2f3f5` on obsidian). */
  ink?: string;
}

/** Deterministic Murmur-mixed PRNG matching Polyphonic's dot-display engine. */
function seededPrng(input: string): () => number {
  const str = String(input);
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i += 1) {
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

function hashBytes(input: string, count = 16): number[] {
  const rnd = seededPrng(input);
  const out: number[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push(Math.floor(rnd() * 256));
  }
  return out;
}

/**
 * Compute all 225 (`15×15`) positioned micro-dots for an agent's Contour Field
 * signature in canonical `0..100` coordinate space.
 */
export function computeContourFieldDots(
  seed: string,
  { displaySize = 62, latticeAlpha = 0.13 }: ContourFieldOptions = {},
): ContourDot[] {
  const cleanSeed = String(seed || 'polyphonic').trim() || 'polyphonic';
  const b = hashBytes(`${cleanSeed}::wavev3`, 16);

  const ang = ((b[0] % 6) * Math.PI) / 6 + 0.25;
  const f1 = 3.9 + (b[1] / 255) * 1.4;
  const f2 = 4.6 + (b[2] / 255) * 1.5;
  const p1 = (b[3] / 255) * Math.PI;
  const sep = 0.58 + (b[4] / 255) * 0.24;

  const emitters = [
    { x: Math.cos(ang) * sep, y: Math.sin(ang) * sep, freq: f1, phase: p1 },
    {
      x: -Math.cos(ang) * sep,
      y: -Math.sin(ang) * sep,
      freq: f1,
      phase: p1 + (b[5] % 2 === 0 ? 0 : Math.PI * 0.65),
    },
    {
      x: Math.cos(ang + Math.PI / 2) * (sep * 0.72),
      y: Math.sin(ang + Math.PI / 2) * (sep * 0.72),
      freq: f2,
      phase: p1 * 0.7,
    },
  ];

  const n = CONTOUR_GRID_SIZE;
  const pad = 7;
  const step = (CONTOUR_VIEWBOX - pad * 2) / (n - 1);

  const raw: Array<{ x: number; y: number; v: number }> = [];
  let lo = Infinity;
  let hi = -Infinity;

  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      const nx = (x / (n - 1)) * 2 - 1;
      const ny = (y / (n - 1)) * 2 - 1;
      let sum = 0;
      for (const e of emitters) {
        const d = Math.hypot(nx - e.x, ny - e.y);
        sum += Math.cos(d * e.freq + e.phase);
      }
      const env = Math.max(0.28, 1 - 0.26 * (nx * nx + ny * ny));
      const v = sum * env;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
      raw.push({ x, y, v });
    }
  }

  const smallBoost = displaySize <= 34 ? 1.24 : displaySize <= 56 ? 1.1 : 1.0;
  const rMin = step * 0.1 * smallBoost;
  const rMax = step * 0.415 * smallBoost;
  const span = hi - lo || 1;

  return raw.map(({ x, y, v }) => {
    const t = (v - lo) / span;
    const bandLow = Math.exp(-Math.pow((t - 0.33) / 0.085, 2));
    const bandHigh = Math.exp(-Math.pow((t - 0.72) / 0.085, 2));
    const weight = Math.max(bandLow, bandHigh);
    const r = rMin + (rMax - rMin) * weight;
    const opacity =
      weight > 0.18
        ? latticeAlpha + (0.94 - latticeAlpha) * Math.pow(weight, 0.78)
        : latticeAlpha;

    return {
      x,
      y,
      cx: Number((pad + x * step).toFixed(2)),
      cy: Number((pad + y * step).toFixed(2)),
      r: Number(r.toFixed(2)),
      opacity: Number(opacity.toFixed(3)),
      weight: Number(weight.toFixed(4)),
    };
  });
}

/** Paint a crisp Contour Field signature directly into a 2D Canvas context. */
export function drawContourFieldToCanvas(
  ctx: CanvasRenderingContext2D,
  seed: string,
  originX: number,
  originY: number,
  edgePx: number,
  { ink = '#141517', displaySize = edgePx, latticeAlpha = 0.13 }: ContourCanvasOptions = {},
): void {
  const dots = computeContourFieldDots(seed, { displaySize, latticeAlpha });
  const scale = edgePx / CONTOUR_VIEWBOX;

  ctx.save();
  ctx.fillStyle = ink;
  for (const dot of dots) {
    ctx.globalAlpha = dot.opacity;
    ctx.beginPath();
    ctx.arc(originX + dot.cx * scale, originY + dot.cy * scale, dot.r * scale, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
