/**
 * MindDustEngine — Ultra-high-DPI WebGL2 optical particle-sand renderer for a
 * real Mnemos mind.
 *
 * Every single grain corresponds 1:1 to a real memory (engram). Coordinates come
 * from the real Mnemos v5 layout when cached in RAM, or a deterministic <4ms
 * connected-lobe projection of the real engrams and links so the miniature
 * constellation renders instantaneously on page load.
 *
 * Designed for razor-sharp Retina / 5K crispness:
 * - Supersampled >=2× backing buffer with analytical radial-Gaussian pinpoint PSF
 * - Density-calibrated resting radiance so thousands of grains shimmer like fine
 *   sand instead of clipping into white blobs, while fired grains spark pure white
 * - Subtle depth-of-field bokeh + slow physical facet catch-light scintillation
 * - Real live ignition waves along actual graph connections when memories fire
 * - Native full-viewport bloom projection mode (zero blurry CSS scaling)
 */

import type { CachedMindPlaces } from '@/components/memory/mind/mindFrame';

export interface DustEngramInput {
  id: string;
  strength?: number | null;
  state?: string | null;
  engram_type?: string | null;
  tags?: string[] | null;
  created_at?: string | null;
}

export interface DustConnectionInput {
  source_id: string;
  target_id: string;
  weight?: number | null;
}

export interface DustAnchorRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface DustLiveSnapshot {
  yaw: number;
  pitch: number;
  activeFires: Array<{ id: string; level: number }>;
}

const MAX_GRAINS = 4200;
const MAX_ACTIVE_LINKS = 220;

