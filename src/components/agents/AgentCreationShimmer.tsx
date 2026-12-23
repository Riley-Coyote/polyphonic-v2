import { useEffect, useRef } from 'react';
import { useGenesisStore } from '@/stores/genesisStore';
import { generateShapePoints } from '@/lib/genesisShapes';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';

/**
 * AgentCreationShimmer — the agent-creation ceremony.
 *
 *   wash      theme-adaptive particles emerge across the whole viewport
 *             (staggered arrival, skewed-faint brightness, varied twinkle),
 *             drifting gently — warm-white glow on dark obsidian, archival
 *             graphite-ink stipple with warm bronze ignition on light paper
 *   swirl     they spiral inward toward the agent card's center and coalesce
 *             into the agent's signature shape
 *   hold      the shape rests at the card's center, slowly rotating, until the
 *             user dismisses (the card's "say hello") or the celebrating card
 *             unmounts
 *
 * Transparent — the page stays visible; no backdrop dim. Fired by
 * genesisStore.celebrate() with the card rect + shape; calls markFormed() when
 * the shape settles so the card can reveal "say hello", and auto-dismisses if
 * the celebrating card leaves the DOM. Reduced-motion: skips straight to formed.
 */

const WASH_END = 1700;
const CONVERGE_END = 3300;
const MISSING_CARD_GRACE_MS = 1500;

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}
function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

export default function AgentCreationShimmer() {
  const active = useGenesisStore((s) => s.active);
  const runId = useGenesisStore((s) => s.runId);
  const args = useGenesisStore((s) => s.args);
  const markFormed = useGenesisStore((s) => s.markFormed);
  const dismiss = useGenesisStore((s) => s.dismiss);

  if (!active || !args) return null;
  return <CeremonyStage key={runId} args={args} markFormed={markFormed} dismiss={dismiss} />;
}

