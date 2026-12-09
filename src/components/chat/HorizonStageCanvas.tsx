import { useEffect, useRef } from 'react';
import { useThemeStore } from '@/stores/themeStore';

type RgbTriplet = [number, number, number];

const LOOP_SECONDS = 32;
const LENS_ARC_PLATE_SRC = '/beta/assets/stage/optical-horizon-caustic.jpg';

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
uniform float uTexMix;
uniform float uHorizonY;
uniform sampler2D uPlate;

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

float microCaustic(vec2 p, vec2 cyc, vec2 cyc2) {
  float acc = 0.0;
  float amp = 0.55;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  vec2 q = p + cyc * vec2(0.38, 0.16);
  for (int i = 0; i < 3; i++) {
    float n = vnoise(q);
    float ridge = 1.0 - abs(n * 2.0 - 1.0);
    acc += pow(max(ridge, 0.0), 3.0) * amp;
    q = rot * q * 1.96 + cyc2 * 0.22;
    amp *= 0.48;
  }
  return acc;
}

void main() {
  // Normalized screen coordinates: y=0 at top, y=1 at bottom
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
  float aspect = max(uRes.x / max(uRes.y, 1.0), 0.40);
  bool isPortrait = aspect < 0.88;

  // Aspect-compensated horizontal span: wide & graceful on both 16:10 desktop and 9:19.5 iPhone
  float xSpan = isPortrait ? 0.82 : mix(0.95, 1.32, clamp((aspect - 1.0) / 0.85, 0.0, 1.0));

  // Exact 2*PI periodic harmonic phase vectors — zero loop seam forever
  vec2 cyc = vec2(cos(uPhase), sin(uPhase));
  vec2 cyc2 = vec2(cos(uPhase * 2.0 + 0.92), sin(uPhase * 2.0 + 0.92));

  // Centered optical space anchored on uHorizonY
  vec2 p = vec2((uv.x - 0.5) * xSpan, uv.y - uHorizonY);
  p += uTilt * vec2(0.026, 0.012);

  // Smooth C-infinity edge fade so light reaches exact 0 well before all 4 viewport edges
  float rx = isPortrait ? 0.56 : 0.49;
  float ry = (uv.y < uHorizonY)
    ? max(0.20, uHorizonY * 0.82)
    : max(0.18, (1.0 - uHorizonY) * 0.88);
  float ellipDist = length(vec2((uv.x - 0.5) / rx, (uv.y - uHorizonY) / ry));
  float radialEnv = 1.0 - smoothstep(0.42, 0.98, ellipDist);
  radialEnv *= radialEnv * (3.0 - 2.0 * radialEnv);

  // Precision coated-lens horizon curvature (matches Nano Banana optical-lens-arc crest at y=0.5013)
  float archCurve = (isPortrait ? 0.145 : 0.125) * p.x * p.x + 0.004 * cyc.y * p.x;
  float dy = p.y - archCurve;

  // Analytic razor-thin optical bevel & twin gossamer refraction cusps
  float envX = exp(-dot(p.x, p.x) * (isPortrait ? 1.55 : 1.75));
  float mainRim = exp(-abs(dy) * 78.0) * envX;
  float subCusp = exp(-abs(dy - 0.009 - 0.0025 * cyc.x) * 52.0) * exp(-dot(p.x, p.x) * 2.2);
  float atmoHalo = exp(-(dy * dy) * 145.0) * exp(-dot(p.x, p.x) * 1.45);

  // Subtle living interference microstructure strictly along the bevel
  float silk = microCaustic(vec2(p.x * 3.1, dy * 18.0), cyc, cyc2);

  // Grazing studio light slowly sweeping along the lens rim + typing ripple outward from center
  float sweepCenter = 0.24 * cyc.x + uTilt.x * 0.18;
  float grazingSweep = 0.72 + 0.44 * exp(-pow((p.x - sweepCenter) / 0.34, 2.0));
  float pulseWave = uPulse * exp(-pow((abs(p.x) - (1.0 - uPulse) * 0.36) / 0.16, 2.0));

  // Sample Nano Banana apochromatic Leica lens arc plate (crest centered at y = 0.5013)
  vec2 refractWarp = vec2(
    cyc.x * 0.010 + (silk - 0.35) * 0.008 + uTilt.x * 0.014,
    cyc2.y * 0.0035 + (silk - 0.35) * 0.0035
  );
  vec2 plateUv = vec2(
    0.5 + (uv.x - 0.5) * (isPortrait ? 0.76 : 0.94),
    0.5013 + (uv.y - uHorizonY) * (isPortrait ? 1.18 : 1.12)
  ) + refractWarp;

  vec3 plateRaw = vec3(0.0);
  if (uTexMix > 0.001) {
    vec2 clampedUv = clamp(plateUv, vec2(0.004), vec2(0.996));
    plateRaw = texture(uPlate, clampedUv).rgb;
  }

  // Crush any residual <3.5% JPEG dark floor to pure 0.0 so the obsidian card never turns smoky grey
  float rawLum = dot(plateRaw, vec3(0.2126, 0.7152, 0.0722));
  float cleanMask = smoothstep(0.036, 0.28, rawLum);
  vec3 plateClean = plateRaw * cleanMask * envX;
  float plateLum = dot(plateClean, vec3(0.2126, 0.7152, 0.0722));

  // Calm optical well directly behind greeting title AND behind micro-toolbar copy
  vec2 titleZone = vec2(p.x / 0.32, (uv.y - (uHorizonY - 0.155)) / 0.095);
  float titleCalm = mix(0.45, 1.0, smoothstep(0.28, 1.15, length(titleZone)));
  vec2 toolbarZone = vec2(p.x / 0.38, (uv.y - (uHorizonY + 0.078)) / 0.042);
  float toolbarCalm = mix(0.48, 1.0, smoothstep(0.22, 1.12, length(toolbarZone)));

  float master = radialEnv * titleCalm * toolbarCalm * uStrength;
  vec3 col = uGround;

  if (uDark > 0.5) {
    // Cool platinum-white specular filament + delicate Leica ice-sapphire apochromatic dispersion (ZERO brown)
    vec3 platinum = vec3(0.92, 0.95, 1.0);
    vec3 sapphire = vec3(0.44, 0.64, 0.98);
    vec3 analyticRim =
      platinum * (mainRim * (0.20 + 0.12 * silk)) +
      sapphire * (subCusp * (0.11 + 0.08 * silk) + atmoHalo * 0.032);

    vec3 plateSpec = pow(max(plateClean, vec3(0.0)), vec3(1.18)) * (0.58 * grazingSweep + 0.34 * pulseWave);
    // Slight chromatic dispersion along the living sweep edge
    plateSpec += sapphire * (plateLum * (0.10 + 0.16 * pulseWave) * (0.65 + 0.55 * silk));

    vec3 lightField = mix(
      analyticRim * (grazingSweep + pulseWave * 0.5),
      plateSpec + analyticRim * 0.38,
      uTexMix
    );

    // Physical screen-light addition capped cleanly so obsidian stays deep & velvety
    col = 1.0 - (1.0 - uGround) * (1.0 - clamp(lightField * master, 0.0, 0.42));
  } else {
    // Daylight ("Paper"): sunlit crystal lens bevel on cotton rag paper.
    // Crisp pure-white specular crest paired with a razor-focused cool sapphire-slate refractive shadow line!
    float arcFocus = mix(
      mainRim * (0.75 + 0.35 * silk) + subCusp * 0.35,
      pow(max(plateLum, 0.0), 1.08) * 1.45 + mainRim * 0.42,
      uTexMix
    ) * (grazingSweep * 0.92 + pulseWave * 0.45);

    // Offset refractive shadow filament sitting 1.8px beneath the sunlit crystal crest
    vec2 shadowUv = clamp(plateUv - vec2(0.0, 0.0045), vec2(0.004), vec2(0.996));
    float shadowPlateLum = (uTexMix > 0.001)
      ? dot(texture(uPlate, shadowUv).rgb, vec3(0.2126, 0.7152, 0.0722))
      : 0.0;
    float shadowClean = smoothstep(0.04, 0.32, shadowPlateLum) * envX;
    float shadowLine = mix(
      exp(-abs(dy - 0.0048) * 72.0) * envX,
      pow(max(shadowClean, 0.0), 1.05) * 1.25 + exp(-abs(dy - 0.0048) * 72.0) * envX * 0.38,
      uTexMix
    );

    vec3 archivalSlate = vec3(0.11, 0.17, 0.30);
    col = mix(uGround, archivalSlate, clamp(shadowLine * 0.095 * master, 0.0, 0.11));
    col = mix(col, vec3(1.0), clamp(arcFocus * 0.88 * master, 0.0, 0.95));
  }

  // Triangular PDF IGN Retina dither (+-0.5 LSB) eliminates all 8-bit dark banding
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
  uploadPlate: (img: HTMLImageElement) => void;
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

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array([0, 0, 0, 255]),
  );

  const loc = {
    uRes: gl.getUniformLocation(prog, 'uRes'),
    uGround: gl.getUniformLocation(prog, 'uGround'),
    uDark: gl.getUniformLocation(prog, 'uDark'),
    uPhase: gl.getUniformLocation(prog, 'uPhase'),
    uTilt: gl.getUniformLocation(prog, 'uTilt'),
    uPulse: gl.getUniformLocation(prog, 'uPulse'),
    uStrength: gl.getUniformLocation(prog, 'uStrength'),
    uTexMix: gl.getUniformLocation(prog, 'uTexMix'),
    uHorizonY: gl.getUniformLocation(prog, 'uHorizonY'),
    uPlate: gl.getUniformLocation(prog, 'uPlate'),
  };

  let texUploadedAt = 0;
  let texReady = false;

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
    uploadPlate(img: HTMLImageElement) {
      if (!gl || !tex) return;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      texReady = true;
      texUploadedAt = performance.now();
    },
    render({ ground, isDark, phase, tiltX, tiltY, pulse, strength, horizonY }) {
      if (!gl) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(prog);
      gl.bindVertexArray(vao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);

      const texMix = texReady
        ? Math.min(1, (performance.now() - texUploadedAt) / 460)
        : 0;

      gl.uniform2f(loc.uRes, canvas.width, canvas.height);
      gl.uniform3f(loc.uGround, ground[0], ground[1], ground[2]);
      gl.uniform1f(loc.uDark, isDark ? 1 : 0);
      gl.uniform1f(loc.uPhase, phase);
      gl.uniform2f(loc.uTilt, tiltX, tiltY);
      gl.uniform1f(loc.uPulse, pulse);
      gl.uniform1f(loc.uStrength, strength);
      gl.uniform1f(loc.uTexMix, texMix);
      gl.uniform1f(loc.uHorizonY, horizonY);
      gl.uniform1i(loc.uPlate, 0);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    dispose() {
      if (!gl) return;
      if (tex) gl.deleteTexture(tex);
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
  plateImg?: HTMLImageElement | null,
) {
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

  const cy = logicalH * horizonY;

  if (plateImg && plateImg.complete && plateImg.naturalWidth > 0) {
    ctx.save();
    const drawW = Math.max(logicalW * 1.04, logicalH * 1.32);
    const drawH = drawW * (plateImg.naturalHeight / plateImg.naturalWidth);
    const dx = (logicalW - drawW) * 0.5;
    const dy = cy - drawH * 0.5013;
    if (isDark) {
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = Math.min(0.62, 0.44 * strength);
      ctx.drawImage(plateImg, dx, dy, drawW, drawH);
    } else {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(0.45, 0.30 * strength);
      ctx.drawImage(plateImg, dx, dy, drawW, drawH);
    }
    ctx.restore();
  }

  // Analytic curved lens rim fallback so render is intentional even before plate decode
  ctx.save();
  ctx.beginPath();
  const arcW = logicalW * 0.44;
  ctx.moveTo(logicalW * 0.5 - arcW, cy + logicalH * 0.06);
  ctx.quadraticCurveTo(logicalW * 0.5, cy - logicalH * 0.02, logicalW * 0.5 + arcW, cy + logicalH * 0.06);
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = isDark
    ? `rgba(226, 236, 252, ${(0.22 * strength).toFixed(3)})`
    : `rgba(26, 40, 68, ${(0.085 * strength).toFixed(3)})`;
  ctx.stroke();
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
    let loadedImg: HTMLImageElement | null = null;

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
        paintHorizonFallback2D(canvas, ground, resolvedDark, strength, horizonY, loadedImg);
      }
    };

    if (!isUnmockedJsdomCanvas(canvas) && typeof Image !== 'undefined') {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (disposed) return;
        loadedImg = img;
        if (glRenderer) {
          glRenderer.uploadPlate(img);
        }
        if (reduceMotion || !glRenderer) drawStill();
      };
      img.src = LENS_ARC_PLATE_SRC;
    }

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
        paintHorizonFallback2D(canvas, ground, resolvedDark, strength, horizonY, loadedImg);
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
