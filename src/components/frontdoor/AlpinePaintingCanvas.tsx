import { useEffect, useRef, useState } from 'react';
import silentPeaksNightUrl from '@/assets/frontdoor/silent-peaks-night.jpg';
import silentPeaksMaskUrl from '@/assets/frontdoor/silent-peaks-mask.png';
import silentPeaksFlowUrl from '@/assets/frontdoor/silent-peaks-flow.png';
import silentPeaksBaseUrl from '@/assets/frontdoor/silent-peaks-base.jpg';
import paleAlpineMistUrl from '@/assets/frontdoor/pale-alpine-mist.jpg';
import paleAlpineMaskUrl from '@/assets/frontdoor/pale-alpine-mask.png';
import paleAlpineFlowUrl from '@/assets/frontdoor/pale-alpine-flow.png';
import paleAlpineBaseUrl from '@/assets/frontdoor/pale-alpine-base.jpg';

export type PaintingStageState = 'idle' | 'focus' | 'auth' | 'handoff';

export interface AlpinePaintingCanvasProps {
  /** Gently eases pace and softly deepens contrast when typing, signing in, or entering chat. */
  state?: PaintingStageState;
  /** `full` for the public front door; `subtle` for onboarding and secondary auth sheets. */
  intensity?: 'full' | 'subtle';
  className?: string;
}

interface ThemeSample {
  dark: boolean;
  floor: [number, number, number];
}

interface SimTarget {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
}

const SIM_W = 512;
const SIM_H = 288;
/** Fixed simulation cadence (seconds of virtual time per advection step, tuned for CFL ~ 0.45). */
const STEP_SEC = 0.26;
/** Pre-warm steps so coherent feathered drainage plumes fill the valleys on frame one. */
const PREWARM_STEPS = 115;

const VERT_SRC = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

// Shared 16-bit RG/BA packing helpers (full 65,535-level density precision in WebGL1 UNSIGNED_BYTE
// framebuffers so ultra-slow timelapse drainage never quantizes or stalls on any GPU/Safari).
const SHARED_GLSL = `
precision highp float;

const vec2 SIM_SIZE = vec2(${SIM_W.toFixed(1)}, ${SIM_H.toFixed(1)});
const vec2 SIM_TEXEL = 1.0 / SIM_SIZE;

// Peak drift speeds in normalized texture units per second (at 1440x900: ~2 px/s in the distant
// saddle, ~3.9 px/s mid-basin, ~5.4 px/s closest foothills — calm meditative timelapse pace).
const float NIGHT_FLOW_SPEED = 0.0044;
const float DAY_FLOW_SPEED = 0.0042;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.53);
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

float fbm4(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.02 + vec2(13.7, 19.3);
    a *= 0.5;
  }
  return v;
}

float decode16(vec2 gb) {
  return clamp(gb.x + gb.y / 255.0, 0.0, 1.0);
}

vec2 encode16(float v) {
  float c = clamp(v, 0.0, 1.0);
  float hi = floor(c * 255.0) / 255.0;
  float lo = clamp((c - hi) * 255.0, 0.0, 1.0);
  return vec2(hi, lo);
}

vec2 unpackBoth(vec4 px) {
  return vec2(decode16(px.rg), decode16(px.ba));
}

vec4 packBoth(vec2 d) {
  return vec4(encode16(d.x), encode16(d.y));
}

// Manual bilinear decode for packed 16-bit dual-channel density textures (image-space top-down UV).
vec2 sampleSim(sampler2D simTex, vec2 p) {
  vec2 clamped = clamp(p, SIM_TEXEL * 0.5, 1.0 - SIM_TEXEL * 0.5);
  vec2 st = clamped * SIM_SIZE - 0.5;
  vec2 i = floor(st);
  vec2 f = fract(st);
  vec2 uv00 = (i + vec2(0.5, 0.5)) * SIM_TEXEL;
  vec2 uv10 = (i + vec2(1.5, 0.5)) * SIM_TEXEL;
  vec2 uv01 = (i + vec2(0.5, 1.5)) * SIM_TEXEL;
  vec2 uv11 = (i + vec2(1.5, 1.5)) * SIM_TEXEL;
  // Convert top-down image UV to WebGL FBO texture y-up coordinate.
  uv00.y = 1.0 - uv00.y;
  uv10.y = 1.0 - uv10.y;
  uv01.y = 1.0 - uv01.y;
  uv11.y = 1.0 - uv11.y;
  vec2 d00 = unpackBoth(texture2D(simTex, uv00));
  vec2 d10 = unpackBoth(texture2D(simTex, uv10));
  vec2 d01 = unpackBoth(texture2D(simTex, uv01));
  vec2 d11 = unpackBoth(texture2D(simTex, uv11));
  return mix(mix(d00, d10, f.x), mix(d01, d11, f.x), f.y);
}

void sampleSimBounds(sampler2D simTex, vec2 p, out vec2 dMin, out vec2 dMax) {
  vec2 clamped = clamp(p, SIM_TEXEL * 0.5, 1.0 - SIM_TEXEL * 0.5);
  vec2 st = clamped * SIM_SIZE - 0.5;
  vec2 i = floor(st);
  vec2 uv00 = (i + vec2(0.5, 0.5)) * SIM_TEXEL;
  vec2 uv10 = (i + vec2(1.5, 0.5)) * SIM_TEXEL;
  vec2 uv01 = (i + vec2(0.5, 1.5)) * SIM_TEXEL;
  vec2 uv11 = (i + vec2(1.5, 1.5)) * SIM_TEXEL;
  uv00.y = 1.0 - uv00.y;
  uv10.y = 1.0 - uv10.y;
  uv01.y = 1.0 - uv01.y;
  uv11.y = 1.0 - uv11.y;
  vec2 d00 = unpackBoth(texture2D(simTex, uv00));
  vec2 d10 = unpackBoth(texture2D(simTex, uv10));
  vec2 d01 = unpackBoth(texture2D(simTex, uv01));
  vec2 d11 = unpackBoth(texture2D(simTex, uv11));
  dMin = min(min(d00, d10), min(d01, d11));
  dMax = max(max(d00, d10), max(d01, d11));
}

// Slowly evolving divergence-free eddy stream function (analytic curl in valleyVelocity).
float eddyPsi(vec2 p, float t, float seedOffset) {
  vec2 q = vec2(p.x * 16.0, (p.y - 0.72) * 28.0);
  return fbm4(q + vec2(seedOffset - t * 0.014, t * 0.011));
}

// Harmonic valley current (solved tangent to every ridge and damped near walls) plus a weak
// analytic curl eddy scaled by interior^2 so streamlines stay parallel to rocky shorelines.
vec2 valleyVelocity(sampler2D flowTex, vec2 p, float t, float baseSpeed, float seedOffset) {
  vec3 fs = texture2D(flowTex, clamp(p, vec2(0.001), vec2(0.999))).rgb;
  vec2 base = (fs.rg * 2.0 - 1.0);
  float spd = length(base);
  if (spd < 0.004) return vec2(0.0);
  float interior = fs.b;
  float eps = 0.007;
  float pN = eddyPsi(p + vec2(0.0, eps), t, seedOffset);
  float pS = eddyPsi(p - vec2(0.0, eps), t, seedOffset);
  float pE = eddyPsi(p + vec2(eps, 0.0), t, seedOffset);
  float pW = eddyPsi(p - vec2(eps, 0.0), t, seedOffset);
  vec2 curl = vec2(pN - pS, -(pE - pW)) / (2.0 * eps);
  // Keep curl gentle and physically sub-dominant so heavy cold air drains continuously without churning.
  vec2 combined = base + curl * (0.042 * interior * interior * spd);
  // Multiply vy by 16/9 because texture UV space is stretched horizontally relative to square physics cells.
  return vec2(combined.x, combined.y * (16.0 / 9.0)) * baseSpeed;
}

vec2 traceRK2(sampler2D flowTex, vec2 p, float dt, float t, float baseSpeed, float seedOffset) {
  vec2 v1 = valleyVelocity(flowTex, p, t, baseSpeed, seedOffset);
  vec2 mid = clamp(p - v1 * (dt * 0.5), vec2(0.001), vec2(0.999));
  vec2 v2 = valleyVelocity(flowTex, mid, t, baseSpeed, seedOffset);
  return clamp(p - v2 * dt, vec2(0.001), vec2(0.999));
}

float naturalPlumeField(vec2 p, float t, float seedOffset, bool isDay) {
  // Multi-scale stratified alpine fog cells: broad heavy banks, medium curling rolls,
  // and delicate feathered wisps — all advected together as one coherent body of cold air.
  float depthScale = mix(1.42, 0.86, smoothstep(0.77, 0.99, p.y));
  vec2 q = isDay
    ? vec2((p.x - 0.5) * 7.8 * depthScale - t * 0.014, (p.y - 0.74) * 24.0 * depthScale)
    : vec2((p.x - 0.5) * 7.6 * depthScale, (p.y - 0.74) * 26.5 * depthScale - t * 0.022);
  vec2 warp = vec2(
    fbm4(q * 0.56 + vec2(seedOffset + 1.9, t * 0.011)) - 0.5,
    fbm4(q * 0.56 + vec2(seedOffset + 7.4, -t * 0.009)) - 0.5
  );
  vec2 qw = q + warp * 1.15;
  float broad = fbm4(qw * 0.82);
  float roll = fbm4(qw * 1.85 - warp * 0.50 + vec2(4.2, seedOffset));
  float wisp = fbm4(qw * 3.55 + warp * 0.38 + vec2(9.6, seedOffset * 1.7));
  float density = broad * 0.54 + roll * 0.30 + wisp * 0.16;
  return smoothstep(0.24, 0.79, density);
}
`;

