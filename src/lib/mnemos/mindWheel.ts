/**
 * OKLCH colour wheel arithmetic & cached disc bitmap generator (WP-87b).
 *
 * Ported from Polyphonic Desktop `features/mnemos/mind/mindWheel.ts` and the
 * cached per-theme/DPR disc bitmap painter in `MindInkWell.tsx`.
 */
import {
  BAKED_HUE,
  dayGrade,
  discColour,
  discLightness,
  type MindInk,
} from './mindInk';

/** Default wheel diameter in CSS pixels. */
export const DISC_PX = 168;

/** Within this many CSS pixels of centre, the knob snaps onto Ink (`a = 0`). */
export const MAGNET_PX = 10;

/** Keyboard steps (hue in degrees, amount in `0..1`). */
export const HUE_STEP = 5;
export const AMOUNT_STEP = 0.05;

/** Shift multiplier for keyboard steps. */
export const SHIFT_TIMES = 3;

/** Time constant (seconds) for smoothing light transitions across OKLab. */
export const FOLLOW_TAU = 0.05;

const wrap = (h: number) => ((h % 360) + 360) % 360;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const tidy = (x: number) => Math.round(x * 1e6) / 1e6;
const hue = (h: number) => wrap(tidy(h));

/** Where the knob sits for Default: baked blue at night, centre Ink by day. */
export function defaultInk(day: boolean): MindInk {
  return { h: hue(BAKED_HUE), a: day ? 0 : 1 };
}

/**
 * Converts pointer offset `(dx, dy)` from the disc's centre (CSS px, y down)
 * into a `MindInk` choice. Inside `MAGNET_PX`, snaps to Ink (`a = 0`) while
 * remembering `was.h`.
 */
export function inkAt(
  dx: number,
  dy: number,
  radius: number,
  was: MindInk,
): MindInk {
  const d = Math.hypot(dx, dy);
  if (d <= MAGNET_PX) return { h: hue(was.h), a: 0 };
  return {
    h: hue((Math.atan2(-dy, dx) * 180) / Math.PI),
    a: tidy(clamp01(radius > 0 ? d / radius : 0)),
  };
}

/** Converts a `MindInk` choice back to knob coordinates `(x, y)` (y down). */
export function pointOf({ h, a }: MindInk, radius: number) {
  const r = (h * Math.PI) / 180;
  return { x: Math.cos(r) * a * radius, y: -Math.sin(r) * a * radius };
}

/** Handles slider keyboard navigation on the wheel (`←/→/↑/↓`, `Shift`, `Home`). */
export function stepped(
  ink: MindInk,
  key: string,
  shift: boolean,
): MindInk | null {
  const times = shift ? SHIFT_TIMES : 1;
  switch (key) {
    case 'ArrowRight':
      return { h: hue(ink.h + HUE_STEP * times), a: ink.a };
    case 'ArrowLeft':
      return { h: hue(ink.h - HUE_STEP * times), a: ink.a };
    case 'ArrowUp':
      return { h: hue(ink.h), a: tidy(clamp01(ink.a + AMOUNT_STEP * times)) };
    case 'ArrowDown':
      return { h: hue(ink.h), a: tidy(clamp01(ink.a - AMOUNT_STEP * times)) };
    case 'Home':
      return { h: hue(ink.h), a: 0 };
    default:
      return null;
  }
}

/** Twelve plain colour names positioned in OKLCH degrees. */
export const NAMES: readonly (readonly [number, string])[] = [
  [15, 'Red'],
  [45, 'Orange'],
  [70, 'Amber'],
  [95, 'Yellow'],
  [115, 'Lime'],
  [135, 'Green'],
  [165, 'Teal'],
  [190, 'Cyan'],
  [230, 'Blue'],
  [280, 'Indigo'],
  [300, 'Violet'],
  [325, 'Rose'],
];

/** Plain English name for an OKLCH hue in degrees. */
export function nameOf(h: number): string {
  const at = wrap(h);
  let name = NAMES[NAMES.length - 1][1];
  for (const [from, n] of NAMES) if (at >= from) name = n;
  return name;
}

/** Choice formatted for caption & screen readers: `"Default"`, `"Ink"`, or `"Amber, 60%"`. */
export function wordsOf(ink: MindInk | null): string {
  if (!ink) return 'Default';
  const pct = Math.round(ink.a * 100);
  return pct === 0 ? 'Ink' : `${nameOf(ink.h)}, ${pct}%`;
}

const plane = ({ h, a }: MindInk) => {
  const r = (h * Math.PI) / 180;
  return [a * Math.cos(r), a * Math.sin(r)] as const;
};

