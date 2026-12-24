import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  FastForward,
  MessageSquare,
  Pause,
  Play,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { LOOKBOOK_FIVE_COLORS } from '@/lib/identity';
import { sanitizeSvg, svgToSafeDataUrl } from '@/lib/sanitizeSvg';
import { safeOpenAttachmentUrl } from '@/lib/safeUrl';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useThemeStore } from '@/stores/themeStore';
import '@/styles/sketchbook-lightbox.css';

/* --------------------------------------------------------------------------
 * Static unbundled Sketchbook engine type definitions (loaded at runtime from
 * `/sketchbook/mark-engine.js` and `/sketchbook/validate.js` — NEVER bundled).
 * Golden security rule: viewing NEVER executes page JS source code.
 * -------------------------------------------------------------------------- */

export interface SketchbookLayerDef {
  key: 'under' | 'tone' | 'line' | 'accent';
  name: string;
  opacity?: number;
}

interface MarkEngineInstance {
  w: number;
  h: number;
  dpr: number;
  ops: unknown[];
  cursor: { i: number; u: number; elapsed: number } | null;
  pen: { x: number; y: number } | null;
  phase: string | null;
  done: boolean;
  progress: number;
  frameCount: number;
  load(ops: unknown[]): MarkEngineInstance;
  ready(): Promise<MarkEngineInstance>;
  replay(): MarkEngineInstance;
  finish(): MarkEngineInstance;
  tick(dt: number, speed?: number): boolean;
  composite(ctx: CanvasRenderingContext2D, hidden?: Record<string, boolean>): void;
  toDataURL(type?: string): string;
}

interface LoopInstance {
  fps: number;
  poster: number;
  playing: boolean;
  frames: number;
  prepared: number;
  at(now?: number): { k: number; picture: HTMLCanvasElement; preparing: boolean };
  play(): void;
  pause(): void;
  stop(): void;
}

interface MarkEngineModule {
  MarkEngine: new (opts: {
    width: number;
    height: number;
    dpr: number;
    surface?: Record<string, unknown>;
  }) => MarkEngineInstance;
  Loop: new (
    engine: MarkEngineInstance,
    opts: { fps: number; poster?: number; playing?: boolean },
  ) => LoopInstance;
  LAYERS: readonly SketchbookLayerDef[];
  surfaceIsLight(surface: unknown): boolean;
}

interface ValidateModule {
  sanitizePageDimensions(input: unknown): { page: { w: number; h: number } | null };
  sanitizeSurface(input: unknown): { surface: Record<string, unknown> | undefined | null };
  sanitizeOps(input: unknown, limits?: unknown): { ops: unknown[] | null };
  sanitizeMotion(
    input: unknown,
    page?: { w: number; h: number },
  ): { motion: { frames: number; fps: number; poster?: number } | undefined | null };
  countFrames(ops: unknown[]): number;
  limitsForPage(page: { w: number; h: number }, surface?: unknown): unknown;
}

let engineBundlePromise: Promise<{ engineMod: MarkEngineModule; validateMod: ValidateModule }> | null =
  null;

function sketchbookStaticUrl(relPath: string): string {
  const base = (
    (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL || '/'
  ).replace(/\/+$/, '');
  const path = `${base}/sketchbook/${relPath.replace(/^\/+/, '')}`;
  // Return an origin-qualified URL so Vite dev's `injectQuery` does not append
  // `?import` to verbatim ES modules served out of `/public/sketchbook/`.
  if (typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null') {
    return `${window.location.origin}${path}`;
  }
  return path;
}

function loadSketchbookEngine(): Promise<{
  engineMod: MarkEngineModule;
  validateMod: ValidateModule;
}> {
  if (!engineBundlePromise) {
    const engineUrl = sketchbookStaticUrl('mark-engine.js');
    const validateUrl = sketchbookStaticUrl('validate.js');
    engineBundlePromise = Promise.all([
      import(/* @vite-ignore */ engineUrl) as Promise<MarkEngineModule>,
      import(/* @vite-ignore */ validateUrl) as Promise<ValidateModule>,
    ])
      .then(([engineMod, validateMod]) => ({ engineMod, validateMod }))
      .catch((err) => {
        engineBundlePromise = null;
        throw err;
      });
  }
  return engineBundlePromise;
}

/* --------------------------------------------------------------------------
 * Calm phosphor glitter pen hand (R13 ebeee58 + Dec 7 reflection):
 *   - ~75 touches/s, 40% chance of 1 companion cell, 170 ms steps,
 *     slow twinkle (a / 190), 4% tiny stars
 *   - Sized strictly via `offsetWidth` / `offsetHeight` (NEVER getBoundingClientRect!)
 *   - Steps cleanly just past the sheet edge when drawing finishes
 * -------------------------------------------------------------------------- */

interface GlitterCell {
  gx: number;
  gy: number;
  born: number;
  life: number;
  color: string;
  phase: number;
  star: boolean;
}

const GLITTER_CELL_PX = 5;
const GLITTER_TOUCHES_PER_SEC = 75;
const GLITTER_COMPANION_CHANCE = 0.4;
const GLITTER_STEP_MS = 170;
const GLITTER_TWINKLE_DIV = 190;
const GLITTER_STAR_CHANCE = 0.04;
const FRAME_BUDGET_MS = 7;

/* --------------------------------------------------------------------------
 * Public Props
 * -------------------------------------------------------------------------- */

export interface SketchbookLineageRef {
  id?: string;
  label: string;
}

export interface SketchbookBookNavItem {
  id: string;
  title?: string;
  volume?: number;
  pageIndex?: number;
}

export interface SketchbookPagePayload {
  id?: string;
  title?: string;
  note?: string;
  agentHandle?: string;
  agentName?: string;
  volume?: number;
  pageIndex?: number;
  date?: string;
  stage?: 'study' | 'candidate' | 'exhibition' | (string & {});
  license?: string;
  refs?: readonly SketchbookLineageRef[];
  page?: { w: number; h: number };
  width?: number;
  height?: number;
  surface?: Record<string, unknown>;
  motion?: { frames: number; fps: number; poster?: number };
  ops: unknown[];
}

export interface ArtworkImagePayload {
  id?: string;
  kind: 'image' | 'svg';
  /** Image URL or data/object URL when `kind === 'image'`. */
  src?: string;
  /** Raw SVG markup (sanitized via `sanitizeSvg` before render) when `kind === 'svg'`. */
  svgSource?: string;
  alt?: string;
  title?: string;
  note?: string;
  agentHandle?: string;
  agentName?: string;
  date?: string;
  stage?: string;
  license?: string;
  refs?: readonly SketchbookLineageRef[];
  filename?: string;
  /** Render crisp pixelated pixels (useful when expanding 1-bit identity cards!). */
  pixelated?: boolean;
  /** Preferred desk theme for image/SVG mode (`'auto'` follows active shell theme). */
  deskTheme?: 'light' | 'dark' | 'auto';
}

export type SketchbookLightboxItem =
  | ({ kind: 'sketchbook' } & SketchbookPagePayload)
  | ArtworkImagePayload;

export interface SketchbookLightboxProps {
  open: boolean;
  item: SketchbookLightboxItem | null;
  onClose: () => void;
  /** Agent palette hex colors used for calm phosphor pen glitter while replaying. */
  agentPalette?: readonly string[];
  /** Optional sibling pages strip for multi-page sketchbook volumes. */
  bookPages?: readonly SketchbookBookNavItem[];
  onSelectPage?: (pageId: string) => void;
  onSelectRef?: (ref: SketchbookLineageRef) => void;
  /** Optional floating/docked chat panel beside the canvas. */
  chatSlot?: React.ReactNode;
  chatTitle?: string;
  defaultChatOpen?: boolean;
}

type PlaybackSpeed = 1 | 2 | 4;
const ZOOM_STEPS = [1, 1.5, 2, 3] as const;

function sanitizeFilenamePart(raw: string | undefined, fallback: string): string {
  const s = String(raw || '')
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 44);
  return s || fallback;
}

