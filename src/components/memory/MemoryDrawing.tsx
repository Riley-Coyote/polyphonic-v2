import { useEffect, useMemo, useRef } from 'react';
import {
  drawSingleSpecimen,
  drawingWords,
  figureColorsOf,
  type NotebookMemory,
} from '@/lib/mnemos';

export interface MemoryDrawingProps {
  memory: NotebookMemory;
  allMemories?: NotebookMemory[];
  size?: number;
  className?: string;
}

/**
 * Compact crisp single-cell Haeckel engraving for a memory specimen.
 * Used by The mind's floating picked-memory card and compact preview plates.
 * Redraws immediately on theme/surface mutations and DPR changes.
 */
export function MemoryDrawing({
  memory,
  allMemories,
  size = 72,
  className,
}: MemoryDrawingProps): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const resolved = useMemo(() => {
    if (
      allMemories &&
      allMemories.length > 0 &&
      (!memory.ties || memory.ties.length === 0)
    ) {
      const match = allMemories.find((m) => m.id === memory.id);
      if (match && match.ties && match.ties.length > 0) return match;
    }
    return memory;
  }, [memory, allMemories]);

  const label = useMemo(() => drawingWords(resolved), [resolved]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const paint = () => {
      if (typeof Path2D === 'undefined') return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const dim = Math.max(16, Math.round(size));
      const dpr = Math.min(
        typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
        2,
      );
      const targetW = Math.round(dim * dpr);
      const targetH = Math.round(dim * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, dim, dim);

      const colors = figureColorsOf(canvas);
      drawSingleSpecimen(ctx, resolved, {
        width: dim,
        height: dim,
        ink: colors.ink,
        paper: colors.paper,
        signal: colors.signal,
        progress: 1,
        pad: Math.max(3, Math.round(dim * 0.06)),
      });
    };

    paint();

    const root = canvas.ownerDocument?.documentElement;
    const mutationObserver =
      root && typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => paint())
        : null;
    if (mutationObserver && root) {
      mutationObserver.observe(root, {
        attributes: true,
        attributeFilter: ['class', 'data-theme', 'data-surface', 'style'],
      });
    }

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => paint())
        : null;
    if (resizeObserver) {
      resizeObserver.observe(canvas);
    }

    return () => {
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
    };
  }, [resolved, size]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={label}
      className={className}
      style={{
        display: 'block',
        width: size,
        height: size,
        flex: 'none',
      }}
    />
  );
}

export default MemoryDrawing;
