/**
 * The mind's ink & daylight print lighting (WP-87a "Ink by day" + WP-87b OKLCH
 * ink grading and pure `lightOf` split).
 *
 * Ported from Polyphonic Desktop `features/mnemos/mind/mindInk.ts` and the pure
 * lighting equations in `features/mnemos/mind/mindFrame.ts`.
 */

/** A colour as three channels, 0 to 1. */
export type Rgb = [number, number, number];

/** A choice: hue in OKLCH degrees `[0, 360)`, amount `[0, 1]`. */
export type MindInk = { h: number; a: number };

/** Global device storage key (`{"h": number, "a": number}`, never per mind). */
export const INK_KEY = 'luca-mind-ink';

/** Reads the device's stored ink choice, or `null` for Default. */
export function readInk(
  store: Pick<Storage, 'getItem'> | null = safeStore(),
): MindInk | null {
  try {
    const raw = store?.getItem(INK_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as unknown;
    if (!v || typeof v !== 'object') return null;
    const { h, a } = v as Record<string, unknown>;
    if (typeof h !== 'number' || typeof a !== 'number') return null;
    if (!Number.isFinite(h) || !Number.isFinite(a)) return null;
    return {
      h: h >= 0 && h < 360 ? h : ((h % 360) + 360) % 360,
      a: Math.max(0, Math.min(1, a)),
    };
  } catch {
    return null;
  }
}

/** Saves the device's ink choice (or removes it when `null` for Default). */
export function writeInk(
  ink: MindInk | null,
  store: Pick<Storage, 'setItem' | 'removeItem'> | null = safeStore(),
): void {
  try {
    if (!ink) store?.removeItem(INK_KEY);
    else {
      store?.setItem(
        INK_KEY,
        JSON.stringify({
          h: Math.round((((ink.h % 360) + 360) % 360) * 10) / 10,
          a: Math.round(Math.max(0, Math.min(1, ink.a)) * 1000) / 1000,
        }),
      );
    }
  } catch {
    // Private/full storage keeps the choice for this visit only.
  }
}

function safeStore(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

// ── OKLab / sRGB colour math ─────────────────────────────────────────

const M1 = [
  [0.4122214708, 0.5363325363, 0.0514459929],
  [0.2119034982, 0.6806995451, 0.1073969566],
  [0.0883024619, 0.2817188376, 0.6299787005],
];
const M2 = [
  [0.2104542553, 0.793617785, -0.0040720468],
  [1.9779984951, -2.428592205, 0.4505937099],
  [0.0259040371, 0.7827717662, -0.808675766],
];
const M2_INV = [
  [1, 0.3963377774, 0.2158037573],
  [1, -0.1055613458, -0.0638541728],
  [1, -0.0894841775, -1.291485548],
];
const M1_INV = [
  [4.0767416621, -3.3077115913, 0.2309699292],
  [-1.2684380046, 2.6097574011, -0.3413193965],
  [-0.0041960863, -0.7034186147, 1.707614701],
];

const mul = (m: number[][], v: Rgb): Rgb =>
  m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]) as Rgb;

/** Linear sRGB to OKLab. */
export const oklab = (c: Rgb): Rgb => mul(M2, mul(M1, c).map(Math.cbrt) as Rgb);

/** OKLab to linear sRGB. */
export const fromOklab = (l: Rgb): Rgb =>
  mul(M1_INV, mul(M2_INV, l).map((v) => v * v * v) as Rgb);

const luminance = (c: Rgb) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const encode = (c: number) =>
  c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
const decode = (c: number) =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;

/** Two linear colours mixed through OKLab. */
export function mixLight(from: Rgb, to: Rgb, t: number): Rgb {
  const a = oklab(from);
  const b = oklab(to);
  return fromOklab(a.map((v, k) => v + (b[k] - v) * t) as Rgb).map((v) =>
    Math.max(0, v),
  ) as Rgb;
}

/** Formats an sRGB `0..1` triple as CSS `rgb(r g b)`. */
export const rgbCss = ([r, g, b]: Rgb): string =>
  `rgb(${Math.round(clamp01(r) * 255)} ${Math.round(clamp01(g) * 255)} ${Math.round(clamp01(b) * 255)})`;

// ── Mass colour mapping ──────────────────────────────────────────────

/** Mean linear colour baked into `build.js` vertex `a_color` for mass cells. */
export const BAKED_MASS: Rgb = [0.37, 0.45, 1.0];
const BAKED_LAB = oklab(BAKED_MASS);

/** OKLCH hue of `BAKED_MASS` in degrees (Default by night at `a = 1`). */
export const BAKED_HUE =
  ((((Math.atan2(BAKED_LAB[2], BAKED_LAB[1]) * 180) / Math.PI) % 360) + 360) %
  360;

const FULL_CHROMA = Math.hypot(BAKED_LAB[1], BAKED_LAB[2]);

/**
 * Per-channel post-pass grade that shifts `BAKED_MASS` onto `ink` at constant
 * luminance, easing chroma inside the sRGB gamut when needed.
 */