function CeremonyStage({
  args,
  markFormed,
  dismiss,
}: {
  args: NonNullable<ReturnType<typeof useGenesisStore.getState>['args']>;
  markFormed: () => void;
  dismiss: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const formedRef = useRef(false);
  const prefersReducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (prefersReducedMotion) {
      canvas.width = 0;
      canvas.height = 0;
      if (formedRef.current) return;
      const t = window.setTimeout(() => {
        if (!formedRef.current) {
          formedRef.current = true;
          markFormed();
        }
      }, 400);
      return () => window.clearTimeout(t);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let disposed = false;
    let raf = 0;
    let resizeRaf = 0;
    let scrollRaf = 0;

    let isDark =
      typeof document !== 'undefined'
        ? document.documentElement.classList.contains('dark')
        : true;
    const syncTheme = () => {
      isDark = document.documentElement.classList.contains('dark');
    };
    const themeObserver =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(syncTheme)
        : null;
    themeObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });

    const dpr = Math.min(1.25, window.devicePixelRatio || 1);
    let W = window.innerWidth;
    let H = window.innerHeight;
    let pw = 0;
    let ph = 0;
    let imgData: ImageData | null = null;
    let pix: Uint8ClampedArray | null = null;

    function resize() {
      W = window.innerWidth;
      H = window.innerHeight;
      pw = Math.round(W * dpr);
      ph = Math.round(H * dpr);
      if (pw <= 0 || ph <= 0) {
        imgData = null;
        pix = null;
        return;
      }
      canvas!.style.width = W + 'px';
      canvas!.style.height = H + 'px';
      if (canvas!.width !== pw || canvas!.height !== ph || !imgData) {
        canvas!.width = pw;
        canvas!.height = ph;
        imgData = ctx!.createImageData(pw, ph);
        pix = imgData.data;
      }
    }
    resize();

    const REF_AREA = 1440 * 900;
    const N = Math.max(8000, Math.min(22000, Math.round(((W * H) / REF_AREA) * 17000)));
    const SHAPE = generateShapePoints(args.shapeIndex, N);

    const X = new Float32Array(N);
    const Y = new Float32Array(N);
    const VX = new Float32Array(N);
    const VY = new Float32Array(N);
    const PHs = new Float32Array(N);
    const TWF = new Float32Array(N);
    const TWA = new Float32Array(N);
    const LAYER = new Float32Array(N);
    const APPEAR = new Float32Array(N);

    const STAGGER = 950;
    for (let i = 0; i < N; i++) {
      X[i] = Math.random() * W;
      Y[i] = Math.random() * H;
      VX[i] = (Math.random() - 0.5) * 20;
      VY[i] = -3 - Math.random() * 24;
      PHs[i] = Math.random() * Math.PI * 2;
      TWF[i] = 0.3 + Math.random() * 2.0;
      TWA[i] = 0.3 + Math.random() * 0.7;
      LAYER[i] = Math.pow(Math.random(), 1.9);
      APPEAR[i] = Math.random() * STAGGER;
    }

    const tiltCos = Math.cos(-0.34);
    const tiltSin = Math.sin(-0.34);

    let start = 0;
    let last = 0;

    // Live-tracked card center/size cached via ResizeObserver + scroll/resize
    // (avoids per-frame DOM querySelector and layout reads).
    let targetCx = args.cardCx;
    let targetCy = args.cardCy;
    let targetSize = args.cardSize;
    let liveCx = args.cardCx;
    let liveCy = args.cardCy;
    let liveSize = args.cardSize;
    let cardEl: Element | null = null;
    let sawCard = false;

    const measureCard = () => {
      if (!cardEl || !cardEl.isConnected) return;
      const r = cardEl.getBoundingClientRect();
      if (r.width > 1 && r.height > 1) {
        targetCx = r.left + r.width / 2;
        targetCy = r.top + r.height / 2;
        targetSize = Math.min(r.width, r.height);
      }
    };

    const cardRo =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (!disposed) measureCard();
          })
        : null;

    const attachCardIfPresent = () => {
      const found = document.querySelector('.forge-card[data-celebrating="true"]');
      if (found) {
        cardEl = found;
        sawCard = true;
        cardRo?.observe(found);
        measureCard();
      }
    };
    attachCardIfPresent();

    const stopLoop = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    const shutdownAndDismiss = () => {
      disposed = true;
      stopLoop();
      ctx!.clearRect(0, 0, canvas!.width, canvas!.height);
      dismiss();
    };

    const onResize = () => {
      if (disposed || resizeRaf) return;
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        if (disposed) return;
        resize();
        measureCard();
      });
    };

    const onScroll = () => {
      if (disposed || scrollRaf) return;
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = 0;
        if (disposed) return;
        measureCard();
      });
    };

    const startLoop = () => {
      if (disposed || document.hidden || raf) return;
      last = performance.now();
      raf = requestAnimationFrame(render);
    };

    const onVisibility = () => {
      if (disposed) return;
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    document.addEventListener('visibilitychange', onVisibility);

    function render(ts: number) {
      raf = 0;
      if (disposed || document.hidden) return;
      if (!start) {
        start = ts;
        last = ts;
      }
      const dt = Math.min(0.05, Math.max(0.006, (ts - last) * 0.001));
      last = ts;
      const t = ts - start;

      // Auto-dismiss if the celebrating forge card unmounted (prevents leaked app-wide rAF).
      if (cardEl && !cardEl.isConnected) {
        shutdownAndDismiss();
        return;
      }
      if (!cardEl) {
        attachCardIfPresent();
        if (!cardEl && (sawCard || t > MISSING_CARD_GRACE_MS)) {
          shutdownAndDismiss();
          return;
        }
      }

      if (!imgData || !pix || pw <= 0 || ph <= 0) {
        if (!disposed && !document.hidden) raf = requestAnimationFrame(render);
        return;
      }

      const mAlpha = 1 - Math.exp(-7 * dt);
      liveCx += (targetCx - liveCx) * mAlpha;
      liveCy += (targetCy - liveCy) * mAlpha;
      liveSize += (targetSize - liveSize) * mAlpha;

      const cardCx = liveCx;
      const cardCy = liveCy;
      const scale = liveSize * 0.18; // smaller — sits comfortably inside the card
      const rot = ts * 0.00016; // slow, dignified rotation (not gimmicky)
      const cosR = Math.cos(rot);
      const sinR = Math.sin(rot);

      const converging = t > WASH_END;
      const coalesceK = !converging
        ? 0
        : easeInOut(clamp01((t - WASH_END) / (CONVERGE_END - WASH_END)));

      // Soft ignition bloom as the shape completes.
      let ignite = 0;
      if (t > CONVERGE_END - 350 && t < CONVERGE_END + 350) {
        ignite = Math.sin(clamp01((t - (CONVERGE_END - 350)) / 700) * Math.PI);
      }

      if (!formedRef.current && t >= CONVERGE_END) {
        formedRef.current = true;
        markFormed();
      }

      pix.fill(0);

      const dark = isDark;
      const warm = ignite * 0.45;
      // Dark obsidian: warm platinum-ivory glow. Light paper: deep graphite-ink with warm bronze ignition.
      const r = dark ? (182 + warm * 48) | 0 : (32 + warm * 114) | 0;
      const g = dark ? (178 + warm * 22) | 0 : (36 + warm * 58) | 0;
      const b = dark ? (170 - warm * 8) | 0 : (46 - warm * 26) | 0;

      for (let i = 0; i < N; i++) {
        const appear = clamp01((t - APPEAR[i]) / 460);
        if (appear <= 0) continue;

        // Project this particle's shape point at the current rotation.
        const x = SHAPE[i * 3];
        const y = SHAPE[i * 3 + 1];
        const z = SHAPE[i * 3 + 2];
        const rx = x * cosR + z * sinR;
        const rz = -x * sinR + z * cosR;
        const ty3 = y * tiltCos - rz * tiltSin;
        const tz3 = y * tiltSin + rz * tiltCos;
        const persp = 2.5 / (3.0 - tz3);
        const shapeX = cardCx + rx * scale * persp;
        const shapeY = cardCy + ty3 * scale * persp;

        let depth = 0;
        if (coalesceK <= 0) {
          // Wash drift.
          X[i] += VX[i] * dt;
          Y[i] += VY[i] * dt;
        } else {
          // Swirl inward — tangential spin (decays as they arrive) + converge.
          const dxc = X[i] - cardCx;
          const dyc = Y[i] - cardCy;
          const swirl = (1 - coalesceK) * 2.4;
          X[i] += -dyc * swirl * dt;
          Y[i] += dxc * swirl * dt;
          const rate = (3 + LAYER[i] * 6) * (0.5 + coalesceK);
          const alpha = 1 - Math.exp(-rate * dt);
          X[i] += (shapeX - X[i]) * alpha;
          Y[i] += (shapeY - Y[i]) * alpha;
          depth = clamp01((persp - 0.55) / 0.85) * coalesceK;
        }

        const sxPx = (X[i] * dpr) | 0;
        const syPx = (Y[i] * dpr) | 0;
        if (sxPx < 0 || sxPx >= pw || syPx < 0 || syPx >= ph) continue;

        const tw = Math.max(0, 1 - TWA[i] + Math.sin(ts * 0.005 * TWF[i] + PHs[i]) * TWA[i]);
        let a = (0.10 + LAYER[i] * 0.62 + depth * 0.22) * appear * tw;
        a += ignite * (0.3 + LAYER[i] * 0.35);
        if (!dark) a *= 0.92;
        if (a < 0.012) continue;
        if (a > 1) a = 1;

        const pi = (syPx * pw + sxPx) * 4;
        const al = (a * 255) | 0;
        if (pix[pi + 3] > 0) {
          if (dark) {
            pix[pi] = Math.min(255, pix[pi] + ((r * a * 0.7) | 0));
            pix[pi + 1] = Math.min(255, pix[pi + 1] + ((g * a * 0.7) | 0));
            pix[pi + 2] = Math.min(255, pix[pi + 2] + ((b * a * 0.7) | 0));
            pix[pi + 3] = Math.min(255, pix[pi + 3] + ((al * 0.7) | 0));
          } else {
            const mix = a * 0.5;
            pix[pi] = (pix[pi] + (r - pix[pi]) * mix) | 0;
            pix[pi + 1] = (pix[pi + 1] + (g - pix[pi + 1]) * mix) | 0;
            pix[pi + 2] = (pix[pi + 2] + (b - pix[pi + 2]) * mix) | 0;
            pix[pi + 3] = Math.min(255, pix[pi + 3] + ((al * 0.65) | 0));
          }
        } else {
          pix[pi] = r;
          pix[pi + 1] = g;
          pix[pi + 2] = b;
          pix[pi + 3] = al;
        }

        if (a > 0.34 && (LAYER[i] > 0.8 || ignite > 0.2)) {
          const bs = a * (dark ? 0.42 : 0.28);
          for (let oy = -1; oy <= 1; oy++) {
            for (let ox = -1; ox <= 1; ox++) {
              if (ox === 0 && oy === 0) continue;
              const nx = sxPx + ox;
              const ny = syPx + oy;
              if (nx < 0 || nx >= pw || ny < 0 || ny >= ph) continue;
              const ni = (ny * pw + nx) * 4;
              const fall = 1 / (1 + Math.abs(ox) + Math.abs(oy));
              const ba = bs * fall;
              if (dark) {
                pix[ni] = Math.min(255, pix[ni] + ((r * ba) | 0));
                pix[ni + 1] = Math.min(255, pix[ni + 1] + ((g * ba) | 0));
                pix[ni + 2] = Math.min(255, pix[ni + 2] + ((b * ba) | 0));
                pix[ni + 3] = Math.min(255, pix[ni + 3] + ((ba * 255) | 0));
              } else if (pix[ni + 3] > 0) {
                pix[ni] = (pix[ni] + (r - pix[ni]) * ba * 0.5) | 0;
                pix[ni + 1] = (pix[ni + 1] + (g - pix[ni + 1]) * ba * 0.5) | 0;
                pix[ni + 2] = (pix[ni + 2] + (b - pix[ni + 2]) * ba * 0.5) | 0;
                pix[ni + 3] = Math.min(255, pix[ni + 3] + ((ba * 255) | 0));
              } else {
                pix[ni] = r;
                pix[ni + 1] = g;
                pix[ni + 2] = b;
                pix[ni + 3] = Math.min(255, (ba * 255) | 0);
              }
            }
          }
        }
      }

      ctx!.putImageData(imgData, 0, 0);
      if (!disposed && !document.hidden) {
        raf = requestAnimationFrame(render); // holds at the formed shape until dismiss or card unmount
      }
    }

    startLoop();

    return () => {
      disposed = true;
      stopLoop();
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      if (scrollRaf) cancelAnimationFrame(scrollRaf);
      cardRo?.disconnect();
      themeObserver?.disconnect();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
      document.removeEventListener('visibilitychange', onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefersReducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        pointerEvents: 'none',
        zIndex: 9000,
      }}
    />
  );
}