function hashStr(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hueTempOf(type: string | null | undefined): number {
  switch (type) {
    case 'semantic':
      return 0.25;
    case 'procedural':
      return 0.72;
    case 'belief':
      return 0.92;
    default:
      return 0.05;
  }
}

interface GrainGeometry {
  count: number;
  ids: string[];
  idToIndex: Map<string, number>;
  positions: Float32Array;
  meta: Float32Array; // [restGlow, facetSeed, sizeVar, hueTemp]
  neighbors: Map<number, Array<{ j: number; w: number }>>;
}

/**
 * Builds deterministic 3D grain coordinates 1:1 from real engrams and links.
 * Uses exact Mnemos v5 layout when available, otherwise folds real connected
 * lobes into an organic multi-island silhouette in <4ms.
 */
export function buildDustGeometry(
  engrams: readonly DustEngramInput[],
  connections: readonly DustConnectionInput[],
  cachedLayout: CachedMindPlaces | null,
  seedKey = 'luca',
): GrainGeometry {
  const visible = engrams
    .filter((e) => e.state !== 'archived' && e.state !== 'rejected')
    .slice(0, MAX_GRAINS);

  // Brand-new empty mind: gentle quiet seed nebula of ~110 faint motes.
  if (visible.length === 0) {
    const n = 110;
    const rnd = seededRand(hashStr(seedKey));
    const positions = new Float32Array(n * 3);
    const meta = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const u = rnd() * Math.PI * 2;
      const v = Math.acos(2 * rnd() - 1);
      const rad = 0.22 + Math.pow(rnd(), 0.72) * 0.78;
      positions[i * 3] = Math.sin(v) * Math.cos(u) * rad * 0.94;
      positions[i * 3 + 1] = Math.cos(v) * rad * 0.72;
      positions[i * 3 + 2] = Math.sin(v) * Math.sin(u) * rad * 0.56;
      meta[i * 4] = 0.22 + rnd() * 0.34;
      meta[i * 4 + 1] = rnd();
      meta[i * 4 + 2] = 0.75 + rnd() * 0.65;
      meta[i * 4 + 3] = rnd() * 0.6;
    }
    return {
      count: n,
      ids: [],
      idToIndex: new Map(),
      positions,
      meta,
      neighbors: new Map(),
    };
  }

  const count = visible.length;
  const ids: string[] = new Array(count);
  const idToIndex = new Map<string, number>();
  const positions = new Float32Array(count * 3);
  const meta = new Float32Array(count * 4);

  let matchedCached = 0;
  if (cachedLayout) {
    for (let i = 0; i < count; i++) {
      if (Array.isArray(cachedLayout[visible[i].id])) matchedCached += 1;
    }
  }
  const useCached = Boolean(cachedLayout && matchedCached >= Math.max(8, count * 0.55));

  if (useCached && cachedLayout) {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    let placed = 0;
    for (let i = 0; i < count; i++) {
      const p = cachedLayout[visible[i].id];
      if (p && p.length >= 3) {
        cx += p[0];
        cy += p[1];
        cz += p[2];
        placed += 1;
      }
    }
    if (placed > 0) {
      cx /= placed;
      cy /= placed;
      cz /= placed;
    }
    let maxR = 1e-4;
    for (let i = 0; i < count; i++) {
      const e = visible[i];
      ids[i] = e.id;
      idToIndex.set(e.id, i);
      const p = cachedLayout[e.id];
      if (p && p.length >= 3) {
        const dx = p[0] - cx;
        const dy = p[1] - cy;
        const dz = p[2] - cz;
        positions[i * 3] = dx;
        positions[i * 3 + 1] = dy;
        positions[i * 3 + 2] = dz;
        const r = Math.hypot(dx, dy, dz);
        if (r > maxR) maxR = r;
      } else {
        const rnd = seededRand(hashStr(e.id));
        const a = rnd() * Math.PI * 2;
        const b = (rnd() - 0.5) * 2;
        const rad = 0.55 + rnd() * 0.45;
        positions[i * 3] = Math.cos(a) * rad * maxR * 0.6;
        positions[i * 3 + 1] = b * rad * maxR * 0.35;
        positions[i * 3 + 2] = Math.sin(a) * rad * maxR * 0.4;
      }
    }
  } else {
    // Fast deterministic connected-lobe layout matching Mnemos's multi-island silhouette.
    const lobeCount = Math.max(8, Math.min(20, Math.round(Math.sqrt(count) * 0.36)));
    const lobeRnd = seededRand(hashStr(`${seedKey}:lobes:v2`));
    const lobeCenters = new Float32Array(lobeCount * 3);
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let k = 0; k < lobeCount; k++) {
      const frac = 0.28 + Math.sqrt((k + 0.5) / lobeCount) * 0.72;
      const ang = k * golden + (lobeRnd() - 0.5) * 0.42;
      lobeCenters[k * 3] = Math.cos(ang) * frac * 1.45;
      lobeCenters[k * 3 + 1] = Math.sin(ang) * frac * 0.68 + (lobeRnd() - 0.5) * 0.16;
      lobeCenters[k * 3 + 2] = (lobeRnd() - 0.5) * 0.65;
    }

    const lobeOf = new Int32Array(count);
    for (let i = 0; i < count; i++) {
      const e = visible[i];
      ids[i] = e.id;
      idToIndex.set(e.id, i);
      const tagKey =
        Array.isArray(e.tags) && e.tags.length > 0
          ? String(e.tags[0]).toLowerCase()
          : `${e.engram_type || 'episodic'}:${(e.created_at || '').slice(0, 7)}`;
      lobeOf[i] = hashStr(tagKey) % lobeCount;
    }

    // Pull strongly linked engrams into shared lobes (1 fast pass).
    for (const c of connections) {
      const s = idToIndex.get(c.source_id);
      const t = idToIndex.get(c.target_id);
      if (s === undefined || t === undefined) continue;
      if ((c.weight ?? 0.5) >= 0.55) {
        lobeOf[t] = lobeOf[s];
      }
    }

    for (let i = 0; i < count; i++) {
      const k = lobeOf[i];
      const rnd = seededRand(hashStr(visible[i].id));
      const u = rnd() * Math.PI * 2;
      const v = Math.acos(2 * rnd() - 1);
      // Organic core-dense, feathered-edge radial falloff
      const rad = Math.pow(rnd(), 0.56) * (0.32 + (k % 3) * 0.06);
      positions[i * 3] = lobeCenters[k * 3] + Math.sin(v) * Math.cos(u) * rad * 1.25;
      positions[i * 3 + 1] = lobeCenters[k * 3 + 1] + Math.cos(v) * rad * 0.82;
      positions[i * 3 + 2] = lobeCenters[k * 3 + 2] + Math.sin(v) * Math.sin(u) * rad * 0.78;
    }

    // Two lightweight spring passes along real links so connected pairs cluster naturally.
    for (let pass = 0; pass < 2; pass++) {
      for (const c of connections) {
        const s = idToIndex.get(c.source_id);
        const t = idToIndex.get(c.target_id);
        if (s === undefined || t === undefined || s === t) continue;
        const pull = 0.08 * Math.min(1, Math.max(0.2, c.weight ?? 0.5));
        const dx = positions[t * 3] - positions[s * 3];
        const dy = positions[t * 3 + 1] - positions[s * 3 + 1];
        const dz = positions[t * 3 + 2] - positions[s * 3 + 2];
        positions[s * 3] += dx * pull;
        positions[s * 3 + 1] += dy * pull;
        positions[s * 3 + 2] += dz * pull;
        positions[t * 3] -= dx * pull;
        positions[t * 3 + 1] -= dy * pull;
        positions[t * 3 + 2] -= dz * pull;
      }
    }
  }

  // Re-center and normalize around exact 96th-percentile bounds so outliers never
  // compress the cloud and the sculptural silhouette fills its frame cleanly.
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < count; i++) {
    cx += positions[i * 3];
    cy += positions[i * 3 + 1];
    cz += positions[i * 3 + 2];
  }
  cx /= count;
  cy /= count;
  cz /= count;
  const ax: number[] = new Array(count);
  const ay: number[] = new Array(count);
  const az: number[] = new Array(count);
  for (let i = 0; i < count; i++) {
    positions[i * 3] -= cx;
    positions[i * 3 + 1] -= cy;
    positions[i * 3 + 2] -= cz;
    ax[i] = Math.abs(positions[i * 3]);
    ay[i] = Math.abs(positions[i * 3 + 1]);
    az[i] = Math.abs(positions[i * 3 + 2]);
  }
  ax.sort((a, b) => a - b);
  ay.sort((a, b) => a - b);
  az.sort((a, b) => a - b);
  const p96 = Math.min(count - 1, Math.floor(count * 0.96));
  const sx = Math.max(1e-4, ax[p96]);
  const sy = Math.max(1e-4, ay[p96]);
  const sz = Math.max(1e-4, az[p96]);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = Math.max(-1.12, Math.min(1.12, (positions[i * 3] / sx) * 0.94));
    positions[i * 3 + 1] = Math.max(-0.92, Math.min(0.92, (positions[i * 3 + 1] / sy) * 0.78));
    positions[i * 3 + 2] = Math.max(-0.72, Math.min(0.72, (positions[i * 3 + 2] / sz) * 0.56));
  }

  for (let i = 0; i < count; i++) {
    const e = visible[i];
    const h = hashStr(e.id);
    const rnd = seededRand(h ^ 0x9e3779b9);
    const dormant = e.state === 'dormant';
    const strength =
      typeof e.strength === 'number' && Number.isFinite(e.strength)
        ? Math.max(0.05, Math.min(1, e.strength))
        : 0.5;
    meta[i * 4] = dormant ? 0.14 : 0.24 + Math.pow(strength, 1.35) * 0.68;
    meta[i * 4 + 1] = rnd();
    meta[i * 4 + 2] = 0.65 + Math.pow(rnd(), 1.65) * 0.92;
    meta[i * 4 + 3] = hueTempOf(e.engram_type);
  }

  const neighbors = new Map<number, Array<{ j: number; w: number }>>();
  for (const c of connections) {
    const s = idToIndex.get(c.source_id);
    const t = idToIndex.get(c.target_id);
    if (s === undefined || t === undefined || s === t) continue;
    const w = typeof c.weight === 'number' && Number.isFinite(c.weight) ? c.weight : 0.5;
    let ns = neighbors.get(s);
    if (!ns) {
      ns = [];
      neighbors.set(s, ns);
    }
    ns.push({ j: t, w });
    let nt = neighbors.get(t);
    if (!nt) {
      nt = [];
      neighbors.set(t, nt);
    }
    nt.push({ j: s, w });
  }
  for (const list of neighbors.values()) {
    list.sort((a, b) => b.w - a.w);
    if (list.length > 8) list.length = 8;
  }

  return { count, ids, idToIndex, positions, meta, neighbors };
}

