/**
 * MindDustEngine — Ultra-high-DPI WebGL2 optical particle-sand renderer for a
 * real Mnemos mind.
 *
 * Every single grain maps 1:1 to a real memory (engram) and carries TWO 3D
 * coordinates in GPU memory:
 *   1. `a_fieldPos` — a sculptural, isotropic 3D living sand cloud folded from
 *      the mind's real cluster topology and links (never a squished miniature
 *      copy of the flat graph).
 *   2. `a_mindPos` — the exact 3D Mnemos Mind coordinate (from cached v5 layout
 *      when available, or deterministic connected-lobe layout in <4ms).
 *
 * At rest (`u_bloom = 0`) it floats at the top of Chat as razor-sharp, 3×
 * supersampled crystalline platinum-silver sand (dark) or archival graphite-
 * indigo mineral stipple (light) catching real 3D facet glints and igniting
 * live along actual connections whenever memories fire.
 *
 * On click (`u_bloom: 0 -> 1`) every grain unfurls along a smooth 3D arc from
 * its sculptural sand-cloud form straight into its real Mnemos Mind continent.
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

export interface GrainGeometry {
  count: number;
  ids: string[];
  idToIndex: Map<string, number>;
  /** Sculptural isotropic 3D living sand-field coordinates (at rest in Chat). */
  fieldPositions: Float32Array;
  /** Real Mnemos Mind 3D coordinates (target of the full-page bloom unfurl). */
  mindPositions: Float32Array;
  /** Alias for mindPositions for backwards compatibility. */
  positions: Float32Array;
  /** [restGlow, facetSeed, sizeVar, hueTemp] */
  meta: Float32Array;
  neighbors: Map<number, Array<{ j: number; w: number }>>;
}

/**
 * Uniformly centers and normalizes a 3D point cloud around its 96th-percentile
 * radial extent using a SINGLE isotropic scale factor so silhouettes never squish.
 */
function normalizeIsotropic(buf: Float32Array, count: number, targetRadius: number): void {
  if (count === 0) return;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < count; i++) {
    cx += buf[i * 3];
    cy += buf[i * 3 + 1];
    cz += buf[i * 3 + 2];
  }
  cx /= count;
  cy /= count;
  cz /= count;

  const radii = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const dx = buf[i * 3] - cx;
    const dy = buf[i * 3 + 1] - cy;
    const dz = buf[i * 3 + 2] - cz;
    buf[i * 3] = dx;
    buf[i * 3 + 1] = dy;
    buf[i * 3 + 2] = dz;
    radii[i] = Math.hypot(dx, dy, dz);
  }
  radii.sort();
  const p96 = radii[Math.min(count - 1, Math.floor(count * 0.96))];
  const scale = targetRadius / Math.max(1e-4, p96);
  const clampR = targetRadius * 1.24;

  for (let i = 0; i < count; i++) {
    let x = buf[i * 3] * scale;
    let y = buf[i * 3 + 1] * scale;
    let z = buf[i * 3 + 2] * scale;
    const r = Math.hypot(x, y, z);
    if (r > clampR) {
      const f = clampR / r;
      x *= f;
      y *= f;
      z *= f;
    }
    buf[i * 3] = x;
    buf[i * 3 + 1] = y;
    buf[i * 3 + 2] = z;
  }
}

