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

    const mq =
      typeof window !== 'undefined' && window.matchMedia
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    let reduceMotion = Boolean(mq?.matches);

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

    // 15 finely etched concentric levels (-0.84..+0.84, step 0.12) echoing
    // Polyphonic Desktop's delicate engraved cartographic field; every 4th is
    // a slightly firmer index contour for authentic topographic depth.
    const levels: number[] = [];
    for (let i = -7; i <= 7; i += 1) {
      levels.push(Number((i * 0.12).toFixed(2)));
    }

    const draw = (timeSec: number) => {
      if (stopped || width < 2 || height < 2) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // Fine marching-squares lattice avoids coarse polygonal artifacts
      const step = width > 900 ? 12 : 10;
      const cols = Math.ceil(width / step) + 1;
      const rows = Math.ceil(height / step) + 1;
      const grid = new Float32Array(cols * rows);

      const scale = width > 900 ? 0.0086 : 0.0096;
      const cx = width * 0.5;
      const cy = height * 0.45;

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

      const traceLevels = (indexPass: boolean) => {
        ctx.beginPath();
        for (let li = 0; li < levels.length; li += 1) {
          const isIndex = (li % 4) === 3;
          if (isIndex !== indexPass) continue;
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
      };

      const minorAlpha = (resolvedDark ? 0.044 : 0.042) * strength;
      const indexAlpha = (resolvedDark ? 0.068 : 0.064) * strength;
      const rgb = resolvedDark ? '235, 232, 224' : '21, 22, 27';

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 0.65;
      ctx.strokeStyle = `rgba(${rgb}, ${minorAlpha.toFixed(4)})`;
      traceLevels(false);

      ctx.lineWidth = 0.85;
      ctx.strokeStyle = `rgba(${rgb}, ${indexAlpha.toFixed(4)})`;
      traceLevels(true);

      // Gentle radial clear behind centerpiece + soft outer perimeter vignette
      // so lines breathe cleanly around the orb/eyes and never clip harshly at edges.
      ctx.globalCompositeOperation = 'destination-out';
      const innerClear = ctx.createRadialGradient(
        cx,
        cy,
        Math.min(width, height) * 0.08,
        cx,
        cy,
        Math.min(width, height) * 0.36,
      );
      innerClear.addColorStop(0, 'rgba(0,0,0,0.92)');
      innerClear.addColorStop(0.58, 'rgba(0,0,0,0.42)');
      innerClear.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = innerClear;
      ctx.fillRect(0, 0, width, height);

      const outerR = Math.hypot(width * 0.52, height * 0.52);
      const outerFade = ctx.createRadialGradient(
        cx,
        height * 0.5,
        outerR * 0.56,
        cx,
        height * 0.5,
        outerR * 1.02,
      );
      outerFade.addColorStop(0, 'rgba(0,0,0,0)');
      outerFade.addColorStop(0.75, 'rgba(0,0,0,0.48)');
      outerFade.addColorStop(1, 'rgba(0,0,0,0.94)');
      ctx.fillStyle = outerFade;
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'source-over';
    };

    resize();
    const ro = new ResizeObserver(() => {
      resize();
      if (reduceMotion) draw(0);
    });
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    const start = performance.now();
    let lastDraw = 0;
    const loop = (now: number) => {
      if (stopped || reduceMotion) return;
      // Quiet ~18fps ambient drift keeps contours silky slow with minimal GPU load.
      if (now - lastDraw >= 55) {
        lastDraw = now;
        draw((now - start) / 1000);
      }
      rafId = requestAnimationFrame(loop);
    };

    const onMotionChange = () => {
      reduceMotion = Boolean(mq?.matches);
      cancelAnimationFrame(rafId);
      if (reduceMotion) {
        draw(0);
      } else {
        rafId = requestAnimationFrame(loop);
      }
    };
    mq?.addEventListener?.('change', onMotionChange);

    if (reduceMotion) {
      draw(0);
    } else {
      rafId = requestAnimationFrame(loop);
    }

    return () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      mq?.removeEventListener?.('change', onMotionChange);
    };
  }, [resolvedDark, strength]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="poly-topo-canvas"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 0,
      }}
    />
  );
}