const GRAIN_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec4 a_meta; // x: rest, y: facetSeed, z: sizeVar, w: hueTemp
layout(location = 2) in float a_fire;

uniform vec2 u_res;
uniform float u_dpr;
uniform float u_time;
uniform float u_yaw;
uniform float u_pitch;
uniform float u_working;
uniform float u_bloom;      // 0 = compact anchor, 1 = full viewport
uniform vec4 u_anchorNdc;   // xy: center NDC, zw: half-size NDC
uniform float u_dark;       // 1 = darkroom starlight, 0 = daylight indigo etching
uniform float u_opacity;
uniform float u_density;    // density-calibrated resting gain so thousands of grains never clip white

out float v_alpha;
out float v_fire;
out float v_hue;
out float v_focus;
out float v_glint;

void main() {
  float cy = cos(u_yaw), sy = sin(u_yaw);
  float cp = cos(u_pitch), sp = sin(u_pitch);

  // Subtle organic breathing drift per grain (microscopic alive stillness)
  float phase = a_meta.y * 6.2831853 + u_time * (0.32 + u_working * 0.45);
  vec3 p = a_pos + vec3(
    sin(phase) * 0.009,
    cos(phase * 0.83) * 0.007,
    sin(phase * 0.67 + 1.4) * 0.008
  );

  // Rotate in 3D
  vec3 r1 = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);
  vec3 r2 = vec3(r1.x, r1.y * cp - r1.z * sp, r1.y * sp + r1.z * cp);

  // Gentle perspective projection
  float camDist = mix(4.2, 3.1, u_bloom);
  float z = camDist - r2.z;
  float persp = camDist / max(0.9, z);
  vec2 proj = r2.xy * persp;

  // Compact mode fills ~85% of sculptural anchor; full-screen fills viewport harmoniously
  float aspect = u_res.x / max(1.0, u_res.y);
  vec2 compactNdc = u_anchorNdc.xy + proj * vec2(u_anchorNdc.z * 0.82, u_anchorNdc.w * 0.94);

  float fullScaleY = 0.64;
  float fullScaleX = fullScaleY / max(0.55, aspect) * 1.24;
  vec2 fullNdc = proj * vec2(fullScaleX, fullScaleY);

  vec2 ndc = mix(compactNdc, fullNdc, u_bloom);
  gl_Position = vec4(ndc, 0.0, 1.0);

  // Depth-of-field focus sharpness (sharpest near focal plane z ≈ 0)
  float dof = clamp(1.0 - abs(r2.z) * 0.72, 0.18, 1.0);
  v_focus = dof;

  // Physical crystalline catch-light glint as facets slowly pass overhead light
  float glintWave = sin(a_meta.y * 53.0 + u_yaw * 3.4 + u_time * (0.48 + u_working * 0.75));
  float glint = pow(max(0.0, glintWave), 10.0) * (0.45 + 0.55 * dof);
  v_glint = glint;

  // Crisp microscopic sand-grain physical size (supersampled >=2× for 5K razor edges)
  float basePx = mix(1.38, 2.55, u_bloom) * a_meta.z * (0.85 + 0.25 * persp);
  float fireBoost = a_fire * mix(2.1, 3.2, u_bloom);
  float glintBoost = glint * mix(0.85, 1.25, u_bloom);
  float sizePx = (basePx + fireBoost + glintBoost) * u_dpr;
  gl_PointSize = clamp(sizePx, 1.6 * u_dpr, 14.0 * u_dpr);

  // Calibrate resting radiance so thousands of grains form crisp glistening sapphire-silver sand
  // without clipping white, while glinting facets & fired engrams spark pure crystalline white.
  float restDensity = mix(u_density, min(1.0, u_density * 1.35), u_bloom);
  float rest = (0.28 + 0.72 * a_meta.x) * (0.54 + 0.46 * dof) * restDensity;
  float workingLift = u_working * 0.08 * restDensity * (0.5 + 0.5 * sin(u_time * 2.4 + a_meta.y * 15.0));
  float spark = glint * 0.58 + a_fire * 1.0;
  v_alpha = clamp((rest + workingLift + spark) * u_opacity, 0.0, 1.0);
  v_fire = a_fire;
  v_hue = a_meta.w;
}
`;

const GRAIN_FS = `#version 300 es
precision highp float;