// Pass 0: seed initial organic density so pre-warm immediately shapes rich curved filaments.
const SEED_FRAG_SRC = `
${SHARED_GLSL}
varying vec2 vUv;
void main() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y);
  float nightD = naturalPlumeField(p, 0.0, 1.3, false);
  float dayD = naturalPlumeField(p, 0.0, 9.7, true);
  gl_FragColor = packBoth(vec2(nightD, dayD));
}
`;

// Pass 1 & 2: RK2 semi-Lagrangian advection (sign +1 = backward trace, -1 = reverse trace for MacCormack).
const ADVECT_FRAG_SRC = `
${SHARED_GLSL}
varying vec2 vUv;
uniform sampler2D uSrc;
uniform sampler2D uNightFlow;
uniform sampler2D uDayFlow;
uniform float uDt;
uniform float uTime;

void main() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y);
  if (p.y < 0.72) {
    gl_FragColor = packBoth(vec2(0.5, 0.5));
    return;
  }
  vec2 pn = traceRK2(uNightFlow, p, uDt, uTime, NIGHT_FLOW_SPEED, 2.1);
  vec2 pd = traceRK2(uDayFlow, p, uDt, uTime, DAY_FLOW_SPEED, 11.4);
  float nightD = sampleSim(uSrc, pn).x;
  float dayD = sampleSim(uSrc, pd).y;
  gl_FragColor = packBoth(vec2(nightD, dayD));
}
`;

