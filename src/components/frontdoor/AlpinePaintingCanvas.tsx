import { useEffect, useRef, useState } from 'react';
import silentPeaksNightUrl from '@/assets/frontdoor/silent-peaks-night.jpg';
import paleAlpineMistUrl from '@/assets/frontdoor/pale-alpine-mist.jpg';

export type PaintingStageState = 'idle' | 'focus' | 'auth' | 'handoff';

export interface AlpinePaintingCanvasProps {
  /** Gently eases motion speed and dims contrast when typing, signing in, or entering chat. */
  state?: PaintingStageState;
  /** `full` for the public front door; `subtle` for onboarding and secondary auth sheets. */
  intensity?: 'full' | 'subtle';
  className?: string;
}

interface ThemeSample {
  dark: boolean;
  floor: [number, number, number];
}

const VERT_SRC = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision highp float;

varying vec2 vUv;

uniform sampler2D uNightTex;
uniform sampler2D uDayTex;
uniform vec2 uRes;
uniform vec2 uTexRes;
uniform float uTime;
uniform float uLightMix;
uniform float uVeil;
uniform float uZoom;
uniform float uReduced;
uniform vec2 uPointer;
uniform vec3 uFloor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    value += amp * vnoise(p);
    p = rot * p * 2.02 + vec2(13.7, 9.2);
    amp *= 0.5;
  }
  return value;
}

float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

vec2 coverUv(vec2 uv, vec2 viewRes, vec2 texRes, float zoom, vec2 anchor, vec2 shift) {
  float viewAspect = viewRes.x / max(1.0, viewRes.y);
  float texAspect = texRes.x / max(1.0, texRes.y);
  vec2 scale = viewAspect > texAspect
    ? vec2(1.0, texAspect / viewAspect)
    : vec2(viewAspect / texAspect, 1.0);
  scale /= zoom;
  return clamp((uv - anchor) * scale + anchor + shift, vec2(0.002), vec2(0.998));
}

float sparseStars(vec2 p, float t, float motion) {
  // Whisper-quiet pinpoint stars strictly inside the open upper sky of Silent Peaks.
  float skyMask = smoothstep(0.54, 0.16, p.y) * smoothstep(0.02, 0.09, p.y);
  if (skyMask <= 0.001) return 0.0;

  vec2 grid = vec2(26.0, 11.0);
  vec2 gv = p * grid;
  vec2 id = floor(gv);
  vec2 f = fract(gv);

  float seed = hash21(id + vec2(7.1, 19.3));
  // Keep stars very restrained — only ~7% of sky cells hold a distant faint point.
  if (seed < 0.93) return 0.0;

  vec2 center = vec2(
    0.22 + 0.56 * hash21(id + vec2(31.7, 4.9)),
    0.22 + 0.56 * hash21(id + vec2(11.3, 53.1))
  );
  vec2 diff = (f - center) / grid * vec2(uTexRes.x / uTexRes.y, 1.0);
  float dist = length(diff);
  float core = smoothstep(0.0024, 0.00035, dist);
  float halo = smoothstep(0.0068, 0.0008, dist) * 0.18;

  float phase = seed * 91.7;
  float rate = 0.42 + fract(seed * 17.3) * 0.55;
  float breath = mix(0.62, 0.34 + 0.66 * (0.5 + 0.5 * sin(t * rate + phase)), motion);
  float mag = 0.10 + 0.24 * fract(seed * 43.1);

  return (core + halo) * mag * breath * skyMask;
}