/** Advances `shown` straight across the OKLab plane toward `target`. */
export function followed(
  shown: MindInk,
  target: MindInk,
  dt: number,
  tau: number = FOLLOW_TAU,
): MindInk {
  const k = tau <= 0 ? 1 : 1 - Math.exp(-dt / tau);
  const [x0, y0] = plane(shown);
  const [x1, y1] = plane(target);
  const x = x0 + (x1 - x0) * k;
  const y = y0 + (y1 - y0) * k;
  if (Math.hypot(x1 - x, y1 - y) < 1e-3) return target;
  if (k <= 0) return shown;
  const a = Math.hypot(x, y);
  return {
    h: a < 1e-6 ? target.h : wrap((Math.atan2(y, x) * 180) / Math.PI),
    a: clamp01(a),
  };
}

/** One smoothing frame handling Default (`null`) accurately on settle. */
export function followStep(
  shown: MindInk | null,
  target: MindInk | null,
  day: boolean,
  dt: number,
  tau: number = FOLLOW_TAU,
): { ink: MindInk | null; settled: boolean } {
  const home = defaultInk(day);
  const to = target ?? home;
  const at = followed(shown ?? home, to, Math.max(0, dt), tau);
  const settled = at === to;
  return { ink: settled ? target : at, settled };
}

// ── Cached per-theme + DPR OKLCH disc bitmap (WP-87b) ───────────────

const TABLE_HUES = 180;
const TABLE_AMOUNTS = 17;
const painted = new Map<string, ImageData>();

function noise(i: number): number {
  let x = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35) >>> 0;
  x ^= x >>> 16;
  return x / 4294967296;
}

function createBitmap(n: number): ImageData {
  if (typeof ImageData === 'function') return new ImageData(n, n);
  return {
    width: n,
    height: n,
    data: new Uint8ClampedArray(n * n * 4),
    colorSpace: 'srgb',
  } as ImageData;
}

/**
 * Generates (and caches per `day` + pixel size `n`) the dithered, anti-aliased
 * OKLCH wheel bitmap matching what the mind prints at every `(h, a)`.
 */
export function discImage(n: number, day: boolean): ImageData {
  const size = Math.max(1, Math.round(n));
  const key = `${day ? 'day' : 'night'}:${size}`;
  const kept = painted.get(key);
  if (kept) return kept;

  const L = discLightness(day);
  const table = new Float32Array(TABLE_HUES * TABLE_AMOUNTS * 3);
  for (let i = 0; i < TABLE_HUES; i++) {
    const h = (i * 360) / TABLE_HUES;
    const full = day ? dayGrade(h) : undefined;
    for (let j = 0; j < TABLE_AMOUNTS; j++) {
      table.set(
        discColour(h, j / (TABLE_AMOUNTS - 1), day, L, full),
        (i * TABLE_AMOUNTS + j) * 3,
      );
    }
  }

  const image = createBitmap(size);
  const r = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - r;
      const dy = y + 0.5 - r;
      const d = Math.hypot(dx, dy);
      const edge = clamp01(r - d + 0.5);
      if (edge <= 0) continue;
      const hf =
        ((((Math.atan2(-dy, dx) * 180) / Math.PI + 360) % 360) * TABLE_HUES) /
        360;
      const i0 = Math.floor(hf) % TABLE_HUES;
      const i1 = (i0 + 1) % TABLE_HUES;
      const ti = hf - Math.floor(hf);
      const af = Math.min(1, d / r) * (TABLE_AMOUNTS - 1);
      const j0 = Math.min(TABLE_AMOUNTS - 2, Math.floor(af));
      const tj = af - j0;
      const p = (y * size + x) * 4;
      for (let k = 0; k < 3; k++) {
        const at = (i: number, j: number) =>
          table[(i * TABLE_AMOUNTS + j) * 3 + k];
        const v =
          (at(i0, j0) * (1 - ti) + at(i1, j0) * ti) * (1 - tj) +
          (at(i0, j0 + 1) * (1 - ti) + at(i1, j0 + 1) * ti) * tj;
        const dither = noise(p + k) + noise(p + k + 1_000_003) - 1;
        image.data[p + k] = Math.max(
          0,
          Math.min(255, Math.round(v * 255 + dither)),
        );
      }
      image.data[p + 3] = Math.round(edge * 255);
    }
  }

  painted.set(key, image);
  return image;
}

/** Paints the cached wheel bitmap onto a `<canvas>` sized to `cssSize × min(2, dpr)`. */
export function paintDisc(
  el: HTMLCanvasElement,
  day: boolean,
  cssSize: number = DISC_PX,
): void {
  const dpr =
    typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
  const n = Math.max(1, Math.round(cssSize * dpr));
  if (el.width !== n || el.height !== n) {
    el.width = n;
    el.height = n;
  }
  el.getContext('2d')?.putImageData(discImage(n, day), 0, 0);
}

/** Clears cached OKLCH disc bitmaps (useful in tests). */
export function clearDiscCache(): void {
  painted.clear();
}

export function discCacheSize(): number {
  return painted.size;
}
