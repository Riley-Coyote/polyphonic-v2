/**
 * Same-origin iframe controller for Mnemos's vendored WebGL2 Mind engine
 * (`public/mnemos-mind/mind/index.html?behind`).
 *
 * Ported from Polyphonic Desktop `features/mnemos/mind/mindFrame.ts` with
 * WP-87a "Ink by day" daylight print grading:
 * - Intercepts `iframe.contentWindow.fetch` to answer `data/life.json`,
 *   `data/memories.json`, and `data/pulse.json` straight from in-memory
 *   `answerFeed()`; refuses `../act` writes (403) and blocks XHR/WS/SSE/beacon.
 * - Replaces iframe storage with volatile in-memory storage (retaining only
 *   pure-RAM layout coordinates per tab session so returning from another route
 *   skips force layout without ever writing to disk), refuses IndexedDB,
 *   CacheStorage, and cookies, and replaces `mind/keep.js` with a no-op worker
 *   that neuters transferred drawing buffers so nothing lingers.
 * - Patches `Post.prototype.finish` and `Tissue.prototype.draw` inside the
 *   iframe's own module realm so daylight `DAY_GRADE`, `DAY_EXPOSURE × 6`,
 *   `DAY_BLOOM × 0.35`, CSS `saturate(trim)`, region stroke casing (`data-ink`),
 *   and pre-flipped label inks apply atomically in the same rendered frame with
 *   zero 1-frame flash on dark ↔ light theme switch.
 * - Probes WebGL2 + float FBO + software renderers (`swiftshader`, `llvmpipe`,
 *   `softpipe`, `lavapipe`, `software`, `basic render`), handles
 *   `webglcontextlost`/`webglcontextrestored`, pauses/resumes RAF cleanly while
 *   hidden, settles region labels `400ms` after first frame, supports
 *   `pick(id)`/`show(id)` local high-detail rebuild, and tears down cleanly.
 */
import {
  answerFeed,
  emptyLog,
  logLine,
  MIND_PAGE,
  type FeedHoldings,
  type FeedLog,
} from '@/lib/mnemos/mindFeed';
import {
  DAY_BLOOM,
  DAY_EXPOSURE,
  DAY_FIRE,
  DAY_GRADE,
  DAY_TRIM,
  PAGE_BLOOM,
  inkOnPaper,
  isDay,
  lightFor,
  lightOf,
  openLight,
  printed,
  type MindLight,
  type OpenDials,
  type PlaceColours,
  type Rgb,
} from '@/lib/mnemos/mindInk';
import { plural } from '@/lib/mnemos/words';

export {
  DAY_BLOOM,
  DAY_EXPOSURE,
  DAY_FIRE,
  DAY_GRADE,
  DAY_TRIM,
  MIND_PAGE,
  PAGE_BLOOM,
  inkOnPaper,
  isDay,
  lightFor,
  lightOf,
  openLight,
  printed,
  type MindLight,
  type OpenDials,
  type PlaceColours,
  type Rgb,
};

/** Quiet line when neither WebGL2 nor a 2D map can be drawn. */
export const CANNOT_DRAW = 'This browser can’t draw the mind just now.';

/** Quiet line while the first WebGL2 picture is being composed. */
export const DRAWING = 'Drawing the mind…';

export type MindLine = {
  counts: string | null;
  named: string | null;
};

/**
 * Formats the numbers segment of the single rest sentence (WP-87a, Decided 3):
 * reconciles the place's reach count with the engine's awake count so head and
 * rail always agree (`"3,466 memories, 3,191 awake · 17,498 links · since August 6"`).
 */
export function mindNumbers(reach: number, counts: string): string {
  const [first = '', ...rest] = counts
    .split(' · ')
    .map((part) => part.trim())
    .filter(Boolean);
  const awake = /^([\d,]+) memor(?:y|ies) awake$/.exec(first);
  if (!awake) return counts;
  const n = Number(awake[1].replace(/,/g, ''));
  const memories = plural(reach, 'memory', 'memories');
  return [
    n === reach ? memories : `${memories}, ${awake[1]} awake`,
    ...rest,
  ].join(' · ');
}

/** Resolves the vendored Mind iframe URL respecting Vite's `BASE_URL`. */
export function mindPageUrl(): string {
  const base =
    typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
      ? import.meta.env.BASE_URL
      : '/';
  const normalized = base.endsWith('/') ? base : `${base}/`;
  return `${normalized}mnemos-mind/mind/index.html?behind`;
}

export type MindState =
  | { kind: 'drawing' }
  | { kind: 'drawn'; counts: string }
  /** Cannot draw WebGL2 here: no GPU, no WebGL2, no float FBO, software rasterizer, or timeout. */
  | { kind: 'cannot'; why: string };

/**
 * Overlay rectangles measured in the iframe's own CSS pixel space (WP-87a):
 * reading axis left/right margins and the transparent head overlay box.
 * Boxes only, never words.
 */
export type MindInsets = {
  left: number;
  right: number;
  head: { left: number; top: number; width: number; height: number };
};

export type MindRegionInfo = {
  k: number;
  n: number;
  name: string;
  words: string[];
  on: boolean;
};

export type MindBurstEvent = {
  key: string;
  kind: 'recall' | 'kept' | 'wake' | 'reflect' | 'cue';
  ids: string[];
  focus?: boolean;
};

export type MindFrameOptions = {
  holdings: () => FeedHoldings | null;
  light: MindLight;
  /** Every memory's id in the current reading (to map engine cell indices back to ids). */
  ids: () => readonly string[];
  onState: (state: MindState) => void;
  onPick: (id: string) => void;
  onLetGo: () => void;
  /** Memory id currently under the pointer, or `null`. */
  onHover: (id: string | null) => void;
  /** Whether the frame starts visible and ticking (`MindFrame.setShown`). */
  shown: boolean;
  /** Distance from the iframe's bottom edge to `#recall`'s top edge, or `null` when hidden. */
  onFoot?: (fromBottom: number | null) => void;
  /** Compact inspector monitor styling (smaller vignette, tighter recenter). */
  compact?: boolean;
  /** Whether floating region headings start visible (defaults to `true`). */
  labelsVisible?: boolean;
  /** Called when the user first drags, zooms, or interacts with the canvas. */
  onInteract?: () => void;
  /** Called once region headings are named (or updated). */
  onRegionsReady?: (regions: MindRegionInfo[]) => void;
  /** Skip the synchronous upfront WebGL2/software-renderer probe (for custom test rigs). */
  skipProbe?: boolean;
};