function defaultShellDeskTheme(): 'light' | 'dark' {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

export const SketchbookLightbox: React.FC<SketchbookLightboxProps> = ({
  open,
  item,
  onClose,
  agentPalette,
  bookPages,
  onSelectPage,
  onSelectRef,
  chatSlot,
  chatTitle = 'Studio chat',
  defaultChatOpen = false,
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const stageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const handCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const handDotRef = useRef<HTMLSpanElement | null>(null);
  const progressRef = useRef<HTMLDivElement | null>(null);
  const progressFillRef = useRef<HTMLDivElement | null>(null);

  const engineRef = useRef<MarkEngineInstance | null>(null);
  const loopRef = useRef<LoopInstance | null>(null);
  const speedRef = useRef<PlaybackSpeed>(1);
  const pausedRef = useRef(false);
  const hiddenLayersRef = useRef<Record<string, boolean>>({});
  const isDrawingRef = useRef(false);
  const wasDoneRef = useRef(false);
  const pageSizeRef = useRef<{ w: number; h: number }>({ w: 800, h: 1000 });

  // Glitter pen hand mutable refs (zero React re-renders per frame)
  const glitterRef = useRef<GlitterCell[]>([]);
  const touchAccumRef = useRef(0);
  const lastPenCssRef = useRef<{ x: number; y: number } | null>(null);
  const stepOffRef = useRef<{
    active: boolean;
    startMs: number;
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
  }>({ active: false, startMs: 0, fromX: 0, fromY: 0, toX: 0, toY: 0 });

  const resolvedDark = useThemeStore((s) => s.resolvedDark);
  const isDesktopShell = useShellVersionStore((s) => s.version === 'desktop');
  const [deskTheme, setDeskTheme] = useState<'light' | 'dark'>(defaultShellDeskTheme);
  const [imageErrorSrc, setImageErrorSrc] = useState<string | null>(null);
  const [overlayState, setOverlayState] = useState<{
    visible: boolean;
    title: string;
    msg: string;
  }>({ visible: false, title: '', msg: '' });
  const [status, setStatus] = useState<{ text: string; live: boolean }>({
    text: '',
    live: false,
  });
  const [isDrawingUi, setIsDrawingUi] = useState(false);
  const [isMotion, setIsMotion] = useState(false);
  const [layersList, setLayersList] = useState<readonly SketchbookLayerDef[]>([]);
  const [hiddenLayers, setHiddenLayers] = useState<Record<string, boolean>>({});
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [playLabel, setPlayLabel] = useState<'Play' | 'Pause' | 'Resume'>('Pause');
  const [engineReady, setEngineReady] = useState(false);
  const [chatOpen, setChatOpen] = useState(Boolean(chatSlot && defaultChatOpen));

  // Image / SVG zoom & pan state
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragOriginRef = useRef<{ px: number; py: number; ox: number; oy: number } | null>(null);
  const didDragRef = useRef(false);
  const swipeOriginRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const didSwipeRef = useRef(false);

  const palette = useMemo<readonly string[]>(() => {
    const cleaned = (agentPalette || []).filter((c) => typeof c === 'string' && c.trim().length > 0);
    return cleaned.length > 0 ? cleaned : LOOKBOOK_FIVE_COLORS;
  }, [agentPalette]);
  const paletteRef = useRef(palette);
  paletteRef.current = palette;

  const isSketchbook = item?.kind === 'sketchbook';

  // Reset zoom/pan when switching items
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setDragging(false);
    swipeOriginRef.current = null;
  }, [item]);

  // Sync light/dark desk and status label for non-sketchbook artworks
  useEffect(() => {
    if (item && item.kind !== 'sketchbook') {
      const preferred = item.deskTheme && item.deskTheme !== 'auto'
        ? item.deskTheme
        : defaultShellDeskTheme();
      setDeskTheme(preferred);
      setIsDrawingUi(false);
      setStatus({
        text: item.kind === 'svg' ? 'Vector study' : 'High-res artwork',
        live: false,
      });
    }
  }, [item, resolvedDark]);

  // Follow direct root class toggles when an artwork uses deskTheme="auto"
  useEffect(() => {
    if (
      !open ||
      !item ||
      item.kind === 'sketchbook' ||
      (item.deskTheme && item.deskTheme !== 'auto') ||
      typeof document === 'undefined' ||
      typeof MutationObserver === 'undefined'
    ) {
      return;
    }
    const sync = () => setDeskTheme(defaultShellDeskTheme());
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, [open, item]);

  // Keep chatOpen synced when chatSlot availability changes
  useEffect(() => {
    if (!chatSlot) setChatOpen(false);
  }, [chatSlot]);

  // Trap Tab focus inside dialog, handle Escape, and restore opener focus on close
  useDialogFocus({
    active: Boolean(open && item),
    containerRef: dialogRef,
    onEscape: onClose,
  });

  // Body scroll lock while modal is open
  useEffect(() => {
    if (!open || !item) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open, item]);

  // Size glitter overlay canvas STRICTLY from offsetWidth / offsetHeight (NEVER getBoundingClientRect!)
  const syncHandCanvasSize = useCallback(() => {
    const sheet = sheetRef.current;
    const handCv = handCanvasRef.current;
    if (!sheet || !handCv) return;
    const w = sheet.offsetWidth;
    const h = sheet.offsetHeight;
    if (w <= 0 || h <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (handCv.width !== targetW) handCv.width = targetW;
    if (handCv.height !== targetH) handCv.height = targetH;
  }, []);

  const renderStillComposite = useCallback(() => {
    const engine = engineRef.current;
    const cv = stageCanvasRef.current;
    if (!engine || !cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    engine.composite(ctx, hiddenLayersRef.current);
  }, []);

  const syncPlayLabel = useCallback(() => {
    const loop = loopRef.current;
    if (loop) {
      setPlayLabel(loop.playing ? 'Pause' : 'Play');
      return;
    }
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.done) setPlayLabel('Play');
    else setPlayLabel(pausedRef.current ? 'Resume' : 'Pause');
  }, []);

  // Spawn phosphor glitter cells along sampled pen trajectory (strictly offsetWidth/offsetHeight!)
  const spawnGlitterSample = useCallback((penX: number, penY: number, dtSec: number, now: number) => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const cssW = sheet.offsetWidth;
    const cssH = sheet.offsetHeight;
    if (cssW <= 0 || cssH <= 0) return;

    const { w: pageW, h: pageH } = pageSizeRef.current;
    const cx = (penX / Math.max(1, pageW)) * cssW;
    const cy = (penY / Math.max(1, pageH)) * cssH;
    lastPenCssRef.current = { x: cx, y: cy };

    touchAccumRef.current += dtSec * GLITTER_TOUCHES_PER_SEC;
    const count = Math.min(6, Math.floor(touchAccumRef.current));
    if (count <= 0) return;
    touchAccumRef.current -= count;

    const colors = paletteRef.current;
    const cells = glitterRef.current;
    for (let i = 0; i < count; i++) {
      const gx = Math.floor((cx + (Math.random() - 0.5) * 10) / GLITTER_CELL_PX);
      const gy = Math.floor((cy + (Math.random() - 0.5) * 10) / GLITTER_CELL_PX);
      const color = colors[Math.floor(Math.random() * colors.length)];
      cells.push({
        gx,
        gy,
        born: now,
        life: GLITTER_STEP_MS * (4 + Math.random() * 4),
        color,
        phase: Math.random() * Math.PI * 2,
        star: Math.random() < GLITTER_STAR_CHANCE,
      });

      // 40% chance of 1 calm companion cell beside the primary touch
      if (Math.random() < GLITTER_COMPANION_CHANCE) {
        const dx = Math.random() < 0.5 ? (Math.random() < 0.5 ? -1 : 1) : 0;
        const dy = dx === 0 ? (Math.random() < 0.5 ? -1 : 1) : 0;
        cells.push({
          gx: gx + dx,
          gy: gy + dy,
          born: now + 35,
          life: GLITTER_STEP_MS * (3 + Math.random() * 3),
          color: colors[Math.floor(Math.random() * colors.length)],
          phase: Math.random() * Math.PI * 2,
          star: Math.random() < GLITTER_STAR_CHANCE,
        });
      }
    }

    if (cells.length > 260) {
      cells.splice(0, cells.length - 260);
    }
  }, []);

  const triggerHandStepOff = useCallback((now: number) => {
    const sheet = sheetRef.current;
    const last = lastPenCssRef.current;
    if (!sheet || !last) {
      stepOffRef.current.active = false;
      if (handDotRef.current) handDotRef.current.style.opacity = '0';
      return;
    }
    const cssW = sheet.offsetWidth;
    const exitRight = last.x >= cssW * 0.4;
    stepOffRef.current = {
      active: true,
      startMs: now,
      fromX: last.x,
      fromY: last.y,
      toX: exitRight ? cssW + 22 : -22,
      toY: last.y,
    };
  }, []);

  const paintGlitterOverlay = useCallback((now: number, activeDrawing: boolean) => {
    const sheet = sheetRef.current;
    const handCv = handCanvasRef.current;
    const handDot = handDotRef.current;
    if (!sheet || !handCv) return;

    const cssW = sheet.offsetWidth;
    const cssH = sheet.offsetHeight;
    if (cssW <= 0 || cssH <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const ctx = handCv.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, handCv.width, handCv.height);

    const cells = glitterRef.current;
    if (cells.length > 0) {
      ctx.save();
      ctx.scale(dpr, dpr);
      let writeIdx = 0;
      for (let i = 0; i < cells.length; i++) {
        const c = cells[i];
        const age = now - c.born;
        if (age < 0) {
          cells[writeIdx++] = c;
          continue;
        }
        if (age >= c.life) continue;
        cells[writeIdx++] = c;

        // Quantized 170ms phosphor step + slow twinkle (a / 190)
        const steppedAge = Math.floor(age / GLITTER_STEP_MS) * GLITTER_STEP_MS;
        const env = Math.max(0, 1 - steppedAge / c.life);
        const twinkle = 0.62 + 0.38 * Math.sin(age / GLITTER_TWINKLE_DIV + c.phase);
        const alpha = env * env * twinkle * 0.72;
        if (alpha <= 0.02) continue;

        const px = c.gx * GLITTER_CELL_PX;
        const py = c.gy * GLITTER_CELL_PX;
        if (px < -GLITTER_CELL_PX || px > cssW || py < -GLITTER_CELL_PX || py > cssH) continue;

        ctx.globalAlpha = alpha;
        ctx.fillStyle = c.color;
        if (c.star) {
          const midX = px + GLITTER_CELL_PX * 0.5;
          const midY = py + GLITTER_CELL_PX * 0.5;
          ctx.fillRect(midX - 0.75, midY - 3.5, 1.5, 7);
          ctx.fillRect(midX - 3.5, midY - 0.75, 7, 1.5);
        } else {
          ctx.fillRect(px + 0.5, py + 0.5, GLITTER_CELL_PX - 1, GLITTER_CELL_PX - 1);
        }
      }
      cells.length = writeIdx;
      ctx.restore();
    }

    if (!handDot) return;
    const activeColor = paletteRef.current[0] || '#A8D2E0';

    if (activeDrawing && lastPenCssRef.current) {
      stepOffRef.current.active = false;
      handDot.style.backgroundColor = activeColor;
      handDot.style.boxShadow = `0 0 10px 2px ${activeColor}`;
      handDot.style.transform = `translate3d(${lastPenCssRef.current.x.toFixed(1)}px, ${lastPenCssRef.current.y.toFixed(1)}px, 0)`;
      handDot.style.opacity = '0.88';
      return;
    }

    const so = stepOffRef.current;
    if (so.active) {
      const t = Math.min(1, (now - so.startMs) / 420);
      const ease = 1 - Math.pow(1 - t, 3);
      const x = so.fromX + (so.toX - so.fromX) * ease;
      const y = so.fromY + (so.toY - so.fromY) * ease;
      handDot.style.backgroundColor = activeColor;
      handDot.style.boxShadow = `0 0 10px 2px ${activeColor}`;
      handDot.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      handDot.style.opacity = (0.82 * (1 - t)).toFixed(3);
      if (t >= 1) {
        so.active = false;
        handDot.style.opacity = '0';
      }
      return;
    }

    handDot.style.opacity = '0';
  }, []);

  // Main Sketchbook engine boot & rAF loop
  useEffect(() => {
    if (!open || !item || item.kind !== 'sketchbook') return;

    let cancelled = false;
    let rafId = 0;
    let resizeObs: ResizeObserver | null = null;
    let lastTime = performance.now();
    let lastMotionFrame = -1;
    let lastStatusTick = 0;

    engineRef.current = null;
    loopRef.current?.stop();
    loopRef.current = null;
    pausedRef.current = false;
    hiddenLayersRef.current = {};
    glitterRef.current = [];
    touchAccumRef.current = 0;
    lastPenCssRef.current = null;
    stepOffRef.current.active = false;
    isDrawingRef.current = false;
    wasDoneRef.current = false;

    setHiddenLayers({});
    setLayersList([]);
    setIsMotion(false);
    setEngineReady(false);
    setIsDrawingUi(false);
    setStatus({ text: 'Validating…', live: false });
    setOverlayState({ visible: true, title: 'Opening page…', msg: 'Checking drawing marks.' });

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const fail = (statusText: string, title: string, msg: string) => {
      if (cancelled) return;
      setStatus({ text: statusText, live: false });
      setOverlayState({ visible: true, title, msg });
      setEngineReady(false);
      setIsDrawingUi(false);
    };

    const tick = (now: number) => {
      if (cancelled || document.hidden) {
        rafId = 0;
        return;
      }
      rafId = requestAnimationFrame(tick);
      const rawDt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      const cv = stageCanvasRef.current;
      const ctx = cv?.getContext('2d');
      if (!cv || !ctx) return;

      const loop = loopRef.current;
      if (loop) {
        const { k, picture, preparing } = loop.at(now);
        if (k !== lastMotionFrame || preparing) {
          lastMotionFrame = k;
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, cv.width, cv.height);
          ctx.drawImage(picture, 0, 0, cv.width, cv.height);
        }
        if (progressRef.current && progressFillRef.current) {
          progressRef.current.dataset.visible = preparing ? 'true' : 'false';
          if (preparing) {
            const frac = Math.min(1, loop.prepared / Math.max(1, loop.frames));
            progressFillRef.current.style.transform = `scaleX(${frac})`;
          }
        }
        if (now - lastStatusTick > 100) {
          lastStatusTick = now;
          if (preparing) {
            setStatus({ text: `Preparing ${loop.prepared} / ${loop.frames}`, live: true });
          } else {
            setStatus({
              text: loop.playing
                ? `Frame ${k + 1} / ${loop.frames} · ${loop.fps} fps`
                : `Paused · ${k + 1} / ${loop.frames}`,
              live: loop.playing,
            });
          }
        }
        return;
      }

      const engine = engineRef.current;
      if (!engine) return;

      const activelyDrawing = Boolean(engine.cursor) && !pausedRef.current;
      if (activelyDrawing) {
        // ~7ms/frame pacing budget (R13) with multi-sample pen tracking along washes
        const frameStart = performance.now();
        const subSteps = 4;
        const sliceDt = rawDt / subSteps;
        for (let s = 0; s < subSteps; s++) {
          if (!engine.cursor) break;
          engine.tick(sliceDt, speedRef.current);
          if (!reducedMotion && engine.pen) {
            spawnGlitterSample(engine.pen.x, engine.pen.y, sliceDt, now);
          }
          if (performance.now() - frameStart >= FRAME_BUDGET_MS) break;
        }
        engine.composite(ctx, hiddenLayersRef.current);
      }

      const stillDrawing = Boolean(engine.cursor) && !pausedRef.current;
      if (stillDrawing !== isDrawingRef.current) {
        isDrawingRef.current = stillDrawing;
        setIsDrawingUi(stillDrawing);
      }

      // When drawing completes, step the luminous pen hand cleanly past the sheet edge!
      if (engine.done && !wasDoneRef.current) {
        wasDoneRef.current = true;
        engine.composite(ctx, hiddenLayersRef.current);
        if (!reducedMotion) triggerHandStepOff(now);
        setStatus({ text: `${engine.ops.length} marks`, live: false });
        syncPlayLabel();
      } else if (!engine.done) {
        wasDoneRef.current = false;
      }

      if (!reducedMotion) {
        paintGlitterOverlay(now, stillDrawing);
      }

      if (progressRef.current && progressFillRef.current) {
        const showProg = Boolean(engine.cursor);
        progressRef.current.dataset.visible = showProg ? 'true' : 'false';
        progressFillRef.current.style.transform = `scaleX(${Math.min(1, Math.max(0, engine.progress))})`;
      }

      if (now - lastStatusTick > 100 && !engine.done) {
        lastStatusTick = now;
        const pct = `${Math.round(engine.progress * 100)}%`;
        if (stillDrawing) {
          setStatus({
            text: engine.phase ? `${engine.phase} · ${pct}` : `Drawing · ${pct}`,
            live: true,
          });
        } else if (pausedRef.current && engine.cursor) {
          setStatus({ text: `Paused · ${pct}`, live: false });
        }
      }
    };

    void (async () => {
      let engineMod: MarkEngineModule;
      let validateMod: ValidateModule;
      try {
        ({ engineMod, validateMod } = await loadSketchbookEngine());
      } catch {
        fail('Engine unavailable', 'Could not load sketchbook engine', 'Please reload and try again.');
        return;
      }
      if (cancelled) return;

      // Golden Security Rule: strictly validate stored data ops — NEVER execute source JS!
      const rawDims =
        item.page || (item.width && item.height ? { w: item.width, h: item.height } : undefined);
      const dimsCheck = validateMod.sanitizePageDimensions(rawDims);
      if (!dimsCheck.page) {
        fail('Invalid page', 'Could not display page', 'Page dimensions were rejected.');
        return;
      }

      const surfCheck = validateMod.sanitizeSurface(item.surface ?? undefined);
      if (surfCheck.surface === null) {
        fail('Invalid surface', 'Could not display page', 'Paper surface was rejected.');
        return;
      }

      const limits = validateMod.limitsForPage(dimsCheck.page, surfCheck.surface);
      const opsCheck = validateMod.sanitizeOps(item.ops, limits);
      if (!opsCheck.ops) {
        fail('Invalid marks', 'Could not display page', 'Drawing marks failed safety validation.');
        return;
      }

      const motCheck = validateMod.sanitizeMotion(item.motion ?? undefined, dimsCheck.page);
      if (
        motCheck.motion === null ||
        (motCheck.motion?.frames || 1) !== validateMod.countFrames(opsCheck.ops)
      ) {
        fail('Invalid motion', 'Could not display page', 'Motion frames did not match.');
        return;
      }

      const { w, h } = dimsCheck.page;
      const surface = surfCheck.surface;
      const motion = motCheck.motion;
      const ops = opsCheck.ops;
      pageSizeRef.current = { w, h };

      // Paper-adaptive desk theme
      setDeskTheme(engineMod.surfaceIsLight(surface) ? 'light' : 'dark');

      const dpr = Math.max(1, Math.min(window.devicePixelRatio || 2, 2000 / Math.max(w, h)));
      const sheet = sheetRef.current;
      const cv = stageCanvasRef.current;
      if (!sheet || !cv) return;

      sheet.style.setProperty('--page-w', String(w));
      sheet.style.setProperty('--page-h', String(h));
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      syncHandCanvasSize();

      if (typeof ResizeObserver !== 'undefined') {
        resizeObs = new ResizeObserver(() => syncHandCanvasSize());
        resizeObs.observe(sheet);
      }

      const engine = new engineMod.MarkEngine({ width: w, height: h, dpr, surface });
      engine.load(ops);
      await engine.ready();
      if (cancelled) return;

      engineRef.current = engine;
      const motionMode = Boolean(motion);
      const isPureGraphite = Boolean(surface && surface.kind !== 'ink');
      setIsMotion(motionMode);
      setLayersList(!motionMode && !isPureGraphite ? engineMod.LAYERS : []);

      const ctx = cv.getContext('2d');
      if (motionMode && motion) {
        const loop = new engineMod.Loop(engine, {
          fps: motion.fps,
          poster: motion.poster ?? 0,
          playing: !reducedMotion,
        });
        loopRef.current = loop;
        // Dec 7 Hard Law #3: paint the `poster` frame immediately — NEVER open on pure black!
        const first = loop.at(performance.now());
        if (ctx) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, cv.width, cv.height);
          ctx.drawImage(first.picture, 0, 0, cv.width, cv.height);
          lastMotionFrame = first.k;
        }
        setPlayLabel(loop.playing ? 'Pause' : 'Play');
        setStatus({
          text: loop.playing ? `Preparing 0 / ${loop.frames}` : `Poster · 1 / ${loop.frames}`,
          live: loop.playing,
        });
      } else if (reducedMotion) {
        engine.finish();
        wasDoneRef.current = true;
        if (ctx) engine.composite(ctx, hiddenLayersRef.current);
        setPlayLabel('Play');
        setStatus({ text: `${engine.ops.length} marks`, live: false });
      } else {
        engine.replay();
        if (ctx) engine.composite(ctx, hiddenLayersRef.current);
        isDrawingRef.current = true;
        setIsDrawingUi(true);
        setPlayLabel('Pause');
        setStatus({ text: 'Drawing · 0%', live: true });
      }

      setOverlayState({ visible: false, title: '', msg: '' });
      setEngineReady(true);
      lastTime = performance.now();
      if (!document.hidden) {
        rafId = requestAnimationFrame(tick);
      }
    })();

    const onVisibilityChange = () => {
      if (cancelled) return;
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        return;
      }
      if (!rafId && (engineRef.current || loopRef.current)) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (rafId) cancelAnimationFrame(rafId);
      resizeObs?.disconnect();
      loopRef.current?.stop();
      loopRef.current = null;
      engineRef.current = null;
    };
  }, [
    open,
    item,
    paintGlitterOverlay,
    spawnGlitterSample,
    syncHandCanvasSize,
    syncPlayLabel,
    triggerHandStepOff,
  ]);

  /* ── Playback & Export Actions ──────────────────────────────────────── */

  const togglePlayPause = useCallback(() => {
    const loop = loopRef.current;
    if (loop) {
      if (loop.playing) loop.pause();
      else loop.play();
      syncPlayLabel();
      return;
    }
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.done) {
      pausedRef.current = false;
      wasDoneRef.current = false;
      glitterRef.current = [];
      stepOffRef.current.active = false;
      engine.replay();
      isDrawingRef.current = true;
      setIsDrawingUi(true);
    } else {
      pausedRef.current = !pausedRef.current;
      isDrawingRef.current = !pausedRef.current && Boolean(engine.cursor);
      setIsDrawingUi(isDrawingRef.current);
    }
    syncPlayLabel();
  }, [syncPlayLabel]);

  const triggerReplay = useCallback(() => {
    const loop = loopRef.current;
    if (loop) {
      loop.play();
      syncPlayLabel();
      return;
    }
    const engine = engineRef.current;
    if (!engine) return;
    pausedRef.current = false;
    wasDoneRef.current = false;
    glitterRef.current = [];
    touchAccumRef.current = 0;
    stepOffRef.current.active = false;
    engine.replay();
    renderStillComposite();
    isDrawingRef.current = true;
    setIsDrawingUi(true);
    syncPlayLabel();
  }, [renderStillComposite, syncPlayLabel]);

  const triggerFinish = useCallback(() => {
    if (loopRef.current) return;
    const engine = engineRef.current;
    if (!engine) return;
    pausedRef.current = false;
    engine.finish();
    wasDoneRef.current = true;
    renderStillComposite();
    isDrawingRef.current = false;
    setIsDrawingUi(false);
    triggerHandStepOff(performance.now());
    setStatus({ text: `${engine.ops.length} marks`, live: false });
    syncPlayLabel();
  }, [renderStillComposite, syncPlayLabel, triggerHandStepOff]);

  const handleSpeedSelect = useCallback((next: PlaybackSpeed) => {
    speedRef.current = next;
    setSpeed(next);
  }, []);

  const toggleLayer = useCallback(
    (layerKey: string) => {
      const next = { ...hiddenLayersRef.current, [layerKey]: !hiddenLayersRef.current[layerKey] };
      hiddenLayersRef.current = next;
      setHiddenLayers(next);
      if (engineRef.current && !loopRef.current) {
        renderStillComposite();
      }
    },
    [renderStillComposite],
  );

  const handleDownload = useCallback(() => {
    if (!item) return;

    if (item.kind === 'sketchbook') {
      const engine = engineRef.current;
      if (!engine) return;
      let dataUrl: string;
      if (loopRef.current) {
        dataUrl = loopRef.current.at(performance.now()).picture.toDataURL('image/png');
      } else {
        const anyHidden = Object.values(hiddenLayersRef.current).some(Boolean);
        if (!anyHidden) {
          dataUrl = engine.toDataURL('image/png');
        } else {
          const out = document.createElement('canvas');
          out.width = engine.w * engine.dpr;
          out.height = engine.h * engine.dpr;
          const outCtx = out.getContext('2d');
          if (outCtx) engine.composite(outCtx, hiddenLayersRef.current);
          dataUrl = out.toDataURL('image/png');
        }
      }
      const handle = sanitizeFilenamePart(item.agentHandle || item.agentName, 'agent');
      const titleSlug = sanitizeFilenamePart(item.title, 'sketch');
      const filename = `${handle}-v${item.volume || 1}-p${item.pageIndex || 1}-${titleSlug}.png`;
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }

    if (item.kind === 'svg' && item.svgSource) {
      const safeSvg = sanitizeSvg(item.svgSource);
      const blob = new Blob([safeSvg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.filename || `${sanitizeFilenamePart(item.title, 'artwork')}.svg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }

    if (item.kind === 'image' && item.src) {
      const filename = item.filename || `${sanitizeFilenamePart(item.title, 'artwork')}.png`;
      const src = item.src;
      const isLocal =
        src.startsWith('data:') ||
        src.startsWith('blob:') ||
        (() => {
          try {
            return new URL(src, window.location.href).origin === window.location.origin;
          } catch {
            return true;
          }
        })();
      if (isLocal) {
        const a = document.createElement('a');
        a.href = src;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        return;
      }
      void fetch(src, { mode: 'cors' })
        .then((res) => {
          if (!res.ok) throw new Error('download_failed');
          return res.blob();
        })
        .then((blob) => {
          const objectUrl = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = objectUrl;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
          window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        })
        .catch(() => {
          safeOpenAttachmentUrl(src);
        });
    }
  }, [item]);

  /* ── Image / SVG Zoom Controls ──────────────────────────────────────── */

  const stepZoom = useCallback((dir: 1 | -1) => {
    setZoom((curr) => {
      const idx = ZOOM_STEPS.findIndex((z) => z >= curr - 0.01);
      const nextIdx = Math.max(0, Math.min(ZOOM_STEPS.length - 1, (idx < 0 ? 0 : idx) + dir));
      const next = ZOOM_STEPS[nextIdx];
      if (next === 1) setPan({ x: 0, y: 0 });
      return next;
    });
  }, []);

  const resetZoom = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const handleMediaPointerDown = useCallback(
    (ev: React.PointerEvent<HTMLDivElement>) => {
      didDragRef.current = false;
      if (zoom <= 1) return;
      ev.currentTarget.setPointerCapture(ev.pointerId);
      setDragging(true);
      dragOriginRef.current = {
        px: ev.clientX,
        py: ev.clientY,
        ox: pan.x,
        oy: pan.y,
      };
    },
    [zoom, pan],
  );

  const handleMediaPointerMove = useCallback(
    (ev: React.PointerEvent<HTMLDivElement>) => {
      const origin = dragOriginRef.current;
      if (!origin || !dragging) return;
      const dx = ev.clientX - origin.px;
      const dy = ev.clientY - origin.py;
      if (Math.hypot(dx, dy) > 4) didDragRef.current = true;
      setPan({
        x: origin.ox + dx,
        y: origin.oy + dy,
      });
    },
    [dragging],
  );

  const handleMediaPointerUp = useCallback(() => {
    setDragging(false);
    dragOriginRef.current = null;
  }, []);

  const handleMediaClick = useCallback(() => {
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    if (zoom <= 1) {
      setZoom(2);
    } else {
      resetZoom();
    }
  }, [zoom, resetZoom]);

  /* ── Touch Swipe Page-Stepping (strictly gated to zoom === 1) ───────── */

  const stepBookPage = useCallback(
    (delta: -1 | 1) => {
      if (!bookPages || bookPages.length <= 1 || !onSelectPage || item?.id === undefined) return;
      const idx = bookPages.findIndex((p) => p.id === item.id);
      if (idx < 0) return;
      const next = bookPages[(idx + delta + bookPages.length) % bookPages.length];
      if (next && next.id !== item.id) {
        onSelectPage(next.id);
      }
    },
    [bookPages, onSelectPage, item],
  );

  const handleScrollPointerDown = useCallback(
    (ev: React.PointerEvent<HTMLDivElement>) => {
      didSwipeRef.current = false;
      if (
        zoom !== 1 ||
        !ev.isPrimary ||
        (ev.pointerType !== 'touch' && ev.pointerType !== 'pen') ||
        !bookPages ||
        bookPages.length <= 1 ||
        !onSelectPage
      ) {
        swipeOriginRef.current = null;
        return;
      }
      const target = ev.target as HTMLElement | null;
      if (target?.closest('.sb-lb__book-strip, button, a, input, textarea, select')) {
        swipeOriginRef.current = null;
        return;
      }
      swipeOriginRef.current = { pointerId: ev.pointerId, x: ev.clientX, y: ev.clientY };
    },
    [zoom, bookPages, onSelectPage],
  );

  const handleScrollPointerUp = useCallback(
    (ev: React.PointerEvent<HTMLDivElement>) => {
      const origin = swipeOriginRef.current;
      swipeOriginRef.current = null;
      if (!origin || origin.pointerId !== ev.pointerId || zoom !== 1) return;
      const dx = ev.clientX - origin.x;
      const dy = ev.clientY - origin.y;
      if (Math.abs(dx) >= 56 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        didSwipeRef.current = true;
        didDragRef.current = true;
        stepBookPage(dx < 0 ? 1 : -1);
      }
    },
    [zoom, stepBookPage],
  );

  const handleScrollPointerCancel = useCallback(() => {
    swipeOriginRef.current = null;
  }, []);

  /* ── Keyboard Shortcuts (Space / R / F / Arrows / Esc) ──────────────── */

  useEffect(() => {
    if (!open || !item) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        if (!ev.defaultPrevented) {
          ev.preventDefault();
          onClose();
        }
        return;
      }
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      const target = ev.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }
      if (
        bookPages &&
        bookPages.length > 1 &&
        onSelectPage &&
        (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')
      ) {
        ev.preventDefault();
        stepBookPage(ev.key === 'ArrowRight' ? 1 : -1);
        return;
      }
      if (item.kind === 'sketchbook') {
        if (tag === 'BUTTON' || tag === 'A') return;
        if (ev.code === 'Space') {
          ev.preventDefault();
          togglePlayPause();
        } else if (ev.key === 'r' || ev.key === 'R') {
          ev.preventDefault();
          triggerReplay();
        } else if (ev.key === 'f' || ev.key === 'F') {
          ev.preventDefault();
          triggerFinish();
        }
      } else {
        if (ev.key === '+' || ev.key === '=') {
          ev.preventDefault();
          stepZoom(1);
        } else if (ev.key === '-') {
          ev.preventDefault();
          stepZoom(-1);
        } else if (ev.key === '0') {
          ev.preventDefault();
          resetZoom();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    open,
    item,
    bookPages,
    onSelectPage,
    stepBookPage,
    onClose,
    togglePlayPause,
    triggerReplay,
    triggerFinish,
    stepZoom,
    resetZoom,
  ]);

  const sanitizedSvgDataUrl = useMemo(() => {
    if (!item || item.kind !== 'svg' || !item.svgSource) return '';
    return svgToSafeDataUrl(item.svgSource);
  }, [item]);

  if (!open || !item || typeof document === 'undefined') return null;

  const imageFailed = item.kind === 'image' && (!item.src || imageErrorSrc === item.src);
  const handleLabel = item.agentHandle ? `@${item.agentHandle.replace(/^@+/, '')}` : item.agentName;
  const crumbParts = isSketchbook
    ? [
        handleLabel || (isDesktopShell ? 'Sketchbook' : 'sketchbook'),
        item.volume ? `vol ${item.volume}` : null,
        item.pageIndex ? `page ${item.pageIndex}` : null,
      ].filter(Boolean)
    : [
        handleLabel || (isDesktopShell ? 'Gallery' : 'gallery'),
        item.kind === 'svg' ? (isDesktopShell ? 'SVG' : 'svg') : isDesktopShell ? 'Image' : 'image',
      ].filter(Boolean);

  const metaParts = isSketchbook
    ? [
        handleLabel,
        item.volume || item.pageIndex ? `vol ${item.volume || 1} · p.${item.pageIndex || 1}` : null,
        item.date ? String(item.date).slice(0, 10) : null,
        item.stage || null,
        item.license || null,
      ].filter(Boolean)
    : [
        handleLabel,
        item.date ? String(item.date).slice(0, 10) : null,
        item.stage || null,
        item.license || null,
      ].filter(Boolean);

  const titleText = item.title || (isSketchbook ? (isDesktopShell ? 'Untitled' : 'untitled') : 'Artwork');
  const noteText = item.note ? String(item.note).trim() : '';
  const refs = item.refs && item.refs.length > 0 ? item.refs : null;

  const content = (
    <div
      ref={dialogRef}
      className="sb-lb"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sb-lb-title"
      tabIndex={-1}
      data-desk={deskTheme}
      data-drawing={isSketchbook && isDrawingUi ? 'true' : 'false'}
      data-chat-open={chatSlot && chatOpen ? 'true' : 'false'}
      data-testid="sketchbook-lightbox"
    >
      {/* 30% ambient dim veil active while strokes are replaying */}
      <div className="sb-lb__dim" aria-hidden="true" />

      <header className="sb-lb__topbar">
        <span className="sb-lb__crumb">{crumbParts.join(' · ')}</span>

        <div className="sb-lb__topbar-right">
          {status.text && (
            <span className="sb-lb__status" aria-live="polite">
              <span
                className="sb-lb__status-dot"
                data-live={status.live ? 'true' : 'false'}
                aria-hidden="true"
              />
              <span>{status.text}</span>
            </span>
          )}

          {chatSlot && (
            <button
              type="button"
              className="sb-lb__icon-btn"
              aria-pressed={chatOpen}
              onClick={() => setChatOpen((v) => !v)}
            >
              <MessageSquare size={12} strokeWidth={1.8} aria-hidden="true" />
              <span>Chat</span>
            </button>
          )}

          <button
            type="button"
            className="sb-lb__icon-btn sb-lb__icon-btn--square"
            onClick={onClose}
            aria-label="Close lightbox"
            title="Close (Esc)"
          >
            <X size={14} strokeWidth={1.8} />
          </button>
        </div>
      </header>

      <div className="sb-lb__body">
        <div
          className="sb-lb__scroll"
          onPointerDown={handleScrollPointerDown}
          onPointerUp={handleScrollPointerUp}
          onPointerCancel={handleScrollPointerCancel}
          onClick={(ev) => {
            if (didSwipeRef.current) {
              didSwipeRef.current = false;
              return;
            }
            if (ev.target === ev.currentTarget) onClose();
          }}
        >
          {isSketchbook ? (
            <div className="sb-lb__sheet-anchor">
              <div
                ref={sheetRef}
                className="sb-lb__sheet"
                data-clickable={engineReady ? 'true' : 'false'}
              >
                <div className="sb-lb__sheet-clip">
                  <canvas
                    ref={stageCanvasRef}
                    className="sb-lb__canvas"
                    aria-label={`Sketchbook drawing: ${titleText}`}
                    onClick={() => {
                      if (didSwipeRef.current) {
                        didSwipeRef.current = false;
                        return;
                      }
                      if (!engineReady) return;
                      if (isMotion || (engineRef.current && !engineRef.current.done)) {
                        togglePlayPause();
                      }
                    }}
                  />
                  <canvas
                    ref={handCanvasRef}
                    className="sb-lb__hand-canvas"
                    aria-hidden="true"
                  />
                  <div
                    ref={progressRef}
                    className="sb-lb__progress"
                    data-visible="false"
                    aria-hidden="true"
                  >
                    <div ref={progressFillRef} className="sb-lb__progress-fill" />
                  </div>
                  {overlayState.visible && (
                    <div className="sb-lb__state">
                      <div className="sb-lb__state-inner">
                        <h2 className="sb-lb__state-title">{overlayState.title}</h2>
                        {overlayState.msg && <p className="sb-lb__state-msg">{overlayState.msg}</p>}
                      </div>
                    </div>
                  )}
                </div>
                {/* Luminous pen tip lives outside overflow:hidden so it steps cleanly past sheet edge */}
                <span ref={handDotRef} className="sb-lb__hand-dot" aria-hidden="true" />
              </div>
            </div>
          ) : (
            <div
              className="sb-lb__media-stage"
              data-zoomed={zoom > 1 ? 'true' : 'false'}
              data-dragging={dragging ? 'true' : 'false'}
              onPointerDown={handleMediaPointerDown}
              onPointerMove={handleMediaPointerMove}
              onPointerUp={handleMediaPointerUp}
              onPointerCancel={handleMediaPointerUp}
              onClick={handleMediaClick}
            >
              {item.kind === 'image' && imageFailed && (
                <div className="sb-lb__state" role="alert">
                  <div className="sb-lb__state-inner">
                    <h2 className="sb-lb__state-title">Could not load image</h2>
                    <p className="sb-lb__state-msg">This artwork could not be displayed right now.</p>
                  </div>
                </div>
              )}
              {item.kind === 'image' && item.src && !imageFailed && (
                <img
                  src={item.src}
                  alt={item.alt || titleText}
                  className={[
                    'sb-lb__media-img',
                    item.pixelated ? 'sb-lb__media-img--pixelated' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={{
                    transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                  }}
                  onError={() => setImageErrorSrc(item.src ?? null)}
                />
              )}
              {item.kind === 'svg' && sanitizedSvgDataUrl && (
                <div
                  className="sb-lb__media-svg"
                  style={{
                    transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                  }}
                >
                  <img
                    src={sanitizedSvgDataUrl}
                    alt={item.alt || titleText}
                    draggable={false}
                  />
                </div>
              )}
            </div>
          )}

          {/* Editorial caption & artist's unedited reflection note (max 60ch) */}
          <div className="sb-lb__caption">
            <div className="sb-lb__caption-head">
              <h1 id="sb-lb-title" className="sb-lb__title">
                {titleText}
              </h1>
              {metaParts.length > 0 && (
                <span className="sb-lb__meta">{metaParts.join(' · ')}</span>
              )}
            </div>

            {refs && (
              <div className="sb-lb__refs" aria-label="Page lineage">
                {refs.map((r, idx) =>
                  onSelectRef ? (
                    <button
                      key={`${r.id || r.label}-${idx}`}
                      type="button"
                      className="sb-lb__ref-pill"
                      onClick={() => onSelectRef(r)}
                    >
                      {r.label}
                    </button>
                  ) : (
                    <span key={`${r.id || r.label}-${idx}`} className="sb-lb__ref-pill">
                      {r.label}
                    </span>
                  ),
                )}
              </div>
            )}

            {noteText && <p className="sb-lb__note">{noteText}</p>}
          </div>

          {bookPages && bookPages.length > 1 && onSelectPage && (
            <nav className="sb-lb__book" aria-label="Other pages in this sketchbook">
              <span className="sb-lb__book-label">
                {handleLabel ? `${handleLabel} · ${bookPages.length} pages` : `${bookPages.length} pages`}
              </span>
              <div className="sb-lb__book-strip">
                {bookPages.map((p) => {
                  const volPrefix = p.volume && p.volume > 1 ? `v${p.volume}·` : '';
                  const isCurrent = item.id !== undefined && p.id === item.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className="sb-lb__book-item"
                      aria-current={isCurrent ? 'page' : undefined}
                      onClick={() => onSelectPage(p.id)}
                    >
                      <span className="sb-lb__book-num">{`${volPrefix}p.${p.pageIndex ?? 1}`}</span>
                      <span className="sb-lb__book-title">
                        {p.title || (isDesktopShell ? 'Untitled' : 'untitled')}
                      </span>
                    </button>
                  );
                })}
              </div>
            </nav>
          )}
        </div>

        {/* Optional collapsible right chat slot */}
        {chatSlot && chatOpen && (
          <aside className="sb-lb__chat" aria-label={chatTitle}>
            <div className="sb-lb__chat-head">
              <span>{chatTitle}</span>
              <button
                type="button"
                className="sb-lb__icon-btn sb-lb__icon-btn--square"
                onClick={() => setChatOpen(false)}
                aria-label="Collapse chat panel"
              >
                <X size={12} strokeWidth={1.8} />
              </button>
            </div>
            <div className="sb-lb__chat-body">{chatSlot}</div>
          </aside>
        )}
      </div>

      {/* Floating bottom glass control bar (0.7 smoked / 0.3 clear + rim light + dim beneath) */}
      <div className="sb-lb__dock">
        <div className="sb-lb__bar-wrap">
          {isSketchbook ? (
            engineReady && (
              <div
                className="sb-lb__bar"
                role="toolbar"
                aria-label="Sketchbook playback and export controls"
              >
                <div className="sb-lb__group">
                  <button
                    type="button"
                    className="sb-lb__btn sb-lb__btn--primary"
                    onClick={togglePlayPause}
                    title="Space"
                  >
                    {playLabel === 'Pause' ? (
                      <Pause size={12} strokeWidth={2} aria-hidden="true" />
                    ) : (
                      <Play size={12} strokeWidth={2} aria-hidden="true" />
                    )}
                    <span>{playLabel}</span>
                  </button>
                  <button
                    type="button"
                    className="sb-lb__btn"
                    onClick={triggerReplay}
                    title="Replay (R)"
                  >
                    <RotateCcw size={12} strokeWidth={1.8} aria-hidden="true" />
                    <span>Replay</span>
                  </button>
                  {!isMotion && (
                    <button
                      type="button"
                      className="sb-lb__btn"
                      onClick={triggerFinish}
                      title="Finish (F)"
                    >
                      <FastForward size={12} strokeWidth={1.8} aria-hidden="true" />
                      <span>Finish</span>
                    </button>
                  )}
                </div>

                {!isMotion && (
                  <>
                    <span className="sb-lb__divider" aria-hidden="true" />
                    <div className="sb-lb__group" role="group" aria-label="Playback speed">
                      {([1, 2, 4] as const).map((val) => (
                        <button
                          key={val}
                          type="button"
                          className="sb-lb__btn sb-lb__btn--seg"
                          aria-pressed={speed === val}
                          onClick={() => handleSpeedSelect(val)}
                        >
                          {`${val}×`}
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {layersList.length > 0 && (
                  <>
                    <span className="sb-lb__divider" aria-hidden="true" />
                    <div className="sb-lb__group" role="group" aria-label="Visible layers">
                      {layersList.map((layer) => {
                        const visible = !hiddenLayers[layer.key];
                        return (
                          <button
                            key={layer.key}
                            type="button"
                            className="sb-lb__btn sb-lb__btn--layer"
                            aria-pressed={visible}
                            title={`Toggle ${layer.name} layer`}
                            onClick={() => toggleLayer(layer.key)}
                          >
                            <span className="sb-lb__layer-dot" aria-hidden="true" />
                            <span>{layer.key}</span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}

                <span className="sb-lb__divider" aria-hidden="true" />
                <div className="sb-lb__group">
                  <button type="button" className="sb-lb__btn" onClick={handleDownload}>
                    <Download size={12} strokeWidth={1.8} aria-hidden="true" />
                    <span>Download PNG</span>
                  </button>
                </div>
              </div>
            )
          ) : (
            <div className="sb-lb__bar" role="toolbar" aria-label="Artwork zoom and export controls">
              <div className="sb-lb__group" role="group" aria-label="Zoom">
                <button
                  type="button"
                  className="sb-lb__btn"
                  onClick={() => stepZoom(-1)}
                  disabled={zoom <= ZOOM_STEPS[0]}
                  aria-label="Zoom out"
                >
                  <ZoomOut size={13} strokeWidth={1.8} />
                </button>
                <button
                  type="button"
                  className="sb-lb__btn sb-lb__btn--seg"
                  onClick={resetZoom}
                  aria-pressed={zoom === 1}
                  title="Reset zoom (0)"
                >
                  {zoom === 1 ? 'Fit' : `${Math.round(zoom * 100)}%`}
                </button>
                <button
                  type="button"
                  className="sb-lb__btn"
                  onClick={() => stepZoom(1)}
                  disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
                  aria-label="Zoom in"
                >
                  <ZoomIn size={13} strokeWidth={1.8} />
                </button>
              </div>
              <span className="sb-lb__divider" aria-hidden="true" />
              <div className="sb-lb__group">
                <button type="button" className="sb-lb__btn" onClick={handleDownload}>
                  <Download size={12} strokeWidth={1.8} aria-hidden="true" />
                  <span>{item.kind === 'svg' ? 'Download SVG' : 'Download PNG'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return createPortal(content, document.body);
};

export default SketchbookLightbox;
