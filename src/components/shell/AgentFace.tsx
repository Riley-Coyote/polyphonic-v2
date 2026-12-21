import { useEffect, useRef, useState } from 'react';
import { AgentOrb } from './AgentOrb';

/** Canonical desktop `ghostEyes.ts` eye proportions (`radius / 15`) & cool optical eye ink. */
export const GHOST_EYE = {
  width: 5.4,
  height: 8.6,
  gap: 13.5,
  reachX: 4.4,
  reachY: 1.9,
  restingLid: 0.33,
} as const;

export const GHOST_EYE_INK = 'rgb(238, 242, 248)';

function isUnmockedJsdomCanvas(canvas: HTMLCanvasElement): boolean {
  if (typeof navigator === 'undefined' || !/jsdom/i.test(navigator.userAgent || '')) {
    return false;
  }
  const fn = canvas.getContext as unknown as { mock?: unknown; __isMockFunction?: boolean };
  if (fn && (fn.mock || fn.__isMockFunction)) return false;
  return canvas.getContext === HTMLCanvasElement.prototype.getContext;
}

export function blinkAmount(since: number): number {
  if (since < 0) return 0;
  if (since < 0.075) {
    const p = since / 0.075;
    return p * p;
  }
  if (since < 0.105) return 1;
  if (since < 0.235) {
    const p = (since - 0.105) / 0.13;
    return (1 - p) * (1 - p);
  }
  return 0;
}

function roundRectPath(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function drawGhostEye(
  c: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  side: -1 | 1,
  gazeX: number,
  gazeY: number,
  lid: number,
  k: number,
) {
  const far = (gazeX > 0 && side < 0) || (gazeX < 0 && side > 0) ? 1 : 0;
  let w = GHOST_EYE.width * k * (1 - 0.13 * Math.abs(gazeX));
  const h = GHOST_EYE.height * k * (1 - 0.08 * Math.abs(gazeX) * far);
  const cx = x0 + (side * GHOST_EYE.gap * k) / 2 + gazeX * GHOST_EYE.reachX * k;
  const cy = y0 + gazeY * GHOST_EYE.reachY * k;
  if (1 - lid < 0.12) {
    w += 1.6 * k;
    roundRectPath(c, cx - w / 2, cy + h * 0.22 - 0.7 * k, w, 1.4 * k, 0.7 * k);
    c.fill();
    return;
  }
  c.save();
  c.beginPath();
  c.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2);
  c.fill();
  c.globalCompositeOperation = 'destination-out';
  const edge = cy - h / 2 + h * lid * 0.95;
  c.beginPath();
  c.ellipse(cx, edge - h * 0.9, w * 1.3, h * 0.9, 0, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

/** Canonical desktop `drawGhostEyes`: `k = radius / 15` (`desktop/src/shared/ui/living-surface/ghostEyes.ts`). */
export function drawGhostEyes(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  gazeX: number,
  gazeY: number,
  lid: number,
) {
  const k = radius / 15;
  c.fillStyle = GHOST_EYE_INK;
  drawGhostEye(c, x, y, -1, gazeX, gazeY, lid, k);
  drawGhostEye(c, x, y, 1, gazeX, gazeY, lid, k);
}

/**
 * Estimate viewport `(x, y)` coordinates of the active caret inside a `<textarea>`
 * or `<input>`, handling mid-string edits (`selectionEnd`) and soft/hard multi-line
 * wrapping so Luca's gaze performs natural reading return-sweeps across lines.
 */
export function estimateTextControlCaretPoint(
  target: HTMLTextAreaElement | HTMLInputElement,
): { x: number; y: number } | null {
  const box = target.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) return null;

  const st =
    typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
      ? window.getComputedStyle(target)
      : null;
  const fontSize = Number.parseFloat(st?.fontSize || '16') || 16;
  const rawLh = Number.parseFloat(st?.lineHeight || '');
  const lineHeight = Number.isFinite(rawLh) && rawLh > 6 ? rawLh : fontSize * 1.62;
  const padLeft = Number.parseFloat(st?.paddingLeft || '12') || 12;
  const padRight = Number.parseFloat(st?.paddingRight || '12') || 12;
  const padTop = Number.parseFloat(st?.paddingTop || '6') || 6;
  const charWidth = fontSize * 0.51;

  const innerW = Math.max(48, box.width - padLeft - padRight);
  const rawVal = typeof target.value === 'string' ? target.value : '';
  const caretIdx =
    typeof target.selectionEnd === 'number'
      ? Math.max(0, Math.min(rawVal.length, target.selectionEnd))
      : rawVal.length;
  const before = rawVal.slice(0, caretIdx);

  if (target instanceof HTMLInputElement) {
    const scrollLeft = target.scrollLeft || 0;
    const xOffset = Math.max(0, Math.min(innerW, before.length * charWidth - scrollLeft));
    return {
      x: box.left + padLeft + xOffset,
      y: box.top + box.height * 0.5,
    };
  }

  const colsPerLine = Math.max(8, Math.floor(innerW / charWidth));
  const hardLines = before.split('\n');
  let visualRow = 0;
  for (let i = 0; i < hardLines.length - 1; i += 1) {
    visualRow += Math.max(1, Math.ceil((hardLines[i].length || 1) / colsPerLine));
  }
  const activeLine = hardLines[hardLines.length - 1] ?? '';
  const wrappedRowsInActive = Math.floor(activeLine.length / colsPerLine);
  const colInRow =
    activeLine.length > 0 && activeLine.length % colsPerLine === 0
      ? Math.min(colsPerLine, activeLine.length)
      : activeLine.length % colsPerLine;
  visualRow += wrappedRowsInActive;

  const scrollTop = target.scrollTop || 0;
  const x = box.left + padLeft + Math.min(innerW, colInRow * charWidth);
  const rawY = box.top + padTop + visualRow * lineHeight + lineHeight * 0.5 - scrollTop;
  const y = Math.max(box.top + 8, Math.min(box.bottom - 8, rawY));
  return { x, y };
}

function readEditableCaretPoint(target: EventTarget | null): { x: number; y: number } | null {
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) {
    return estimateTextControlCaretPoint(target);
  }
  if (target instanceof HTMLElement && target.isContentEditable) {
    const sel = typeof window !== 'undefined' ? window.getSelection?.() : null;
    if (sel && sel.rangeCount > 0) {
      const r = sel.getRangeAt(0).getBoundingClientRect();
      if (r.width + r.height > 0) {
        return { x: r.right, y: r.top + r.height * 0.5 };
      }
    }
    const box = target.getBoundingClientRect();
    if (box.width > 0) {
      return { x: box.left + 28, y: box.top + box.height * 0.5 };
    }
  }
  return null;
}

