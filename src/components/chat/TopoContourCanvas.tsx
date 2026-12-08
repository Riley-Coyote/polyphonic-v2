import { useEffect, useRef } from 'react';
import { useThemeStore } from '@/stores/themeStore';

interface TopoContourCanvasProps {
  /** Overall opacity multiplier; matches desktop's quiet 0.28 contour presence. */
  strength?: number;
}

/** Smooth deterministic height field combining low-frequency harmonic ridges
 *  for quiet topographic contour lines echoing Polyphonic Desktop's empty stage. */
function sampleField(x: number, y: number, t: number): number {
  const a = Math.sin(x * 1.15 + Math.cos(y * 0.85 + t * 0.14) * 1.15);
  const b = Math.cos(y * 1.05 - Math.sin(x * 0.72 - t * 0.11) * 1.2);
  const c = Math.sin((x * 0.65 - y * 0.78) * 1.35 + t * 0.08) * 0.55;
  const d = Math.cos((x * 1.65 + y * 1.42) + Math.sin(y * 1.3 - t * 0.06)) * 0.28;
  return (a + b + c + d) * 0.36;
}

/**
 * Subtle topographic contour isoline layer painted behind the empty-chat
 * centerpiece (particle orb or blinking eyes drop). Respects both dark/light
 * palettes and `prefers-reduced-motion` (paints one static frame when reduced).
 */
export function TopoContourCanvas({ strength = 1 }: TopoContourCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const resolvedDark = useThemeStore((s) => s.resolvedDark);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduceMotion =
      typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;
    let stopped = false;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };

    const levels = [-0.72, -0.48, -0.24, 0, 0.24, 0.48, 0.72];

    const draw = (timeSec: number) => {
      if (stopped || width < 2 || height < 2) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // Coarse marching-squares grid gives clean, fluid organic contours cheaply
      const step = width > 900 ? 22 : 18;
      const cols = Math.ceil(width / step) + 1;
      const rows = Math.ceil(height / step) + 1;
      const grid = new Float32Array(cols * rows);

      const scale = 0.0046;
      const cx = width * 0.5;
      const cy = height * 0.46;

      for (let r = 0; r < rows; r += 1) {
        const py = r * step;
        const fy = (py - cy) * scale;
        const rowOff = r * cols;
        for (let c = 0; c < cols; c += 1) {
          const px = c * step;
          const fx = (px - cx) * scale;
          grid[rowOff + c] = sampleField(fx, fy, timeSec);
        }
      }

      const baseAlpha = (resolvedDark ? 0.068 : 0.062) * strength;
      ctx.lineWidth = 0.9;
      ctx.lineCap = 'round';
      ctx.strokeStyle = resolvedDark
        ? `rgba(235, 232, 224, ${baseAlpha.toFixed(4)})`
        : `rgba(21, 22, 27, ${baseAlpha.toFixed(4)})`;

      ctx.beginPath();
      for (let li = 0; li < levels.length; li += 1) {
        const iso = levels[li];
        for (let r = 0; r < rows - 1; r += 1) {
          const y0 = r * step;
          const y1 = y0 + step;
          const ro0 = r * cols;
          const ro1 = ro0 + cols;
          for (let c = 0; c < cols - 1; c += 1) {
            const v0 = grid[ro0 + c];
            const v1 = grid[ro0 + c + 1];
            const v2 = grid[ro1 + c + 1];
            const v3 = grid[ro1 + c];

            const idx =
              (v0 >= iso ? 8 : 0)
              | (v1 >= iso ? 4 : 0)
              | (v2 >= iso ? 2 : 0)
              | (v3 >= iso ? 1 : 0);

            if (idx === 0 || idx === 15) continue;

            const x0 = c * step;
            const x1 = x0 + step;

            const lerp = (a: number, b: number) => {
              const denom = b - a;
              return Math.abs(denom) < 1e-6 ? 0.5 : (iso - a) / denom;
            };

            const tx = x0 + lerp(v0, v1) * step;
            const ry = y0 + lerp(v1, v2) * step;
            const bx = x0 + lerp(v3, v2) * step;
            const ly = y0 + lerp(v0, v3) * step;

            const seg = (ax: number, ay: number, ex: number, ey: number) => {
              ctx.moveTo(ax, ay);
              ctx.lineTo(ex, ey);
            };

            switch (idx) {
              case 1:
              case 14:
                seg(x0, ly, bx, y1);
                break;
              case 2:
              case 13:
                seg(bx, y1, x1, ry);
                break;
              case 3:
              case 12:
                seg(x0, ly, x1, ry);
                break;
              case 4:
              case 11:
                seg(tx, y0, x1, ry);
                break;
              case 5:
                seg(x0, ly, tx, y0);
                seg(bx, y1, x1, ry);
                break;
              case 6:
              case 9:
                seg(tx, y0, bx, y1);
                break;
              case 7:
              case 8:
                seg(x0, ly, tx, y0);
                break;
              case 10:
                seg(tx, y0, x1, ry);
                seg(x0, ly, bx, y1);
                break;
              default:
                break;
            }
          }
        }
      }
      ctx.stroke();

      // Gentle radial clear around centerpiece & edges so lines stay atmospheric
      ctx.globalCompositeOperation = 'destination-out';
      const innerClear = ctx.createRadialGradient(
        cx,
        cy,
        Math.min(width, height) * 0.06,
        cx,
        cy,
        Math.min(width, height) * 0.34,
      );
      innerClear.addColorStop(0, 'rgba(0,0,0,0.88)');
      innerClear.addColorStop(0.55, 'rgba(0,0,0,0.35)');
      innerClear.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = innerClear;
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'source-over';
    };

    resize();
    const ro = new ResizeObserver(() => {
      resize();
      if (reduceMotion) draw(0);
    });
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    if (reduceMotion) {
      draw(0);
      return () => {
        stopped = true;
        ro.disconnect();
      };
    }

    const start = performance.now();
    let lastDraw = 0;
    const loop = (now: number) => {
      if (stopped) return;
      // Quiet 20fps ambient drift saves GPU/battery while staying silky slow.
      if (now - lastDraw >= 48) {
        lastDraw = now;
        draw((now - start) / 1000);
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [resolvedDark, strength]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="poly-topo-canvas"
    />
  );
}