uniform float u_dark;

in float v_alpha;
in float v_fire;
in float v_hue;
in float v_focus;
in float v_glint;

out vec4 fragColor;

void main() {
  vec2 uv = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(uv, uv);
  if (r2 > 1.0) discard;

  // Analytical sub-pixel optical PSF: crisp crystalline pinpoint + delicate Airy sheen
  float coreTight = mix(9.5, 17.5, v_focus);
  float core = exp(-r2 * coreTight);
  float halo = exp(-r2 * 3.4) * mix(0.2, 0.42, max(v_fire, v_glint * 0.65));
  float shape = clamp(core + halo, 0.0, 1.0);

  vec3 col;
  if (u_dark > 0.5) {
    // Deep sapphire-periwinkle resting sand catching crystalline silver-white glints
    vec3 deepSapphire = vec3(0.42, 0.56, 1.0);
    vec3 starSilver = vec3(0.78, 0.87, 1.0);
    vec3 softViolet = vec3(0.68, 0.74, 1.0);
    vec3 restCol = mix(mix(deepSapphire, starSilver, v_hue * 0.68), softViolet, smoothstep(0.6, 1.0, v_hue));
    vec3 fireCol = vec3(0.99, 0.995, 1.0);
    col = mix(restCol, fireCol, clamp(v_fire * 0.94 + v_glint * 0.68, 0.0, 1.0));
    float a = shape * v_alpha * mix(0.88, 1.0, v_fire);
    fragColor = vec4(col * a, a);
  } else {
    // Archival indigo-graphite fine-grain etching dust on warm Studio Paper
    vec3 graphiteIndigo = vec3(0.11, 0.16, 0.3);
    vec3 slateBlue = vec3(0.22, 0.34, 0.62);
    vec3 restCol = mix(graphiteIndigo, slateBlue, v_hue);
    vec3 cobaltInk = vec3(0.08, 0.34, 0.86);
    col = mix(restCol, cobaltInk, clamp(v_fire * 0.94 + v_glint * 0.4, 0.0, 1.0));
    float a = shape * v_alpha * mix(0.76, 0.98, v_fire);
    fragColor = vec4(col * a, a);
  }
}
`;

const LINE_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 a_pos;
layout(location = 1) in float a_alpha;

uniform vec2 u_res;
uniform float u_yaw;
uniform float u_pitch;
uniform float u_bloom;
uniform vec4 u_anchorNdc;
uniform float u_opacity;

out float v_alpha;

void main() {
  float cy = cos(u_yaw), sy = sin(u_yaw);
  float cp = cos(u_pitch), sp = sin(u_pitch);

  vec3 r1 = vec3(a_pos.x * cy + a_pos.z * sy, a_pos.y, -a_pos.x * sy + a_pos.z * cy);
  vec3 r2 = vec3(r1.x, r1.y * cp - r1.z * sp, r1.y * sp + r1.z * cp);

  float camDist = mix(4.2, 3.1, u_bloom);
  float z = camDist - r2.z;
  float persp = camDist / max(0.9, z);
  vec2 proj = r2.xy * persp;

  float aspect = u_res.x / max(1.0, u_res.y);
  vec2 compactNdc = u_anchorNdc.xy + proj * vec2(u_anchorNdc.z * 0.82, u_anchorNdc.w * 0.94);
  float fullScaleY = 0.64;
  float fullScaleX = fullScaleY / max(0.55, aspect) * 1.24;
  vec2 fullNdc = proj * vec2(fullScaleX, fullScaleY);

  gl_Position = vec4(mix(compactNdc, fullNdc, u_bloom), 0.0, 1.0);
  v_alpha = a_alpha * u_opacity;
}
`;

