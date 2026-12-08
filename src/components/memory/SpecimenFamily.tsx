import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ENGRAVE_MS,
  composeFamily,
  drawSpecimenFamily,
  ease,
  figureColorsOf,
  firstLine,
  herbariumOf,
  lifeOf,
  lifeWords,
  pickFamily,
  type HerbariumFigure,
  type NotebookMemory,
} from '@/lib/mnemos';

export interface SpecimenFamilyProps {
  memory: NotebookMemory;
  allMemories: readonly NotebookMemory[];
  onOpenMemory?: (memoryId: string) => void;
  /** Skip the 800ms engrave animation (e.g. static snapshot). */
  instant?: boolean;
  /** Vertical bounds in CSS pixels for the generous engraving plate. */
  minHeight?: number;
  maxHeight?: number;
  className?: string;
}

const engravedOnce = new Set<string>();

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Full interactive Canvas 2D Haeckel distillation family plate.
 *
 * Uses `herbariumOf` + `lifeOf` (BFS up to 7 kin over `distilled_into` links),
 * opaque ancestor compositing via `figureColorsOf` / `paperOf`, 800ms cubic
 * ease-out engraving on first view, delicate pointer corona lean, hit-testing
 * via `pickFamily` so clicking any kin opens that memory, and instant redraw
 * on theme (`.dark` / `.light` / `data-surface`) or container resize.
 */