export function massGrade({ h, a }: MindInk): Rgb {
  const r = (h * Math.PI) / 180;
  let c = FULL_CHROMA * a;
  let target = BAKED_MASS;
  for (let i = 0; i < 60; i++) {
    target = fromOklab([BAKED_LAB[0], c * Math.cos(r), c * Math.sin(r)]);
    if (Math.min(...target) >= 0) break;
    c *= 0.95;
  }
  const keep = luminance(BAKED_MASS) / luminance(target);
  return target.map((v, k) => (v * keep) / BAKED_MASS[k]) as Rgb;
}

/** Smooth crossover `[0, 1]` between signal blue (neutral ink) and page ink (coloured mass). */
export function litShare(a: number): number {
  const t = clamp01((a - 0.45) / 0.2);
  return t * t * (3 - 2 * t);
}

// ── Daylight print weight & WP-87a constants ─────────────────────────

/** ACES filmic curve matching `engine/post.js`. */
const filmic = (x: number) =>
  clamp01((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14));

/**
 * CSS `invert(1) hue-rotate(180deg)` on sRGB `0..1`. Self-inverse.
 */
export function inkOnPaper([r0, g0, b0]: Rgb): Rgb {
  const [r, g, b] = [1 - r0, 1 - g0, 1 - b0];
  const y = 0.213 * r + 0.715 * g + 0.072 * b;
  return [clamp01(2 * y - r), clamp01(2 * y - g), clamp01(2 * y - b)];
}

const lightness = (c: Rgb) => Math.cbrt(luminance(c.map(decode) as Rgb));
const DENSITIES = [0.2, 0.4, 0.8, 1.6, 3.2];

/** Mean flipped paper lightness of `BAKED_MASS` across densities (lower = darker ink). */
export function printWeight(grade: Rgb): number {
  let sum = 0;
  for (const d of DENSITIES) {
    sum += lightness(
      inkOnPaper(
        BAKED_MASS.map((m, k) => encode(filmic(d * m * grade[k]))) as Rgb,
      ),
    );
  }
  return sum / DENSITIES.length;
}

let wheelWeight: number | null = null;
function wheelPrint(): number {
  if (wheelWeight === null) {
    let sum = 0;
    for (let h = 0; h < 360; h += 10) sum += printWeight(massGrade({ h, a: 1 }));
    wheelWeight = sum / 36;
  }
  return wheelWeight;
}

/** Scales a hue's full-amount day grade to match the wheel's mean ink weight. */
export function dayGrade(h: number): Rgb {
  const g = massGrade({ h, a: 1 });
  const want = wheelPrint();
  let lo = 0.5;
  let hi = 2.5;
  for (let i = 0; i < 32; i++) {
    const s = (lo + hi) / 2;
    if (printWeight(g.map((v) => v * s) as Rgb) > want) lo = s;
    else hi = s;
  }
  const s = (lo + hi) / 2;
  return g.map((v) => v * s) as Rgb;
}

/** WP-87a measured daylight post-pass grade (neutral cool black nuclei on Paper). */
export const DAY_GRADE: Rgb = [1.131, 1.015, 0.792];

/** WP-87a daylight saturation trim (`saturate(0.4)`). */
export const DAY_TRIM = 0.4;

/** WP-87a pre-flip fire light so picked/recalled cells print crisp blue on Paper. */
export const DAY_FIRE: Rgb = [0.3, 0.3, 1];

/** WP-87a daylight exposure multiplier (`exposure × 6`). */
export const DAY_EXPOSURE = 6;

/** WP-87a daylight bloom multiplier (`bloom × 0.35`). */
export const DAY_BLOOM = 0.35;

/** Default bloom value in `engine/post.js` when omitted by a call site. */
export const PAGE_BLOOM = 0.12;

/** CSS filter string applied to the daylight iframe stage. */
export const dayFilterCss = (trim: number = DAY_TRIM): string =>
  `invert(1) hue-rotate(180deg) saturate(${trim})`;

/** Undoes `saturate(trim)` then `invert(1) hue-rotate(180deg)` for day labels/floor. */
export function printed(c: Rgb, trim: number = DAY_TRIM): Rgb {
  const y = 0.213 * c[0] + 0.715 * c[1] + 0.072 * c[2];
  return inkOnPaper(c.map((v) => clamp01(y + (v - y) / trim)) as Rgb);
}

/** Daylight saturation trim (`0.4` at neutral ink, easing to `1` at full colour); `1` at night. */
export function trimOf(ink: MindInk | null, day: boolean): number {
  if (!day) return 1;
  return ink ? DAY_TRIM + (1 - DAY_TRIM) * ink.a : DAY_TRIM;
}

/** Post-pass per-channel grade for an ink choice (`null` = Default). */
export function gradeOf(ink: MindInk | null, day: boolean, full?: Rgb): Rgb {
  if (!day) return ink ? massGrade(ink) : [1, 1, 1];
  if (!ink) return DAY_GRADE;
  const to = full ?? dayGrade(ink.h);
  return DAY_GRADE.map((g, k) => g + (to[k] - g) * ink.a) as Rgb;
}