const LINE_FS = `#version 300 es
precision highp float;

uniform float u_dark;
in float v_alpha;
out vec4 fragColor;

void main() {
  vec3 col = u_dark > 0.5 ? vec3(0.84, 0.91, 1.0) : vec3(0.14, 0.36, 0.82);
  float a = clamp(v_alpha, 0.0, 0.72);
  fragColor = vec4(col * a, a);
}
`;

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function createProgram(
  gl: WebGL2RenderingContext,
  vsSrc: string,
  fsSrc: string,
): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

interface ActiveFilament {
  s: number;
  t: number;
  startMs: number;
  gain: number;
}

export interface MindDustOptions {
  dark: boolean;
  working?: boolean;
  reducedMotion?: boolean;
  initialYaw?: number;
  initialPitch?: number;
  /** True when mounted as the full-viewport seamless bloom layer. */
  fullscreen?: boolean;
}

export class MindDustRenderer {
  readonly supported: boolean;
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext | null;
  private grainProg: WebGLProgram | null = null;
  private lineProg: WebGLProgram | null = null;
  private grainVao: WebGLVertexArrayObject | null = null;
  private lineVao: WebGLVertexArrayObject | null = null;
  private posBuf: WebGLBuffer | null = null;
  private metaBuf: WebGLBuffer | null = null;
  private fireBuf: WebGLBuffer | null = null;
  private lineBuf: WebGLBuffer | null = null;

  private uGrain: Record<string, WebGLUniformLocation | null> = {};
  private uLine: Record<string, WebGLUniformLocation | null> = {};

  private geom: GrainGeometry = {
    count: 0,
    ids: [],
    idToIndex: new Map(),
    positions: new Float32Array(0),
    meta: new Float32Array(0),
    neighbors: new Map(),
  };

  private fireLevel = new Float32Array(0);
  private fireStart = new Float64Array(0);
  private firePeak = new Float32Array(0);
  private filaments: ActiveFilament[] = [];
  private lineScratch = new Float32Array(MAX_ACTIVE_LINKS * 2 * 4);

  private dark: boolean;
  private working: boolean;
  private reducedMotion: boolean;
  private fullscreen: boolean;
  private yaw: number;
  private pitch: number;
  private targetPitchOffset = 0;
  private targetYawOffset = 0;
  private pitchOffset = 0;
  private yawOffset = 0;
  private bloom = 0;
  private opacity = 1;
  private anchorRect: DustAnchorRect | null = null;