function HeroEyesDrop({ size }: { size: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [canvasReady, setCanvasReady] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || isUnmockedJsdomCanvas(canvas)) return undefined;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return undefined;

    setCanvasReady(true);
    const mq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    const born = performance.now();
    let last = born;
    let raf = 0;
    let blinkAt = -10;
    let nextBlink = 2.6 + Math.random() * 2.4;
    const gaze = { x: 0, y: 0 };
    let lookAt: { x: number; y: number } | null = null;

    const onPointer = (e: PointerEvent) => {
      lookAt = { x: e.clientX, y: e.clientY };
    };

    const onCaretUpdate = (e: Event) => {
      const pt = readEditableCaretPoint(e.target);
      if (pt) lookAt = pt;
    };

    const draw = (now: number) => {
      raf = 0;
      if (!ctx || !canvas) return;
      const reduced = Boolean(mq?.matches);
      const t = reduced ? 1.3 : (now - born) / 1000;
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;

      const box = canvas.getBoundingClientRect();
      const logicalW = box.width > 2 ? box.width : size;
      const logicalH = box.height > 2 ? box.height : size;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pw = Math.round(logicalW * dpr);
      const ph = Math.round(logicalH * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, logicalW, logicalH);

      if (!reduced && lookAt && box.width > 2) {
        const dx = lookAt.x - (box.left + box.width / 2);
        const dy = lookAt.y - (box.top + box.height / 2);
        const far = Math.max(Math.hypot(dx, dy), 260);
        const follow = 1 - Math.exp(-dt / 0.14);
        gaze.x += (dx / far - gaze.x) * follow;
        gaze.y += (dy / far - gaze.y) * follow;
      }

      if (!reduced && t > nextBlink) {
        blinkAt = t;
        nextBlink = t + 2.8 + Math.random() * 3.6;
      }

      const opening = reduced ? 1 : Math.min(1, Math.max(0, (t - 0.12) / 0.34));
      const lid = Math.max(
        1 - (1 - GHOST_EYE.restingLid) * opening,
        reduced ? 0 : blinkAmount(t - blinkAt),
      );

      drawGhostEyes(
        ctx,
        logicalW / 2,
        logicalH / 2,
        logicalW / 2,
        gaze.x,
        gaze.y,
        lid,
      );

      if (!reduced && !document.hidden) {
        raf = requestAnimationFrame(draw);
      }
    };

    const start = () => {
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(draw);
      }
    };

    const onVisibility = () => {
      if (!document.hidden) start();
      else if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    window.addEventListener('pointermove', onPointer, { passive: true });
    document.addEventListener('input', onCaretUpdate, true);
    document.addEventListener('keyup', onCaretUpdate, true);
    document.addEventListener('click', onCaretUpdate, true);
    document.addEventListener('visibilitychange', onVisibility);
    mq?.addEventListener?.('change', start);
    start();

    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onPointer);
      document.removeEventListener('input', onCaretUpdate, true);
      document.removeEventListener('keyup', onCaretUpdate, true);
      document.removeEventListener('click', onCaretUpdate, true);
      document.removeEventListener('visibilitychange', onVisibility);
      mq?.removeEventListener?.('change', start);
    };
  }, [size]);

  return (
    <div
      className="poly-eyes-drop"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <canvas
        ref={canvasRef}
        className="poly-eyes-drop__canvas"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'block',
          pointerEvents: 'none',
        }}
      />
      {!canvasReady ? (
        <>
          <span className="poly-eyes-drop__eye" />
          <span className="poly-eyes-drop__eye" />
        </>
      ) : null}
    </div>
  );
}

interface AgentFaceProps {
  id: string;
  name?: string;
  size?: number;
  /**
   * Visual role:
   * - `rail`: the mind's ink orb in sidebar rails, drawers and lists
   * - `tile`: the mind's ink orb in header tiles
   * - `hero`: desktop FirstMessageView interactive obsidian ink drop / agent medallion
   * - `inline`: the mind's ink orb beside message author names
   */
  variant?: 'rail' | 'tile' | 'hero' | 'inline';
  /** Accent tint key from agent_configs.avatar_color (used very subtly). */
  tint?: string;
}

/**
 * Agent identity mark. Every small placement is the mind's own ink orb (AgentOrb);
 * the hero keeps Luca's interactive eyes and the medallion for other minds.
 */
export function AgentFace({ id, name, size = 18, variant = 'rail' }: AgentFaceProps) {
  const isLuca = id.toLowerCase() === 'luca';
  if (variant === 'hero') {
    return isLuca ? <HeroEyesDrop size={size} /> : <AgentOrb residentKey={id || name || 'mind'} size={size} />;
  }
  return <AgentOrb residentKey={id || name || 'mind'} size={size} />;
}