// Pass 3: clamped MacCormack correction + gentle physical boundary vapor inflow & cooling equilibrium.
const CORRECT_FRAG_SRC = `
${SHARED_GLSL}
varying vec2 vUv;
uniform sampler2D uOrig;
uniform sampler2D uFwd;
uniform sampler2D uBwd;
uniform sampler2D uNightFlow;
uniform sampler2D uDayFlow;
uniform float uDt;
uniform float uTime;

void main() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y);
  if (p.y < 0.72) {
    gl_FragColor = packBoth(vec2(0.5, 0.5));
    return;
  }

  vec2 orig = sampleSim(uOrig, p);
  vec2 fwd = sampleSim(uFwd, p);
  vec2 bwd = sampleSim(uBwd, p);
  vec2 corr = fwd + 0.5 * (orig - bwd);

  // Clamp strictly to departure-cell min/max neighborhood so MacCormack stays unconditionally smooth.
  vec2 pn = traceRK2(uNightFlow, p, uDt, uTime, NIGHT_FLOW_SPEED, 2.1);
  vec2 pd = traceRK2(uDayFlow, p, uDt, uTime, DAY_FLOW_SPEED, 11.4);
  vec2 nMin, nMax, dMin, dMax;
  sampleSimBounds(uOrig, pn, nMin, nMax);
  sampleSimBounds(uOrig, pd, dMin, dMax);
  float nightD = clamp(corr.x, nMin.x, nMax.x);
  float dayD = clamp(corr.y, dMin.y, dMax.y);

  // Whisper-light turbulent diffusion keeps edges painterly without flattening delicate wisps.
  float nLap = 0.25 * (
    sampleSim(uFwd, p + vec2(SIM_TEXEL.x, 0.0)).x +
    sampleSim(uFwd, p - vec2(SIM_TEXEL.x, 0.0)).x +
    sampleSim(uFwd, p + vec2(0.0, SIM_TEXEL.y)).x +
    sampleSim(uFwd, p - vec2(0.0, SIM_TEXEL.y)).x
  );
  float dLap = 0.25 * (
    sampleSim(uFwd, p + vec2(SIM_TEXEL.x, 0.0)).y +
    sampleSim(uFwd, p - vec2(SIM_TEXEL.x, 0.0)).y +
    sampleSim(uFwd, p + vec2(0.0, SIM_TEXEL.y)).y +
    sampleSim(uFwd, p - vec2(0.0, SIM_TEXEL.y)).y
  );
  nightD = mix(nightD, nLap, 0.0035);
  dayD = mix(dayD, dLap, 0.0035);

  // Continuous upstream saddle inflow for Silent Peaks plus gentle cooling condensation memory
  // so distinct coherent cloud layers travel far down the amphitheater while staying sculpted.
  float nightSource = naturalPlumeField(p, uTime, 1.3, false);
  float nightPassIn = smoothstep(0.818, 0.768, p.y) * smoothstep(0.30, 0.06, abs(p.x - 0.50));
  float nightLeftFeed = smoothstep(0.895, 0.945, p.y) * smoothstep(0.14, 0.02, abs(p.x - 0.44)) * 0.045;
  float nightInterior = texture2D(uNightFlow, p).b;
  float nightWallReset = (1.0 - smoothstep(0.0, 0.07, nightInterior)) * 0.12;
  float nightRelax = clamp(0.011 + nightPassIn * 0.24 + nightLeftFeed + nightWallReset, 0.0, 0.34);
  nightD = mix(nightD, nightSource, nightRelax);

  // Continuous upstream left-valley inflow for Pale Alpine Mist.
  float daySource = naturalPlumeField(p, uTime, 9.7, true);
  float dayLeftIn = smoothstep(0.28, 0.14, p.x) * smoothstep(0.76, 0.84, p.y);
  float dayMidPassIn = smoothstep(0.36, 0.26, p.x) * smoothstep(0.835, 0.785, p.y);
  float dayInterior = texture2D(uDayFlow, p).b;
  float dayWallReset = (1.0 - smoothstep(0.0, 0.07, dayInterior)) * 0.12;
  float dayRelax = clamp(0.010 + max(dayLeftIn, dayMidPassIn) * 0.22 + dayWallReset, 0.0, 0.32);
  dayD = mix(dayD, daySource, dayRelax);

  gl_FragColor = packBoth(vec2(nightD, dayD));
}
`;