/** Mid-range density used for the ink-well swatch. */
export const SWATCH_DENSITY = 0.8;

/** Mass colour as printed in sRGB `0..1` at `density`. */
export function printOf(
  grade: Rgb,
  trim: number,
  density: number,
  day: boolean,
): Rgb {
  const lit = BAKED_MASS.map((m, k) =>
    encode(filmic(density * m * grade[k])),
  ) as Rgb;
  if (!day) return lit;
  const ink = inkOnPaper(lit);
  const y = 0.213 * ink[0] + 0.715 * ink[1] + 0.072 * ink[2];
  return ink.map((v) => clamp01(y + (v - y) * trim)) as Rgb;
}

/** Swatch sRGB `0..1` for the ink-well button and disc knob. */
export function swatchOf(ink: MindInk | null, day: boolean, full?: Rgb): Rgb {
  return printOf(
    gradeOf(ink, day, full),
    trimOf(ink, day),
    SWATCH_DENSITY,
    day,
  );
}

const toLab = (srgb: Rgb) => oklab(srgb.map(decode) as Rgb);
const toSrgb = (lab: Rgb) =>
  fromOklab(lab).map((v) => clamp01(encode(Math.max(0, v)))) as Rgb;

/** Constant OKLab lightness across the entire colour wheel for a theme. */
export function discLightness(day: boolean): number {
  return toLab(swatchOf({ h: 0, a: 0 }, day))[0];
}

/** One wheel point `(h, a)` in sRGB `0..1` at fixed OKLab lightness `L`. */
export function discColour(
  h: number,
  a: number,
  day: boolean,
  L: number,
  full?: Rgb,
): Rgb {
  const [, x, y] = toLab(swatchOf({ h, a }, day, full));
  for (let s = 1; s > 0.02; s *= 0.92) {
    const c = fromOklab([L, x * s, y * s]);
    if (Math.min(...c) >= -1e-4 && Math.max(...c) <= 1 + 1e-4) {
      return toSrgb([L, x * s, y * s]);
    }
  }
  return toSrgb([L, 0, 0]);
}

// ── Pure `lightOf` split (WP-87b review ruling) ──────────────────────

export type PlaceColours = {
  card: Rgb;
  text: Rgb;
  blue: Rgb;
  second: Rgb;
};

export type MindLight = {
  floor: Rgb;
  fire: Rgb;
  pulse: Rgb;
  grade: Rgb;
  exposure: number;
  bloom: number;
  trim: number;
  floorCss: string;
  primaryCss: string;
  secondaryCss: string;
  invert: boolean;
};

export type OpenDials = { read: number; others: number };

/** Dims non-open cells smoothly while keeping the selected memory sharp. */
export function openLight(
  glow: number,
  flash: number,
  read: number,
  open: boolean,
  dials: OpenDials,
): [number, number, number] {
  const keep = open ? 1 - (1 - read) * (1 - dials.others) : 1;
  return [glow * keep, flash * keep, read * dials.read];
}

/** Whether a surface card colour is light enough to render as ink on paper. */
export const isDay = (colours: Pick<PlaceColours, 'card'>): boolean =>
  luminance(colours.card) > 0.5;

/**
 * Pure lighting computation turning the shell's sRGB colours + optional ink
 * choice into WebGL post-pass `grade`, `exposure`, `bloom`, `trim`, `fire`,
 * `pulse`, and pre-flipped CSS label/floor inks.
 */
export function lightOf(
  { card, text, blue, second }: PlaceColours,
  ink: MindInk | null = null,
): MindLight {
  const invert = isDay({ card });
  const linear = (c: Rgb) => c.map(decode) as Rgb;
  const trim = trimOf(ink, invert);
  const grade = gradeOf(ink, invert);
  const [floor, fire, pulse, secondary] = invert
    ? [
        printed(card, trim),
        printed(text, trim),
        printed(blue, trim),
        printed(second, trim),
      ]
    : [card, text, blue, second];
  const lit: Rgb = !invert
    ? ink
      ? mixLight(linear(blue), linear(text), litShare(ink.a))
      : linear(fire)
    : ink
      ? mixLight(linear(DAY_FIRE), linear(fire), litShare(ink.a))
      : linear(DAY_FIRE);
  const graded = (c: Rgb) => c.map((v, k) => v / grade[k]) as Rgb;
  return {
    floor,
    fire: graded(lit),
    pulse: graded(linear(pulse)),
    grade,
    exposure: invert ? DAY_EXPOSURE : 1,
    bloom: invert ? DAY_BLOOM : 1,
    trim,
    floorCss: rgbCss(floor),
    primaryCss: rgbCss(invert ? printed(text, trim) : text),
    secondaryCss: rgbCss(secondary),
    invert,
  };
}

/** Alias matching desktop `mindFrame.ts` export name. */
export const lightFor = lightOf;