/** Subset of `window.__mind` exposed by `public/mnemos-mind/mind/mind.js`. */
type MindApi = {
  N: number;
  frames: number;
  selected: number;
  hover: number;
  built: unknown;
  regions?: MindRegionInfo[];
  byId: (id: string) => number | undefined;
  pick: (x: number, y: number) => number;
  closeRoom: () => void;
  highlightIds?: (
    items: Array<{ id: string; score?: number }> | null,
    opts?: { focus?: boolean; wave?: boolean },
  ) => number;
  fireBurst?: (event: MindBurstEvent) => number;
  regionOfId?: (id: string) => { k: number; name: string; n: number } | null;
  hoverId?: (id: string | null) => void;
  hoverRegion?: (k: number) => void;
  flyToRegion?: (k: number) => void;
  recenter?: () => void;
  refreshMemories?: () => void;
};

type FrameWindow = Window &
  typeof globalThis & {
    __mind?: MindApi;
    __mindClasses?: {
      Post?: { prototype: Record<string, unknown> };
      Tissue?: { prototype: Record<string, unknown> };
    };
  };

/** Exact software renderer rejection pattern matching `public/mnemos-mind/mind/mind.js`. */
export const SOFTWARE_RENDERER_RE =
  /swiftshader|llvmpipe|softpipe|lavapipe|software|basic render/i;

/** How long the iframe has to draw its first frame while visible before failing over. */
const START_MS = 60_000;

/** How long a lost WebGL context may recover before falling back to 2D. */
const CONTEXT_LOST_MS = 6_000;

/** Delay after the first rendered frame before region names fade in (instant under Reduce Motion). */
export const NAMES_AFTER_MS = 400;

// ── WebGL2 capability probe ──────────────────────────────────────────

/**
 * Checks whether this browser supports hardware-accelerated WebGL2 with float
 * (or half-float) render targets. Immediately releases its probe context via
 * `WEBGL_lose_context` so no WebGL context slot is held.
 */
export function probeWebGL2(
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
): { ok: true } | { ok: false; why: string } {
  if (!doc || typeof doc.createElement !== 'function') {
    return { ok: false, why: 'no document available' };
  }
  const canvas = doc.createElement('canvas');
  if (typeof canvas?.getContext !== 'function') {
    return { ok: false, why: 'canvas unavailable' };
  }
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
    }) as WebGL2RenderingContext | null;
  } catch {
    return { ok: false, why: 'webgl2 context creation threw' };
  }
  if (!gl) {
    return { ok: false, why: 'no webgl2' };
  }
  try {
    const has = (ext: string) => Boolean(gl?.getExtension(ext));
    if (!has('EXT_color_buffer_float') && !has('EXT_color_buffer_half_float')) {
      return { ok: false, why: 'the GPU cannot draw into float targets' };
    }
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(
      gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '',
    );
    if (SOFTWARE_RENDERER_RE.test(renderer)) {
      return { ok: false, why: `software graphics: ${renderer}` };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      why: err instanceof Error ? err.message : 'webgl2 probe failed',
    };
  } finally {
    try {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      // Probe context already released.
    }
  }
}

// ── colour parsing ───────────────────────────────────────────────────

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