/**
 * Builds deterministic dual-coordinate 3D grain geometry 1:1 from real engrams
 * and links: a sculptural living sand cloud (`fieldPositions`) and the real
 * Mnemos Mind layout (`mindPositions`) that it unfurls into on click.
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

  // Brand-new empty mind: delicate sculptural seed cloud of ~160 sparkling motes.
  if (visible.length === 0) {
    const n = 160;
    const rnd = seededRand(hashStr(seedKey));
    const fieldPositions = new Float32Array(n * 3);
    const mindPositions = new Float32Array(n * 3);
    const meta = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const theta = rnd() * Math.PI * 2;
      const band = i % 2 === 0 ? 1 : -1;
      const scatter = 0.08 + Math.pow(rnd(), 1.2) * 0.34;
      const phi = rnd() * Math.PI * 2;
      const sx = Math.cos(theta) * (0.72 + 0.18 * Math.cos(2 * theta)) + Math.cos(phi) * scatter;
      const sy = Math.sin(theta) * (0.48 + 0.14 * Math.sin(3 * theta)) + Math.sin(phi) * scatter * 0.72;
      const sz = band * Math.sin(2 * theta + 0.6) * 0.44 + (rnd() - 0.5) * scatter * 1.1;
      fieldPositions[i * 3] = sx;
      fieldPositions[i * 3 + 1] = sy;
      fieldPositions[i * 3 + 2] = sz;
      mindPositions[i * 3] = sx * 1.05;
      mindPositions[i * 3 + 1] = sy * 1.05;
      mindPositions[i * 3 + 2] = sz * 0.7;
      meta[i * 4] = 0.24 + rnd() * 0.42;
      meta[i * 4 + 1] = rnd();
      meta[i * 4 + 2] = 0.7 + Math.pow(rnd(), 1.8) * 0.85;
      meta[i * 4 + 3] = rnd() * 0.5;
    }
    normalizeIsotropic(fieldPositions, n, 1.02);
    normalizeIsotropic(mindPositions, n, 1.04);
    return {
      count: n,
      ids: [],
      idToIndex: new Map(),
      fieldPositions,
      mindPositions,
      positions: mindPositions,
      meta,
      neighbors: new Map(),
    };
  }

  const count = visible.length;
  const ids: string[] = new Array(count);
  const idToIndex = new Map<string, number>();
  const mindPositions = new Float32Array(count * 3);
  const fieldPositions = new Float32Array(count * 3);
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
        mindPositions[i * 3] = dx;
        mindPositions[i * 3 + 1] = dy;
        mindPositions[i * 3 + 2] = dz;
        const r = Math.hypot(dx, dy, dz);
        if (r > maxR) maxR = r;
      } else {
        const rnd = seededRand(hashStr(e.id));
        const a = rnd() * Math.PI * 2;
        const b = (rnd() - 0.5) * 2;
        const rad = 0.52 + rnd() * 0.44;
        mindPositions[i * 3] = Math.cos(a) * rad * maxR * 0.58;
        mindPositions[i * 3 + 1] = b * rad * maxR * 0.46;
        mindPositions[i * 3 + 2] = Math.sin(a) * rad * maxR * 0.42;
      }
    }
  } else {
    // Fast deterministic connected-lobe layout matching Mnemos's multi-island silhouette.
    const lobeCount = Math.max(8, Math.min(20, Math.round(Math.sqrt(count) * 0.36)));
    const lobeRnd = seededRand(hashStr(`${seedKey}:lobes:v3`));
    const lobeCenters = new Float32Array(lobeCount * 3);
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let k = 0; k < lobeCount; k++) {
      const frac = 0.28 + Math.sqrt((k + 0.5) / lobeCount) * 0.72;
      const ang = k * golden + (lobeRnd() - 0.5) * 0.42;
      lobeCenters[k * 3] = Math.cos(ang) * frac * 1.18;
      lobeCenters[k * 3 + 1] = Math.sin(ang) * frac * 0.92 + (lobeRnd() - 0.5) * 0.14;
      lobeCenters[k * 3 + 2] = (lobeRnd() - 0.5) * 0.62;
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
      const rad = Math.pow(rnd(), 0.58) * (0.3 + (k % 3) * 0.055);
      mindPositions[i * 3] = lobeCenters[k * 3] + Math.sin(v) * Math.cos(u) * rad;
      mindPositions[i * 3 + 1] = lobeCenters[k * 3 + 1] + Math.cos(v) * rad * 0.92;
      mindPositions[i * 3 + 2] = lobeCenters[k * 3 + 2] + Math.sin(v) * Math.sin(u) * rad * 0.78;
    }

    for (let pass = 0; pass < 2; pass++) {
      for (const c of connections) {
        const s = idToIndex.get(c.source_id);
        const t = idToIndex.get(c.target_id);
        if (s === undefined || t === undefined || s === t) continue;
        const pull = 0.075 * Math.min(1, Math.max(0.2, c.weight ?? 0.5));
        const dx = mindPositions[t * 3] - mindPositions[s * 3];
        const dy = mindPositions[t * 3 + 1] - mindPositions[s * 3 + 1];
        const dz = mindPositions[t * 3 + 2] - mindPositions[s * 3 + 2];
        mindPositions[s * 3] += dx * pull;
        mindPositions[s * 3 + 1] += dy * pull;
        mindPositions[s * 3 + 2] += dz * pull;
        mindPositions[t * 3] -= dx * pull;
        mindPositions[t * 3 + 1] -= dy * pull;
        mindPositions[t * 3 + 2] -= dz * pull;
      }
    }
  }

  // Normalize the real Mind layout isotropically (zero aspect distortion).
  normalizeIsotropic(mindPositions, count, 1.08);

  // Fold the real mind's topology into a sculptural, braided 3D living sand-field:
  // two softly intertwined 3D currents + luminous heart + airy outer stardust halo,
  // preserving real cluster proximity so recalled clusters ignite cohesive veins.
  const seedSpin = (hashStr(`${seedKey}:sculpture`) % 360) * (Math.PI / 180);
  for (let i = 0; i < count; i++) {
    const e = visible[i];
    const h = hashStr(e.id);
    const rnd = seededRand(h ^ 0x9e3779b9);
    const mx = mindPositions[i * 3];
    const my = mindPositions[i * 3 + 1];
    const mz = mindPositions[i * 3 + 2];

    const dormant = e.state === 'dormant';
    const strength =
      typeof e.strength === 'number' && Number.isFinite(e.strength)
        ? Math.max(0.05, Math.min(1, e.strength))
        : 0.5;

    const theta = Math.atan2(my, mx) + seedSpin;
    const rMind = Math.min(1.2, Math.hypot(mx, my));
    const strand = mz >= 0 ? 1 : -1;

    // Organic 3D acoustic/fluid ribbon spine — sculptural, balanced, NOT a sphere & NOT a flat graph
    const waveA = Math.cos(2 * theta + strand * 0.55);
    const waveB = Math.sin(3 * theta - strand * 0.4);
    const corePull = 0.24 + 0.76 * Math.pow(rMind / 1.2, 0.78);

    const spineX = Math.cos(theta) * (0.76 + 0.22 * waveA) * corePull;
    const spineY =
      (Math.sin(theta) * (0.56 + 0.16 * waveB) + strand * Math.cos(2 * theta) * 0.14) * corePull;
    const spineZ =
      (strand * Math.sin(2 * theta + 0.8) * 0.52 + Math.cos(theta - 0.6) * 0.34) *
      (0.45 + 0.55 * corePull);

    // Caustic-dense inner grain filaments + delicate gossamer outer dust halo
    const u = rnd() * Math.PI * 2;
    const v = Math.acos(2 * rnd() - 1);
    const scatter = dormant
      ? 0.16 + Math.pow(rnd(), 0.78) * 0.44
      : 0.04 + Math.pow(rnd(), 1.65) * (0.34 - strength * 0.1);

    fieldPositions[i * 3] = spineX + Math.sin(v) * Math.cos(u) * scatter * 1.12;
    fieldPositions[i * 3 + 1] = spineY + Math.cos(v) * scatter * 0.88;
    fieldPositions[i * 3 + 2] = spineZ + Math.sin(v) * Math.sin(u) * scatter * 0.96;

    // Optical micro-grain attributes: sharp bimodal sand grain sizes so ~80% stay needle-fine
    // while ~20% catch subtle specular facets as the cloud breathes and turns.
    const sizePick = rnd();
    const sizeVar =
      sizePick < 0.78
        ? 0.62 + (sizePick / 0.78) * 0.36
        : sizePick < 0.96
          ? 0.98 + ((sizePick - 0.78) / 0.18) * 0.4
          : 1.38 + ((sizePick - 0.96) / 0.04) * 0.36;

    meta[i * 4] = dormant ? 0.15 : 0.26 + Math.pow(strength, 1.3) * 0.68;
    meta[i * 4 + 1] = rnd();
    meta[i * 4 + 2] = sizeVar;
    meta[i * 4 + 3] = hueTempOf(e.engram_type);
  }

  // One gentle spring pass in field space so connected memories live along shared luminous veins.
  for (const c of connections) {
    const s = idToIndex.get(c.source_id);
    const t = idToIndex.get(c.target_id);
    if (s === undefined || t === undefined || s === t) continue;
    const pull = 0.06 * Math.min(1, Math.max(0.2, c.weight ?? 0.5));
    const dx = fieldPositions[t * 3] - fieldPositions[s * 3];
    const dy = fieldPositions[t * 3 + 1] - fieldPositions[s * 3 + 1];
    const dz = fieldPositions[t * 3 + 2] - fieldPositions[s * 3 + 2];
    fieldPositions[s * 3] += dx * pull;
    fieldPositions[s * 3 + 1] += dy * pull;
    fieldPositions[s * 3 + 2] += dz * pull;
    fieldPositions[t * 3] -= dx * pull;
    fieldPositions[t * 3 + 1] -= dy * pull;
    fieldPositions[t * 3 + 2] -= dz * pull;
  }

  // Isotropic normalization of the sculptural living cloud (guaranteed 1:1 proportions).
  normalizeIsotropic(fieldPositions, count, 1.02);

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

  return {
    count,
    ids,
    idToIndex,
    fieldPositions,
    mindPositions,
    positions: mindPositions,
    meta,
    neighbors,
  };
}

const GRAIN_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 a_fieldPos;
layout(location = 1) in vec3 a_mindPos;
layout(location = 2) in vec4 a_meta; // x: rest, y: facetSeed, z: sizeVar, w: hueTemp
layout(location = 3) in float a_fire;

uniform vec2 u_res;
uniform float u_dpr;
uniform float u_time;
uniform float u_yaw;
uniform float u_pitch;
uniform float u_working;
uniform float u_hover;
uniform float u_bloom;      // 0 = compact sculptural sand field, 1 = full-page Mnemos Mind
uniform vec4 u_anchorNdc;   // xy: center NDC, zw: half-size NDC
uniform float u_dark;       // 1 = darkroom platinum-quartz sand, 0 = daylight mineral stipple
uniform float u_opacity;
uniform float u_density;

out float v_alpha;
out float v_fire;
out float v_hue;
out float v_focus;
out float v_glint;
out float v_depth;
out float v_bloom;

void main() {
  // Smooth organic unfurl from sculptural 3D living sand cloud into real Mnemos Mind continents
  float morph = smoothstep(0.04, 0.94, u_bloom);
  vec3 basePos = mix(a_fieldPos, a_mindPos, morph);

  // Mid-flight crystalline spiral lift so grains unfurl gracefully in 3D during bloom
  float arc = sin(morph * 3.14159265);
  float swirlAng = arc * (0.42 + a_meta.y * 0.28);
  float cs = cos(swirlAng), ss = sin(swirlAng);
  vec3 pos = vec3(
    basePos.x * cs - basePos.z * ss,
    basePos.y,
    basePos.x * ss + basePos.z * cs
  );

  // Subtle divergence-free microscopic fluid drift (keeps the sand cloud breathing alive)
  float driftAmp = mix(0.022, 0.008, morph) * (1.0 + u_working * 0.55 + u_hover * 0.25);
  float t = u_time * (0.36 + u_working * 0.35);
  float seed = a_meta.y * 6.2831853;
  vec3 drift = vec3(
    sin(pos.y * 3.1 + t + seed * 0.35) * cos(pos.z * 2.4 - t * 0.7),
    cos(pos.x * 2.9 - t * 0.82 + seed * 0.25) * sin(pos.z * 2.6 + t * 0.55),
    sin(pos.x * 2.5 + pos.y * 2.2 + t * 0.68)
  ) * driftAmp;
  vec3 p = pos + drift;

  // 3D rotation
  float cy = cos(u_yaw), sy = sin(u_yaw);
  float cp = cos(u_pitch), sp = sin(u_pitch);
  vec3 r1 = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);
  vec3 r2 = vec3(r1.x, r1.y * cp - r1.z * sp, r1.y * sp + r1.z * cp);

  // Crisp optical perspective camera
  float camDist = mix(3.45, 3.05, morph);
  float z = camDist - r2.z;
  float persp = camDist / max(0.85, z);
  vec2 proj = r2.xy * persp;

  // STRICT ISOTROPIC PROJECTION (1:1 screen pixel scale along X and Y — ZERO squishing!)
  float aspect = u_res.x / max(1.0, u_res.y);
  float anchorHalfH = u_anchorNdc.w;
  float anchorHalfW = u_anchorNdc.z * aspect;
  float compactScale = min(anchorHalfW * 0.76, anchorHalfH * 0.86);
  vec2 compactNdc = u_anchorNdc.xy + vec2((proj.x * compactScale) / max(0.001, aspect), proj.y * compactScale);

  float fullScale = min(0.68, 0.74 * aspect / 1.15);
  vec2 fullNdc = vec2((proj.x * fullScale) / max(0.001, aspect), proj.y * fullScale);

  vec2 ndc = mix(compactNdc, fullNdc, u_bloom);
  gl_Position = vec4(ndc, 0.0, 1.0);

  // Depth cue (-1 back -> +1 front) and narrow optical depth-of-field plane
  float depthNorm = clamp(r2.z * 0.95, -1.0, 1.0);
  v_depth = depthNorm * 0.5 + 0.5;
  float dof = clamp(1.0 - abs(r2.z - 0.14) * 0.78, 0.16, 1.0);
  v_focus = dof;

  // Sharp crystalline micro-facet specular glint as grains drift past grazing key light
  float glintPhase = a_meta.y * 71.0 + u_yaw * 4.2 + u_pitch * 2.8 + u_time * (0.58 + u_working * 0.7 + u_hover * 0.45);
  float rawGlint = pow(max(0.0, sin(glintPhase)), 12.0);
  float glint = rawGlint * (0.48 + 0.52 * dof) * (1.0 + u_hover * 0.48);
  v_glint = clamp(glint, 0.0, 1.35);

  // Ultra-fine 5K sand-grain diameter (needle-crisp resting grains; luminous fire sparks)
  float basePx = mix(1.24, 2.38, morph) * a_meta.z * (0.84 + 0.28 * persp);
  float fireBoost = a_fire * mix(2.35, 3.25, morph);
  float glintBoost = v_glint * mix(1.05, 1.3, morph);
  float sizePx = (basePx + fireBoost + glintBoost) * u_dpr;
  gl_PointSize = clamp(sizePx, 1.45 * u_dpr, 14.0 * u_dpr);

  // Density-calibrated optical brightness: crisp luminous sculpture with jewel-like micro-glints
  float restDensity = mix(u_density, min(1.0, u_density * 1.38), morph);
  float depthShade = mix(0.44, 1.12, v_depth);
  float rest = (0.32 + 0.76 * a_meta.x) * depthShade * (0.62 + 0.38 * dof) * restDensity * (1.0 + u_hover * 0.16);
  float workingLift = u_working * 0.12 * restDensity * (0.5 + 0.5 * sin(u_time * 2.6 + a_meta.y * 17.0));
  float spark = v_glint * 0.88 + a_fire * 1.0;
  v_alpha = clamp((rest + workingLift + spark) * u_opacity, 0.0, 1.0);
  v_fire = a_fire;
  v_hue = a_meta.w;
  v_bloom = morph;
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
in float v_depth;
in float v_bloom;

out vec4 fragColor;

void main() {
  vec2 uv = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(uv, uv);
  if (r2 > 1.0) discard;

  // Razor-sharp optical pinpoint PSF: ultra-crisp micro-grain core + whisper-light sheen only on glint/fire
  float coreTight = mix(10.5, 19.0, v_focus);
  float core = exp(-r2 * coreTight);
  float haloStrength = mix(0.08, 0.38, clamp(max(v_fire, v_glint * 0.56), 0.0, 1.0));
  float halo = exp(-r2 * 3.8) * haloStrength;
  float shape = clamp(core + halo, 0.0, 1.0);

  vec3 col;
  if (u_dark > 0.5) {
    // At rest: photographic crystalline silver-ivory / platinum micro-sand with cool moonlit slate depth
    vec3 backShadow = vec3(0.46, 0.54, 0.74);
    vec3 quartzPearl = vec3(0.86, 0.9, 0.98);
    vec3 warmIvory = vec3(0.94, 0.94, 0.97);
    vec3 sandCol = mix(backShadow, mix(quartzPearl, warmIvory, v_hue * 0.45), smoothstep(0.1, 0.95, v_depth));

    // When bloomed full-page: gracefully shifts into canonical Mnemos sapphire-starlight palette
    vec3 mindSapphire = vec3(0.42, 0.56, 1.0);
    vec3 mindSilver = vec3(0.78, 0.87, 1.0);
    vec3 mindCol = mix(mindSapphire, mindSilver, v_hue * 0.65);

    vec3 restCol = mix(sandCol, mindCol, v_bloom);
    // Fired memories glow incandescent diamond-white with delicate electric-sapphire aura on outer halo
    vec3 fireCore = vec3(1.0, 1.0, 1.0);
    vec3 fireAura = vec3(0.58, 0.82, 1.0);
    vec3 fireCol = mix(fireAura, fireCore, smoothstep(0.15, 0.75, core));
    vec3 glintCol = vec3(0.99, 0.995, 1.0);

    col = mix(restCol, glintCol, clamp(v_glint * 0.82, 0.0, 1.0));
    col = mix(col, fireCol, clamp(v_fire * 0.96, 0.0, 1.0));
    float a = shape * v_alpha * mix(0.86, 1.0, max(v_fire, v_glint * 0.5));
    fragColor = vec4(col * a, a);
  } else {
    // Light mode (Studio Paper): razor-sharp silverpoint graphite & archival mineral-indigo sand
    vec3 deepGraphite = vec3(0.13, 0.16, 0.23);
    vec3 mineralSlate = vec3(0.24, 0.31, 0.46);
    vec3 sandCol = mix(mineralSlate, deepGraphite, smoothstep(0.15, 0.9, v_depth));
    vec3 mindIndigo = vec3(0.16, 0.25, 0.48);
    vec3 restCol = mix(sandCol, mindIndigo, v_bloom * 0.75 + v_hue * 0.2);
    vec3 cobaltFire = vec3(0.08, 0.36, 0.9);

    col = mix(restCol, cobaltFire, clamp(v_fire * 0.94 + v_glint * 0.35, 0.0, 1.0));
    float a = shape * v_alpha * mix(0.78, 0.98, v_fire);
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
  float morph = smoothstep(0.04, 0.94, u_bloom);
  float cy = cos(u_yaw), sy = sin(u_yaw);
  float cp = cos(u_pitch), sp = sin(u_pitch);

  vec3 r1 = vec3(a_pos.x * cy + a_pos.z * sy, a_pos.y, -a_pos.x * sy + a_pos.z * cy);
  vec3 r2 = vec3(r1.x, r1.y * cp - r1.z * sp, r1.y * sp + r1.z * cp);

  float camDist = mix(3.45, 3.05, morph);
  float z = camDist - r2.z;
  float persp = camDist / max(0.85, z);
  vec2 proj = r2.xy * persp;

  float aspect = u_res.x / max(1.0, u_res.y);
  float anchorHalfH = u_anchorNdc.w;
  float anchorHalfW = u_anchorNdc.z * aspect;
  float compactScale = min(anchorHalfW * 0.76, anchorHalfH * 0.86);
  vec2 compactNdc = u_anchorNdc.xy + vec2((proj.x * compactScale) / max(0.001, aspect), proj.y * compactScale);

  float fullScale = min(0.68, 0.74 * aspect / 1.15);
  vec2 fullNdc = vec2((proj.x * fullScale) / max(0.001, aspect), proj.y * fullScale);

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
  vec3 col = u_dark > 0.5 ? vec3(0.84, 0.92, 1.0) : vec3(0.12, 0.36, 0.86);
  float a = clamp(v_alpha, 0.0, 0.74);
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
  private fieldPosBuf: WebGLBuffer | null = null;
  private mindPosBuf: WebGLBuffer | null = null;
  private metaBuf: WebGLBuffer | null = null;
  private fireBuf: WebGLBuffer | null = null;
  private lineBuf: WebGLBuffer | null = null;

  private uGrain: Record<string, WebGLUniformLocation | null> = {};
  private uLine: Record<string, WebGLUniformLocation | null> = {};

  private geom: GrainGeometry = {
    count: 0,
    ids: [],
    idToIndex: new Map(),
    fieldPositions: new Float32Array(0),
    mindPositions: new Float32Array(0),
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
  private targetHover = 0;
  private hover = 0;
  private bloom = 0;
  private opacity = 1;
  private anchorRect: DustAnchorRect | null = null;

  private rafId = 0;
  private lastMs = 0;
  private startMs = performance.now();
  private stopped = false;
  private visible = true;
  private io: IntersectionObserver | null = null;
  private readonly onVisibility: () => void;

  constructor(canvas: HTMLCanvasElement, options: MindDustOptions) {
    this.canvas = canvas;
    this.dark = options.dark;
    this.working = Boolean(options.working);
    this.reducedMotion = Boolean(options.reducedMotion);
    this.fullscreen = Boolean(options.fullscreen);
    this.yaw = options.initialYaw ?? 0.42;
    this.pitch = options.initialPitch ?? 0.22;

    this.onVisibility = () => {
      if (this.stopped) return;
      if (this.isHidden()) {
        this.stopRaf();
      } else {
        this.wake();
      }
    };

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
      'u_hover',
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
    this.fieldPosBuf = gl.createBuffer();
    this.mindPosBuf = gl.createBuffer();
    this.metaBuf = gl.createBuffer();
    this.fireBuf = gl.createBuffer();

    gl.bindVertexArray(this.grainVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.fieldPosBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.mindPosBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.metaBuf);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.fireBuf);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 0, 0);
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

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibility);
    }
    if (!this.fullscreen && typeof IntersectionObserver !== 'undefined') {
      this.io = new IntersectionObserver(
        (entries) => {
          if (this.stopped) return;
          this.visible = entries[0]?.isIntersecting ?? true;
          if (this.visible) {
            this.wake();
          } else {
            this.stopRaf();
          }
        },
        { rootMargin: '80px' },
      );
      this.io.observe(canvas);
    }

    this.wake();
  }

  private isHidden(): boolean {
    return typeof document !== 'undefined' && document.hidden;
  }

  private shouldRun(): boolean {
    return !this.stopped && this.visible && !this.isHidden() && !this.reducedMotion;
  }

  private stopRaf(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private wake(): void {
    if (!this.shouldRun()) {
      this.stopRaf();
      return;
    }
    if (this.rafId) return;
    this.lastMs = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private drawStaticIfNeeded(): void {
    if (this.stopped || !this.supported || !this.visible || this.isHidden()) return;
    this.drawFrame();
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
    gl.bindBuffer(gl.ARRAY_BUFFER, this.fieldPosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, geom.fieldPositions, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.mindPosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, geom.mindPositions, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.metaBuf);
    gl.bufferData(gl.ARRAY_BUFFER, geom.meta, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.fireBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.fireLevel, gl.DYNAMIC_DRAW);

    if (this.reducedMotion) {
      this.drawStaticIfNeeded();
    } else {
      this.wake();
    }
  }

  setTheme(dark: boolean): void {
    if (this.dark === dark) return;
    this.dark = dark;
    if (this.reducedMotion) {
      this.drawStaticIfNeeded();
    } else {
      this.wake();
    }
  }

  setWorking(working: boolean): void {
    this.working = working;
    if (!this.reducedMotion) this.wake();
  }

  setReducedMotion(reduced: boolean): void {
    const next = Boolean(reduced);
    if (this.reducedMotion === next) return;
    this.reducedMotion = next;
    if (next) {
      this.stopRaf();
      this.targetYawOffset = 0;
      this.targetPitchOffset = 0;
      this.yawOffset = 0;
      this.pitchOffset = 0;
      this.targetHover = 0;
      this.hover = 0;
      this.filaments = [];
      this.drawStaticIfNeeded();
    } else {
      this.wake();
    }
  }

  setPointerParallax(nx: number, ny: number, hovering = true): void {
    if (this.reducedMotion) return;
    this.targetYawOffset = nx * 0.34;
    this.targetPitchOffset = ny * 0.22;
    this.targetHover = hovering ? 1 : 0;
    this.wake();
  }

  setBloom(bloom: number, opacity = 1, anchorRect?: DustAnchorRect | null): void {
    const nextBloom = Math.max(0, Math.min(1, bloom));
    const nextOpacity = Math.max(0, Math.min(1, opacity));
    const prevAnchor = this.anchorRect;
    const anchorChanged =
      anchorRect !== undefined &&
      (anchorRect?.left !== prevAnchor?.left ||
        anchorRect?.top !== prevAnchor?.top ||
        anchorRect?.width !== prevAnchor?.width ||
        anchorRect?.height !== prevAnchor?.height);
    const changed =
      Math.abs(nextBloom - this.bloom) > 1e-4 ||
      Math.abs(nextOpacity - this.opacity) > 1e-4 ||
      anchorChanged;

    this.bloom = nextBloom;
    this.opacity = nextOpacity;
    if (anchorRect !== undefined) {
      this.anchorRect = anchorRect;
    }

    if (this.reducedMotion) {
      if (changed) this.drawStaticIfNeeded();
    } else {
      this.wake();
    }
  }

  /** Ignites real recalled/kept engram grains + spreads light down real graph edges. */
  fireIds(ids: readonly string[], gain = 1): number {
    if (!ids.length || this.geom.count === 0) return 0;
    const now = performance.now();
    let matched = 0;

    if (this.reducedMotion) {
      for (let k = 0; k < ids.length; k++) {
        const idx = this.geom.idToIndex.get(ids[k]);
        if (idx === undefined) continue;
        matched += 1;
        this.fireLevel[idx] = Math.max(this.fireLevel[idx], gain * 0.72);
      }
      if (matched > 0 && this.gl && this.supported) {
        this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.fireBuf);
        this.gl.bufferSubData(this.gl.ARRAY_BUFFER, 0, this.fireLevel);
        this.drawStaticIfNeeded();
      }
      return matched;
    }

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
    if (matched > 0) this.wake();
    return matched;
  }

  seedActiveFires(fires: ReadonlyArray<{ id: string; level: number }>): void {
    const now = performance.now();
    let changed = false;
    for (const f of fires) {
      const idx = this.geom.idToIndex.get(f.id);
      if (idx === undefined) continue;
      this.fireLevel[idx] = f.level;
      this.firePeak[idx] = f.level;
      this.fireStart[idx] = this.reducedMotion ? -1 : now;
      changed = true;
    }
    if (changed && this.reducedMotion && this.gl && this.supported) {
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.fireBuf);
      this.gl.bufferSubData(this.gl.ARRAY_BUFFER, 0, this.fireLevel);
      this.drawStaticIfNeeded();
    } else if (changed) {
      this.wake();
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
    this.stopRaf();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibility);
    }
    this.io?.disconnect();
    this.io = null;
    const gl = this.gl;
    if (!gl) return;
    if (this.grainVao) gl.deleteVertexArray(this.grainVao);
    if (this.lineVao) gl.deleteVertexArray(this.lineVao);
    if (this.fieldPosBuf) gl.deleteBuffer(this.fieldPosBuf);
    if (this.mindPosBuf) gl.deleteBuffer(this.mindPosBuf);
    if (this.metaBuf) gl.deleteBuffer(this.metaBuf);
    if (this.fireBuf) gl.deleteBuffer(this.fireBuf);
    if (this.lineBuf) gl.deleteBuffer(this.lineBuf);
    if (this.grainProg) gl.deleteProgram(this.grainProg);
    if (this.lineProg) gl.deleteProgram(this.lineProg);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  private resizeIfNeeded(): { w: number; h: number; dpr: number } {
    // Supersample compact sand sculpture to >=2.5× (up to 3.25×) for 5K optical precision
    const rawDpr = window.devicePixelRatio || 1;
    const dpr = this.fullscreen
      ? Math.max(2, Math.min(3, rawDpr))
      : Math.max(2.5, Math.min(3.25, rawDpr * 1.25));
    const cssW = this.fullscreen ? window.innerWidth : this.canvas.clientWidth || 128;
    const cssH = this.fullscreen ? window.innerHeight : this.canvas.clientHeight || 66;
    const pw = Math.max(2, Math.round(cssW * dpr));
    const ph = Math.max(2, Math.round(cssH * dpr));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    return { w: cssW, h: cssH, dpr };
  }

  private loop = (): void => {
    this.rafId = 0;
    if (!this.shouldRun()) return;
    this.drawFrame();
    if (this.shouldRun()) {
      this.rafId = requestAnimationFrame(this.loop);
    }
  };

  private drawFrame(): void {
    const gl = this.gl;
    if (!gl || !this.grainProg || !this.lineProg || this.geom.count === 0) return;

    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastMs) / 1000));
    this.lastMs = now;

    if (!this.reducedMotion) {
      const spin = this.working ? 0.12 : 0.058;
      this.yaw += dt * spin;
    }
    const follow = 1 - Math.exp(-7.2 * dt);
    this.yawOffset += (this.targetYawOffset - this.yawOffset) * follow;
    this.pitchOffset += (this.targetPitchOffset - this.pitchOffset) * follow;
    this.hover += (this.targetHover - this.hover) * follow;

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
    const elapsedSec = this.reducedMotion ? 0 : (now - this.startMs) / 1000;
    const bloomVal = this.fullscreen ? this.bloom : 0;
    const morphT = Math.max(0, Math.min(1, (bloomVal - 0.04) / 0.9));
    const morph = morphT * morphT * (3 - 2 * morphT);

    // 1. Draw active firing filaments matching the exact interpolated 3D grain coordinates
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
        this.lineScratch[writeIdx++] =
          this.geom.fieldPositions[si] * (1 - morph) + this.geom.mindPositions[si] * morph;
        this.lineScratch[writeIdx++] =
          this.geom.fieldPositions[si + 1] * (1 - morph) + this.geom.mindPositions[si + 1] * morph;
        this.lineScratch[writeIdx++] =
          this.geom.fieldPositions[si + 2] * (1 - morph) + this.geom.mindPositions[si + 2] * morph;
        this.lineScratch[writeIdx++] = alpha;

        this.lineScratch[writeIdx++] =
          this.geom.fieldPositions[ti] * (1 - morph) + this.geom.mindPositions[ti] * morph;
        this.lineScratch[writeIdx++] =
          this.geom.fieldPositions[ti + 1] * (1 - morph) + this.geom.mindPositions[ti + 1] * morph;
        this.lineScratch[writeIdx++] =
          this.geom.fieldPositions[ti + 2] * (1 - morph) + this.geom.mindPositions[ti + 2] * morph;
        this.lineScratch[writeIdx++] = alpha * 0.65;
      }
      this.filaments = nextFilaments;

      const vertexCount = writeIdx / 4;
      if (vertexCount >= 2) {
        gl.useProgram(this.lineProg);
        gl.uniform2f(this.uLine.u_res, w, h);
        gl.uniform1f(this.uLine.u_yaw, effYaw);
        gl.uniform1f(this.uLine.u_pitch, effPitch);
        gl.uniform1f(this.uLine.u_bloom, bloomVal);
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
      n > 180
        ? Math.max(0.46, Math.min(1, Math.pow(280 / n, this.dark ? 0.25 : 0.22)))
        : 1;

    gl.useProgram(this.grainProg);
    gl.uniform2f(this.uGrain.u_res, w, h);
    gl.uniform1f(this.uGrain.u_dpr, dpr);
    gl.uniform1f(this.uGrain.u_time, elapsedSec);
    gl.uniform1f(this.uGrain.u_yaw, effYaw);
    gl.uniform1f(this.uGrain.u_pitch, effPitch);
    gl.uniform1f(this.uGrain.u_working, this.working ? 1 : 0);
    gl.uniform1f(this.uGrain.u_hover, this.fullscreen ? 0 : this.hover);
    gl.uniform1f(this.uGrain.u_bloom, bloomVal);
    gl.uniform4f(this.uGrain.u_anchorNdc, ax, ay, aw, ah);
    gl.uniform1f(this.uGrain.u_dark, this.dark ? 1 : 0);
    gl.uniform1f(this.uGrain.u_opacity, this.opacity);
    gl.uniform1f(this.uGrain.u_density, densityGain);

    gl.bindVertexArray(this.grainVao);
    gl.drawArrays(gl.POINTS, 0, this.geom.count);
    gl.bindVertexArray(null);
  }
}
