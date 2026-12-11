import { useEffect, useRef } from 'react';
import { useThemeStore } from '@/stores/themeStore';

type RgbTriplet = [number, number, number];

const LOOP_SECONDS = 32;

function isUnmockedJsdomCanvas(canvas: HTMLCanvasElement): boolean {
  if (typeof navigator === 'undefined' || !/jsdom/i.test(navigator.userAgent || '')) {
    return false;
  }
  const fn = canvas.getContext as unknown as { mock?: unknown; __isMockFunction?: boolean };
  if (fn && (fn.mock || fn.__isMockFunction)) return false;
  return canvas.getContext === HTMLCanvasElement.prototype.getContext;
}

function parseCssRgb(raw: string): RgbTriplet | null {
  const m = raw.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (!m) return null;
  return [
    Math.max(0, Math.min(1, Number(m[1]) / 255)),
    Math.max(0, Math.min(1, Number(m[2]) / 255)),
    Math.max(0, Math.min(1, Number(m[3]) / 255)),
  ];
}

function hslTripletToRgb(triplet: string): RgbTriplet | null {
  const parts = triplet.trim().split(/\s+/);
  if (parts.length < 3) return null;
  const h = ((Number.parseFloat(parts[0]) % 360) + 360) % 360;
  const s = Math.max(0, Math.min(1, Number.parseFloat(parts[1]) / 100));
  const l = Math.max(0, Math.min(1, Number.parseFloat(parts[2]) / 100));
  if ([h, s, l].some((n) => Number.isNaN(n))) return null;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [r + m, g + m, b + m];
}

function readSurfaceGround(canvas: HTMLCanvasElement, isDark: boolean): RgbTriplet {
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const rootStyle = window.getComputedStyle(document.documentElement);
    const mnSurface = rootStyle.getPropertyValue('--mn-surface').trim();
    const fromVar = mnSurface ? hslTripletToRgb(mnSurface) : null;
    if (fromVar) return fromVar;

    const parent = canvas.parentElement;
    if (parent) {
      const bg = window.getComputedStyle(parent).backgroundColor;
      const parsed = parseCssRgb(bg);
      if (parsed && (parsed[0] + parsed[1] + parsed[2] > 0.001 || isDark)) {
        return parsed;
      }
    }
  }
  return isDark ? [6 / 255, 7 / 255, 8 / 255] : [252 / 255, 251 / 255, 249 / 255];
}