function hslToSrgb(h: number, s: number, l: number): Rgb {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp01(s);
  const lit = clamp01(l);
  const c = (1 - Math.abs(2 * lit - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lit - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [clamp01(r + m), clamp01(g + m), clamp01(b + m)];
}

function parseCssFallback(raw: string): Rgb {
  const v = raw.trim();
  const hex6 = /^#([0-9a-f]{6})$/i.exec(v);
  if (hex6) {
    const h = hex6[1];
    return [
      Number.parseInt(h.slice(0, 2), 16) / 255,
      Number.parseInt(h.slice(2, 4), 16) / 255,
      Number.parseInt(h.slice(4, 6), 16) / 255,
    ];
  }
  const hex3 = /^#([0-9a-f]{3})$/i.exec(v);
  if (hex3) {
    const h = hex3[1];
    return [
      Number.parseInt(h[0] + h[0], 16) / 255,
      Number.parseInt(h[1] + h[1], 16) / 255,
      Number.parseInt(h[2] + h[2], 16) / 255,
    ];
  }
  if (/^hsla?\(/i.test(v)) {
    const nums = v.match(/[\d.]+/g)?.map(Number) ?? [];
    if (nums.length >= 3) {
      return hslToSrgb(nums[0], nums[1] / 100, nums[2] / 100);
    }
  }
  if (/^rgba?\(/i.test(v)) {
    const nums = v.match(/[\d.]+/g)?.map(Number) ?? [];
    if (nums.length >= 3) {
      return [
        clamp01(nums[0] / 255),
        clamp01(nums[1] / 255),
        clamp01(nums[2] / 255),
      ];
    }
  }
  return [0, 0, 0];
}

/** Parses any CSS colour string into sRGB `0..1` (using Canvas 2D with pure fallback). */
export function srgbOf(css: string, doc: Document = document): Rgb {
  if (!css?.trim()) return [0, 0, 0];
  try {
    const canvas = doc.createElement('canvas');
    const g = typeof canvas?.getContext === 'function' ? canvas.getContext('2d') : null;
    if (!g) return parseCssFallback(css);
    g.fillStyle = '#000';
    g.fillStyle = css;
    const v = String(g.fillStyle);
    if (v.startsWith('#') && v.length === 7) {
      return [
        Number.parseInt(v.slice(1, 3), 16) / 255,
        Number.parseInt(v.slice(3, 5), 16) / 255,
        Number.parseInt(v.slice(5, 7), 16) / 255,
      ];
    }
    const n = v.match(/[\d.]+/g)?.slice(0, 3).map(Number);
    if (n && n.length === 3 && n.every(Number.isFinite)) {
      return [clamp01(n[0] / 255), clamp01(n[1] / 255), clamp01(n[2] / 255)];
    }
  } catch {
    // Fall through to pure parser.
  }
  return parseCssFallback(css);
}

const rgbaOf = (v: string) => {
  const m = v.match(/[\d.]+/g)?.map(Number) ?? [];
  if (m.length < 3 || !m.slice(0, 3).every(Number.isFinite)) {
    return { c: [0, 0, 0] as Rgb, a: 0 };
  }
  const a = m.length >= 4 && Number.isFinite(m[3]) ? m[3] : 1;
  return {
    c: [clamp01(m[0] / 255), clamp01(m[1] / 255), clamp01(m[2] / 255)] as Rgb,
    a: clamp01(a),
  };
};

/**
 * Resolves the opaque card background colour behind the mind stage.
 * Checks `[data-luca-one-card]` first (the shell's unified rounded card), then
 * composites ancestor backgrounds, falling back to `--mn-surface` if mounted
 * standalone without an opaque DOM layer.
 */
function cardOf(el: Element): Rgb {
  const doc = el.ownerDocument ?? document;
  const card = doc.querySelector?.('[data-luca-one-card]');
  if (card) {
    const { c, a } = rgbaOf(getComputedStyle(card).backgroundColor);
    if (a >= 0.99) return c;
  }
  const layers: { c: Rgb; a: number }[] = [];
  let hitOpaque = false;
  for (let at: Element | null = el; at; at = at.parentElement) {
    const layer = rgbaOf(getComputedStyle(at).backgroundColor);
    if (layer.a > 0) layers.push(layer);
    if (layer.a >= 0.99) {
      hitOpaque = true;
      break;
    }
  }
  let out: Rgb = [0, 0, 0];
  if (!hitOpaque) {
    const surface =
      getComputedStyle(el).getPropertyValue('--mn-surface').trim() ||
      (doc.documentElement
        ? getComputedStyle(doc.documentElement).getPropertyValue('--mn-surface').trim()
        : '');
    if (surface) {
      out = srgbOf(`hsl(${surface})`, doc);
    } else if (
      doc.documentElement &&
      doc.documentElement.hasAttribute?.('data-luca-shell') &&
      !doc.documentElement.classList?.contains('dark')
    ) {
      out = [1, 1, 1];
    }
  }
  for (const { c, a } of layers.reverse()) {
    out = [
      out[0] * (1 - a) + c[0] * a,
      out[1] * (1 - a) + c[1] * a,
      out[2] * (1 - a) + c[2] * a,
    ];
  }
  return out;
}

/**
 * Reads the place's sRGB palette once from the host element (`card`, `text`,
 * `blue`, `second`), so ink wheel drags and OKLab follow frames only recompute
 * pure `lightOf(colours, ink)`.
 */
export function coloursOf(host: HTMLElement): PlaceColours {
  const doc = host.ownerDocument ?? document;
  const style = getComputedStyle(host);
  const inkVar = style.getPropertyValue('--mn-ink').trim();
  const text: Rgb = style.color
    ? srgbOf(style.color, doc)
    : inkVar
      ? srgbOf(`hsl(${inkVar})`, doc)
      : [0.92, 0.92, 0.92];
  const signal = style.getPropertyValue('--mn-signal').trim();
  const muted = style.getPropertyValue('--mn-ink-muted').trim();
  return {
    card: cardOf(host),
    text,
    blue: srgbOf(signal ? `hsl(${signal})` : '#6d93c9', doc),
    second: muted ? srgbOf(`hsl(${muted})`, doc) : text,
  };
}

// ── iframe stylesheet dressing ───────────────────────────────────────

/**
 * Injects the place's minimalist styling into the vendored Mind iframe before
 * layout: hides the standalone page's chrome, keeps only the docked `#recall`
 * strip and haloed/cased `#regions` labels, keeps `.ui.top` invisible at the
 * app's head rectangle so region labels never collide with the transparent head,
 * and toggles daylight `2px` stroke casing via `html[data-ink]` so live theme
 * switches update atomically inside `Post.finish`.
 */
function dress(doc: Document, light: MindLight, compact = false) {
  const floor = 'var(--floor)';
  const halo = `0 0 2px ${floor},0 0 6px ${floor},0 0 12px ${floor}`;
  doc.documentElement?.toggleAttribute?.('data-ink', light.invert);

  const style = doc.createElement('style');
  style.dataset.polyphonic = 'mind';
  const vignette = compact ? 'inset 0 0 18px 14px' : 'inset 0 0 28px 26px';
  const recenterBottom = compact ? '14px' : '28px';
  style.textContent = `html,body{background:${floor};overflow:hidden}
:root{--sans:-apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;--display:var(--sans);--own:var(--sans);--house:var(--sans)}
.hero > .ui:not(.recenter):not(.top):not(.foot),#full,.paper,#loading,.aside{display:none !important}
.hero > .ui.top{display:block !important;visibility:hidden !important;pointer-events:none !important;left:var(--app-head-left,0px);top:var(--app-head-top,0px);width:var(--app-head-width,0px);height:var(--app-head-height,0px);margin:0;overflow:hidden}
.hero > .ui.foot{display:block !important;left:var(--app-left,30px);right:var(--app-right,30px);bottom:20px;max-width:none;text-shadow:${halo}}
html[data-ink] .hero > .ui.foot{text-shadow:0 0 4px ${floor},0 0 6px ${floor}}
.hero > .ui.foot > :not(#recall){display:none !important}
#recall{display:flex;flex-wrap:wrap;align-items:baseline;column-gap:16px;margin-top:0;transition:opacity .16s linear}
#recall[hidden]{display:none}
@media (prefers-reduced-motion:reduce){#recall{transition:none}}
#r-label{order:0;font:400 12px/16px var(--sans);letter-spacing:0;color:var(--app-ink-2);white-space:nowrap}
#r-cap{order:1;margin:0 0 0 auto;min-height:0;font:400 12px/16px var(--sans);color:var(--app-ink-2);font-variant-numeric:tabular-nums;white-space:nowrap}
#r-track{order:2;flex:1 0 100%;width:auto;max-width:none;height:44px;margin-top:8px}
#r-axis{top:26px;height:18px;font:400 11px/1 var(--mono);font-variant-numeric:tabular-nums lining-nums}
#r-axis span{top:6px}
#regions{opacity:0;visibility:hidden;transition:opacity .32s cubic-bezier(.2,.7,.2,1)}
.region{gap:6px;padding:0 11px;font:500 ${compact ? '10.5px' : '11.5px'}/26px var(--sans);letter-spacing:.012em;color:var(--app-ink-1);text-shadow:${halo};background:radial-gradient(ellipse at center,color-mix(in srgb,${floor} 78%,transparent) 0%,color-mix(in srgb,${floor} 38%,transparent) 56%,transparent 100%);transition:opacity .45s var(--ease),background-color var(--quick)}
html[data-ink] .region{text-shadow:0 0 4px ${floor},0 0 8px ${floor};background:radial-gradient(ellipse at center,color-mix(in srgb,${floor} 84%,transparent) 0%,color-mix(in srgb,${floor} 44%,transparent) 58%,transparent 100%)}
html[data-ink] .region .nm,html[data-ink] .region .ct{-webkit-text-stroke:2px ${floor};paint-order:stroke fill}
.region.on{opacity:.94}
.region.on:hover,.region.on:focus-visible{opacity:1;background:radial-gradient(ellipse at center,color-mix(in srgb,${floor} 92%,transparent) 0%,color-mix(in srgb,${floor} 54%,transparent) 68%,transparent 100%)}
.region .ct{font:inherit;font-weight:400;color:var(--app-ink-2);font-variant-numeric:tabular-nums}
.region .wd{font:inherit;color:var(--app-ink-2);font-variant-numeric:tabular-nums}
#room{visibility:hidden !important;pointer-events:none !important}
.hero::before{content:"";position:absolute;inset:0;pointer-events:none;box-shadow:${vignette} ${floor}}
.recenter{bottom:${recenterBottom};padding:7px 14px;background:color-mix(in srgb,${floor} 80%,transparent);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);box-shadow:inset 0 0 0 var(--hl) color-mix(in srgb,var(--app-ink-1) 14%,transparent);color:var(--app-ink-1);font:500 12px/1 var(--sans)}
.recenter:hover{background:color-mix(in srgb,${floor} 92%,transparent);box-shadow:inset 0 0 0 var(--hl) color-mix(in srgb,var(--app-ink-1) 24%,transparent)}
.hero:has(#recall:not([hidden])) .recenter{bottom:104px}`;

  const inks = doc.createElement('style');
  inks.dataset.polyphonic = 'mind-inks';
  inks.textContent = inkCss(light);

  const place = doc.createElement('style');
  place.dataset.polyphonic = 'mind-place';

  doc.head.append(style, inks, place);
  return { inks, place };
}

/** One CSS rule holding the iframe's floor and two label inks (moves with trim). */
export function inkCss(light: MindLight): string {
  return `:root{--floor:${light.floorCss};--app-ink-1:${light.primaryCss};--app-ink-2:${light.secondaryCss}}`;
}

/** Dynamic layout rules reflecting app overlay boxes, settled region labels, and quiet recall strip. */
export function placeCss(
  insets: MindInsets | null,
  named: boolean,
  quiet = false,
  labelsHidden = false,
): string {
  const px = (n: number) => `${Math.round(n)}px`;
  const at = insets
    ? `:root{--app-left:${px(insets.left)};--app-right:${px(insets.right)};--app-head-left:${px(insets.head.left)};--app-head-top:${px(insets.head.top)};--app-head-width:${px(insets.head.width)};--app-head-height:${px(insets.head.height)}}`
    : '';
  const names = labelsHidden
    ? '#regions{opacity:0 !important;visibility:hidden !important;pointer-events:none !important}'
    : named
      ? '#regions{opacity:1;visibility:visible;transition:opacity .5s cubic-bezier(.2,.7,.2,1)}'
      : '';
  const strip = quiet
    ? '#recall{opacity:0;visibility:hidden;transition:opacity .16s linear,visibility 0s linear .16s}@media (prefers-reduced-motion:reduce){#recall{transition:none}}'
    : '';
  return at + names + strip;
}

// ── renderer light patch (atomic Post.finish + Tissue.draw) ──────────

/**
 * Wraps `Post.prototype.finish` and `Tissue.prototype.draw` inside the iframe's
 * own ES module graph so every rendered WebGL2 frame draws with the current
 * `MindLight` and applies `--mind-trim`, `data-ink`, and `inkCss` atomically
 * in the exact same frame (`shows(light)`), eliminating 1-frame flashes on
 * theme toggle or ink wheel drag.
 */
async function giveLight(
  win: FrameWindow,
  lightNow: () => MindLight,
  shows: (light: MindLight) => void,
): Promise<void> {
  // Prefer direct hooks exported by mind.js (works under strict CSP without unsafe-eval),
  // falling back to dynamic import inside the iframe realm if needed.
  let Post: Record<string, unknown> | undefined = win.__mindClasses?.Post?.prototype;
  let Tissue: Record<string, unknown> | undefined = win.__mindClasses?.Tissue?.prototype;

  if (!Post || !Tissue) {
    const load = (path: string) =>
      new win.Function(
        `return import(${JSON.stringify(new URL(path, win.location.href).href)})`,
      )() as Promise<Record<string, { prototype: Record<string, unknown> }>>;

    const [post, tissue] = await Promise.all([
      load('../engine/post.js'),
      load('../engine/tissue.js'),
    ]);
    Post = post.Post?.prototype;
    Tissue = tissue.Tissue?.prototype;
  }
  if (!Post || !Tissue) throw new Error("the renderer isn't the one copied");

  const patchedKey = '__polyphonicLightPatched';
  if (Post[patchedKey]) return;
  Post[patchedKey] = true;

  const calm = win.matchMedia('(prefers-reduced-motion: reduce)');
  const finish = Post.finish as (o?: object, seed?: number) => void;
  const draw = Tissue.draw as (into: unknown, o?: object) => void;

  Post.finish = function (this: unknown, o: object = {}, seed?: number) {
    const page = o as { exposure?: number; bloom?: number };
    const baseLight = lightNow();
    const cellCount = win.__mind?.N ?? 0;
    const hasSelected = (win.__mind?.selected ?? -1) >= 0;

    // Calibrate exposure & indigo saturation gently for dense minds (thousands of cells)
    // so light mode preserves the airy translucent cobalt/indigo watercolor ink instead of
    // clipping to solid black clumps, and dark mode keeps dense hubs crisp.
    let exposureScale = 1;
    let effectiveLight = baseLight;
    if (baseLight.invert && cellCount > 600) {
      const wholeScale = Math.max(0.42, Math.min(1, Math.pow(600 / cellCount, 0.38)));
      exposureScale = hasSelected ? Math.max(wholeScale, 0.78) : wholeScale;
      const denseTrim = Math.min(0.62, baseLight.trim + 0.18);
      if (Math.abs(denseTrim - baseLight.trim) > 0.005) {
        effectiveLight = { ...baseLight, trim: denseTrim };
      }
    } else if (!baseLight.invert && cellCount > 1500 && !hasSelected) {
      exposureScale = 0.86;
    }

    // Atomic sync: trim, data-ink stroke casing, and label inks flip in this exact frame.
    shows(effectiveLight);
    return finish.call(
      this,
      {
        ...o,
        exposure: (page.exposure ?? 1) * effectiveLight.exposure * exposureScale,
        bloom: (page.bloom ?? PAGE_BLOOM) * effectiveLight.bloom,
        floor: effectiveLight.floor,
        grade: effectiveLight.grade,
      },
      calm.matches ? 1 : seed,
    );
  };

  Tissue.draw = function (this: unknown, into: unknown, o: object = {}) {
    const light = lightNow();
    return draw.call(this, into, {
      ...o,
      fire: light.fire,
      pulse: light.pulse,
    });
  };
}

// ── network fence (in-memory feed only) ──────────────────────────────

function refusing(win: FrameWindow) {
  return function Refused() {
    throw new win.DOMException(
      'Nothing is reached from here.',
      'SecurityError',
    );
  };
}

function installFeed(
  win: FrameWindow,
  root: URL,
  holdings: () => FeedHoldings | null,
  hold: () => Promise<void> | null,
  log: FeedLog,
  onLog: () => void,
) {
  const feed = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new win.Request(input, init);
    const waiting = hold();
    if (waiting) await waiting;
    const answer = await answerFeed(
      new URL(request.url),
      request.method,
      root,
      holdings(),
    );
    log[answer.kind][answer.answered] += 1;
    onLog();
    return new win.Response(JSON.stringify(answer.body), {
      status: answer.status,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const fix = (target: object, name: string, value: unknown) =>
    Object.defineProperty(target, name, {
      configurable: false,
      value,
      writable: false,
    });

  fix(win, 'fetch', feed);
  for (const name of ['XMLHttpRequest', 'WebSocket', 'EventSource']) {
    fix(win, name, refusing(win));
  }
  fix(win.navigator, 'sendBeacon', () => false);
}

// ── volatile storage fence (nothing kept on disk) ────────────────────

/**
 * Pure in-RAM tab-session layout cache (`mnemos.mind.layout.v4.*` keys only,
 * capped at 4 minds). Never touches `localStorage`, `IndexedDB`, or disk, and
 * clears completely when the tab closes — while letting route hops (`/chat` ->
 * `/memory?room=mind`) skip recomputing 3D lobe coordinates.
 */
const MAX_SESSION_LAYOUTS = 4;
const SESSION_LAYOUT_PREFIX = 'mnemos.mind.layout.v5.';
const sessionLayouts = new Map<string, string>();
const sessionLayoutListeners = new Set<(agentKey: string) => void>();

export type CachedMindPlaces = Record<string, [number, number, number, number?]>;

/** Reads the pure-RAM v5 3D Mnemos coordinates for an agent when already computed in this tab. */
export function getSessionMindLayout(agentId: string): CachedMindPlaces | null {
  const raw = sessionLayouts.get(`${SESSION_LAYOUT_PREFIX}${agentId}`);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as CachedMindPlaces) : null;
  } catch {
    return null;
  }
}

/** Subscribes to pure-RAM layout updates so ambient Mind surfaces adopt exact coordinates automatically. */
export function subscribeSessionMindLayout(
  listener: (agentId: string) => void,
): () => void {
  sessionLayoutListeners.add(listener);
  return () => {
    sessionLayoutListeners.delete(listener);
  };
}

/** An in-memory `Storage` implementation discarded when the iframe is destroyed. */
export function memoryStorage(shareSessionLayout = false) {
  const items = new Map<string, string>();
  const isLayoutKey = (key: string) =>
    shareSessionLayout && key.startsWith(SESSION_LAYOUT_PREFIX);
  return {
    get length() {
      return items.size;
    },
    key: (index: number) => [...items.keys()][index] ?? null,
    getItem: (key: string) => {
      const k = String(key);
      if (isLayoutKey(k)) {
        const cached = sessionLayouts.get(k);
        if (cached !== undefined) return cached;
      }
      return items.get(k) ?? null;
    },
    setItem: (key: string, value: string) => {
      const k = String(key);
      const v = String(value);
      items.set(k, v);
      if (isLayoutKey(k)) {
        sessionLayouts.delete(k);
        sessionLayouts.set(k, v);
        while (sessionLayouts.size > MAX_SESSION_LAYOUTS) {
          const oldest = sessionLayouts.keys().next().value;
          if (oldest !== undefined) sessionLayouts.delete(oldest);
          else break;
        }
        const agentKey = k.slice(SESSION_LAYOUT_PREFIX.length);
        for (const listener of sessionLayoutListeners) {
          try {
            listener(agentKey);
          } catch {
            // Keep layout broadcast fault-isolated.
          }
        }
      }
    },
    removeItem: (key: string) => {
      const k = String(key);
      items.delete(k);
      if (isLayoutKey(k)) sessionLayouts.delete(k);
    },
    clear: () => items.clear(),
  };
}

/** Replaces `mind/keep.js` with a worker that drops and neuters transferred buffers. */
function keeperOfNothing(win: FrameWindow) {
  return {
    onmessage: null,
    onmessageerror: null,
    onerror: null,
    postMessage(
      _message: unknown,
      transfer?: Transferable[] | StructuredSerializeOptions,
    ) {
      const moved = Array.isArray(transfer) ? transfer : transfer?.transfer;
      if (!moved?.length) return;
      try {
        win.structuredClone(moved, { transfer: moved });
      } catch {
        // Nothing transferable left to release.
      }
    },
    terminate() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  };
}

function keepNothing(win: FrameWindow, doc: Document) {
  const own = (target: object, name: string, value: unknown) =>
    Object.defineProperty(target, name, {
      configurable: false,
      get: () => value,
    });
  const refuse = () => {
    throw new win.DOMException('Nothing is kept from here.', 'SecurityError');
  };

  own(win, 'localStorage', memoryStorage(true));
  own(win, 'sessionStorage', memoryStorage(false));
  own(win, 'indexedDB', {
    open: refuse,
    deleteDatabase: refuse,
    databases: () => Promise.resolve([]),
    cmp: refuse,
  });
  own(win, 'caches', {
    open: () =>
      Promise.reject(
        new win.DOMException('Nothing is kept from here.', 'SecurityError'),
      ),
    has: () => Promise.resolve(false),
    keys: () => Promise.resolve([]),
    match: () => Promise.resolve(undefined),
    delete: () => Promise.resolve(false),
  });
  Object.defineProperty(doc, 'cookie', {
    configurable: false,
    get: () => '',
    set: () => {},
  });

  const RealWorker = win.Worker;
  function Worker(url: string | URL, options?: WorkerOptions) {
    const where = new URL(String(url), win.location.href);
    if (where.pathname.endsWith('/mind/keep.js')) return keeperOfNothing(win);
    return new RealWorker(url, options);
  }
  Object.defineProperty(win, 'Worker', {
    configurable: false,
    value: Worker,
    writable: false,
  });
}

function originOf(win: FrameWindow): string {
  const origin = win.location?.origin;
  return origin && origin !== 'null' ? origin : '/';
}

// ── MindFrame class ──────────────────────────────────────────────────

/**
 * Manages one mounted WebGL2 Mind iframe from creation to full GPU release.
 * Pauses cleanly while hidden (`setShown(false)`) without losing state, updates
 * light/theme/ink atomically on the living frame (`setLight`), and releases
 * WebGL context + timers + listeners + DOM node on `destroy()`.
 */
export class MindFrame {
  readonly frame: HTMLIFrameElement;
  readonly log: FeedLog = emptyLog();
  readonly startedAt = performance.now();
  firstPictureAt: number | null = null;
  /** Whether the fetch fence was installed before the iframe module script ran. */
  fedInTime: boolean | null = null;

  private readonly options: MindFrameOptions;
  private readonly abort = new AbortController();
  private state: MindState = { kind: 'drawing' };
  private win: FrameWindow | null = null;
  private api: MindApi | null = null;
  private ids: string[] = [];
  private built: unknown = null;
  private want: string | null = null;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private undo: (() => void)[] = [];
  private gone = false;
  private paused: boolean;
  private parked = new Map<number, FrameRequestCallback>();
  private nextParked = -1;
  private realFrame: ((run: FrameRequestCallback) => number) | null = null;
  private held: (() => void)[] = [];
  private startTimer: ReturnType<typeof setTimeout> | null = null;
  private placeStyle: HTMLStyleElement | null = null;
  private inkStyle: HTMLStyleElement | null = null;
  private light: MindLight;
  private shown: MindLight;
  private lightReady = false;
  private minFrameToShow = 1;
  private revealFrame = 0;
  private insets: MindInsets | null = null;
  private named = false;
  private stripQuiet = false;
  private labelsHidden: boolean;
  private pendingBurst: MindBurstEvent | null = null;
  private interacted = false;

  constructor(host: HTMLElement, options: MindFrameOptions) {
    this.options = options;
    this.light = options.light;
    this.shown = options.light;
    this.paused = !options.shown;
    this.labelsHidden = options.labelsVisible === false;

    const frame = document.createElement('iframe');
    frame.className = 'poly-mind-frame';
    frame.title = 'The mind: every memory a cell, every link a fibre';
    frame.tabIndex = -1;
    frame.dataset.testid = 'mnemos-mind-frame';
    frame.dataset.feed = logLine(this.log);
    frame.dataset.shown = String(options.shown);
    if (options.light.invert) {
      frame.dataset.ink = '';
      frame.style.setProperty('--mind-trim', String(options.light.trim));
    }
    this.frame = frame;

    // Fast synchronous GPU/software-renderer check in real browsers to fail over
    // straight to the 2D map with zero console noise or loading flash.
    if (!options.skipProbe && typeof HTMLCanvasElement !== 'undefined') {
      const check = probeWebGL2(host.ownerDocument ?? document);
      if (check.ok === false) {
        const reason = check.why;
        this.later(() => this.cannot(reason), 0);
        return;
      }
    }

    host.append(frame);
    const onMessage = (event: MessageEvent) => this.heard(event);
    window.addEventListener('message', onMessage);
    this.undo.push(() => window.removeEventListener('message', onMessage));

    frame.src = mindPageUrl();
    this.catchStart(frame.contentDocument);
    if (!this.paused) this.armStart();
  }

  /** Pauses drawing and feed requests while hidden without tearing down WebGL state. */
  setShown(shown: boolean): void {
    if (this.gone || shown === !this.paused) return;
    this.paused = !shown;
    this.frame.dataset.shown = String(shown);
    const win = this.win;
    if (win) win.document.dispatchEvent(new win.Event('visibilitychange'));
    if (!shown) {
      if (this.startTimer) clearTimeout(this.startTimer);
      this.startTimer = null;
      return;
    }
    const run = this.realFrame;
    if (run) {
      for (const waiting of this.parked.values()) run(waiting);
    }
    this.parked.clear();
    this.letAsk();
    if (this.state.kind === 'drawing') this.armStart();
    if (this.light !== this.shown) this.stirReveal();
    this.apply();
  }

  /** Reports where the transparent head & reading axis sit in the iframe's pixels. */
  place(insets: MindInsets): void {
    this.insets = insets;
    this.restyle();
  }

  /** Fades the `#recall` strip out (160ms) when a narrow picked card needs its space. */
  quiet(on: boolean): void {
    if (this.stripQuiet === on) return;
    this.stripQuiet = on;
    this.restyle();
  }

  /** Shows or hides the floating region labels cleanly without rebuilding. */
  setLabelsVisible(visible: boolean): void {
    const hidden = !visible;
    if (this.labelsHidden === hidden) return;
    this.labelsHidden = hidden;
    this.restyle();
  }

  /** Highlights search matches inside the live constellation and glides toward them. */
  setSearchHighlight(
    items: Array<{ id: string; score?: number }> | null,
    opts?: { focus?: boolean; wave?: boolean },
  ): number {
    if (this.gone || !this.api?.highlightIds) return 0;
    return this.api.highlightIds(items, opts);
  }

  /** Ignites a live recall or newly kept memory wave across cells and linked fibres. */
  fireBurst(event: MindBurstEvent): number {
    if (this.gone) return 0;
    if (!this.api?.fireBurst) {
      this.pendingBurst = event;
      return 0;
    }
    this.pendingBurst = null;
    return this.api.fireBurst(event);
  }

  /** Highlights one memory cell (and its ties) from an external list hover. */
  hoverMemory(id: string | null): void {
    if (this.gone || !this.api?.hoverId) return;
    this.api.hoverId(id);
  }

  /** Highlights an entire thematic region cluster from an external chip hover. */
  hoverRegion(k: number): void {
    if (this.gone || !this.api?.hoverRegion) return;
    this.api.hoverRegion(k);
  }

  /** Glides the camera smoothly into a named thematic region. */
  flyToRegion(k: number): void {
    if (this.gone || !this.api?.flyToRegion) return;
    this.api.flyToRegion(k);
  }

  /** Returns the camera smoothly to the whole-mind home frame. */
  recenter(): void {
    if (this.gone || !this.api?.recenter) return;
    this.api.recenter();
  }

  /** Prompts the live Mind engine to ingest newly added/edited/removed memories promptly. */
  refreshMemories(): void {
    if (this.gone || !this.api?.refreshMemories) return;
    this.api.refreshMemories();
  }

  /** Returns the currently named regions from the engine. */
  getRegions(): MindRegionInfo[] {
    return this.api?.regions ?? [];
  }

  /** Looks up which named thematic cluster a memory belongs to. */
  regionOfMemory(id: string): { k: number; name: string; n: number } | null {
    if (this.gone || !this.api?.regionOfId) return null;
    return this.api.regionOfId(id);
  }

  /** Focuses one memory (triggering local high-detail rebuild) or restores the whole mind. */
  show(id: string | null): void {
    this.want = id;
    this.apply();
  }

  /** Alias for `show(memoryId)` matching the web contract. */
  pick(memoryId: string | null): void {
    this.show(memoryId);
  }

  /**
   * Updates the living frame's light (from ink wheel drag OR dark ↔ light theme
   * switch) without recreating the iframe. `Post.finish` calls `shows(light)`
   * atomically on the exact frame drawn, preventing any 1-frame flash.
   */
  setLight(light: MindLight): void {
    if (this.gone) return;
    this.light = light;
    if (this.paused) return;
    this.stirReveal();
  }

  /** Tears down the iframe, WebGL2 context, timers, observers, listeners, and pending fetches. */
  destroy(): void {
    if (this.gone) return;
    this.gone = true;
    this.abort.abort();
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    if (this.startTimer) clearTimeout(this.startTimer);
    this.startTimer = null;
    this.parked.clear();
    this.letAsk();
    for (const undo of this.undo.splice(0)) undo();
    try {
      const canvas = this.win?.document.getElementById('mind') as
        | HTMLCanvasElement
        | null
        | undefined;
      const gl = canvas?.getContext('webgl2');
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      // Iframe window already torn down.
    }
    if (this.revealFrame) cancelAnimationFrame(this.revealFrame);
    this.revealFrame = 0;
    this.win = null;
    this.api = null;
    this.placeStyle = null;
    this.inkStyle = null;
    this.frame.remove();
  }

  private stirReveal(): void {
    if (this.revealFrame || this.gone || this.paused) return;
    this.revealFrame = requestAnimationFrame(() => {
      this.revealFrame = 0;
      if (!this.gone && !this.paused && this.win) {
        this.win.postMessage({ mnemos: 'reveal' }, originOf(this.win));
      }
    });
  }

  private restyle(): void {
    if (this.gone || !this.placeStyle) return;
    const text = placeCss(this.insets, this.named, this.stripQuiet, this.labelsHidden);
    if (this.placeStyle.textContent !== text) {
      this.placeStyle.textContent = text;
    }
  }

  /** Applies frame flip/trim, `html[data-ink]` stroke casing, and label inks atomically. */
  private shows(light: MindLight): void {
    if (this.gone || light === this.shown) return;
    const was = this.shown;
    this.shown = light;
    if (light.invert !== was.invert) {
      if (light.invert) {
        this.frame.dataset.ink = '';
        this.frame.style.setProperty('--mind-trim', String(light.trim));
      } else {
        delete this.frame.dataset.ink;
        this.frame.style.removeProperty('--mind-trim');
      }
      this.win?.document.documentElement?.toggleAttribute?.(
        'data-ink',
        light.invert,
      );
    } else if (light.invert && light.trim !== was.trim) {
      this.frame.style.setProperty('--mind-trim', String(light.trim));
    }
    const text = inkCss(light);
    if (this.inkStyle && this.inkStyle.textContent !== text) {
      this.inkStyle.textContent = text;
    }
  }

  private armStart(): void {
    if (this.startTimer) clearTimeout(this.startTimer);
    this.startTimer = setTimeout(() => {
      this.startTimer = null;
      if (!this.gone && !this.paused && this.state.kind === 'drawing') {
        this.cannot("it didn't start in time");
      }
    }, START_MS);
  }

  private letAsk(): void {
    for (const go of this.held.splice(0)) go();
  }

  private hold(): Promise<void> | null {
    if (!this.paused || this.gone) return null;
    return new Promise((go) => this.held.push(go));
  }

  private pace(win: FrameWindow, doc: Document): void {
    const request = win.requestAnimationFrame.bind(win);
    const cancel = win.cancelAnimationFrame.bind(win);
    this.realFrame = request;

    Object.defineProperty(win, 'requestAnimationFrame', {
      configurable: false,
      writable: false,
      value: (run: FrameRequestCallback) => {
        if (!this.paused) return request(run);
        const id = this.nextParked--;
        this.parked.set(id, run);
        return id;
      },
    });
    Object.defineProperty(win, 'cancelAnimationFrame', {
      configurable: false,
      writable: false,
      value: (id: number) => {
        if (id < 0) this.parked.delete(id);
        else cancel(id);
      },
    });

    const proto = win.Document.prototype;
    const hidden = Object.getOwnPropertyDescriptor(proto, 'hidden')?.get;
    const state = Object.getOwnPropertyDescriptor(proto, 'visibilityState')?.get;
    Object.defineProperty(doc, 'hidden', {
      configurable: false,
      get: () => this.paused || Boolean(hidden?.call(doc)),
    });
    Object.defineProperty(doc, 'visibilityState', {
      configurable: false,
      get: () => (this.paused ? 'hidden' : (state?.call(doc) ?? 'visible')),
    });
  }

  private later(run: () => void, ms: number): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      if (!this.gone) run();
    }, ms);
    this.timers.add(timer);
  }

  private setState(state: MindState): void {
    if (this.gone) return;
    this.state = state;
    this.options.onState(state);
  }

  private cannot(why: string): void {
    if (this.gone || this.state.kind === 'cannot') return;
    if (this.startTimer) {
      clearTimeout(this.startTimer);
      this.startTimer = null;
    }
    this.setState({ kind: 'cannot', why });
  }

  /**
   * Catches the same-origin iframe window the moment navigation commits, before
   * its `type="module"` script executes, via a zero-delay `MessageChannel` pump.
   */
  private catchStart(blank: Document | null): void {
    const channel = new MessageChannel();
    const until = performance.now() + START_MS;
    const look = () => {
      if (this.gone || this.abort.signal.aborted) {
        channel.port1.close();
        return;
      }
      const doc = this.frame.contentDocument;
      const win = this.frame.contentWindow as FrameWindow | null;
      if (doc && win && doc !== blank && win.location.href !== 'about:blank') {
        channel.port1.close();
        this.started(win, doc);
        return;
      }
      if (performance.now() > until) {
        channel.port1.close();
        return;
      }
      channel.port2.postMessage(0);
    };
    channel.port1.onmessage = look;
    this.undo.push(() => channel.port1.close());
    look();
  }

  private started(win: FrameWindow, doc: Document): void {
    this.win = win;
    this.fedInTime = doc.readyState === 'loading';
    const root = new URL('../', win.location.href);
    const holdings = () => (this.gone ? null : this.options.holdings());

    installFeed(
      win,
      root,
      holdings,
      () => this.hold(),
      this.log,
      () => {
        this.frame.dataset.feed = logLine(this.log);
      },
    );
    keepNothing(win, doc);
    this.pace(win, doc);

    const onError = (event: ErrorEvent | PromiseRejectionEvent) => {
      event.preventDefault();
      if (!this.api) {
        const why =
          typeof win.ErrorEvent === 'function' && event instanceof win.ErrorEvent
            ? event.message
            : String((event as PromiseRejectionEvent).reason ?? 'engine error');
        this.cannot(why);
      }
    };
    win.addEventListener('error', onError);
    win.addEventListener('unhandledrejection', onError);

    const applyDress = () => {
      if (this.gone) return;
      const { inks, place } = dress(doc, this.shown, Boolean(this.options.compact));
      this.inkStyle = inks;
      this.placeStyle = place;
      this.restyle();
    };
    if (doc.head) {
      applyDress();
    } else {
      const observer = new win.MutationObserver(() => {
        if (!doc.head) return;
        observer.disconnect();
        applyDress();
      });
      observer.observe(doc, { childList: true, subtree: true });
      this.undo.push(() => observer.disconnect());
    }

    const onDomReady = () => {
      if (this.gone) return;
      const patchNow = () =>
        giveLight(
          win,
          () => this.light,
          (light) => this.shows(light),
        )
          .then(() => {
            if (this.gone) return;
            const drawnBeforePatch = win.__mind?.frames ?? 0;
            this.minFrameToShow = drawnBeforePatch + 1;
            this.lightReady = true;
            if (drawnBeforePatch > 0 && !this.paused) {
              win.postMessage({ mnemos: 'reveal' }, originOf(win));
              // Safety fallback if the page is static and doesn't emit a new frame.
              this.later(() => {
                this.minFrameToShow = 1;
              }, 400);
            }
          })
          .catch(() => {
            // Still reveal using the engine's built-in light if patching fails.
            this.minFrameToShow = 1;
            this.lightReady = true;
          });

      void patchNow();
      win.postMessage({ mnemos: 'reveal' }, originOf(win));
      this.bind(win);
      this.watch(win);
    };

    if (doc.readyState === 'loading') {
      doc.addEventListener('DOMContentLoaded', onDomReady, { once: true });
    } else {
      onDomReady();
    }
  }

  private heard(event: MessageEvent): void {
    if (!this.win || event.source !== this.win) return;
    const what = (event.data as { mnemos?: string } | null)?.mnemos;
    if (what === 'cannot') this.cannot("the page said it can't draw");
  }

  private watch(win: FrameWindow): void {
    const poll = () => {
      if (this.gone) return;
      const api = win.__mind;
      if (api && api.frames >= this.minFrameToShow && this.lightReady) {
        this.api = api;
        if (this.startTimer) {
          clearTimeout(this.startTimer);
          this.startTimer = null;
        }
        this.firstPictureAt = performance.now();
        this.frame.dataset.drawn = '';
        this.frame.dataset.firstPictureMs = String(
          Math.round(this.firstPictureAt - this.startedAt),
        );
        this.frame.dataset.fedInTime = String(this.fedInTime);

        const counts = win.document.getElementById('who-sub');
        const say = () =>
          this.setState({
            kind: 'drawn',
            counts: counts?.textContent?.trim() ?? '',
          });
        if (counts) {
          const observer = new win.MutationObserver(say);
          observer.observe(counts, {
            childList: true,
            characterData: true,
            subtree: true,
          });
          this.undo.push(() => observer.disconnect());
        }
        say();
        this.apply();
        if (this.pendingBurst && api.fireBurst) {
          const burst = this.pendingBurst;
          this.pendingBurst = null;
          this.later(() => {
            if (!this.gone) this.api?.fireBurst?.(burst);
          }, 260);
        }
        this.watchContext(win);
        this.watchFoot(win);

        const calm = win.matchMedia('(prefers-reduced-motion: reduce)').matches;
        this.later(
          () => {
            this.named = true;
            this.restyle();
            this.pollRegionsReady(0);
          },
          calm ? 0 : NAMES_AFTER_MS,
        );
        return;
      }
      if (this.state.kind !== 'cannot') this.later(poll, 100);
    };
    poll();
  }

  private watchFoot(win: FrameWindow): void {
    const tell = this.options.onFoot;
    const strip = win.document.getElementById('recall');
    if (!tell || !strip) return;
    const say = () => {
      if (this.gone) return;
      const r = strip.getBoundingClientRect();
      tell(strip.hidden || !r.height ? null : win.innerHeight - r.top);
    };
    const watcher = new win.ResizeObserver(say);
    watcher.observe(strip);
    this.undo.push(() => watcher.disconnect());
    say();
  }

  private watchContext(win: FrameWindow): void {
    const canvas = win.document.getElementById('mind');
    if (!canvas) return;
    let lost: ReturnType<typeof setTimeout> | null = null;
    const onLost = () => {
      if (this.gone) return;
      if (lost) {
        clearTimeout(lost);
        this.timers.delete(lost);
      }
      lost = setTimeout(() => {
        if (lost) this.timers.delete(lost);
        lost = null;
        if (!this.gone) this.cannot('the graphics card let it go');
      }, CONTEXT_LOST_MS);
      this.timers.add(lost);
    };
    const onBack = () => {
      if (lost) {
        clearTimeout(lost);
        this.timers.delete(lost);
        lost = null;
      }
      if (!this.gone && !this.paused) this.stirReveal();
    };
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onBack);
    this.undo.push(() => {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onBack);
    });
  }

  private idOf(index: number): string | null {
    const api = this.api;
    if (!api || index < 0) return null;
    if (api.built !== this.built) {
      this.built = api.built;
      this.ids = [];
      for (const id of this.options.ids()) {
        const i = api.byId(id);
        if (i !== undefined) this.ids[i] = id;
      }
    }
    return this.ids[index] ?? null;
  }

  private apply(): void {
    const api = this.api;
    const win = this.win;
    if (!api || !win) return;
    const want = this.want ? (api.byId(this.want) ?? -1) : -1;
    if (want >= 0 && api.selected !== want) {
      win.postMessage(
        {
          mnemos: 'reveal',
          hash: `#memory/${encodeURIComponent(this.want ?? '')}`,
        },
        originOf(win),
      );
    } else if (want < 0 && api.selected >= 0) {
      api.closeRoom();
    }
  }

  private pollRegionsReady(attempt: number): void {
    if (this.gone || !this.options.onRegionsReady) return;
    const regions = this.api?.regions ?? [];
    if (regions.some((r) => r.name)) {
      this.options.onRegionsReady(regions);
      return;
    }
    if (attempt < 15) {
      this.later(() => this.pollRegionsReady(attempt + 1), 250);
    }
  }

  private markInteracted(): void {
    if (this.interacted || this.gone) return;
    this.interacted = true;
    this.options.onInteract?.();
  }

  private bind(win: FrameWindow): void {
    let down: { x: number; y: number; t: number } | null = null;
    const onPointerDown = (e: PointerEvent) => {
      this.markInteracted();
      down =
        e.button === 0
          ? { x: e.clientX, y: e.clientY, t: performance.now() }
          : null;
    };
    const onWheel = () => this.markInteracted();
    const onPointerUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      const api = this.api;
      if (!api || !d) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) >= 6) return;
      if (performance.now() - d.t >= 450) return;
      if (!(e.target as Element | null)?.closest?.('canvas')) return;
      const id = this.idOf(api.pick(e.clientX, e.clientY));
      if (id) this.options.onPick(id);
    };

    win.addEventListener('pointerdown', onPointerDown);
    win.addEventListener('wheel', onWheel, { passive: true });
    win.addEventListener('pointerup', onPointerUp);

    let named: string | null = null;
    let looking = 0;
    const name = () => {
      looking = 0;
      const api = this.api;
      if (!api || this.gone) return;
      const id = api.hover >= 0 ? this.idOf(api.hover) : null;
      if (id === named) return;
      named = id;
      this.options.onHover(id);
    };
    const look = () => {
      if (!looking) looking = requestAnimationFrame(name);
    };
    win.addEventListener('pointermove', look);
    const docEl = win.document.documentElement;
    docEl.addEventListener('pointerleave', look);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (this.want) this.options.onLetGo();
    };
    win.addEventListener('keydown', onKeyDown, true);

    this.undo.push(() => {
      cancelAnimationFrame(looking);
      win.removeEventListener('pointerdown', onPointerDown);
      win.removeEventListener('wheel', onWheel);
      win.removeEventListener('pointerup', onPointerUp);
      win.removeEventListener('pointermove', look);
      docEl.removeEventListener('pointerleave', look);
      win.removeEventListener('keydown', onKeyDown, true);
    });
  }
}