  private rafId = 0;
  private lastMs = 0;
  private startMs = performance.now();
  private stopped = false;

  constructor(canvas: HTMLCanvasElement, options: MindDustOptions) {
    this.canvas = canvas;
    this.dark = options.dark;
    this.working = Boolean(options.working);
    this.reducedMotion = Boolean(options.reducedMotion);
    this.fullscreen = Boolean(options.fullscreen);
    this.yaw = options.initialYaw ?? 0.35;
    this.pitch = options.initialPitch ?? 0.18;

    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = canvas.getContext('webgl2', {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      gl = null;
    }

    this.gl = gl;
    if (!gl) {
      this.supported = false;
      return;
    }

    this.grainProg = createProgram(gl, GRAIN_VS, GRAIN_FS);
    this.lineProg = createProgram(gl, LINE_VS, LINE_FS);
    if (!this.grainProg || !this.lineProg) {
      this.supported = false;
      return;
    }

    for (const name of [
      'u_res',
      'u_dpr',
      'u_time',
      'u_yaw',
      'u_pitch',
      'u_working',
      'u_bloom',
      'u_anchorNdc',
      'u_dark',
      'u_opacity',
      'u_density',
    ]) {
      this.uGrain[name] = gl.getUniformLocation(this.grainProg, name);
    }
    for (const name of [
      'u_res',
      'u_yaw',
      'u_pitch',
      'u_bloom',
      'u_anchorNdc',
      'u_dark',
      'u_opacity',
    ]) {
      this.uLine[name] = gl.getUniformLocation(this.lineProg, name);
    }

    this.grainVao = gl.createVertexArray();
    this.posBuf = gl.createBuffer();
    this.metaBuf = gl.createBuffer();
    this.fireBuf = gl.createBuffer();

    gl.bindVertexArray(this.grainVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.metaBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.fireBuf);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.lineVao = gl.createVertexArray();
    this.lineBuf = gl.createBuffer();
    gl.bindVertexArray(this.lineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 12);
    gl.bindVertexArray(null);

    this.supported = true;
    this.lastMs = performance.now();
    this.loop();
  }

  setGeometry(geom: GrainGeometry): void {
    const prevLevels = new Map<string, number>();
    for (let i = 0; i < this.fireLevel.length; i++) {
      if (this.fireLevel[i] > 0.05 && this.geom.ids[i]) {
        prevLevels.set(this.geom.ids[i], this.fireLevel[i]);
      }
    }

    this.geom = geom;
    this.fireLevel = new Float32Array(geom.count);
    this.fireStart = new Float64Array(geom.count).fill(-1);
    this.firePeak = new Float32Array(geom.count);
    this.filaments = [];

    const now = performance.now();
    for (const [id, lvl] of prevLevels) {
      const idx = geom.idToIndex.get(id);
      if (idx !== undefined) {
        this.fireLevel[idx] = lvl;
        this.firePeak[idx] = lvl;
        this.fireStart[idx] = now;
      }
    }

    const gl = this.gl;
    if (!gl || !this.supported) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, geom.positions, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.metaBuf);
    gl.bufferData(gl.ARRAY_BUFFER, geom.meta, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.fireBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.fireLevel, gl.DYNAMIC_DRAW);
  }

  setTheme(dark: boolean): void {
    this.dark = dark;
  }

