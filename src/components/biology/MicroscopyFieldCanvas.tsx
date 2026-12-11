import { useEffect, useRef } from 'react';

export type MicroscopyState = 'idle' | 'focus' | 'auth' | 'handoff';

export interface MicroscopyFieldCanvasProps {
  /** Reflects visitor focus so specimens settle gently when typing or signing in. */
  state?: MicroscopyState;
  /** `full` for the front door; `subtle` for onboarding and quiet auth surfaces. */
  intensity?: 'full' | 'subtle';
  className?: string;
}

interface ThemeSample {
  dark: boolean;
  inkR: number;
  inkG: number;
  inkB: number;
  floorCss: string;
}

interface Mote {
  nx: number;
  ny: number;
  r: number;
  depth: number;
  hollow: boolean;
  ax: number;
  ay: number;
  fx: number;
  fy: number;
  px: number;
  py: number;
  alpha: number;
}

interface BranchSpec {
  angle: number;
  length: number;
  curve: number;
  depth: number;
  spread: number;
  phase: number;
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseRgbString(value: string): [number, number, number] {
  const m = value.match(/(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)/);
  if (!m) return [238, 238, 238];
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function sampleTheme(): ThemeSample {
  const root = document.documentElement;
  const dark = root.classList.contains('dark');
  const probe = document.createElement('span');
  probe.style.position = 'fixed';
  probe.style.visibility = 'hidden';
  probe.style.pointerEvents = 'none';
  probe.style.color = 'hsl(var(--mn-ink))';
  probe.style.backgroundColor = 'hsl(var(--mn-floor))';
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const [inkR, inkG, inkB] = parseRgbString(cs.color);
  const floorCss = cs.backgroundColor || (dark ? 'rgb(0, 0, 0)' : 'rgb(245, 245, 245)');
  probe.remove();
  return { dark, inkR, inkG, inkB, floorCss };
}

function createMotes(): Mote[] {
  const rand = seeded(0x4d4e454d);
  const list: Mote[] = [];
  for (let i = 0; i < 34; i += 1) {
    // Bias softly toward the mid/outer visual ring so central typography reads untouched.
    const theta = (i / 34) * Math.PI * 2 + (rand() - 0.5) * 0.32;
    const radial = 0.28 + Math.pow(rand(), 0.72) * 0.44;
    const nx = 0.5 + Math.cos(theta) * radial * 1.18;
    const ny = 0.5 + Math.sin(theta) * radial * 0.96;
    const depth = 0.35 + rand() * 0.9;
    const hollow = i % 5 === 0;
    list.push({
      nx,
      ny,
      r: hollow ? 1.8 + rand() * 2.4 : 0.65 + rand() * 1.25,
      depth,
      hollow,
      ax: 0.004 + rand() * 0.009,
      ay: 0.004 + rand() * 0.009,
      fx: 0.06 + rand() * 0.09,
      fy: 0.05 + rand() * 0.08,
      px: rand() * Math.PI * 2,
      py: rand() * Math.PI * 2,
      alpha: hollow ? 0.06 + rand() * 0.07 : 0.08 + rand() * 0.14,
    });
  }
  return list;
}

const RADIOLARIAN_GRANULES = (() => {
  const rand = seeded(0x52414431);
  const pts: Array<{ angle: number; dist: number; r: number; a: number }> = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < 54; i += 1) {
    const f = Math.sqrt((i + 0.5) / 54);
    const dist = 0.24 + f * 0.64;
    const angle = i * golden + (rand() - 0.5) * 0.2;
    pts.push({
      angle,
      dist,
      r: 0.55 + rand() * 1.15,
      a: (1 - f * 0.58) * (0.12 + rand() * 0.18),
    });
  }
  return pts;
})();

const RADIOLARIAN_SPICULES = (() => {
  const rand = seeded(0x53504943);
  return Array.from({ length: 16 }, (_, i) => ({
    angle: (i / 16) * Math.PI * 2 + (rand() - 0.5) * 0.16,
    inner: 0.36 + rand() * 0.12,
    outer: 0.87 + rand() * 0.19,
    bend: (rand() - 0.5) * 0.14,
    alpha: 0.12 + rand() * 0.16,
    tipped: i % 3 === 0,
  }));
})();

const HYPHA_ROOTS: readonly BranchSpec[] = [
  { angle: -2.52, length: 0.62, curve: 0.16, depth: 3, spread: 0.46, phase: 0.2 },
  { angle: -2.02, length: 0.78, curve: -0.14, depth: 3, spread: 0.42, phase: 1.4 },
  { angle: -1.58, length: 0.56, curve: 0.12, depth: 2, spread: 0.48, phase: 2.7 },
  { angle: -2.94, length: 0.48, curve: -0.18, depth: 2, spread: 0.5, phase: 3.9 },
];

const MOTES = createMotes();

function organicRadius(base: number, theta: number, t: number, phase: number): number {
  return (
    base *
    (1 +
      0.044 * Math.sin(2 * theta + t * 0.085 + phase) +
      0.026 * Math.cos(3 * theta - t * 0.062 + phase * 1.7) +
      0.011 * Math.sin(5 * theta + t * 0.041 - phase * 0.6))
  );
}

function traceOrganicLoop(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  baseR: number,
  t: number,
  phase: number,
  steps = 96,
): void {
  ctx.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const theta = (i / steps) * Math.PI * 2;
    const r = organicRadius(baseR, theta, t, phase);
    const x = cx + Math.cos(theta) * r;
    const y = cy + Math.sin(theta) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function traceDividingContour(
  ctx: CanvasRenderingContext2D,
  rx: number,
  pinch: number,
  t: number,
  steps = 112,
): void {
  ctx.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const theta = (i / steps) * Math.PI * 2;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const sin2 = sin * sin;
    // Smooth pinched cleavage membrane inspired by early cellular mitosis.
    const waist = 1 - pinch * Math.pow(sin2, 1.35);
    const asym = 1 + 0.065 * cos;
    const breathe =
      1 +
      0.018 * Math.sin(2 * theta + t * 0.07) +
      0.01 * Math.cos(3 * theta - t * 0.055);
    const x = cos * rx * asym * breathe;
    const y = sin * rx * 0.56 * waist * asym * breathe;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/**
 * Full-viewport achromatic dark-field / phase-contrast microscopy plane.
 * Renders subtle peripheral radiolarian, mitotic diatom, dendritic filament,
 * and suspended mote forms in pure theme ink — freezing cleanly to a poised
 * optical plate under `prefers-reduced-motion: reduce`.
 */
export function MicroscopyFieldCanvas({
  state = 'idle',
  intensity = 'full',
  className,
}: MicroscopyFieldCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<MicroscopyState>(state);
  const intensityRef = useRef<'full' | 'subtle'>(intensity);
  stateRef.current = state;
  intensityRef.current = intensity;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let theme = sampleTheme();

    const reducedMq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const fineMq = window.matchMedia('(pointer: fine)');
    let reduced = reducedMq.matches;

    let rafId: number | null = null;
    let lastTs = performance.now();
    // Start at a balanced poised phase so static/initial frames are well composed.
    let simTime = 14.2;
    let curAlphaMul = intensityRef.current === 'subtle' ? 0.52 : 1;
    let curScale = 1;
    let curSpeed = 1;
    let curSpread = 1;
    let targetPx = 0;
    let targetPy = 0;
    let curPx = 0;
    let curPy = 0;

    const rgba = (alpha: number) => {
      const clamped = Math.max(0, Math.min(1, alpha));
      return `rgba(${theme.inkR}, ${theme.inkG}, ${theme.inkB}, ${clamped.toFixed(4)})`;
    };

    const drawHypha = (
      x: number,
      y: number,
      angle: number,
      len: number,
      curve: number,
      depth: number,
      spread: number,
      phase: number,
      t: number,
      aMul: number,
    ) => {
      if (depth <= 0 || len < 6) return;
      const sway = Math.sin(t * 0.08 + phase + depth) * 0.038;
      const a = angle + sway;
      const mx = x + Math.cos(a + curve) * len * 0.54;
      const my = y + Math.sin(a + curve) * len * 0.54;
      const ex = x + Math.cos(a) * len;
      const ey = y + Math.sin(a) * len;

      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(mx, my, ex, ey);
      ctx.lineWidth = Math.max(0.45, depth * 0.32);
      ctx.strokeStyle = rgba((0.08 + depth * 0.045) * aMul);
      ctx.stroke();

      if (depth === 1) {
        ctx.beginPath();
        ctx.arc(ex, ey, 1.35, 0, Math.PI * 2);
        ctx.fillStyle = rgba(0.24 * aMul);
        ctx.fill();
        return;
      }

      drawHypha(ex, ey, a - spread, len * 0.68, -curve * 0.8, depth - 1, spread * 0.92, phase + 0.9, t, aMul * 0.92);
      drawHypha(ex, ey, a + spread * 0.78, len * 0.62, curve * 0.85, depth - 1, spread * 0.88, phase + 1.8, t, aMul * 0.86);
    };

    const drawRadiolarian = (cx: number, cy: number, baseR: number, t: number, aMul: number) => {
      // Soft dark-field / phase-contrast optical rim diffraction halo.
      const halo = ctx.createRadialGradient(cx, cy, baseR * 0.52, cx, cy, baseR * 1.24);
      halo.addColorStop(0, rgba(0.012 * aMul));
      halo.addColorStop(0.58, rgba(0.02 * aMul));
      halo.addColorStop(0.77, rgba((theme.dark ? 0.085 : 0.068) * aMul));
      halo.addColorStop(0.84, rgba(0.022 * aMul));
      halo.addColorStop(1, rgba(0));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * 1.24, 0, Math.PI * 2);
      ctx.fill();

      // Delicate out-of-focus outer envelope shimmer.
      traceOrganicLoop(ctx, cx, cy, baseR * 1.045, t, 0.4);
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = rgba((theme.dark ? 0.045 : 0.036) * aMul);
      ctx.stroke();

      // Primary lipid bilayer: crisp outer and inner paired hairlines.
      traceOrganicLoop(ctx, cx, cy, baseR, t, 0.4);
      ctx.lineWidth = 0.9;
      ctx.strokeStyle = rgba((theme.dark ? 0.25 : 0.22) * aMul);
      ctx.stroke();

      traceOrganicLoop(ctx, cx, cy, baseR * 0.952, t + 1.8, 0.7);
      ctx.lineWidth = 0.55;
      ctx.strokeStyle = rgba((theme.dark ? 0.14 : 0.12) * aMul);
      ctx.stroke();

      // Sparse radial trabeculae / spicules radiating from the inner shell.
      const rot = t * 0.012;
      for (const sp of RADIOLARIAN_SPICULES) {
        const a0 = sp.angle + rot;
        const a1 = a0 + sp.bend;
        const rIn = organicRadius(baseR * sp.inner, a0, t, 2.1);
        const rOut = organicRadius(baseR * sp.outer, a0, t, 0.4);
        const x0 = cx + Math.cos(a0) * rIn;
        const y0 = cy + Math.sin(a0) * rIn;
        const x1 = cx + Math.cos(a1) * ((rIn + rOut) * 0.5);
        const y1 = cy + Math.sin(a1) * ((rIn + rOut) * 0.5);
        const x2 = cx + Math.cos(a0) * rOut;
        const y2 = cy + Math.sin(a0) * rOut;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(x1, y1, x2, y2);
        ctx.lineWidth = 0.5;
        ctx.strokeStyle = rgba(sp.alpha * aMul);
        ctx.stroke();
        if (sp.tipped) {
          ctx.beginPath();
          ctx.arc(x2, y2, 1.15, 0, Math.PI * 2);
          ctx.fillStyle = rgba(sp.alpha * 1.45 * aMul);
          ctx.fill();
        }
      }

      // Stippled cytoplasm micro-vesicles.
      for (const g of RADIOLARIAN_GRANULES) {
        const a = g.angle - rot * 0.6;
        const r = baseR * g.dist;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, g.r, 0, Math.PI * 2);
        ctx.fillStyle = rgba(g.a * aMul);
        ctx.fill();
      }

      // Inner medullary shell.
      const nx = cx - baseR * 0.08 + Math.cos(t * 0.05) * baseR * 0.025;
      const ny = cy + baseR * 0.05 + Math.sin(t * 0.045) * baseR * 0.022;
      traceOrganicLoop(ctx, nx, ny, baseR * 0.39, t, 2.1, 72);
      ctx.lineWidth = 0.6;
      ctx.strokeStyle = rgba((theme.dark ? 0.17 : 0.15) * aMul);
      ctx.stroke();

      // Translucent nucleus and quiet nucleolus point.
      const nucGrad = ctx.createRadialGradient(nx, ny, 0, nx, ny, baseR * 0.18);
      nucGrad.addColorStop(0, rgba((theme.dark ? 0.16 : 0.13) * aMul));
      nucGrad.addColorStop(0.7, rgba(0.055 * aMul));
      nucGrad.addColorStop(1, rgba(0));
      ctx.fillStyle = nucGrad;
      ctx.beginPath();
      ctx.arc(nx, ny, baseR * 0.18, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.arc(nx, ny, baseR * 0.135, 0, Math.PI * 2);
      ctx.lineWidth = 0.65;
      ctx.strokeStyle = rgba((theme.dark ? 0.24 : 0.2) * aMul);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(nx + baseR * 0.028, ny - baseR * 0.02, Math.max(1.8, baseR * 0.026), 0, Math.PI * 2);
      ctx.fillStyle = rgba((theme.dark ? 0.38 : 0.32) * aMul);
      ctx.fill();
    };

    const drawDividingPair = (cx: number, cy: number, rx: number, tilt: number, t: number, aMul: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(tilt + Math.sin(t * 0.04) * 0.03);
      const pinch = 0.48 + Math.sin(t * 0.065) * 0.06;

      // Soft outer optical edge.
      traceDividingContour(ctx, rx * 1.05, pinch * 0.94, t);
      ctx.lineWidth = 3;
      ctx.strokeStyle = rgba(0.038 * aMul);
      ctx.stroke();

      // Outer and inner paired membranes.
      traceDividingContour(ctx, rx, pinch, t);
      ctx.lineWidth = 0.85;
      ctx.strokeStyle = rgba((theme.dark ? 0.23 : 0.2) * aMul);
      ctx.stroke();

      traceDividingContour(ctx, rx * 0.93, pinch * 1.05, t + 1.2);
      ctx.lineWidth = 0.5;
      ctx.strokeStyle = rgba(0.11 * aMul);
      ctx.stroke();

      // Whisper-fine spindle arcs carrying continuity across the furrow.
      const leftX = -rx * 0.44;
      const rightX = rx * 0.47;
      for (const offset of [-0.14, -0.055, 0.055, 0.14]) {
        ctx.beginPath();
        ctx.moveTo(leftX, 0);
        ctx.quadraticCurveTo(0, rx * offset, rightX, 0);
        ctx.lineWidth = 0.45;
        ctx.strokeStyle = rgba(0.11 * aMul);
        ctx.stroke();
      }

      // Twin daughter nuclei rendered with feather-soft optical diffraction.
      for (const [dx, nr] of [
        [leftX, rx * 0.16],
        [rightX, rx * 0.19],
      ] as const) {
        const ng = ctx.createRadialGradient(dx, 0, 0, dx, 0, nr * 1.15);
        ng.addColorStop(0, rgba((theme.dark ? 0.22 : 0.17) * aMul));
        ng.addColorStop(0.28, rgba((theme.dark ? 0.12 : 0.095) * aMul));
        ng.addColorStop(0.76, rgba(0.045 * aMul));
        ng.addColorStop(1, rgba(0));
        ctx.fillStyle = ng;
        ctx.beginPath();
        ctx.arc(dx, 0, nr * 1.15, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.arc(dx, 0, nr, 0, Math.PI * 2);
        ctx.lineWidth = 0.6;
        ctx.strokeStyle = rgba(0.18 * aMul);
        ctx.stroke();

        const cg = ctx.createRadialGradient(dx, 0, 0, dx, 0, nr * 0.34);
        cg.addColorStop(0, rgba((theme.dark ? 0.38 : 0.3) * aMul));
        cg.addColorStop(0.6, rgba((theme.dark ? 0.12 : 0.09) * aMul));
        cg.addColorStop(1, rgba(0));
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(dx, 0, nr * 0.34, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    };

    const drawPennateDiatom = (cx: number, cy: number, halfLen: number, tilt: number, t: number, aMul: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(tilt + Math.cos(t * 0.036) * 0.025);
      const halfW = halfLen * 0.18;

      const traceHull = (scale: number) => {
        const l = halfLen * scale;
        const w = halfW * scale;
        ctx.beginPath();
        ctx.moveTo(-l, 0);
        ctx.bezierCurveTo(-l * 0.52, -w, l * 0.52, -w, l, 0);
        ctx.bezierCurveTo(l * 0.52, w, -l * 0.52, w, -l, 0);
        ctx.closePath();
      };

      traceHull(1);
      ctx.lineWidth = 0.7;
      ctx.strokeStyle = rgba(0.17 * aMul);
      ctx.stroke();

      traceHull(0.84);
      ctx.lineWidth = 0.45;
      ctx.strokeStyle = rgba(0.09 * aMul);
      ctx.stroke();

      // Central raphe axis and delicate transverse silica striae.
      ctx.beginPath();
      ctx.moveTo(-halfLen * 0.76, 0);
      ctx.lineTo(halfLen * 0.76, 0);
      ctx.lineWidth = 0.45;
      ctx.strokeStyle = rgba(0.13 * aMul);
      ctx.stroke();

      const ribs = 11;
      for (let i = -ribs; i <= ribs; i += 1) {
        if (i === 0) continue;
        const u = i / (ribs + 2);
        const x = u * halfLen * 0.86;
        const y = Math.sqrt(Math.max(0, 1 - u * u)) * halfW * 0.74;
        ctx.beginPath();
        ctx.moveTo(x, -y);
        ctx.lineTo(x, y);
        ctx.lineWidth = 0.4;
        ctx.strokeStyle = rgba(0.08 * aMul);
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(0, 0, Math.max(1.3, halfW * 0.16), 0, Math.PI * 2);
      ctx.fillStyle = rgba(0.24 * aMul);
      ctx.fill();

      ctx.restore();
    };

    const drawBokehCell = (cx: number, cy: number, r: number, aMul: number) => {
      const grad = ctx.createRadialGradient(cx, cy, r * 0.25, cx, cy, r);
      grad.addColorStop(0, rgba(0.015 * aMul));
      grad.addColorStop(0.68, rgba(0.055 * aMul));
      grad.addColorStop(0.84, rgba(0.025 * aMul));
      grad.addColorStop(1, rgba(0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      const bg = ctx.createRadialGradient(
        cx - r * 0.12,
        cy + r * 0.08,
        0,
        cx - r * 0.12,
        cy + r * 0.08,
        r * 0.28,
      );
      bg.addColorStop(0, rgba(0.055 * aMul));
      bg.addColorStop(0.55, rgba(0.025 * aMul));
      bg.addColorStop(1, rgba(0));
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(cx - r * 0.12, cy + r * 0.08, r * 0.28, 0, Math.PI * 2);
      ctx.fill();
    };

    const render = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      const baseIntensity = intensityRef.current === 'subtle' ? 0.36 : 1;
      const mode = stateRef.current;
      const targetSpeed = mode === 'focus' ? 0.38 : mode === 'auth' ? 0.52 : mode === 'handoff' ? 0.28 : 1;
      const targetAlpha =
        baseIntensity *
        (mode === 'focus' ? 0.62 : mode === 'auth' ? 0.76 : mode === 'handoff' ? 0.18 : 1);
      const targetScale = mode === 'handoff' ? 1.08 : mode === 'focus' ? 1.02 : 1;
      const targetSpread = mode === 'auth' ? 1.06 : mode === 'focus' ? 1.04 : 1;

      const k = reduced ? 1 : 1 - Math.exp(-dt * 3.2);
      curSpeed += (targetSpeed - curSpeed) * k;
      curAlphaMul += (targetAlpha - curAlphaMul) * k;
      curScale += (targetScale - curScale) * k;
      curSpread += (targetSpread - curSpread) * k;
      curPx += (targetPx - curPx) * (reduced ? 1 : 1 - Math.exp(-dt * 2.4));
      curPy += (targetPy - curPy) * (reduced ? 1 : 1 - Math.exp(-dt * 2.4));

      if (!reduced) {
        simTime += dt * curSpeed;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = theme.floorCss;
      ctx.fillRect(0, 0, width, height);

      const minDim = Math.min(width, height);
      const compact = width < 768;
      const toneBoost = theme.dark ? 0.94 : 0.72;
      const aMul = curAlphaMul * toneBoost;

      ctx.save();
      ctx.translate(width * 0.5, height * 0.5);
      ctx.scale(curScale, curScale);
      ctx.translate(-width * 0.5, -height * 0.5);

      // Subtle microscope condenser rim barely grazing the periphery.
      const rimR = Math.max(width, height) * (compact ? 0.56 : 0.47);
      ctx.beginPath();
      ctx.arc(width * 0.5 + curPx * 0.25, height * 0.49 + curPy * 0.25, rimR, 0, Math.PI * 2);
      ctx.lineWidth = 0.65;
      ctx.strokeStyle = rgba(0.055 * aMul);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(width * 0.5 + curPx * 0.25, height * 0.49 + curPy * 0.25, rimR + 10, 0, Math.PI * 2);
      ctx.lineWidth = 0.45;
      ctx.strokeStyle = rgba(0.028 * aMul);
      ctx.stroke();

      const offsetFromCenter = (nx: number, ny: number, depth: number): [number, number] => {
        const dx = (nx - 0.5) * curSpread;
        const dy = (ny - 0.5) * curSpread;
        return [
          (0.5 + dx) * width + curPx * depth,
          (0.5 + dy) * height + curPy * depth,
        ];
      };

      // Upper-left distant out-of-focus bokeh cell for shallow focal depth.
      const [bx, by] = offsetFromCenter(compact ? 0.14 : 0.13, compact ? 0.17 : 0.22, 0.35);
      drawBokehCell(
        bx + Math.sin(simTime * 0.045) * 10,
        by + Math.cos(simTime * 0.038) * 8,
        minDim * (compact ? 0.19 : 0.145),
        aMul,
      );

      // Upper-center-left slender pennate diatom frustule (desktop/tablet breathing room).
      if (!compact) {
        const [dx, dy] = offsetFromCenter(0.29, 0.16, 0.55);
        drawPennateDiatom(
          dx + Math.cos(simTime * 0.05) * 12,
          dy + Math.sin(simTime * 0.042) * 7,
          minDim * 0.095,
          -0.42,
          simTime,
          aMul * 0.9,
        );
      }

      // Upper-right focal radiolarian specimen, gently tucked outward for clear header air.
      const [rx, ry] = offsetFromCenter(compact ? 0.91 : 0.855, compact ? 0.12 : 0.285, 1.0);
      drawRadiolarian(
        rx + Math.sin(simTime * 0.052) * 9,
        ry + Math.cos(simTime * 0.044) * 11,
        minDim * (compact ? 0.34 : 0.235),
        simTime,
        aMul,
      );

      // Lower-left dividing mitotic diatom pair (continuity branching cleanly).
      const [mx, my] = offsetFromCenter(compact ? 0.16 : 0.18, compact ? 0.87 : 0.76, 0.85);
      drawDividingPair(
        mx + Math.cos(simTime * 0.046 + 1.1) * 10,
        my + Math.sin(simTime * 0.05 + 0.4) * 8,
        minDim * (compact ? 0.24 : 0.175),
        -0.44,
        simTime,
        aMul,
      );

      // Lower-right delicate branching hyphal filaments echoing AgentDendrite.
      const [hx, hy] = offsetFromCenter(compact ? 0.95 : 0.89, compact ? 0.89 : 0.88, 0.65);
      const hyphaUnit = minDim * (compact ? 0.18 : 0.155);
      for (const rootSpec of HYPHA_ROOTS) {
        drawHypha(
          hx,
          hy,
          rootSpec.angle,
          hyphaUnit * rootSpec.length,
          rootSpec.curve,
          rootSpec.depth,
          rootSpec.spread,
          rootSpec.phase,
          simTime,
          aMul * 0.95,
        );
      }

      // Sparse suspended Brownian plankton motes, fading peacefully across center text zone.
      for (const m of MOTES) {
        const x =
          (m.nx + Math.sin(simTime * m.fx + m.px) * m.ax) * width + curPx * m.depth;
        const y =
          (m.ny + Math.cos(simTime * m.fy + m.py) * m.ay) * height + curPy * m.depth;
        const ex = (x - width * 0.5) / (width * 0.26);
        const ey = (y - height * 0.5) / (height * 0.24);
        const centerDist = Math.sqrt(ex * ex + ey * ey);
        if (centerDist < 0.85) continue;
        const fade = Math.min(1, (centerDist - 0.85) / 0.55);
        const ma = m.alpha * fade * aMul;
        ctx.beginPath();
        ctx.arc(x, y, m.r, 0, Math.PI * 2);
        if (m.hollow) {
          ctx.lineWidth = 0.55;
          ctx.strokeStyle = rgba(ma);
          ctx.stroke();
        } else {
          ctx.fillStyle = rgba(ma);
          ctx.fill();
        }
      }

      ctx.restore();
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      render(performance.now());
    };

    const stop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const tick = (now: number) => {
      render(now);
      if (!reduced && !document.hidden) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = null;
      }
    };

    const start = () => {
      if (reduced || document.hidden || rafId !== null) return;
      lastTs = performance.now();
      rafId = requestAnimationFrame(tick);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (reduced || !fineMq.matches) return;
      const nx = (e.clientX / Math.max(1, width) - 0.5) * 2;
      const ny = (e.clientY / Math.max(1, height) - 0.5) * 2;
      targetPx = -nx * 7;
      targetPy = -ny * 5;
    };

    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };

    const onReducedChange = (e: MediaQueryListEvent) => {
      reduced = e.matches;
      if (reduced) {
        targetPx = 0;
        targetPy = 0;
        stop();
        render(performance.now());
      } else {
        start();
      }
    };

    const themeObserver = new MutationObserver(() => {
      theme = sampleTheme();
      if (reduced || document.hidden) render(performance.now());
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-luca-shell', 'data-shell'],
    });

    resize();
    start();

    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    reducedMq.addEventListener('change', onReducedChange);

    return () => {
      stop();
      themeObserver.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('visibilitychange', onVisibility);
      reducedMq.removeEventListener('change', onReducedChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={className}
      style={{
        position: 'fixed',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 0,
      }}
    />
  );
}

export default MicroscopyFieldCanvas;