const VERT_300 = `#version 300 es
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG_300 = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform vec2 uRes;
uniform vec3 uGround;
uniform float uDark;
uniform float uPhase;
uniform vec2 uTilt;
uniform float uPulse;
uniform float uStrength;
uniform float uHorizonY;

float ign(vec2 p) {
  vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
  return fract(magic.z * fract(dot(p, magic.xy)));
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float softCloud(vec2 p, vec2 cyc, vec2 cyc2) {
  float a = vnoise(p + cyc * vec2(0.28, 0.14));
  float b = vnoise(p * 1.85 + vec2(4.2, -2.7) + cyc2 * vec2(0.18, 0.12));
  return a * 0.65 + b * 0.35;
}

void main() {
  // Normalized screen coordinates: y=0 at top, y=1 at bottom
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
  float aspect = max(uRes.x / max(uRes.y, 1.0), 0.40);
  bool isPortrait = aspect < 0.88;

  // Periodic harmonic drift vectors — seamless 32s loop
  vec2 cyc = vec2(cos(uPhase), sin(uPhase));
  vec2 cyc2 = vec2(cos(uPhase * 2.0 + 0.92), sin(uPhase * 2.0 + 0.92));

  vec2 drift = vec2(cyc.x * 0.045, cyc.y * 0.018) + uTilt * vec2(0.032, 0.016);
  float cx = 0.5 + drift.x;
  float cy = uHorizonY - 0.04 + drift.y;

  // Smooth edge envelope so atmospheric glow vanishes completely before viewport borders
  float rx = isPortrait ? 0.52 : 0.46;
  float ry = isPortrait ? 0.34 : 0.38;
  vec2 q = vec2((uv.x - cx) / rx, (uv.y - cy) / ry);
  float d2 = dot(q, q);
  float radialEnv = 1.0 - smoothstep(0.18, 1.0, sqrt(d2));
  radialEnv *= radialEnv * (3.0 - 2.0 * radialEnv);

  // Broad, organic layered Gaussian dome — zero razor edges or horizontal flare lines
  float domeWide = exp(-dot(vec2(q.x * 0.92, q.y * 1.08), vec2(q.x * 0.92, q.y * 1.08)) * 1.9);
  float domeCore = exp(-dot(vec2((q.x - cyc2.x * 0.09) * 1.25, (q.y + 0.10) * 1.45), vec2((q.x - cyc2.x * 0.09) * 1.25, (q.y + 0.10) * 1.45)) * 2.8);
  float cloud = softCloud(vec2(uv.x * 2.6, uv.y * 2.2), cyc, cyc2);
  float breath = 0.86 + 0.24 * cloud + uPulse * 0.22;

  float master = radialEnv * breath * uStrength;
  vec3 col = uGround;

  if (uDark > 0.5) {
    // Quiet monochrome platinum-mist dome that lifts the center softly out of matte black
    vec3 mistOuter = vec3(0.76, 0.80, 0.86);
    vec3 mistInner = vec3(0.92, 0.94, 0.97);
    vec3 glow = mistOuter * (domeWide * 0.055) + mistInner * (domeCore * 0.048);
    col = 1.0 - (1.0 - uGround) * (1.0 - clamp(glow * master, 0.0, 0.12));
  } else {
    // Daylight Paper: broad, whisper-soft cool-neutral atmospheric shade with gentle airy lift
    float shadeDome = exp(-dot(vec2(q.x * 0.88, (q.y - 0.14) * 1.15), vec2(q.x * 0.88, (q.y - 0.14) * 1.15)) * 2.1);
    vec3 coolStone = vec3(0.84, 0.86, 0.89);
    col = mix(uGround, coolStone, clamp(shadeDome * 0.18 * master, 0.0, 0.06));
    col = mix(col, vec3(1.0), clamp(domeCore * 0.42 * master, 0.0, 0.42));
  }

  // Triangular PDF IGN Retina dither (+-0.5 LSB) prevents 8-bit gradient banding
  float dither = (ign(gl_FragCoord.xy) - ign(gl_FragCoord.xy + vec2(5.588238, 3.14159))) / 255.0;
  col = clamp(col + vec3(dither), 0.0, 1.0);

  outColor = vec4(col, 1.0);
}`;

interface GlHorizonRenderer {
  resize: () => void;
  render: (params: {
    ground: RgbTriplet;
    isDark: boolean;
    phase: number;
    tiltX: number;
    tiltY: number;
    pulse: number;
    strength: number;
    horizonY: number;
  }) => void;
  dispose: () => void;
}

