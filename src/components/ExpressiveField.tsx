import { useEffect, useRef } from 'react';
import expressiveField from '@/lib/expressiveField';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';

export type ExpressiveFieldState = 'idle' | 'listening' | 'speaking' | 'thinking';

interface Props {
  /** Container size in pixels (square). The internal canvas auto-DPI-scales. */
  size?: number;
  /** Particle count override. Default 30000 from the engine. */
  particleCount?: number;
  /** Drives shape morphing + audio simulation. */
  state?: ExpressiveFieldState;
  /** Optional manual shape override (0–11). null = auto-cycle through shapes. */
  shape?: number | null;
  /** Inline style passthrough on the container. */
  style?: React.CSSProperties;
  /** Optional className on the container. */
  className?: string;
}

/**
 * ExpressiveField — Polyphonic's signature particle visualizer.
 *
 * Wraps the Sovereign Mind expressive-field engine (see
 * `src/lib/expressiveField.js`). Mounts a canvas inside a container,
 * initialises the engine, and proxies `state` + `shape` props through to
 * the engine API. On unmount, calls `destroy()` to cancel the rAF loop and
 * release all particle buffers.
 */
export default function ExpressiveField({
  size = 360,
  particleCount,
  state = 'idle',
  shape = null,
  style,
  className,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const initedRef = useRef(false);
  const prefersReducedMotion = usePrefersReducedMotion();

  const lastStateRef = useRef<ExpressiveFieldState>(state);
  const lastShapeRef = useRef<number | null>(shape);
  const lastParticleCountRef = useRef<number | undefined>(particleCount);
  const lastReducedRef = useRef<boolean>(prefersReducedMotion);

  // Mount: init engine once with initial props. Unmount: destroy & release memory.
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const initialCount =
      typeof particleCount === 'number' && particleCount > 0 ? particleCount : undefined;

    expressiveField.init(canvas, container, {
      particleCount: initialCount,
      state,
      shape,
      reducedMotion: prefersReducedMotion,
    });
    initedRef.current = true;
    lastStateRef.current = state;
    lastShapeRef.current = shape;
    lastParticleCountRef.current = particleCount;
    lastReducedRef.current = prefersReducedMotion;

    // Coalesce ResizeObserver notifications into at most 1 resize per frame.
    let resizeRaf = 0;
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (!initedRef.current || resizeRaf) return;
            resizeRaf = requestAnimationFrame(() => {
              resizeRaf = 0;
              if (initedRef.current) {
                expressiveField.resize();
              }
            });
          })
        : null;
    ro?.observe(container);

    return () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      ro?.disconnect();
      initedRef.current = false;
      expressiveField.destroy();
    };
    // Initial prop values are passed to init(); subsequent updates flow through the dedicated effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // React to live prefers-reduced-motion changes without remounting.
  useEffect(() => {
    if (!initedRef.current || lastReducedRef.current === prefersReducedMotion) return;
    lastReducedRef.current = prefersReducedMotion;
    expressiveField.setReducedMotion(prefersReducedMotion);
  }, [prefersReducedMotion]);

  // Apply state changes after mount.
  useEffect(() => {
    if (!initedRef.current || lastStateRef.current === state) return;
    lastStateRef.current = state;
    expressiveField.setState(state);
  }, [state]);

  // Apply manual shape changes after mount.
  useEffect(() => {
    if (!initedRef.current || lastShapeRef.current === shape) return;
    lastShapeRef.current = shape;
    if (typeof shape === 'number') {
      expressiveField.setShape(shape);
    }
  }, [shape]);

  // Apply particle count changes after mount (skips initial mount so shapes aren't built twice).
  useEffect(() => {
    if (!initedRef.current || lastParticleCountRef.current === particleCount) return;
    lastParticleCountRef.current = particleCount;
    if (typeof particleCount === 'number' && particleCount > 0) {
      expressiveField.setParticleCount(particleCount);
    }
  }, [particleCount]);

  return (
    <div
      ref={containerRef}
      className={className}
      style={{
        width: size,
        height: size,
        position: 'relative',
        ...style,
      }}
    >
      <canvas
        ref={canvasRef}
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
        }}
      />
    </div>
  );
}
