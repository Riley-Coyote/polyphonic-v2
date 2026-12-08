/**
 * Clean TypeScript wrapper over the vendored Haeckel Canvas 2D specimen
 * herbarium (`./herbarium/specimen.js`, `./herbarium/figure.js`,
 * `./herbarium/specimens.js`).
 *
 * Math and engraving geometry stay identical to canonical Mnemos; this module
 * adds typed helpers (`drawSpecimenFamily`, `drawSingleSpecimen`, `paperOf`,
 * `figureColorsOf`) so double-walls and widening stalk tubes mask cleanly over
 * dark, Paper, and translucent Glass surfaces.
 */
import type { NotebookMemory } from './types';
import { cellOfMemory } from './drawingShape';
import {
  composeFamily as rawComposeFamily,
  drawFamily as rawDrawFamily,
  pickFamily as rawPickFamily,
  type RawDrawFamilyOptions,
  type RawHerbariumBox,
  type RawHerbariumFamily,
  type RawHerbariumFigure,
  type RawPickResult,
} from './herbarium/figure.js';
import {
  TIP,
  anchor,
  drawBody,
  drawCorona,
  drawSpecimen,
  drawSpines,
  drawStalk,
  ease,
  hash,
  makeSpec,
  rgba,
  rng,
  slotSpines,
  specFromCell,
  spineLen,
  wallR,
  type RawHerbariumModel,
} from './herbarium/specimen.js';
import {
  herbariumOf as rawHerbariumOf,
  lifeOf as rawLifeOf,
  lifeWords as rawLifeWords,
  mountLife as rawMountLife,
} from './herbarium/specimens.js';

export type HerbariumModel = RawHerbariumModel;
export type HerbariumFamily = RawHerbariumFamily;
export type HerbariumFigure = RawHerbariumFigure;
export type HerbariumBox = RawHerbariumBox;
export type HerbariumPick = RawPickResult;
export type HerbariumDrawOptions = RawDrawFamilyOptions;

export type FigureColors = {
  ink: [number, number, number];
  paper: string;
  signal: string;
};

/** Default engraving animation duration in ms (matches `specimens.js`). */
export const ENGRAVE_MS = 800;

export {
  TIP,
  anchor,
  drawBody,
  drawCorona,
  drawSpecimen,
  drawSpines,
  drawStalk,
  ease,
  hash,
  makeSpec,
  rgba,
  rng,
  slotSpines,
  specFromCell,
  spineLen,
  wallR,
};

/** Builds (and memoizes by reference) the herbarium graph model for a memory list. */
export function herbariumOf(memories: readonly NotebookMemory[]): HerbariumModel {
  // Ensure every memory exposes a `ties` array so raw `specimens.js` never throws on optional ties.
  const allHaveTies = memories.every((m) => Array.isArray(m.ties));
  const normalized = allHaveTies
    ? memories
    : memories.map((m) => (Array.isArray(m.ties) ? m : { ...m, ties: [] }));
  return rawHerbariumOf(normalized);
}

/** BFS over `distilled_into` links up to 7 kin, computing generation columns. */
export function lifeOf(model: HerbariumModel, index: number): HerbariumFamily {
  return rawLifeOf(model, index);
}

/** Plain-language description of a specimen's distillation family. */
export function lifeWords(
  model: HerbariumModel,
  index: number,
  family: HerbariumFamily = rawLifeOf(model, index),
): string {
  return rawLifeWords(model, index, family);
}

/** Lays out a distillation family inside `box` (horizontal or vertical columns). */
export function composeFamily(
  model: HerbariumModel,
  family: HerbariumFamily,
  box: HerbariumBox,
  options?: { kMax?: number; pad?: number; dir?: 'h' | 'v' },
): HerbariumFigure {
  return rawComposeFamily(model, family, box, options);
}

/** Draws a composed specimen family on a 2D canvas context. */
export function drawSpecimenFamily(
  ctx: CanvasRenderingContext2D,
  fig: HerbariumFigure,
  options: HerbariumDrawOptions,
): void {
  rawDrawFamily(ctx, fig, options);
}

/** Alias preserving the canonical `figure.js` export name. */
export const drawFamily = drawSpecimenFamily;

/** Hit-tests pointer coordinates against specimen bodies and spine tips. */
export function pickFamily(
  fig: HerbariumFigure,
  px: number,
  py: number,
): HerbariumPick {
  return rawPickFamily(fig, px, py);
}

/** Mounts an interactive, alpha-cropped family engraving on a canvas element. */
export function mountLife(
  canvas: HTMLCanvasElement,
  model: HerbariumModel,
  index: number,
  options?: {
    open?: (id: string) => void;
    again?: boolean;
    instant?: boolean;
  },
): void {
  rawMountLife(canvas, model, index, options);
}