function createGlHorizonRenderer(canvas: HTMLCanvasElement): GlHorizonRenderer | null {
  if (isUnmockedJsdomCanvas(canvas)) return null;
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
    });
  } catch {
    gl = null;
  }
  if (!gl) return null;

  const compile = (type: number, src: string): WebGLShader | null => {
    if (!gl) return null;
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  };

  const vs = compile(gl.VERTEX_SHADER, VERT_300);
  const fs = compile(gl.FRAGMENT_SHADER, FRAG_300);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }

  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }

  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW,
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const loc = {
    uRes: gl.getUniformLocation(prog, 'uRes'),
    uGround: gl.getUniformLocation(prog, 'uGround'),
    uDark: gl.getUniformLocation(prog, 'uDark'),
    uPhase: gl.getUniformLocation(prog, 'uPhase'),
    uTilt: gl.getUniformLocation(prog, 'uTilt'),
    uPulse: gl.getUniformLocation(prog, 'uPulse'),
    uStrength: gl.getUniformLocation(prog, 'uStrength'),
    uHorizonY: gl.getUniformLocation(prog, 'uHorizonY'),
  };

  return {
    resize() {
      if (!gl) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(2, Math.round(rect.width * dpr));
      const h = Math.max(2, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    },
    render({ ground, isDark, phase, tiltX, tiltY, pulse, strength, horizonY }) {
      if (!gl) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(prog);
      gl.bindVertexArray(vao);

      gl.uniform2f(loc.uRes, canvas.width, canvas.height);
      gl.uniform3f(loc.uGround, ground[0], ground[1], ground[2]);
      gl.uniform1f(loc.uDark, isDark ? 1 : 0);
      gl.uniform1f(loc.uPhase, phase);
      gl.uniform2f(loc.uTilt, tiltX, tiltY);
      gl.uniform1f(loc.uPulse, pulse);
      gl.uniform1f(loc.uStrength, strength);
      gl.uniform1f(loc.uHorizonY, horizonY);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    dispose() {
      if (!gl) return;
      if (vbo) gl.deleteBuffer(vbo);
      if (vao) gl.deleteVertexArray(vao);
      gl.deleteProgram(prog);
      gl = null;
    },
  };
}

export function paintHorizonFallback2D(
  canvas: HTMLCanvasElement,
  ground: RgbTriplet,
  isDark: boolean,
  strength: number,
  horizonY: number,
  _plateImg?: HTMLImageElement | null,
) {
  void _plateImg;
  if (isUnmockedJsdomCanvas(canvas)) return;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    ctx = null;
  }
  if (!ctx) return;

  const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const logicalW = Math.max(2, rect.width || 320);
  const logicalH = Math.max(2, rect.height || 240);
  const pw = Math.max(2, Math.round(logicalW * dpr));
  const ph = Math.max(2, Math.round(logicalH * dpr));
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const gr = Math.round(ground[0] * 255);
  const gg = Math.round(ground[1] * 255);
  const gb = Math.round(ground[2] * 255);
  ctx.fillStyle = `rgb(${gr}, ${gg}, ${gb})`;
  ctx.fillRect(0, 0, logicalW, logicalH);

  // Broad, smooth elliptical radial glow — zero hard lines or clipped bands
  const cx = logicalW * 0.5;
  const cy = logicalH * (horizonY - 0.04);
  const rx = logicalW * 0.44;
  const ry = logicalH * 0.34;
  const s = Math.max(0, Math.min(1.5, strength));

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / Math.max(1, rx));
  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  if (isDark) {
    grad.addColorStop(0, `rgba(228, 232, 238, ${(0.085 * s).toFixed(3)})`);
    grad.addColorStop(0.45, `rgba(202, 208, 218, ${(0.036 * s).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(202, 208, 218, 0)');
  } else {
    grad.addColorStop(0, `rgba(255, 255, 255, ${(0.36 * s).toFixed(3)})`);
    grad.addColorStop(0.5, `rgba(216, 220, 226, ${(0.055 * s).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(216, 220, 226, 0)');
  }
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export interface HorizonStageCanvasProps {
  /** Optical refraction intensity multiplier (default 1). */
  strength?: number;
  className?: string;
}

/**
 * HorizonStageCanvas — Apochromatic coated-crystal optical lens horizon.
 *
 * - Pairs the Nano Banana darkroom Leica optical lens arc (`crestY = 0.5013`)
 *   with a 32-bit WebGL2 living grazing-light refraction shader and IGN Retina dithering.
 * - Mathematically periodic 32-second `2*PI` harmonic sweep (zero loop seam forever).
 * - Crushes dark-floor haze to pure 0.0 so the obsidian card stays velvety & high-contrast
 *   around the frosted composer pill and micro-toolbar copy.
 * - Portrait-aware optical horizon geometry on iPhone Safari (`aspect < 0.88`).
 * - Daylight Paper renders sunlit crystal caustics + razor-focused sapphire-slate shadow thread.
 */
export function HorizonStageCanvas({ strength = 1, className }: HorizonStageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const resolvedDark = useThemeStore((s) => s.resolvedDark);
  const activePaletteId = useThemeStore((s) => s.activePaletteId);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const parent = canvas.parentElement;
    if (!parent) return undefined;

    const mq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    let reduceMotion = Boolean(mq?.matches);
    let visible = true;
    let disposed = false;
    let rafId = 0;
    const born = performance.now();
    let lastNow = born;

    let targetTiltX = 0;
    let targetTiltY = 0;
    let tiltX = 0;
    let tiltY = 0;
    let pulse = 0;
    let horizonY = 0.52;

    let ground = readSurfaceGround(canvas, resolvedDark);
    const glRenderer = createGlHorizonRenderer(canvas);

    const measureHorizon = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.height < 40) return;
      const isPortrait = rect.width / rect.height < 0.88;
      if (isPortrait) {
        // On portrait iPhone screens where the composer docks at the bottom,
        // anchor the optical horizon cleanly below the companion greeting hero.
        const hero = parent.querySelector<HTMLElement>('.chat-empty-hero');
        if (hero) {
          const hr = hero.getBoundingClientRect();
          if (hr.height > 16) {
            const belowHero = (hr.bottom + 26 - rect.top) / rect.height;
            horizonY = Math.max(0.46, Math.min(0.62, belowHero));
            return;
          }
        }
        horizonY = 0.56;
        return;
      }

      const pill = parent.querySelector<HTMLElement>(
        '.chat-empty-composer .cmp-pill, .landing-input-shell, .cmp-pill',
      );
      if (pill) {
        const pr = pill.getBoundingClientRect();
        if (pr.height > 10) {
          // Seat the luminous lens crest right along the upper frosted lip of the composer
          // so the input field and micro-toolbar beneath sit over deep, high-contrast obsidian.
          const topLipRatio = (pr.top + pr.height * 0.12 - rect.top) / rect.height;
          horizonY = Math.max(0.38, Math.min(0.62, topLipRatio));
        }
      }
    };

    const drawStill = () => {
      ground = readSurfaceGround(canvas, resolvedDark);
      measureHorizon();
      if (glRenderer) {
        glRenderer.resize();
        glRenderer.render({
          ground,
          isDark: resolvedDark,
          phase: 0.42,
          tiltX: 0,
          tiltY: 0,
          pulse: 0,
          strength,
          horizonY,
        });
      } else {
        paintHorizonFallback2D(canvas, ground, resolvedDark, strength, horizonY);
      }
    };

    const stop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const tick = (now: number) => {
      rafId = 0;
      if (disposed || !visible || document.hidden) return;
      if (reduceMotion) {
        drawStill();
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      const follow = 1 - Math.exp(-dt / 0.46);
      tiltX += (targetTiltX - tiltX) * follow;
      tiltY += (targetTiltY - tiltY) * follow;
      pulse *= Math.exp(-dt / 0.62);

      const elapsed = ((now - born) / 1000) % LOOP_SECONDS;
      const phase = 0.42 + (elapsed / LOOP_SECONDS) * Math.PI * 2;

      if (glRenderer) {
        glRenderer.resize();
        glRenderer.render({
          ground,
          isDark: resolvedDark,
          phase,
          tiltX,
          tiltY,
          pulse,
          strength,
          horizonY,
        });
      } else {
        paintHorizonFallback2D(canvas, ground, resolvedDark, strength, horizonY);
        return;
      }

      rafId = requestAnimationFrame(tick);
    };

    const wake = () => {
      if (disposed || !visible || document.hidden) return;
      if (reduceMotion || !glRenderer) {
        drawStill();
        return;
      }
      if (!rafId) {
        lastNow = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (reduceMotion) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
      targetTiltX = Math.max(-1, Math.min(1, nx));
      targetTiltY = Math.max(-1, Math.min(1, ny));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (reduceMotion || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.length === 1 || e.key === 'Enter') {
        pulse = Math.min(1, pulse + (e.key === 'Enter' ? 0.72 : 0.34));
      }
    };

    const onVisibility = () => {
      if (document.hidden) stop();
      else wake();
    };

    const onReduceChange = () => {
      reduceMotion = Boolean(mq?.matches);
      if (reduceMotion) {
        stop();
        drawStill();
      } else {
        wake();
      }
    };

    measureHorizon();
    drawStill();

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (disposed) return;
            ground = readSurfaceGround(canvas, resolvedDark);
            measureHorizon();
            if (reduceMotion || !glRenderer) drawStill();
          })
        : null;
    ro?.observe(parent);

    const io =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver((entries) => {
            visible = entries.some((entry) => entry.isIntersecting);
            if (visible) wake();
            else stop();
          })
        : null;
    io?.observe(canvas);

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    parent.addEventListener('keydown', onKeyDown, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    mq?.addEventListener?.('change', onReduceChange);

    wake();

    return () => {
      disposed = true;
      stop();
      ro?.disconnect();
      io?.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      parent.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('visibilitychange', onVisibility);
      mq?.removeEventListener?.('change', onReduceChange);
      glRenderer?.dispose();
    };
  }, [resolvedDark, activePaletteId, strength]);

  return (
    <canvas
      ref={canvasRef}
      className={`poly-horizon-canvas${className ? ` ${className}` : ''}`}
      data-testid="horizon-stage-canvas"
      aria-hidden="true"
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