void main() {
  float motion = 1.0 - uReduced;
  float viewAspect = uRes.x / max(1.0, uRes.y);
  // Anchor slightly lower on phones so the misty alpine saddle frames the lower edge gracefully.
  float anchorY = mix(0.64, 0.54, smoothstep(0.7, 1.45, viewAspect));
  vec2 anchor = vec2(0.5, anchorY);

  // Smooth depth-weighted parallax keeps granite peaks solid without rubbery warping.
  float depth = mix(-0.35, 1.0, smoothstep(0.32, 0.98, vUv.y));
  vec2 driftShift = vec2(sin(uTime * 0.055) * 0.0055, cos(uTime * 0.041) * 0.0028) * motion;
  vec2 pointerShift = uPointer * vec2(0.011, 0.0065) * depth * motion;
  float breathZoom = uZoom + sin(uTime * 0.078) * 0.0085 * motion;

  vec2 p = coverUv(vUv, uRes, uTexRes, breathZoom, anchor, driftShift + pointerShift);

  vec3 nightCol = texture2D(uNightTex, p).rgb;
  vec3 dayCol = texture2D(uDayTex, p).rgb;
  float nightLum = luma(nightCol);
  float dayLum = luma(dayCol);

  // Two interlocking horizontal fBM mist curtains drifting glacially along the valley floor.
  float warp = fbm(vec2(p.x * 2.1 - uTime * 0.011, p.y * 5.2 + 2.4));
  float mistDeep = fbm(vec2(p.x * 2.9 - uTime * 0.018 + warp * 0.35, p.y * 7.6 + 0.7));
  float mistNear = fbm(vec2(p.x * 4.4 - uTime * 0.029 - warp * 0.25, p.y * 10.4 - uTime * 0.004 + 4.1));
  float wisps = smoothstep(0.30, 0.78, mistDeep * 0.62 + mistNear * 0.38);

  // Broad glacial upper-sky atmospheric luminescence drift.
  float skyDrift = fbm(vec2(p.x * 1.25 - uTime * 0.0065, p.y * 2.25 + uTime * 0.0022));
  float skyMask = smoothstep(0.72, 0.14, p.y);
  float skyBreath = (skyDrift - 0.5) * skyMask;

  // --- Nocturnal Silent Peaks grading ---
  if (uLightMix < 0.999) {
    float valleyBand = smoothstep(0.58, 0.79, p.y) * smoothstep(1.04, 0.85, p.y);
    float centerBowl = 0.62 + 0.38 * smoothstep(0.62, 0.08, abs(p.x - 0.51));
    float lumCouple = mix(0.28, 1.0, smoothstep(0.11, 0.36, nightLum));
    float nightMist = wisps * valleyBand * centerBowl * lumCouple;
    vec3 mistTone = vec3(0.58, 0.60, 0.63);
    nightCol = mix(nightCol, mistTone, nightMist * 0.22);

    // Subtle secondary low foreground cloud whisper gliding along the base.
    float lowBand = smoothstep(0.77, 0.96, p.y);
    float lowFog = smoothstep(0.42, 0.84, mistNear) * lowBand * mix(0.22, 1.0, smoothstep(0.08, 0.30, nightLum));
    nightCol = mix(nightCol, vec3(0.50, 0.52, 0.55), lowFog * 0.16);

    // Gentle living shimmer right behind the painted horizon pass.
    float passGlow = exp(-pow((p.x - 0.50 + sin(uTime * 0.07) * 0.05) / 0.28, 2.0))
      * exp(-pow((p.y - 0.72) / 0.13, 2.0));
    nightCol += vec3(0.022, 0.024, 0.027) * passGlow * (0.65 + 0.35 * sin(uTime * 0.19) * motion);
    nightCol += vec3(0.028, 0.030, 0.033) * skyBreath;

    // Amplify gentle scintillation on the painting's own bright pinpoint stars in the upper sky.
    vec2 px = 2.0 / uTexRes;
    float nbr = 0.25 * (
      luma(texture2D(uNightTex, p + vec2(px.x, 0.0)).rgb) +
      luma(texture2D(uNightTex, p - vec2(px.x, 0.0)).rgb) +
      luma(texture2D(uNightTex, p + vec2(0.0, px.y)).rgb) +
      luma(texture2D(uNightTex, p - vec2(0.0, px.y)).rgb)
    );
    float starPeak = max(0.0, nightLum - nbr - 0.065) * smoothstep(0.56, 0.15, p.y);
    float twinkle = 0.72 + 0.58 * sin(uTime * 1.15 + p.x * 47.0 + p.y * 83.0) * motion;
    nightCol += vec3(0.92, 0.93, 0.95) * starPeak * twinkle * 1.45;
    nightCol += vec3(0.90, 0.92, 0.95) * sparseStars(p, uTime, motion);

    // Soft gallery vignette anchoring edges and ensuring tranquil headline contrast dead-center.
    float centerPad = exp(-pow((vUv.x - 0.5) / 0.38, 2.0) - pow((vUv.y - 0.45) / 0.27, 2.0));
    float topEdge = smoothstep(0.24, 0.0, vUv.y);
    float sideEdge = smoothstep(0.32, 0.82, length((vUv - vec2(0.5, 0.56)) * vec2(1.05, 1.0)));
    float darkScrim = clamp(uVeil + centerPad * 0.16 + topEdge * 0.26 + sideEdge * 0.24, 0.0, 0.94);
    nightCol = mix(nightCol, uFloor, darkScrim);
  }

  // --- Pale Alpine Mist daylight grading ---
  if (uLightMix > 0.001) {
    float valleyBand = smoothstep(0.62, 0.82, p.y) * smoothstep(1.04, 0.89, p.y);
    float centerBowl = 0.66 + 0.34 * smoothstep(0.58, 0.06, abs(p.x - 0.50));
    float lumCouple = mix(0.35, 1.0, smoothstep(0.60, 0.87, dayLum));
    float dayMist = wisps * valleyBand * centerBowl * lumCouple;
    vec3 mistBright = mix(vec3(0.968, 0.964, 0.954), uFloor, 0.50);
    dayCol = mix(dayCol, mistBright, dayMist * 0.42);

    float lowFog = smoothstep(0.40, 0.85, mistNear) * smoothstep(0.80, 0.98, p.y);
    dayCol = mix(dayCol, mistBright, lowFog * 0.28);
    dayCol += vec3(0.024) * skyBreath;

    // Adapt the airy upper sky gently toward the chosen light paper (Paper, Alabaster, Studio Paper).
    float paperMatch = smoothstep(0.82, 0.20, p.y) * 0.34;
    float centerPad = exp(-pow((vUv.x - 0.5) / 0.42, 2.0) - pow((vUv.y - 0.46) / 0.29, 2.0)) * 0.14;
    float lightScrim = clamp(uVeil + paperMatch + centerPad, 0.0, 0.94);
    dayCol = mix(dayCol, uFloor, lightScrim);
  }

  vec3 color = mix(nightCol, dayCol, uLightMix);

  // Subtle interleaved gradient noise dithering prevents 8-bit banding across dark charcoal skies.
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  color += (ign - 0.5) * (1.5 / 255.0);

  gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;

function parseRgbNormalized(value: string, fallback: [number, number, number]): [number, number, number] {
  const m = value.match(/(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)/);
  if (!m) return fallback;
  return [Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255];
}

function sampleTheme(): ThemeSample {
  const dark = document.documentElement.classList.contains('dark');
  const fallback: [number, number, number] = dark ? [0, 0, 0] : [0.96, 0.96, 0.96];
  if (!document.body) return { dark, floor: fallback };
  const probe = document.createElement('span');
  probe.style.position = 'fixed';
  probe.style.visibility = 'hidden';
  probe.style.pointerEvents = 'none';
  probe.style.backgroundColor = 'hsl(var(--mn-floor))';
  document.body.appendChild(probe);
  const bg = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return { dark, floor: parseRgbNormalized(bg, fallback) };
}

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createPlaceholderTexture(gl: WebGLRenderingContext, rgba: [number, number, number, number]): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(rgba));
  return tex;
}