function parseRgba(css: string): { r: number; g: number; b: number; a: number } | null {
  if (!css || css === 'transparent' || css === 'none') return null;
  const nums = css.match(/[\d.]+/g);
  if (!nums || nums.length < 3) return null;
  const r = Number(nums[0]);
  const g = Number(nums[1]);
  const b = Number(nums[2]);
  const a = nums.length >= 4 ? Number(nums[3]) : 1;
  if (![r, g, b, a].every(Number.isFinite)) return null;
  // Support `rgb(255 255 255 / 50%)`
  const hasPctAlpha = /\/\s*[\d.]+%/.test(css);
  return { r, g, b, a: hasPctAlpha ? a / 100 : a };
}

/**
 * Walks DOM ancestors from `el` to resolve an **opaque** background color so
 * specimen double-walls, capsules, nucleolus halos, and widening stalk tubes
 * mask cleanly over Dark, Paper, and translucent Glass surfaces.
 */
export function paperOf(el: Element | null | undefined): string {
  if (!el || typeof getComputedStyle !== 'function') return 'rgb(0, 0, 0)';

  const layers: Array<{ r: number; g: number; b: number; a: number }> = [];
  for (let at: Element | null = el; at; at = at.parentElement) {
    const bg = getComputedStyle(at).backgroundColor;
    const parsed = parseRgba(bg);
    if (!parsed || parsed.a <= 0) continue;
    if (parsed.a >= 0.99 && layers.length === 0) {
      return `rgb(${Math.round(parsed.r)}, ${Math.round(parsed.g)}, ${Math.round(parsed.b)})`;
    }
    layers.push(parsed);
    if (parsed.a >= 0.99) break;
  }

  // Also check explicit single-card or root theme surface if ancestors were translucent (Glass).
  const root = el.ownerDocument?.documentElement ?? null;
  const isLight =
    root?.getAttribute('data-theme') === 'light' ||
    root?.classList.contains('light') ||
    root?.getAttribute('data-surface') === 'paper';
  let r = isLight ? 255 : 0;
  let g = isLight ? 255 : 0;
  let b = isLight ? 255 : 0;

  if (layers.length > 0 && layers[layers.length - 1].a >= 0.99) {
    const base = layers.pop()!;
    r = base.r;
    g = base.g;
    b = base.b;
  }

  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i];
    const alpha = Math.max(0, Math.min(1, layer.a));
    r = r * (1 - alpha) + layer.r * alpha;
    g = g * (1 - alpha) + layer.g * alpha;
    b = b * (1 - alpha) + layer.b * alpha;
  }

  return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
}

/** Resolves `{ ink, paper, signal }` for a canvas from `--fig-*` tokens or `currentColor` + `paperOf`. */
export function figureColorsOf(el: Element): FigureColors {
  const style = getComputedStyle(el);
  const figInk = style.getPropertyValue('--fig-ink').trim();
  const figPaper = style.getPropertyValue('--fig-paper').trim();
  const figSignal = style.getPropertyValue('--fig-signal').trim();
  const mnSignal = style.getPropertyValue('--mn-signal').trim();

  let ink: [number, number, number] = [236, 236, 236];
  if (figInk) {
    const parts = figInk.split(',').map((s) => Number(s.trim()));
    if (parts.length >= 3 && parts.every(Number.isFinite)) {
      ink = [parts[0], parts[1], parts[2]];
    }
  } else {
    const parsed = parseRgba(style.color);
    if (parsed) ink = [parsed.r, parsed.g, parsed.b];
  }

  const parsedFigPaper = parseRgba(figPaper);
  const paper =
    figPaper && (!parsedFigPaper || parsedFigPaper.a >= 0.99)
      ? figPaper
      : paperOf(el);

  const signal = figSignal
    ? figSignal
    : mnSignal
      ? mnSignal.startsWith('#') || mnSignal.includes('(')
        ? mnSignal
        : `hsl(${mnSignal})`
      : '#6d93c9';

  return { ink, paper, signal };
}

export type SingleSpecimenOptions = {
  width: number;
  height: number;
  ink: [number, number, number];
  paper: string;
  signal?: string;
  progress?: number;
  pad?: number;
  kMax?: number;
  t?: number;
};

/**
 * Draws one standalone memory specimen (used for compact 72px `MemoryDrawing`
 * plates in The mind's picked card or hover cards).
 */
export function drawSingleSpecimen(
  ctx: CanvasRenderingContext2D,
  memory: NotebookMemory,
  options: SingleSpecimenOptions,
): HerbariumFigure | null {
  const { width, height, ink, paper, signal = '#6d93c9', progress = 1, pad = 4, t = 0 } = options;
  if (width <= 0 || height <= 0) return null;
  const cell = cellOfMemory(memory);
  const fig = rawComposeFamily(
    { cells: [cell], index: new Map([[cell.id, 0]]) },
    { nodes: [0], pairs: [], gen: new Map([[0, 0]]), depth: 1 },
    { w: width, h: height },
    { kMax: options.kMax ?? Math.min(width, height) * 0.43, pad },
  );
  rawDrawFamily(ctx, fig, { ink, paper, signal, t, progress, hover: 0 });
  return fig;
}