// Pass 4: locked-camera museum print compositor with flow-compensated sub-frame interpolation,
// directional backlighting inside the real mountain valleys, and serene twinkling sky stars.
const DISPLAY_FRAG_SRC = `
${SHARED_GLSL}
varying vec2 vUv;

uniform sampler2D uNightTex;
uniform sampler2D uNightMask;
uniform sampler2D uNightFlow;
uniform sampler2D uNightBase;
uniform sampler2D uDayTex;
uniform sampler2D uDayMask;
uniform sampler2D uDayFlow;
uniform sampler2D uDayBase;
uniform sampler2D uSimPrev;
uniform sampler2D uSimCurr;
uniform vec2 uRes;
uniform vec2 uTexRes;
uniform float uTime;
uniform float uAlpha;
uniform float uStepDt;
uniform float uLightMix;
uniform float uVeil;
uniform float uReduced;
uniform vec3 uFloor;

vec2 lockedCoverUv(vec2 uvTopDown, vec2 viewRes, vec2 texRes) {
  float viewAspect = viewRes.x / max(1.0, viewRes.y);
  float texAspect = texRes.x / max(1.0, texRes.y);
  float anchorY = mix(0.64, 0.54, smoothstep(0.7, 1.45, viewAspect));
  vec2 anchor = vec2(0.5, anchorY);
  vec2 scale = viewAspect > texAspect
    ? vec2(1.0, texAspect / viewAspect)
    : vec2(viewAspect / texAspect, 1.0);
  return clamp((uvTopDown - anchor) * scale + anchor, vec2(0.001), vec2(0.999));
}

// Flow-compensated bilinear sampling across consecutive fixed-rate 512x288 advection frames
// preserves fine feathered vapor curls while sliding smoothly at 60/120Hz.
float sampleFluidSoft(vec2 p, vec2 vel, bool isDay) {
  float a = uReduced > 0.5 ? 1.0 : clamp(uAlpha, 0.0, 1.0);
  vec2 pPrev = p - vel * (a * uStepDt);
  vec2 pCurr = p + vel * ((1.0 - a) * uStepDt);
  vec2 blended = mix(sampleSim(uSimPrev, pPrev), sampleSim(uSimCurr, pCurr), a);
  return isDay ? blended.y : blended.x;
}

// Unhurried winter-night optical scintillation pinned directly to each detected painted star.
vec3 applyPaintedStar(
  vec3 col,
  vec2 p,
  float texAspect,
  vec2 center,
  float strength,
  float seed,
  float t,
  float motion,
  float skyMask
) {
  vec2 delta = p - center;
  if (abs(delta.x) > 0.015 || abs(delta.y) > 0.026 || skyMask < 0.5) {
    return col;
  }

  vec2 metric = vec2(delta.x * texAspect, delta.y);
  float dist = length(metric);

  float f1 = 0.36 + fract(seed * 1.37) * 0.32;
  float f2 = 0.84 + fract(seed * 2.91) * 0.54;
  float f3 = 1.62 + fract(seed * 5.23) * 0.76;
  float wave =
    0.50 * sin(t * f1 + seed * 19.7) +
    0.32 * sin(t * f2 + seed * 43.3) +
    0.18 * sin(t * f3 + seed * 71.9);
  float norm = wave * 0.5 + 0.5;
  float glint = pow(clamp(norm, 0.0, 1.0), 3.6);
  float dipFactor = mix(1.0, 0.68 + 0.32 * norm, motion);
  float lift = mix(0.0, glint * (0.14 + 0.24 * strength), motion);

  float coreRad = 0.00185 + 0.00095 * strength;
  float coreMask = smoothstep(coreRad * 2.0, coreRad * 0.25, dist);

  vec2 ring = vec2(4.2) / uTexRes;
  vec3 localSky = 0.25 * (
    texture2D(uNightTex, center + vec2(ring.x, 0.0)).rgb +
    texture2D(uNightTex, center - vec2(ring.x, 0.0)).rgb +
    texture2D(uNightTex, center + vec2(0.0, ring.y)).rgb +
    texture2D(uNightTex, center - vec2(0.0, ring.y)).rgb
  );

  vec3 dimmed = mix(localSky, col, dipFactor);
  vec3 outCol = mix(col, dimmed, coreMask * (0.64 + 0.26 * strength));

  float tightPin = smoothstep(coreRad * 1.12, 0.00018, dist);
  float airHalo = exp(-dist * dist / (2.0 * pow(0.0026 + 0.0020 * strength, 2.0)));
  vec3 starTint = mix(vec3(0.91, 0.93, 0.98), vec3(0.97, 0.95, 0.91), fract(seed * 3.7) * 0.32);
  outCol += starTint * (tightPin * 0.80 + airHalo * 0.22) * lift * skyMask;

  return outCol;
}

float subtleFieldStars(vec2 p, float texAspect, float t, float motion, float skyMask) {
  float upper = skyMask * smoothstep(0.56, 0.14, p.y) * smoothstep(0.02, 0.08, p.y);
  if (upper <= 0.001) return 0.0;

  float wordmarkQuiet = smoothstep(0.09, 0.25, length((p - vec2(0.50, 0.39)) * vec2(1.0, 2.1)));
  vec2 grid = vec2(24.0, 10.0);
  vec2 id = floor(p * grid);
  vec2 f = fract(p * grid);

  float seed = hash21(id + vec2(14.3, 27.9));
  if (seed < 0.922) return 0.0;

  vec2 pos = vec2(
    0.20 + 0.60 * hash21(id + vec2(5.1, 41.2)),
    0.20 + 0.60 * hash21(id + vec2(63.4, 8.7))
  );
  vec2 d = (f - pos) / grid * vec2(texAspect, 1.0);
  float dist = length(d);
  float pin = smoothstep(0.0016, 0.00022, dist);
  float halo = smoothstep(0.0042, 0.0005, dist) * 0.12;

  float rate = 0.28 + fract(seed * 19.1) * 0.42;
  float rate2 = 0.74 + fract(seed * 37.7) * 0.56;
  float pulse = 0.5 + 0.5 * (0.65 * sin(t * rate + seed * 53.0) + 0.35 * sin(t * rate2 + seed * 17.0));
  float twinkle = mix(0.24, pow(pulse, 2.8), motion);
  float mag = 0.12 + 0.18 * fract(seed * 61.3);

  return (pin + halo) * mag * twinkle * upper * wordmarkQuiet;
}

// Extract tiny stationary painted canvas-weave grain so moving mist feels bathed in the same oil linen.
vec3 canvasWeave(sampler2D photoTex, vec2 p, vec3 baseCol) {
  vec2 px = vec2(1.6) / uTexRes;
  vec3 avg = 0.25 * (
    texture2D(photoTex, p + vec2(px.x, 0.0)).rgb +
    texture2D(photoTex, p - vec2(px.x, 0.0)).rgb +
    texture2D(photoTex, p + vec2(0.0, px.y)).rgb +
    texture2D(photoTex, p - vec2(0.0, px.y)).rgb
  );
  return clamp(baseCol - avg, vec3(-0.025), vec3(0.025));
}

void main() {
  vec2 uvTop = vec2(vUv.x, 1.0 - vUv.y);
  float motion = 1.0 - uReduced;
  float t = uTime;
  float texAspect = uTexRes.x / max(1.0, uTexRes.y);
  vec2 p = lockedCoverUv(uvTop, uRes, uTexRes);

  vec3 nightBase = texture2D(uNightTex, p).rgb;
  vec3 dayBase = texture2D(uDayTex, p).rgb;
  vec3 nightCol = nightBase;
  vec3 dayCol = dayBase;

  // --- Silent Peaks Under Starlight ---
  if (uLightMix < 0.999) {
    vec3 mask = texture2D(uNightMask, p).rgb;
    float mSky = mask.r;
    float mFar = smoothstep(0.10, 0.72, mask.g);
    float mNear = smoothstep(0.08, 0.68, mask.b);
    float mFog = clamp(max(mFar, mNear) + 0.28 * min(mFar, mNear), 0.0, 1.0);

    // 1. Barely perceptible high-altitude gauze drifting slowly eastward strictly behind the peaks.
    if (mSky > 0.005) {
      float skyHorizonBand = smoothstep(0.24, 0.68, p.y) * smoothstep(0.81, 0.71, p.y);
      float ceilZ = 1.0 / max(0.28, 0.94 - p.y);
      vec2 skyPlane = vec2((p.x - 0.5) * ceilZ * 0.88, ceilZ * 0.38);
      float veilWarp = fbm4(skyPlane * 0.58 + vec2(-t * 0.009, 1.4));
      float cirrus = fbm4(skyPlane * vec2(0.76, 1.02) + vec2(-t * 0.017 + veilWarp * 0.55, 3.2));
      float cirrusSoft = smoothstep(0.36, 0.82, cirrus);
      float centerGlow = 0.50 + 0.50 * smoothstep(0.62, 0.06, abs(p.x - 0.48));
      nightCol += vec3(0.036, 0.038, 0.042) * (cirrusSoft - 0.40) * skyHorizonBand * centerGlow * mSky;
    }

    // 2. 27 real painted upper-sky stars softly twinkling in crisp locked mountain air.
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.22027, 0.22009), 1.00, 0.11, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.07955, 0.22802), 0.96, 0.23, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.82213, 0.12207), 0.95, 0.37, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.82005, 0.32603), 0.91, 0.51, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.32958, 0.39114), 0.82, 0.64, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.12546, 0.08494), 0.80, 0.78, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.63104, 0.11707), 0.74, 0.92, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.72293, 0.50406), 0.72, 1.07, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.98182, 0.04401), 0.58, 1.19, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.69621, 0.28521), 0.55, 1.33, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.78037, 0.18760), 0.54, 1.46, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.33863, 0.18183), 0.45, 1.61, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.64607, 0.14837), 0.41, 1.74, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.59272, 0.38431), 0.40, 1.88, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.86702, 0.02799), 0.38, 2.03, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.69096, 0.04011), 0.36, 2.17, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.65596, 0.41834), 0.34, 2.31, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.15411, 0.34272), 0.30, 2.45, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.48747, 0.18420), 0.28, 2.59, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.94898, 0.30875), 0.26, 2.73, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.79497, 0.24174), 0.25, 2.87, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.91761, 0.04476), 0.22, 3.01, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.50437, 0.23754), 0.22, 3.16, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.94838, 0.19947), 0.21, 3.29, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.55455, 0.07892), 0.19, 3.58, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.44537, 0.13991), 0.19, 3.72, t, motion, mSky);
    nightCol = applyPaintedStar(nightCol, p, texAspect, vec2(0.33279, 0.12100), 0.18, 3.86, t, motion, mSky);
    nightCol += vec3(0.89, 0.92, 0.96) * subtleFieldStars(p, texAspect, t, motion, mSky);

    // 3. Real continuous gravity-current valley fog draining slowly along solved canyon streamlines.
    if (mFog > 0.005) {
      float interior = texture2D(uNightFlow, p).b;
      vec2 vel = valleyVelocity(uNightFlow, p, t, NIGHT_FLOW_SPEED, 2.1);
      float rho = sampleFluidSoft(p, vel, false);

      // Soft multiple-scattering diffusion + subtle backlighting from the glowing distant pass
      // so the fog reads as suspended, hazy alpine vapor rather than high-contrast liquid/milk.
      vec2 toPass = normalize(vec2((0.49 - p.x) * 0.55, 0.72 - p.y));
      vec2 stepLight = vec2(toPass.x * 0.0075, toPass.y * 0.0105);
      float rhoLit = sampleFluidSoft(p + stepLight, vel, false);
      float selfLit = clamp((rho - rhoLit) * 1.65 + 0.50, 0.0, 1.0);

      vec3 eqBase = texture2D(uNightBase, p).rgb;
      float featherEdge = smoothstep(0.06, 0.78, mFog);
      float replaceW = featherEdge * (0.48 + 0.42 * smoothstep(0.0, 0.48, interior));
      vec3 valleyCanvas = mix(nightCol, eqBase, replaceW);

      float depthPresence = mix(0.82, 1.04, smoothstep(0.78, 0.97, p.y));
      vec3 hollowTone = eqBase * 0.68;
      vec3 crestTone = mix(eqBase * 1.40, vec3(0.56, 0.58, 0.62), 0.34);
      float scatter = clamp(rho * 0.76 + selfLit * 0.24, 0.0, 1.0);
      vec3 shadedMist = mix(hollowTone, crestTone, scatter);

      float rim = smoothstep(0.56, 0.88, selfLit) * smoothstep(0.38, 0.82, rho);
      shadedMist += vec3(0.032, 0.034, 0.038) * rim * depthPresence;
      shadedMist += canvasWeave(uNightTex, p, nightBase) * 0.52;

      float fogMix = featherEdge * clamp(0.84 * depthPresence, 0.0, 0.92);
      nightCol = mix(valleyCanvas, shadedMist, fogMix);
    }

    float centerPad = exp(-pow((uvTop.x - 0.5) / 0.38, 2.0) - pow((uvTop.y - 0.43) / 0.25, 2.0));
    float topEdge = smoothstep(0.22, 0.0, uvTop.y);
    float sideEdge = smoothstep(0.36, 0.86, length((uvTop - vec2(0.5, 0.60)) * vec2(1.05, 0.95)));
    float valleyClear = mix(1.0, 0.38, smoothstep(0.72, 0.92, uvTop.y));
    float darkScrim = clamp(uVeil + centerPad * 0.15 + topEdge * 0.24 + sideEdge * 0.22 * valleyClear, 0.0, 0.94);
    nightCol = mix(nightCol, uFloor, darkScrim);
  }

  // --- Pale Alpine Mist (Paper, Alabaster, Studio Paper) ---
  if (uLightMix > 0.001) {
    vec3 mask = texture2D(uDayMask, p).rgb;
    float mSky = mask.r;
    float mFar = smoothstep(0.10, 0.72, mask.g);
    float mNear = smoothstep(0.08, 0.68, mask.b);
    float mFog = clamp(max(mFar, mNear) + 0.28 * min(mFar, mNear), 0.0, 1.0);

    // 1. Barely perceptible high translucent dawn overcast shifting behind the furthest ridge crest.
    if (mSky > 0.005) {
      float skyBand = smoothstep(0.16, 0.68, p.y);
      float ceilZ = 1.0 / max(0.28, 0.95 - p.y);
      vec2 skyPlane = vec2((p.x - 0.5) * ceilZ * 0.86, ceilZ * 0.38);
      float sw = fbm4(skyPlane * 0.54 + vec2(-t * 0.008, 2.7));
      float haze = fbm4(skyPlane * vec2(0.70, 0.98) + vec2(-t * 0.015 + sw * 0.52, 0.9));
      dayCol += vec3(0.030, 0.029, 0.026) * (haze - 0.48) * skyBand * mSky;
    }

    // 2. Real continuous laminar morning inversion gliding left-to-right around the rolling foothills.
    if (mFog > 0.005) {
      float interior = texture2D(uDayFlow, p).b;
      vec2 vel = valleyVelocity(uDayFlow, p, t, DAY_FLOW_SPEED, 11.4);
      float rho = sampleFluidSoft(p, vel, true);

      float rhoLit = sampleFluidSoft(p + vec2(-0.003, -0.010), vel, true);
      float selfLit = clamp((rho - rhoLit) * 1.48 + 0.52, 0.0, 1.0);

      vec3 eqBase = texture2D(uDayBase, p).rgb;
      float featherEdge = smoothstep(0.08, 0.86, mFog) * smoothstep(0.0, 0.40, interior + mFog * 0.40);
      float replaceW = featherEdge * (0.48 + 0.40 * smoothstep(0.0, 0.48, interior));
      vec3 valleyCanvas = mix(dayCol, eqBase, replaceW);

      float depthPresence = mix(0.82, 1.04, smoothstep(0.78, 0.97, p.y));
      vec3 bellyTone = mix(eqBase * 0.915, vec3(0.766, 0.754, 0.732), 0.28);
      vec3 crestTone = mix(vec3(0.978, 0.974, 0.964), uFloor, 0.30);
      float scatter = clamp(rho * 0.76 + selfLit * 0.24, 0.0, 1.0);
      vec3 shadedMist = mix(bellyTone, crestTone, scatter);
      shadedMist += canvasWeave(uDayTex, p, dayBase) * 0.48;

      float fogMix = featherEdge * clamp(0.80 * depthPresence, 0.0, 0.88);
      dayCol = mix(valleyCanvas, shadedMist, fogMix);
    }

    float paperMatch = smoothstep(0.80, 0.20, p.y) * 0.34;
    float centerPad = exp(-pow((uvTop.x - 0.5) / 0.42, 2.0) - pow((uvTop.y - 0.44) / 0.27, 2.0)) * 0.14;
    float lightScrim = clamp(uVeil + paperMatch + centerPad, 0.0, 0.94);
    dayCol = mix(dayCol, uFloor, lightScrim);
  }

  vec3 color = mix(nightCol, dayCol, uLightMix);

  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  color += (ign - 0.5) * (1.4 / 255.0);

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

function createProgram(gl: WebGLRenderingContext, vertSrc: string, fragSrc: string): WebGLProgram | null {
  const vert = gl.createShader(gl.VERTEX_SHADER);
  const frag = gl.createShader(gl.FRAGMENT_SHADER);
  if (!vert || !frag) {
    if (vert) gl.deleteShader(vert);
    if (frag) gl.deleteShader(frag);
    return null;
  }
  gl.shaderSource(vert, vertSrc);
  gl.compileShader(vert);
  gl.shaderSource(frag, fragSrc);
  gl.compileShader(frag);
  if (!gl.getShaderParameter(vert, gl.COMPILE_STATUS) || !gl.getShaderParameter(frag, gl.COMPILE_STATUS)) {
    gl.deleteShader(vert);
    gl.deleteShader(frag);
    return null;
  }
  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(vert);
    gl.deleteShader(frag);
    return null;
  }
  gl.attachShader(prog, vert);
  gl.attachShader(prog, frag);
  gl.linkProgram(prog);
  gl.deleteShader(vert);
  gl.deleteShader(frag);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

function createImageTexture(gl: WebGLRenderingContext, rgba: [number, number, number, number]): WebGLTexture | null {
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

function createSimTarget(gl: WebGLRenderingContext, width: number, height: number): SimTarget | null {
  const tex = gl.createTexture();
  const fbo = gl.createFramebuffer();
  if (!tex || !fbo) {
    if (tex) gl.deleteTexture(tex);
    if (fbo) gl.deleteFramebuffer(fbo);
    return null;
  }
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  // NEAREST filtering is mandatory for packed 16-bit RG/BA channels (interpolated manually in shader).
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (!complete) {
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(tex);
    return null;
  }
  return { tex, fbo };
}

function targetParams(state: PaintingStageState, intensity: 'full' | 'subtle', dark: boolean) {
  if (state === 'handoff') {
    return { veil: 0.94, speed: 0.40 };
  }
  if (intensity === 'subtle') {
    return {
      veil: state === 'auth' ? (dark ? 0.54 : 0.46) : (dark ? 0.46 : 0.38),
      speed: 0.72,
    };
  }
  if (state === 'auth') {
    return { veil: dark ? 0.40 : 0.32, speed: 0.75 };
  }
  if (state === 'focus') {
    return { veil: dark ? 0.22 : 0.16, speed: 0.78 };
  }
  return { veil: dark ? 0.06 : 0.03, speed: 1.0 };
}

const THEME_ATTRS = [
  'class',
  'style',
  'data-luca-shell',
  'data-shell',
  'data-theme',
  'data-light-palette',
  'data-dark-palette',
];

/**
 * Full-viewport locked-camera living photograph pairing Silent Peaks (dark)
 * and Pale Alpine Mist (light). Mountain peaks and foreground ridges stay
 * completely stationary while a continuous 16-bit dual-buffer MacCormack fluid
 * simulation slowly drains coherent fog plumes along solved divergence-free
 * canyon stream functions (gravity drainage down the Silent Peaks pass; gentle
 * lateral inversion drift across Pale Alpine Mist). Renders a single poised
 * frame under `prefers-reduced-motion: reduce`.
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
    let reduced = reducedMq.matches;
    let disposed = false;

    const attachThemeFallbackObserver = () => {
      const obs = new MutationObserver(() => {
        theme = sampleTheme();
        setIsDarkFallback(theme.dark);
      });
      obs.observe(document.documentElement, {
        attributes: true,
        attributeFilter: THEME_ATTRS,
      });
      return () => obs.disconnect();
    };

    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
      preserveDrawingBuffer: false,
    });
    if (!gl) return attachThemeFallbackObserver();
    if (gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) < 10) {
      return attachThemeFallbackObserver();
    }

    const seedProg = createProgram(gl, VERT_SRC, SEED_FRAG_SRC);
    const advectProg = createProgram(gl, VERT_SRC, ADVECT_FRAG_SRC);
    const correctProg = createProgram(gl, VERT_SRC, CORRECT_FRAG_SRC);
    const displayProg = createProgram(gl, VERT_SRC, DISPLAY_FRAG_SRC);

    const simTargets = [
      createSimTarget(gl, SIM_W, SIM_H),
      createSimTarget(gl, SIM_W, SIM_H),
      createSimTarget(gl, SIM_W, SIM_H),
      createSimTarget(gl, SIM_W, SIM_H),
    ];

    const cleanupPartial = () => {
      if (seedProg) gl.deleteProgram(seedProg);
      if (advectProg) gl.deleteProgram(advectProg);
      if (correctProg) gl.deleteProgram(correctProg);
      if (displayProg) gl.deleteProgram(displayProg);
      for (const st of simTargets) {
        if (st) {
          gl.deleteFramebuffer(st.fbo);
          gl.deleteTexture(st.tex);
        }
      }
    };

    if (!seedProg || !advectProg || !correctProg || !displayProg || simTargets.some((t) => !t)) {
      cleanupPartial();
      return attachThemeFallbackObserver();
    }

    let simPrev = simTargets[0] as SimTarget;
    let simCurr = simTargets[1] as SimTarget;
    const simFwd = simTargets[2] as SimTarget;
    const simBwd = simTargets[3] as SimTarget;

    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );

    const bindQuad = (prog: WebGLProgram) => {
      const loc = gl.getAttribLocation(prog, 'aPos');
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    };

    const bindTex = (unit: number, tex: WebGLTexture | null, loc: WebGLUniformLocation | null) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(loc, unit);
    };

    const nightTex = createImageTexture(gl, [12, 12, 14, 255]);
    const nightMaskTex = createImageTexture(gl, [0, 0, 0, 255]);
    const nightFlowTex = createImageTexture(gl, [128, 128, 0, 255]);
    const nightBaseTex = createImageTexture(gl, [64, 66, 70, 255]);
    const dayTex = createImageTexture(gl, [238, 236, 232, 255]);
    const dayMaskTex = createImageTexture(gl, [0, 0, 0, 255]);
    const dayFlowTex = createImageTexture(gl, [128, 128, 0, 255]);
    const dayBaseTex = createImageTexture(gl, [224, 222, 216, 255]);

    const advLoc = {
      src: gl.getUniformLocation(advectProg, 'uSrc'),
      nFlow: gl.getUniformLocation(advectProg, 'uNightFlow'),
      dFlow: gl.getUniformLocation(advectProg, 'uDayFlow'),
      dt: gl.getUniformLocation(advectProg, 'uDt'),
      time: gl.getUniformLocation(advectProg, 'uTime'),
    };
    const corLoc = {
      orig: gl.getUniformLocation(correctProg, 'uOrig'),
      fwd: gl.getUniformLocation(correctProg, 'uFwd'),
      bwd: gl.getUniformLocation(correctProg, 'uBwd'),
      nFlow: gl.getUniformLocation(correctProg, 'uNightFlow'),
      dFlow: gl.getUniformLocation(correctProg, 'uDayFlow'),
      dt: gl.getUniformLocation(correctProg, 'uDt'),
      time: gl.getUniformLocation(correctProg, 'uTime'),
    };
    const dspLoc = {
      nTex: gl.getUniformLocation(displayProg, 'uNightTex'),
      nMask: gl.getUniformLocation(displayProg, 'uNightMask'),
      nFlow: gl.getUniformLocation(displayProg, 'uNightFlow'),
      nBase: gl.getUniformLocation(displayProg, 'uNightBase'),
      dTex: gl.getUniformLocation(displayProg, 'uDayTex'),
      dMask: gl.getUniformLocation(displayProg, 'uDayMask'),
      dFlow: gl.getUniformLocation(displayProg, 'uDayFlow'),
      dBase: gl.getUniformLocation(displayProg, 'uDayBase'),
      sPrev: gl.getUniformLocation(displayProg, 'uSimPrev'),
      sCurr: gl.getUniformLocation(displayProg, 'uSimCurr'),
      res: gl.getUniformLocation(displayProg, 'uRes'),
      texRes: gl.getUniformLocation(displayProg, 'uTexRes'),
      time: gl.getUniformLocation(displayProg, 'uTime'),
      alpha: gl.getUniformLocation(displayProg, 'uAlpha'),
      stepDt: gl.getUniformLocation(displayProg, 'uStepDt'),
      lightMix: gl.getUniformLocation(displayProg, 'uLightMix'),
      veil: gl.getUniformLocation(displayProg, 'uVeil'),
      reduced: gl.getUniformLocation(displayProg, 'uReduced'),
      floor: gl.getUniformLocation(displayProg, 'uFloor'),
    };

    const loaded = {
      nightTex: false,
      nightMask: false,
      nightFlow: false,
      nightBase: false,
      dayTex: false,
      dayMask: false,
      dayFlow: false,
      dayBase: false,
    };
    let seededNight = false;
    let seededDay = false;
    let texW = 1280;
    let texH = 720;

    let rafId: number | null = null;
    let lastTs = performance.now();
    let simClock = 0;
    let stepAccum = 0;

    const initial = targetParams(stateRef.current, intensityRef.current, theme.dark);
    let curLightMix = theme.dark ? 0 : 1;
    let curVeil = initial.veil;
    let curSpeed = initial.speed;
    let curFloor: [number, number, number] = [...theme.floor];

    const runAdvect = (src: WebGLTexture, dst: WebGLFramebuffer, dt: number, t: number) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst);
      gl.viewport(0, 0, SIM_W, SIM_H);
      gl.useProgram(advectProg);
      bindQuad(advectProg);
      bindTex(0, src, advLoc.src);
      bindTex(1, nightFlowTex, advLoc.nFlow);
      bindTex(2, dayFlowTex, advLoc.dFlow);
      gl.uniform1f(advLoc.dt, dt);
      gl.uniform1f(advLoc.time, t);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };

    const stepFluid = () => {
      // Forward RK2 -> simFwd, reverse RK2 -> simBwd, clamped MacCormack + inflow -> simPrev, then swap.
      runAdvect(simCurr.tex, simFwd.fbo, STEP_SEC, simClock);
      runAdvect(simFwd.tex, simBwd.fbo, -STEP_SEC, simClock + STEP_SEC);

      gl.bindFramebuffer(gl.FRAMEBUFFER, simPrev.fbo);
      gl.viewport(0, 0, SIM_W, SIM_H);
      gl.useProgram(correctProg);
      bindQuad(correctProg);
      bindTex(0, simCurr.tex, corLoc.orig);
      bindTex(1, simFwd.tex, corLoc.fwd);
      bindTex(2, simBwd.tex, corLoc.bwd);
      bindTex(3, nightFlowTex, corLoc.nFlow);
      bindTex(4, dayFlowTex, corLoc.dFlow);
      gl.uniform1f(corLoc.dt, STEP_SEC);
      gl.uniform1f(corLoc.time, simClock + STEP_SEC);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      const oldPrev = simPrev;
      simPrev = simCurr;
      simCurr = oldPrev;
      simClock += STEP_SEC;
    };

    const seedAndPrewarm = () => {
      if (disposed || gl.isContextLost()) return;
      simClock = 0;
      stepAccum = 0;
      gl.viewport(0, 0, SIM_W, SIM_H);
      gl.useProgram(seedProg);
      bindQuad(seedProg);
      gl.bindFramebuffer(gl.FRAMEBUFFER, simPrev.fbo);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.bindFramebuffer(gl.FRAMEBUFFER, simCurr.fbo);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      for (let i = 0; i < PREWARM_STEPS; i += 1) {
        stepFluid();
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    };

    const render = (now: number) => {
      if (disposed || gl.isContextLost()) return;
      const dt = Math.min(0.08, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      const goal = targetParams(stateRef.current, intensityRef.current, theme.dark);
      const goalLight = theme.dark ? 0 : 1;
      const k = reduced ? 1 : 1 - Math.exp(-dt * 3.0);

      curLightMix += (goalLight - curLightMix) * k;
      curVeil += (goal.veil - curVeil) * k;
      curSpeed += (goal.speed - curSpeed) * k;
      curFloor = [
        curFloor[0] + (theme.floor[0] - curFloor[0]) * k,
        curFloor[1] + (theme.floor[1] - curFloor[1]) * k,
        curFloor[2] + (theme.floor[2] - curFloor[2]) * k,
      ];

      if (!reduced && (seededNight || seededDay)) {
        stepAccum += dt * curSpeed;
        let guard = 0;
        while (stepAccum >= STEP_SEC && guard < 2) {
          stepFluid();
          stepAccum -= STEP_SEC;
          guard += 1;
        }
      }

      const displayTime = simClock - STEP_SEC + (reduced ? STEP_SEC : stepAccum);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(displayProg);
      bindQuad(displayProg);

      bindTex(0, nightTex, dspLoc.nTex);
      bindTex(1, nightMaskTex, dspLoc.nMask);
      bindTex(2, nightFlowTex, dspLoc.nFlow);
      bindTex(3, nightBaseTex, dspLoc.nBase);
      bindTex(4, dayTex, dspLoc.dTex);
      bindTex(5, dayMaskTex, dspLoc.dMask);
      bindTex(6, dayFlowTex, dspLoc.dFlow);
      bindTex(7, dayBaseTex, dspLoc.dBase);
      bindTex(8, simPrev.tex, dspLoc.sPrev);
      bindTex(9, simCurr.tex, dspLoc.sCurr);

      gl.uniform2f(dspLoc.res, canvas.width, canvas.height);
      gl.uniform2f(dspLoc.texRes, texW, texH);
      gl.uniform1f(dspLoc.time, displayTime);
      gl.uniform1f(dspLoc.alpha, reduced ? 1 : stepAccum / STEP_SEC);
      gl.uniform1f(dspLoc.stepDt, STEP_SEC);
      gl.uniform1f(dspLoc.lightMix, curLightMix);
      gl.uniform1f(dspLoc.veil, curVeil);
      gl.uniform1f(dspLoc.reduced, reduced ? 1 : 0);
      gl.uniform3f(dspLoc.floor, curFloor[0], curFloor[1], curFloor[2]);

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

    const maybeReady = () => {
      if (loaded.nightFlow && !seededNight) {
        seededNight = true;
        if (loaded.dayFlow) seededDay = true;
        seedAndPrewarm();
      } else if (loaded.dayFlow && !seededDay) {
        seededDay = true;
        seedAndPrewarm();
      }
      const nightReady = loaded.nightTex && loaded.nightMask && loaded.nightFlow && loaded.nightBase;
      const dayReady = loaded.dayTex && loaded.dayMask && loaded.dayFlow && loaded.dayBase;
      if ((theme.dark && nightReady) || (!theme.dark && dayReady)) {
        render(performance.now());
        setGlReady(true);
      }
    };

    const loadTex = (
      url: string,
      tex: WebGLTexture | null,
      key: keyof typeof loaded,
      recordSize = false,
    ) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (disposed || !tex || gl.isContextLost()) return;
        if (recordSize) {
          texW = img.naturalWidth || texW;
          texH = img.naturalHeight || texH;
        }
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        loaded[key] = true;
        maybeReady();
      };
      img.src = url;
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(window.innerWidth * dpr));
      canvas.height = Math.max(1, Math.round(window.innerHeight * dpr));
      render(performance.now());
    };

    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };

    const onReducedChange = (e: MediaQueryListEvent) => {
      reduced = e.matches;
      if (reduced) {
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
      maybeReady();
      if (reduced || document.hidden) render(performance.now());
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: THEME_ATTRS,
    });

    renderNowRef.current = () => {
      if (reduced || document.hidden) {
        render(performance.now());
      }
    };

    loadTex(silentPeaksNightUrl, nightTex, 'nightTex', true);
    loadTex(silentPeaksMaskUrl, nightMaskTex, 'nightMask');
    loadTex(silentPeaksFlowUrl, nightFlowTex, 'nightFlow');
    loadTex(silentPeaksBaseUrl, nightBaseTex, 'nightBase');
    loadTex(paleAlpineMistUrl, dayTex, 'dayTex', true);
    loadTex(paleAlpineMaskUrl, dayMaskTex, 'dayMask');
    loadTex(paleAlpineFlowUrl, dayFlowTex, 'dayFlow');
    loadTex(paleAlpineBaseUrl, dayBaseTex, 'dayBase');

    resize();
    start();

    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    reducedMq.addEventListener('change', onReducedChange);
    canvas.addEventListener('webglcontextlost', onContextLost);

    return () => {
      disposed = true;
      renderNowRef.current = null;
      stop();
      themeObserver.disconnect();
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
      reducedMq.removeEventListener('change', onReducedChange);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      for (const tex of [
        nightTex,
        nightMaskTex,
        nightFlowTex,
        nightBaseTex,
        dayTex,
        dayMaskTex,
        dayFlowTex,
        dayBaseTex,
      ]) {
        if (tex) gl.deleteTexture(tex);
      }
      if (quad) gl.deleteBuffer(quad);
      cleanupPartial();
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
          objectPosition: '50% 54%',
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