  setWorking(working: boolean): void {
    this.working = working;
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  setPointerParallax(nx: number, ny: number): void {
    this.targetYawOffset = nx * 0.22;
    this.targetPitchOffset = ny * 0.14;
  }

  setBloom(bloom: number, opacity = 1, anchorRect?: DustAnchorRect | null): void {
    this.bloom = Math.max(0, Math.min(1, bloom));
    this.opacity = Math.max(0, Math.min(1, opacity));
    if (anchorRect !== undefined) {
      this.anchorRect = anchorRect;
    }
  }

  /** Ignites real recalled/kept engram grains + spreads light down real graph edges. */
  fireIds(ids: readonly string[], gain = 1): number {
    if (!ids.length || this.geom.count === 0) return 0;
    const now = performance.now();
    let matched = 0;

    for (let k = 0; k < ids.length; k++) {
      const idx = this.geom.idToIndex.get(ids[k]);
      if (idx === undefined) continue;
      matched += 1;
      const startAt = now + k * 75;
      this.fireStart[idx] = startAt;
      this.firePeak[idx] = Math.max(this.firePeak[idx], gain);

      const nbrs = this.geom.neighbors.get(idx);
      if (nbrs) {
        const cap = Math.min(nbrs.length, 6);
        for (let n = 0; n < cap; n++) {
          const { j, w } = nbrs[n];
          const arrival = startAt + 170 + (1 - w) * 220;
          const secondaryGain = gain * (0.45 + 0.35 * w);
          if (this.fireStart[j] < 0 || secondaryGain > this.firePeak[j]) {
            this.fireStart[j] = arrival;
            this.firePeak[j] = Math.max(this.firePeak[j], secondaryGain);
          }
          if (this.filaments.length < MAX_ACTIVE_LINKS) {
            this.filaments.push({ s: idx, t: j, startMs: startAt + 35, gain: secondaryGain });
          }
        }
      }
    }
    return matched;
  }

  seedActiveFires(fires: ReadonlyArray<{ id: string; level: number }>): void {
    const now = performance.now();
    for (const f of fires) {
      const idx = this.geom.idToIndex.get(f.id);
      if (idx === undefined) continue;
      this.fireLevel[idx] = f.level;
      this.firePeak[idx] = f.level;
      this.fireStart[idx] = now;
    }
  }

  getSnapshot(): DustLiveSnapshot {
    const activeFires: Array<{ id: string; level: number }> = [];
    for (let i = 0; i < this.fireLevel.length; i++) {
      if (this.fireLevel[i] > 0.08 && this.geom.ids[i]) {
        activeFires.push({ id: this.geom.ids[i], level: this.fireLevel[i] });
      }
    }
    return {
      yaw: this.yaw + this.yawOffset,
      pitch: this.pitch + this.pitchOffset,
      activeFires,
    };
  }

  stop(): void {
    this.stopped = true;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    const gl = this.gl;
    if (!gl) return;
    if (this.grainVao) gl.deleteVertexArray(this.grainVao);
    if (this.lineVao) gl.deleteVertexArray(this.lineVao);
    if (this.posBuf) gl.deleteBuffer(this.posBuf);
    if (this.metaBuf) gl.deleteBuffer(this.metaBuf);
    if (this.fireBuf) gl.deleteBuffer(this.fireBuf);
    if (this.lineBuf) gl.deleteBuffer(this.lineBuf);
    if (this.grainProg) gl.deleteProgram(this.grainProg);
    if (this.lineProg) gl.deleteProgram(this.lineProg);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  private resizeIfNeeded(): { w: number; h: number; dpr: number } {
    // Supersample to at least 2× even on 1× displays for razor-sharp 5K micro-grain edges
    const dpr = Math.max(2, Math.min(3, window.devicePixelRatio || 1));
    const cssW = this.fullscreen ? window.innerWidth : this.canvas.clientWidth || 216;
    const cssH = this.fullscreen ? window.innerHeight : this.canvas.clientHeight || 62;
    const pw = Math.max(2, Math.round(cssW * dpr));
    const ph = Math.max(2, Math.round(cssH * dpr));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    return { w: cssW, h: cssH, dpr };
  }

  private loop = (): void => {
    if (this.stopped) return;
    this.rafId = requestAnimationFrame(this.loop);
    if (document.hidden && !this.fullscreen) return;
    this.drawFrame();
  };

  private drawFrame(): void {
    const gl = this.gl;
    if (!gl || !this.grainProg || !this.lineProg || this.geom.count === 0) return;

    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastMs) / 1000));
    this.lastMs = now;

    if (!this.reducedMotion) {
      const spin = this.working ? 0.085 : 0.042;
      this.yaw += dt * spin;
    }
    const follow = 1 - Math.exp(-6.5 * dt);
    this.yawOffset += (this.targetYawOffset - this.yawOffset) * follow;
    this.pitchOffset += (this.targetPitchOffset - this.pitchOffset) * follow;

    // Update live firing curves (only upload buffer when firing activity exists)
    let anyFireDirty = false;
    for (let i = 0; i < this.geom.count; i++) {
      const t0 = this.fireStart[i];
      if (t0 < 0) continue;
      anyFireDirty = true;
      const age = now - t0;
      if (age < 0) continue;
      let target = 0;
      if (age < 180) {
        target = this.firePeak[i] * (age / 180);
      } else if (age < 2600) {
        const shimmer = 0.88 + 0.12 * Math.sin(age * 0.008 + i);
        target = this.firePeak[i] * shimmer;
      } else {
        const tail = Math.exp(-(age - 2600) / 2100);
        target = this.firePeak[i] * tail;
        if (tail < 0.01) {
          this.fireStart[i] = -1;
          this.firePeak[i] = 0;
          target = 0;
        }
      }
      this.fireLevel[i] = target;
    }