function targetParams(state: PaintingStageState, intensity: 'full' | 'subtle', dark: boolean) {
  const isSubtle = intensity === 'subtle';
  if (state === 'handoff') {
    return { veil: 0.94, zoom: 1.075, speed: 0.35 };
  }
  if (isSubtle) {
    return {
      veil: state === 'auth' ? (dark ? 0.56 : 0.48) : (dark ? 0.50 : 0.42),
      zoom: 1.045,
      speed: 0.55,
    };
  }
  if (state === 'auth') {
    return { veil: dark ? 0.42 : 0.34, zoom: 1.048, speed: 0.58 };
  }
  if (state === 'focus') {
    return { veil: dark ? 0.25 : 0.18, zoom: 1.046, speed: 0.56 };
  }
  return { veil: dark ? 0.08 : 0.04, zoom: 1.032, speed: 1.0 };
}

/**
 * Full-viewport painterly alpine stage pairing Silent Peaks (dark) and
 * Pale Alpine Mist (light) with subtle real-time drifting valley fog, faint
 * night starlight shimmer, and soft depth parallax. Falls back seamlessly to
 * the underlying still painting if WebGL is unavailable and renders a single
 * tranquil frame under `prefers-reduced-motion: reduce`.
 */
export function AlpinePaintingCanvas({
  state = 'idle',
  intensity = 'full',
  className = '',
}: AlpinePaintingCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderNowRef = useRef<(() => void) | null>(null);
  const stateRef = useRef<PaintingStageState>(state);
  const intensityRef = useRef<'full' | 'subtle'>(intensity);
  stateRef.current = state;
  intensityRef.current = intensity;

  useEffect(() => {
    renderNowRef.current?.();
  }, [state, intensity]);

  const [isDarkFallback, setIsDarkFallback] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : true,
  );
  const [glReady, setGlReady] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    let theme = sampleTheme();
    setIsDarkFallback(theme.dark);

    const reducedMq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const fineMq = window.matchMedia('(pointer: fine)');
    let reduced = reducedMq.matches;
    let disposed = false;

    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
      preserveDrawingBuffer: false,
    });

    const attachThemeFallbackObserver = () => {
      const obs = new MutationObserver(() => {
        theme = sampleTheme();
        setIsDarkFallback(theme.dark);
      });
      obs.observe(document.documentElement, {
        attributes: true,
        attributeFilter: [
          'class',
          'style',
          'data-luca-shell',
          'data-shell',
          'data-theme',
          'data-light-palette',
          'data-dark-palette',
        ],
      });
      return () => obs.disconnect();
    };

    if (!gl) {
      return attachThemeFallbackObserver();
    }

    const vert = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const frag = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    const program = vert && frag ? gl.createProgram() : null;
    if (!vert || !frag || !program) {
      if (vert) gl.deleteShader(vert);
      if (frag) gl.deleteShader(frag);
      return attachThemeFallbackObserver();
    }

    gl.attachShader(program, vert);
    gl.attachShader(program, frag);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      gl.deleteShader(vert);
      gl.deleteShader(frag);
      return attachThemeFallbackObserver();
    }

    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );

    const aPos = gl.getAttribLocation(program, 'aPos');
    const uNightTex = gl.getUniformLocation(program, 'uNightTex');
    const uDayTex = gl.getUniformLocation(program, 'uDayTex');
    const uRes = gl.getUniformLocation(program, 'uRes');
    const uTexRes = gl.getUniformLocation(program, 'uTexRes');
    const uTime = gl.getUniformLocation(program, 'uTime');
    const uLightMix = gl.getUniformLocation(program, 'uLightMix');
    const uVeil = gl.getUniformLocation(program, 'uVeil');
    const uZoom = gl.getUniformLocation(program, 'uZoom');
    const uReduced = gl.getUniformLocation(program, 'uReduced');
    const uPointer = gl.getUniformLocation(program, 'uPointer');
    const uFloor = gl.getUniformLocation(program, 'uFloor');

    const nightTex = createPlaceholderTexture(gl, [12, 12, 14, 255]);
    const dayTex = createPlaceholderTexture(gl, [238, 236, 232, 255]);
    let nightLoaded = false;
    let dayLoaded = false;
    let texW = 1280;
    let texH = 720;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let rafId: number | null = null;
    let lastTs = performance.now();
    let simTime = 11.4;

    const initial = targetParams(stateRef.current, intensityRef.current, theme.dark);
    let curLightMix = theme.dark ? 0 : 1;
    let curVeil = initial.veil;
    let curZoom = initial.zoom;
    let curSpeed = initial.speed;
    let curFloor: [number, number, number] = [...theme.floor];
    let targetPx = 0;
    let targetPy = 0;
    let curPx = 0;
    let curPy = 0;

    const render = (now: number) => {
      if (disposed || gl.isContextLost()) return;
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      const goal = targetParams(stateRef.current, intensityRef.current, theme.dark);
      const goalLight = theme.dark ? 0 : 1;
      const k = reduced ? 1 : 1 - Math.exp(-dt * 3.0);
      const kp = reduced ? 1 : 1 - Math.exp(-dt * 2.2);

      curLightMix += (goalLight - curLightMix) * k;
      curVeil += (goal.veil - curVeil) * k;
      curZoom += (goal.zoom - curZoom) * k;
      curSpeed += (goal.speed - curSpeed) * k;
      curFloor = [
        curFloor[0] + (theme.floor[0] - curFloor[0]) * k,
        curFloor[1] + (theme.floor[1] - curFloor[1]) * k,
        curFloor[2] + (theme.floor[2] - curFloor[2]) * k,
      ];
      curPx += (targetPx - curPx) * kp;
      curPy += (targetPy - curPy) * kp;

      if (!reduced) {
        simTime += dt * curSpeed;
      }

      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, nightTex);
      gl.uniform1i(uNightTex, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, dayTex);
      gl.uniform1i(uDayTex, 1);

      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform2f(uTexRes, texW, texH);
      gl.uniform1f(uTime, simTime);
      gl.uniform1f(uLightMix, curLightMix);
      gl.uniform1f(uVeil, curVeil);
      gl.uniform1f(uZoom, curZoom);
      gl.uniform1f(uReduced, reduced ? 1 : 0);
      gl.uniform2f(uPointer, curPx, curPy);
      gl.uniform3f(uFloor, curFloor[0], curFloor[1], curFloor[2]);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };

    const stop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const tick = (now: number) => {
      render(now);
      if (!reduced && !document.hidden && !disposed) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = null;
      }
    };

    const start = () => {
      if (reduced || document.hidden || disposed || rafId !== null) return;
      lastTs = performance.now();
      rafId = requestAnimationFrame(tick);
    };

    const maybeReveal = () => {
      if ((theme.dark && nightLoaded) || (!theme.dark && dayLoaded)) {
        render(performance.now());
        setGlReady(true);
      }
    };

    const loadTex = (url: string, tex: WebGLTexture | null, kind: 'night' | 'day') => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (disposed || !tex || gl.isContextLost()) return;
        texW = img.naturalWidth || texW;
        texH = img.naturalHeight || texH;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        if (kind === 'night') nightLoaded = true;
        else dayLoaded = true;
        maybeReveal();
      };
      img.src = url;
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      render(performance.now());
    };

    const onPointerMove = (e: PointerEvent) => {
      if (reduced || !fineMq.matches) return;
      targetPx = -((e.clientX / Math.max(1, width)) - 0.5) * 2;
      targetPy = -((e.clientY / Math.max(1, height)) - 0.5) * 2;
    };

    const onPointerLeave = () => {
      targetPx = 0;
      targetPy = 0;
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

    const onContextLost = (e: Event) => {
      e.preventDefault();
      stop();
      setGlReady(false);
    };

    const themeObserver = new MutationObserver(() => {
      theme = sampleTheme();
      setIsDarkFallback(theme.dark);
      maybeReveal();
      if (reduced || document.hidden) render(performance.now());
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [
        'class',
        'style',
        'data-luca-shell',
        'data-shell',
        'data-theme',
        'data-light-palette',
        'data-dark-palette',
      ],
    });

    renderNowRef.current = () => {
      if (reduced || document.hidden) {
        render(performance.now());
      }
    };

    loadTex(silentPeaksNightUrl, nightTex, 'night');
    loadTex(paleAlpineMistUrl, dayTex, 'day');
    resize();
    start();

    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onPointerLeave, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    reducedMq.addEventListener('change', onReducedChange);
    canvas.addEventListener('webglcontextlost', onContextLost);

    return () => {
      disposed = true;
      renderNowRef.current = null;
      stop();
      themeObserver.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      document.documentElement.removeEventListener('pointerleave', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibility);
      reducedMq.removeEventListener('change', onReducedChange);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      if (nightTex) gl.deleteTexture(nightTex);
      if (dayTex) gl.deleteTexture(dayTex);
      if (quad) gl.deleteBuffer(quad);
      gl.deleteProgram(program);
      gl.deleteShader(vert);
      gl.deleteShader(frag);
    };
  }, []);

  const fallbackVeil = targetParams(state, intensity, isDarkFallback).veil;

  return (
    <div
      aria-hidden="true"
      className={`poly-alpine-stage ${className}`.trim()}
      data-painting-state={state}
      data-painting-intensity={intensity}
      style={{
        position: 'fixed',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        overflow: 'hidden',
        zIndex: 0,
        backgroundColor: 'hsl(var(--mn-floor))',
      }}
    >
      <img
        src={isDarkFallback ? silentPeaksNightUrl : paleAlpineMistUrl}
        alt=""
        loading="eager"
        decoding="async"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          objectPosition: '50% 56%',
          transform: 'scale(1.032)',
          opacity: glReady ? 0 : 1,
          transition: 'opacity 360ms var(--motion-ease-standard, cubic-bezier(0.25, 1, 0.5, 1))',
        }}
      />
      {!glReady && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            backgroundColor: 'hsl(var(--mn-floor))',
            opacity: fallbackVeil + (isDarkFallback ? 0.14 : 0.18),
          }}
        />
      )}
      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'block',
          opacity: glReady ? 1 : 0,
          transition: 'opacity 360ms var(--motion-ease-standard, cubic-bezier(0.25, 1, 0.5, 1))',
        }}
      />
    </div>
  );
}

export default AlpinePaintingCanvas;
