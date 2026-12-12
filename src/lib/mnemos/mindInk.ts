/**
 * The mind's darkroom and daylight print lighting (WP-87a "Ink by day").
 *
 * By night, the mind renders natively as bioluminescent sapphire/violet cells
 * on pure matte black (unchanged at the GPU). By day, the darkroom frame flips
 * through `invert(1) hue-rotate(180deg) saturate(0.4)` with measured `DAY_GRADE`,
 * `DAY_EXPOSURE`, and `DAY_BLOOM` so the mind prints as crisp sumi-e ink on
 * warm Paper with cobalt highlights on picked and recalled cells.
 */

/** A colour as three channels, 0 to 1. */
export type Rgb = [number, number, number];

const luminance = (c: Rgb) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const decode = (c: number) =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;

/** Formats an sRGB `0..1` triple as CSS `rgb(r g b)`. */
export const rgbCss = ([r, g, b]: Rgb): string =>
  `rgb(${Math.round(clamp01(r) * 255)} ${Math.round(clamp01(g) * 255)} ${Math.round(clamp01(b) * 255)})`;

/** CSS `invert(1) hue-rotate(180deg)` on sRGB `0..1`. Self-inverse. */
export function inkOnPaper([r0, g0, b0]: Rgb): Rgb {
  const [r, g, b] = [1 - r0, 1 - g0, 1 - b0];
  const y = 0.213 * r + 0.715 * g + 0.072 * b;
  return [clamp01(2 * y - r), clamp01(2 * y - g), clamp01(2 * y - b)];
}

/** WP-87a measured daylight post-pass grade (neutral cool black nuclei on Paper). */
export const DAY_GRADE: Rgb = [1.131, 1.015, 0.792];

/** WP-87a daylight saturation trim (`saturate(0.4)`). */
export const DAY_TRIM = 0.4;

/** WP-87a pre-flip fire light so picked/recalled cells print crisp cobalt on Paper. */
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
 * Pure lighting computation turning the shell's sRGB colours into WebGL
 * post-pass `grade`, `exposure`, `bloom`, `trim`, `fire`, `pulse`, and
 * pre-flipped CSS label/floor inks.
 */
export function lightOf({ card, text, blue, second }: PlaceColours): MindLight {
  const invert = isDay({ card });
  const linear = (c: Rgb) => c.map(decode) as Rgb;
  const trim = invert ? DAY_TRIM : 1;
  const grade: Rgb = invert ? DAY_GRADE : [1, 1, 1];
  const [floor, fire, pulse, secondary] = invert
    ? [
        printed(card, trim),
        printed(text, trim),
        printed(blue, trim),
        printed(second, trim),
      ]
    : [card, text, blue, second];
  const lit: Rgb = invert ? linear(DAY_FIRE) : linear(fire);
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