    if (anyFireDirty) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.fireBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.fireLevel);
    }

    const { w, h, dpr } = this.resizeIfNeeded();
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.enable(gl.BLEND);
    if (this.dark) {
      gl.blendFunc(gl.ONE, gl.ONE);
    } else {
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }

    // Compute anchor NDC box for compact or fullscreen morph mode
    let ax = 0;
    let ay = 0;
    let aw = 1;
    let ah = 1;
    if (this.fullscreen && this.anchorRect) {
      const cx = this.anchorRect.left + this.anchorRect.width / 2;
      const cy = this.anchorRect.top + this.anchorRect.height / 2;
      ax = (cx / Math.max(1, w)) * 2 - 1;
      ay = 1 - (cy / Math.max(1, h)) * 2;
      aw = this.anchorRect.width / Math.max(1, w);
      ah = this.anchorRect.height / Math.max(1, h);
    }

    const effYaw = this.yaw + this.yawOffset;
    const effPitch = this.pitch + this.pitchOffset;
    const elapsedSec = (now - this.startMs) / 1000;

    // 1. Draw real active firing filaments first (underneath crisp sand cores)
    if (this.filaments.length > 0) {
      let writeIdx = 0;
      const nextFilaments: ActiveFilament[] = [];
      for (const fil of this.filaments) {
        const age = now - fil.startMs;
        if (age > 4200) continue;
        nextFilaments.push(fil);
        if (age < 0) continue;
        const fade = age < 240 ? age / 240 : Math.exp(-(age - 240) / 1400);
        const alpha = fil.gain * fade * (this.dark ? 0.44 : 0.34);
        if (alpha < 0.015) continue;

        const si = fil.s * 3;
        const ti = fil.t * 3;
        this.lineScratch[writeIdx++] = this.geom.positions[si];
        this.lineScratch[writeIdx++] = this.geom.positions[si + 1];
        this.lineScratch[writeIdx++] = this.geom.positions[si + 2];
        this.lineScratch[writeIdx++] = alpha;

        this.lineScratch[writeIdx++] = this.geom.positions[ti];
        this.lineScratch[writeIdx++] = this.geom.positions[ti + 1];
        this.lineScratch[writeIdx++] = this.geom.positions[ti + 2];
        this.lineScratch[writeIdx++] = alpha * 0.65;
      }
      this.filaments = nextFilaments;

      const vertexCount = writeIdx / 4;
      if (vertexCount >= 2) {
        gl.useProgram(this.lineProg);
        gl.uniform2f(this.uLine.u_res, w, h);
        gl.uniform1f(this.uLine.u_yaw, effYaw);
        gl.uniform1f(this.uLine.u_pitch, effPitch);
        gl.uniform1f(this.uLine.u_bloom, this.fullscreen ? this.bloom : 0);
        gl.uniform4f(this.uLine.u_anchorNdc, ax, ay, aw, ah);
        gl.uniform1f(this.uLine.u_dark, this.dark ? 1 : 0);
        gl.uniform1f(this.uLine.u_opacity, this.opacity);

        gl.bindVertexArray(this.lineVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          this.lineScratch.subarray(0, writeIdx),
          gl.STREAM_DRAW,
        );
        gl.drawArrays(gl.LINES, 0, vertexCount);
      }
    }

    // 2. Draw all microscopic sand-grain engrams
    const n = Math.max(1, this.geom.count);
    const densityGain =
      n > 200
        ? Math.max(0.42, Math.min(1, Math.pow(260 / n, this.dark ? 0.28 : 0.24)))
        : 1;

    gl.useProgram(this.grainProg);
    gl.uniform2f(this.uGrain.u_res, w, h);
    gl.uniform1f(this.uGrain.u_dpr, dpr);
    gl.uniform1f(this.uGrain.u_time, elapsedSec);
    gl.uniform1f(this.uGrain.u_yaw, effYaw);
    gl.uniform1f(this.uGrain.u_pitch, effPitch);
    gl.uniform1f(this.uGrain.u_working, this.working ? 1 : 0);
    gl.uniform1f(this.uGrain.u_bloom, this.fullscreen ? this.bloom : 0);
    gl.uniform4f(this.uGrain.u_anchorNdc, ax, ay, aw, ah);
    gl.uniform1f(this.uGrain.u_dark, this.dark ? 1 : 0);
    gl.uniform1f(this.uGrain.u_opacity, this.opacity);
    gl.uniform1f(this.uGrain.u_density, densityGain);

    gl.bindVertexArray(this.grainVao);
    gl.drawArrays(gl.POINTS, 0, this.geom.count);
    gl.bindVertexArray(null);
  }
}