export function SpecimenFamily({
  memory,
  allMemories,
  onOpenMemory,
  instant = false,
  minHeight = 168,
  maxHeight = 256,
  className,
}: SpecimenFamilyProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const openRef = useRef(onOpenMemory);
  openRef.current = onOpenMemory;

  const [hoveredKin, setHoveredKin] = useState<{
    id: string;
    label: string;
  } | null>(null);

  const { model, index, family, description, memoriesById } = useMemo(() => {
    const source =
      allMemories.length > 0 && allMemories.some((m) => m.id === memory.id)
        ? allMemories
        : [memory, ...allMemories];
    const m = herbariumOf(source);
    const idx = m.index.get(memory.id) ?? 0;
    const fam = lifeOf(m, idx);
    const desc = lifeWords(m, idx, fam);
    const byId = new Map(source.map((item) => [item.id, item]));
    return {
      model: m,
      index: idx,
      family: fam,
      description: desc,
      memoriesById: byId,
    };
  }, [allMemories, memory]);

  useEffect(() => {
    setHoveredKin(null);
  }, [memory.id]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const reduce = prefersReducedMotion();
    let raf = 0;
    let fig: HerbariumFigure | null = null;
    let logicalW = 0;
    let logicalH = 0;
    let cropTop = 0;
    let dpr = 1;
    let hoverBody: number | null = null;
    let hoverSpine: { n: number; li: number } | null = null;
    let lean: { x: number; y: number; k: number } | null = null;
    let colors = figureColorsOf(canvas);

    const alreadySeen = engravedOnce.has(memory.id);
    const shouldAnimate = !instant && !reduce && !alreadySeen;
    const startMs = shouldAnimate ? performance.now() : -1e9;
    engravedOnce.add(memory.id);

    const renderFrame = (nowMs: number) => {
      raf = 0;
      if (!fig || logicalW <= 0 || logicalH <= 0) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const rawProgress = shouldAnimate
        ? Math.max(0, Math.min(1, (nowMs - startMs) / ENGRAVE_MS))
        : 1;
      const progress = rawProgress < 1 ? ease(rawProgress) : 1;

      ctx.setTransform(dpr, 0, 0, dpr, 0, -cropTop * dpr);
      ctx.clearRect(0, cropTop, logicalW, logicalH);

      drawSpecimenFamily(ctx, fig, {
        ink: colors.ink,
        paper: colors.paper,
        signal: colors.signal,
        t: 0,
        progress,
        hover: hoverBody ?? index,
        hoverSpine,
        lean: reduce ? null : lean,
      });

      if (rawProgress < 1 && canvas.isConnected) {
        raf = requestAnimationFrame(renderFrame);
      }
    };

    const layoutAndPaint = () => {
      if (typeof Path2D === 'undefined' || !canvas.getContext('2d')) return;
      const rect = wrap.getBoundingClientRect();
      const w = Math.max(180, Math.round(rect.width || wrap.clientWidth || 360));
      const multi = family.nodes.length > 1;
      const probeH = Math.round(
        Math.max(minHeight, Math.min(maxHeight, multi ? Math.max(220, w * 0.62) : Math.max(188, w * 0.54))),
      );

      colors = figureColorsOf(canvas);
      dpr = Math.min(window.devicePixelRatio || 1, 2);

      const composed = composeFamily(
        model,
        family,
        { w, h: probeH },
        {
          kMax: multi ? probeH * 0.43 : Math.min(probeH * 0.42, w * 0.3),
          pad: 10,
          dir: 'h',
        },
      );

      // Measure actual ink bounds so tall families stay full-bleed while smaller cells have no awkward dead space
      let nextCrop = 0;
      let nextH = probeH;
      try {
        const probe = document.createElement('canvas');
        probe.width = w;
        probe.height = probeH;
        const pctx = probe.getContext('2d', { willReadFrequently: true });
        if (pctx) {
          drawSpecimenFamily(pctx, composed, {
            ink: colors.ink,
            paper: colors.paper,
            signal: colors.signal,
            t: 0,
            progress: 1,
            hover: index,
          });
          const data = pctx.getImageData(0, 0, w, probeH).data;
          const hasInk = (y: number) => {
            for (let x = 0, a = y * w * 4 + 3; x < w; x++, a += 4) {
              if (data[a] > 10) return true;
            }
            return false;
          };
          let top = 0;
          let bottom = probeH;
          while (top < probeH - 1 && !hasInk(top)) top++;
          while (bottom > top + 1 && !hasInk(bottom - 1)) bottom--;
          if (bottom > top + 16) {
            const rawSpan = bottom - top + 16;
            if (rawSpan >= minHeight) {
              nextCrop = Math.max(0, top - 8);
              nextH = Math.min(probeH - nextCrop, rawSpan);
            } else {
              const mid = (top + bottom) / 2;
              nextH = Math.min(probeH, minHeight);
              nextCrop = Math.max(0, Math.min(probeH - nextH, Math.round(mid - nextH / 2)));
            }
          }
        }
      } catch {
        nextCrop = 0;
        nextH = probeH;
      }

      fig = composed;
      logicalW = w;
      logicalH = nextH;
      cropTop = nextCrop;

      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(nextH * dpr);
      canvas.style.width = '100%';
      canvas.style.height = `${nextH}px`;

      if (raf) cancelAnimationFrame(raf);
      renderFrame(performance.now());
    };

    const scheduleRedraw = () => {
      if (!raf) {
        raf = requestAnimationFrame(renderFrame);
      }
    };

    const coordsOf = (e: PointerEvent | MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      const scaleX = r.width > 0 ? logicalW / r.width : 1;
      const scaleY = r.height > 0 ? logicalH / r.height : 1;
      return {
        x: (e.clientX - r.left) * scaleX,
        y: (e.clientY - r.top) * scaleY + cropTop,
      };
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!fig) return;
      const { x, y } = coordsOf(e);
      const hit = pickFamily(fig, x, y);
      const nextBody =
        hit.body !== null && hit.body !== index ? hit.body : null;
      const nextSpine = hit.spine
        ? { n: hit.spine.n, li: hit.spine.li }
        : null;

      canvas.style.cursor = nextBody !== null ? 'pointer' : '';

      const bodyChanged = nextBody !== hoverBody;
      hoverBody = nextBody;
      hoverSpine = nextSpine;
      lean = reduce ? null : { x, y, k: 0.42 };

      if (bodyChanged) {
        if (nextBody !== null) {
          const id = model.cells[nextBody]?.id;
          const kin = id ? memoriesById.get(id) : undefined;
          setHoveredKin(
            id ? { id, label: firstLine(kin?.content ?? '', 72) } : null,
          );
        } else {
          setHoveredKin(null);
        }
      }

      scheduleRedraw();
    };

    const onPointerLeave = () => {
      canvas.style.cursor = '';
      if (hoverBody !== null) {
        hoverBody = null;
        setHoveredKin(null);
      }
      hoverSpine = null;
      lean = null;
      scheduleRedraw();
    };

    const onClick = (e: MouseEvent) => {
      if (!fig || family.nodes.length < 2) return;
      const { x, y } = coordsOf(e);
      const hit = pickFamily(fig, x, y);
      if (hit.body !== null && hit.body !== index) {
        const targetId = model.cells[hit.body]?.id;
        if (targetId) openRef.current?.(targetId);
      }
    };

    layoutAndPaint();

    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('click', onClick);

    const root = canvas.ownerDocument?.documentElement;
    const mutationObserver =
      root && typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            colors = figureColorsOf(canvas);
            scheduleRedraw();
          })
        : null;
    if (mutationObserver && root) {
      mutationObserver.observe(root, {
        attributes: true,
        attributeFilter: ['class', 'data-theme', 'data-surface', 'style'],
      });
    }

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => layoutAndPaint())
        : null;
    if (resizeObserver) {
      resizeObserver.observe(wrap);
    }

    return () => {
      if (raf) cancelAnimationFrame(raf);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('click', onClick);
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
    };
  }, [family, index, instant, maxHeight, memoriesById, memory.id, minHeight, model]);

  return (
    <figure
      ref={wrapRef}
      className={
        className ? `poly-mnemos-specimen ${className}` : 'poly-mnemos-specimen'
      }
      data-testid="mnemos-specimen-family"
      data-kin-count={family.nodes.length}
    >
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={description}
        title={hoveredKin ? `Open: ${hoveredKin.label}` : undefined}
      />
      {hoveredKin ? (
        <figcaption className="poly-mnemos-specimen-hint" aria-live="polite">
          {hoveredKin.label}
        </figcaption>
      ) : null}
    </figure>
  );
}

export default SpecimenFamily;
