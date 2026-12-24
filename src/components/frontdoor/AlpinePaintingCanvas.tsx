import { useEffect, useRef, useState } from 'react';
import stillSeaMoonriseUrl from '@/assets/frontdoor/still-sea-moonrise.jpg';
import stillSeaMaskUrl from '@/assets/frontdoor/still-sea-mask.png';
import stillSeaBaseUrl from '@/assets/frontdoor/still-sea-base.jpg';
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
  /** Render inside a positioned pane (e.g. empty chat stage) instead of fixed to the full viewport. */
  contained?: boolean;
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
const STEP_SEC = 0.26;
const PREWARM_STEPS = 115;
const SEA_INIT_TIME = 14.0;

const VERT_SRC = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const NOISE_GLSL = `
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

float fbm5(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.03 + vec2(11.3, 23.1);
    a *= 0.5;
  }
  return v;
}

// Stationary micro canvas-weave extracted from the original oil-on-linen painting.
vec3 canvasWeave(sampler2D photoTex, vec2 p, vec2 texRes, vec3 baseCol) {
  vec2 px = vec2(1.6) / texRes;
  vec3 avg = 0.25 * (
    texture2D(photoTex, p + vec2(px.x, 0.0)).rgb +
    texture2D(photoTex, p - vec2(px.x, 0.0)).rgb +
    texture2D(photoTex, p + vec2(0.0, px.y)).rgb +
    texture2D(photoTex, p - vec2(0.0, px.y)).rgb
  );
  return clamp(baseCol - avg, vec3(-0.024), vec3(0.024));
}
`;

// ---------------------------------------------------------------------------
// DARK MODE: Still Sea and Shrouded Moonrise
// Locked camera + locked distant coastal headlands on the far left; slow
// backlit nocturnal stratus clouds gliding across a stationary veiled moon;
// physically dispersed long-period rolling dark sea swells whose silver
// reflection responds live as passing clouds dim and brighten the moon.
// Uses only 3 texture units (safe across every WebGL1 device).
// ---------------------------------------------------------------------------
const SEA_DISPLAY_FRAG_SRC = `
precision highp float;
varying vec2 vUv;

uniform sampler2D uSeaTex;
uniform sampler2D uSeaMask;
uniform sampler2D uSeaBase;
uniform vec2 uRes;
uniform vec2 uTexRes;
uniform float uTime;
uniform float uVeil;
uniform float uReduced;
uniform vec3 uFloor;

const vec2 MOON_POS = vec2(0.68096, 0.25459);
const float HORIZON_Y = 0.77361;

${NOISE_GLSL}

// Locked tripod aspect-fill crop — centers the full headland-to-moon panorama on desktop
// and gracefully aligns over the moon and shimmering sea path on portrait phones.
vec2 lockedSeaUv(vec2 uvTop, vec2 viewRes, vec2 texRes) {
  float viewAspect = viewRes.x / max(1.0, viewRes.y);
  float texAspect = texRes.x / max(1.0, texRes.y);
  float anchorX = mix(0.675, 0.50, smoothstep(0.62, 1.32, viewAspect));
  float anchorY = mix(0.58, 0.54, smoothstep(0.62, 1.32, viewAspect));
  vec2 anchor = vec2(anchorX, anchorY);
  vec2 scale = viewAspect > texAspect
    ? vec2(1.0, texAspect / viewAspect)
    : vec2(viewAspect / texAspect, 1.0);
  return clamp((uvTop - anchor) * scale + anchor, vec2(0.001), vec2(0.999));
}

// Project sky UV onto a gently receding overhead nocturnal cloud ceiling.
vec2 cloudPlane(vec2 p) {
  float elev = max(0.0, HORIZON_Y - p.y);
  float depth = 1.0 / (0.34 + elev * 1.62);
  return vec2((p.x - 0.50) * depth * 2.55, depth * 1.48);
}

// Continuous two-layer ragged nocturnal stratus drifting peacefully west-to-east.
// Tighter multi-octave frayed filaments echo oil-on-linen storm clouds veiling a shrouded moon.
vec2 cloudDensity(vec2 skyXZ, float t) {
  vec2 warp = vec2(
    fbm4(skyXZ * 0.68 + vec2(-t * 0.0046, t * 0.0010 + 2.1)) - 0.5,
    fbm4(skyXZ * 0.68 + vec2(-t * 0.0038 + 6.4, -t * 0.0009 + 4.8)) - 0.5
  );
  // Secondary fine curl frays cloud rims into feathery torn wisps instead of smooth gray fog.
  vec2 fineWarp = vec2(
    fbm4(skyXZ * 1.85 + vec2(-t * 0.0082 + 3.1, 7.2)) - 0.5,
    fbm4(skyXZ * 1.85 + vec2(-t * 0.0074 + 9.4, 1.5)) - 0.5
  );
  vec2 pMain = skyXZ * vec2(1.48, 2.08) + vec2(-t * 0.0115, t * 0.0012) + warp * 1.05 + fineWarp * 0.34;
  float macro = fbm5(pMain);
  float tattered = fbm4(pMain * 2.35 + vec2(-t * 0.0028, 3.7) - fineWarp * 0.45);
  float lace = fbm4(pMain * 4.80 + vec2(-t * 0.0040, 8.1));
  float rawMain = macro * 0.50 + tattered * 0.32 + lace * 0.18;
  float cMain = smoothstep(0.19, 0.80, rawMain);

  // Higher translucent misty veil trailing gently behind at ~0.52x speed for genuine depth parallax.
  vec2 pHigh = skyXZ * vec2(0.95, 1.42) + vec2(-t * 0.0060 + 8.3, -t * 0.0006 + 1.9) + warp * 0.56;
  float cHigh = smoothstep(0.24, 0.78, fbm4(pHigh));

  return vec2(cMain, cHigh);
}

float cloudTau(vec2 skyXZ, float t) {
  vec2 c = cloudDensity(skyXZ, t);
  return pow(c.x, 1.25) * 1.95 + c.y * 0.68;
}

// Evaluate one gently crossing ocean swell obeying deep-water dispersion (omega = sqrt(g * k)),
// with analytic horizon distance attenuation so distant water dissolves into glassy calm.
vec2 swellSlope(vec2 xz, vec2 dir, float k, float amp, float phase, float t, float z) {
  float aa = exp(-z * k * 0.017);
  if (aa < 0.012) return vec2(0.0);
  float omega = sqrt(0.30 * k);
  float arg = dot(xz, dir) * k + t * omega + phase;
  float slope = (cos(arg) + 0.14 * cos(2.0 * arg)) * k * amp * aa;
  return dir * slope;
}

// Short-crested interwoven calm nocturnal bay surface: wide angular spreading plus two opposing
// elongated capillary wave groups break crests laterally into organic painted ripple facets.
vec2 seaSurfaceSlope(vec2 xz, float t, float z) {
  vec2 g = vec2(0.0);
  // Broad heavy dark ocean swells with organic cross-sea wave-group angle spread (no ruler-straight bands).
  g += swellSlope(xz, normalize(vec2( 0.28, 0.960)),  1.65, 0.0125, 0.4, t, z);
  g += swellSlope(xz, normalize(vec2(-0.34, 0.940)),  2.25, 0.0110, 2.1, t, z);
  g += swellSlope(xz, normalize(vec2( 0.44, 0.898)),  3.15, 0.0084, 3.8, t, z);
  g += swellSlope(xz, normalize(vec2(-0.49, 0.872)),  4.30, 0.0068, 5.2, t, z);
  g += swellSlope(xz, normalize(vec2( 0.36, 0.933)),  5.95, 0.0052, 1.4, t, z);
  g += swellSlope(xz, normalize(vec2(-0.56, 0.828)),  8.10, 0.0039, 4.5, t, z);
  g += swellSlope(xz, normalize(vec2( 0.52, 0.854)), 11.20, 0.0029, 0.8, t, z);
  g += swellSlope(xz, normalize(vec2(-0.31, 0.951)), 15.10, 0.0021, 5.9, t, z);

  // Two slow counter-drifting short-crested ripple fields give authentic broken lens-shaped moonlit facets.
  float midFade = exp(-z * 0.068);
  if (midFade > 0.015) {
    float e = 0.085;
    vec2 r1 = vec2(xz.x * 0.58 - t * 0.032, xz.y * 2.55 + t * 0.145);
    float a0 = fbm4(r1);
    float ax = fbm4(r1 + vec2(e, 0.0));
    float az = fbm4(r1 + vec2(0.0, e));
    g += vec2((ax - a0) * 0.52, (az - a0)) * (0.048 * midFade);

    vec2 r2 = vec2(xz.x * 0.94 + t * 0.024 + 5.2, xz.y * 3.85 + t * 0.185 + 2.7);
    float b0 = fbm4(r2);
    float bx = fbm4(r2 + vec2(e, 0.0));
    float bz = fbm4(r2 + vec2(0.0, e));
    float nearFade = exp(-z * 0.13);
    g += vec2((bx - b0) * 0.58, (bz - b0)) * (0.042 * nearFade);
  }
  return g;
}

void main() {
  vec2 uvTop = vec2(vUv.x, 1.0 - vUv.y);
  float t = uTime;
  float texAspect = uTexRes.x / max(1.0, uTexRes.y);
  vec2 p = lockedSeaUv(uvTop, uRes, uTexRes);

  vec3 photo = texture2D(uSeaTex, p).rgb;
  vec3 mask = texture2D(uSeaMask, p).rgb;

  float mSky = mask.r;
  float mHeadland = mask.g;
  float mSea = mask.b;

  // Warm muted bone-silver oil-on-linen lunar palette matching the original painting.
  vec3 moonCoreTint = vec3(0.84, 0.815, 0.768);
  vec3 moonAuraTint = vec3(0.71, 0.695, 0.658);
  vec3 silverRimTint = vec3(0.80, 0.78, 0.735);
  vec3 weave = canvasWeave(uSeaTex, p, uTexRes, photo);

  // Sample smoothed live cloud transmittance straight over the stationary moon so the horizon
  // gleam and shimmering reflection pillar hush and brighten in physical sync with passing clouds.
  vec2 moonXZ = cloudPlane(MOON_POS);
  float tauM = (
    cloudTau(moonXZ, t) * 0.46 +
    cloudTau(moonXZ + vec2(0.09, 0.02), t) * 0.27 +
    cloudTau(moonXZ - vec2(0.09, 0.02), t) * 0.27
  );
  float moonOpen = mix(0.44, 1.26, clamp(exp(-tauM * 1.18) * 1.55, 0.0, 1.0));

  vec3 col = photo;

  // --- 1. Nocturnal sky with ragged backlit stratus drifting across the shrouded moon ---
  if (mSky > 0.002) {
    vec3 skyEq = texture2D(uSeaBase, vec2(p.x, min(p.y, HORIZON_Y - 0.012))).rgb;
    vec2 skyXZ = cloudPlane(p);
    vec2 cd = cloudDensity(skyXZ, t);
    float tau = pow(cd.x, 1.25) * 1.95 + cd.y * 0.68;

    float cloudBand = smoothstep(HORIZON_Y - 0.018, HORIZON_Y - 0.29, p.y);
    float dMoon = length(vec2((p.x - MOON_POS.x) * texAspect, p.y - MOON_POS.y));

    // Sculpt rich moody nocturnal overcast across the full sky canvas.
    vec3 cloudBody = skyEq * mix(1.14, 0.46, cd.x * cloudBand);
    cloudBody += skyEq * 0.18 * (cd.y - 0.48) * cloudBand;

    // Tight, warm pearlescent moon veiled by feathery dark storm wisps drifting right across its face.
    float moonSoftOrb = exp(-dMoon * dMoon / (2.0 * 0.0185 * 0.0185));
    float innerCorona = exp(-dMoon * dMoon / (2.0 * 0.049 * 0.049));
    float midBreakGlow = exp(-dMoon / 0.135);
    float wideScatter = exp(-dMoon / 0.29);

    float trans = exp(-pow(cd.x, 1.38) * 2.85 - cd.y * 0.72);
    float raggedBreak = mix(1.0, 0.09, smoothstep(0.32, 0.67, cd.x) * cloudBand);
    float silverVeil = (0.16 + 1.58 * tau) * exp(-tau * 1.04);

    // Brighter silver-ash edge lighting strictly tracing torn cloud flanks facing the moon.
    vec2 towardMoon = normalize(moonXZ - skyXZ + vec2(1e-4));
    float tauNearMoon = cloudTau(skyXZ + towardMoon * 0.048, t);
    float rimLit = clamp((tau - tauNearMoon) * 2.45, 0.0, 1.0);
    float rimMask = exp(-dMoon / 0.24) * cloudBand;

    vec3 skyCol = cloudBody;
    skyCol += moonCoreTint * moonSoftOrb * (0.10 + 0.62 * trans);
    skyCol += moonAuraTint * innerCorona * (0.05 + 0.40 * silverVeil) * raggedBreak;
    skyCol += moonAuraTint * midBreakGlow * (0.05 + 0.25 * silverVeil) * mix(0.26, 1.12, raggedBreak);
    skyCol += moonAuraTint * wideScatter * 0.068 * mix(0.58, 1.06, cd.y) * moonOpen;
    skyCol += silverRimTint * rimLit * rimMask * (0.16 + 0.28 * innerCorona);

    // Faint diffuse horizon mist glow beneath the moon azimuth, breathing gently with cloud cover.
    float horizonBloom = exp(-pow((p.x - MOON_POS.x) / 0.27, 2.0))
      * exp(-pow((HORIZON_Y - p.y) / 0.075, 2.0));
    skyCol += moonAuraTint * horizonBloom * 0.052 * moonOpen;

    // Soft tonal shoulder keeps the shrouded moon's heart velvety bone-silver without flattening into gray.
    skyCol = skyCol / (1.0 + max(vec3(0.0), skyCol - 0.68) * 1.35);
    skyCol += weave * 0.58;

    float skyBlend = mSky * (1.0 - smoothstep(0.02, 0.35, mHeadland));
    col = mix(col, skyCol, skyBlend);
  }

  // --- 2. Still midnight ocean: short-crested calm swells & synced broken silver glint ---
  if (mSea > 0.002) {
    float vDist = max(0.0022, p.y - HORIZON_Y);
    vec3 seaEq = texture2D(uSeaBase, vec2(p.x, max(p.y, HORIZON_Y + 0.010))).rgb;
    vec3 mistHorizon = texture2D(uSeaBase, vec2(p.x, HORIZON_Y - 0.012)).rgb;

    float z = 0.25 / vDist;
    float x = (p.x - MOON_POS.x) * z * 2.05;

    float coveCalm = 1.0 - 0.62 * smoothstep(0.32, 0.05, p.x) * smoothstep(0.095, 0.0, vDist);
    float horizonCalm = smoothstep(0.0, 0.024, vDist);

    vec2 slope = seaSurfaceSlope(vec2(x, z), t, z) * (1.22 * coveCalm * (0.26 + 0.74 * horizonCalm));

    vec2 reflUv = vec2(
      clamp(p.x + slope.x * 0.16, 0.002, 0.998),
      clamp(max(HORIZON_Y + 0.008, p.y - slope.y * 0.14), HORIZON_Y + 0.008, 0.998)
    );
    vec3 waterCol = mix(seaEq, texture2D(uSeaBase, reflUv).rgb, 0.68);

    // Subtle interwoven dark-satin oil ripples across the whole bay (restrained, glassy, non-striped).
    float frontTilt = clamp(slope.y * 10.2, -0.52, 0.64);
    float fresnel = pow(clamp(1.0 - vDist * 2.35, 0.0, 1.0), 2.3);
    waterCol = mix(waterCol, waterCol * 0.80, max(0.0, -frontTilt) * 0.68);
    waterCol = mix(waterCol, mistHorizon * 0.92, max(0.0, frontTilt) * (0.15 + 0.14 * fresnel));

    // Mirror passing overhead cloud breaks subtly down the dark reflection path.
    vec2 mirrorSkyXZ = cloudPlane(vec2(p.x + slope.x * 0.26, clamp(HORIZON_Y - vDist * 1.45, 0.08, HORIZON_Y - 0.02)));
    float mirrorTau = cloudTau(mirrorSkyXZ, t);
    float mirrorOpen = exp(-mirrorTau * 0.95);
    float axisSpread = exp(-pow((p.x - MOON_POS.x) / (0.14 + vDist * 0.58), 2.0));
    waterCol += moonAuraTint * 0.036 * mirrorOpen * axisSpread * moonOpen * (0.55 + 0.45 * max(0.0, frontTilt));

    // Delicate luminous silver mist gleam kissing the far horizon directly below the shrouded moon.
    float farBar = exp(-pow((p.x - MOON_POS.x) / (0.115 + vDist * 0.42), 2.0))
      * exp(-vDist / 0.015)
      * (0.82 + 0.18 * clamp(1.0 + slope.y * 22.0, 0.2, 1.6));
    waterCol += moonCoreTint * farBar * 0.25 * moonOpen;

    // Anisotropic lunar specular creating organically broken short horizontal silver strokes.
    vec3 N = normalize(vec3(-slope.x * 1.18, 1.0, -slope.y * 1.18));
    vec3 V = normalize(vec3(-x, 0.46, -z));
    vec3 L = normalize(vec3(0.0, 0.44, 1.0));
    vec3 H = normalize(L + V);

    float hx = H.x - N.x;
    float hz = H.z - N.z;

    float satinRx = 0.072 + vDist * 0.15;
    float satinRz = 0.034 + vDist * 0.060;
    float satin = exp(-(hx * hx) / (satinRx * satinRx) - (hz * hz) / (satinRz * satinRz));

    float glintRx = 0.042 + vDist * 0.105;
    float glintRz = 0.0082 + vDist * 0.0165;
    float rawGlint = exp(-(hx * hx) / (glintRx * glintRx) - (hz * hz) / (glintRz * glintRz));
    float softGlint = rawGlint / (1.0 + rawGlint * 1.25);

    float pillarEnv = exp(-pow((p.x - MOON_POS.x) / (0.105 + vDist * 0.44), 2.0));
    waterCol += moonAuraTint * satin * pillarEnv * 0.088 * moonOpen * horizonCalm;
    waterCol += moonCoreTint * softGlint * pillarEnv * 0.24 * moonOpen * smoothstep(0.003, 0.030, vDist);

    // Whisper-soft pewter sheen flecks scattered naturally onto broken outer swell crests.
    float outerCrest = smoothstep(0.018, 0.056, slope.y) * smoothstep(0.025, 0.17, vDist);
    waterCol += moonAuraTint * outerCrest * 0.034 * (0.42 + 0.58 * pillarEnv);

    // Fuse the horizon softly into the smoky coastal fog with zero hard digital line.
    float seamFog = exp(-vDist / 0.0062) * (1.0 - 0.72 * smoothstep(0.32, 0.12, p.x));
    waterCol = mix(waterCol, mistHorizon, seamFog * 0.46);
    waterCol += weave * 0.48;

    col = mix(col, waterCol, mSea * (1.0 - mHeadland));
  }

  // Soft gallery vignette keeping corners brooding and centered hairline wordmark effortlessly legible.
  float centerPad = exp(-pow((uvTop.x - 0.46) / 0.36, 2.0) - pow((uvTop.y - 0.44) / 0.24, 2.0));
  float topLeftPad = smoothstep(0.75, 0.08, length(uvTop * vec2(1.05, 1.35)));
  float darkScrim = clamp(uVeil + centerPad * 0.13 + topLeftPad * 0.12, 0.0, 0.94);
  col = mix(col, uFloor, darkScrim);

  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  col += (ign - 0.5) * (1.4 / 255.0);

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

// ---------------------------------------------------------------------------
// LIGHT MODE: Pale Alpine Mist (Paper, Alabaster, Studio Paper)
// Continuous topography-following morning inversion simulation gliding gently
// left-to-right around the locked taupe alpine ridges. Uses 6 texture units.
// ---------------------------------------------------------------------------
const DAY_SHARED_GLSL = `
precision highp float;

const vec2 SIM_SIZE = vec2(${SIM_W.toFixed(1)}, ${SIM_H.toFixed(1)});
const vec2 SIM_TEXEL = 1.0 / SIM_SIZE;
const float DAY_FLOW_SPEED = 0.0042;

${NOISE_GLSL}

float decode16(vec2 gb) {
  return clamp(gb.x + gb.y / 255.0, 0.0, 1.0);
}

vec2 encode16(float v) {
  float c = clamp(v, 0.0, 1.0);
  float hi = floor(c * 255.0) / 255.0;
  float lo = clamp((c - hi) * 255.0, 0.0, 1.0);
  return vec2(hi, lo);
}

float sampleSim(sampler2D simTex, vec2 p) {
  vec2 clamped = clamp(p, SIM_TEXEL * 0.5, 1.0 - SIM_TEXEL * 0.5);
  vec2 st = clamped * SIM_SIZE - 0.5;
  vec2 i = floor(st);
  vec2 f = fract(st);
  vec2 uv00 = vec2((i.x + 0.5) * SIM_TEXEL.x, 1.0 - (i.y + 0.5) * SIM_TEXEL.y);
  vec2 uv10 = vec2((i.x + 1.5) * SIM_TEXEL.x, 1.0 - (i.y + 0.5) * SIM_TEXEL.y);
  vec2 uv01 = vec2((i.x + 0.5) * SIM_TEXEL.x, 1.0 - (i.y + 1.5) * SIM_TEXEL.y);
  vec2 uv11 = vec2((i.x + 1.5) * SIM_TEXEL.x, 1.0 - (i.y + 1.5) * SIM_TEXEL.y);
  float d00 = decode16(texture2D(simTex, uv00).rg);
  float d10 = decode16(texture2D(simTex, uv10).rg);
  float d01 = decode16(texture2D(simTex, uv01).rg);
  float d11 = decode16(texture2D(simTex, uv11).rg);
  return mix(mix(d00, d10, f.x), mix(d01, d11, f.x), f.y);
}

void sampleSimBounds(sampler2D simTex, vec2 p, out float dMin, out float dMax) {
  vec2 clamped = clamp(p, SIM_TEXEL * 0.5, 1.0 - SIM_TEXEL * 0.5);
  vec2 st = clamped * SIM_SIZE - 0.5;
  vec2 i = floor(st);
  vec2 uv00 = vec2((i.x + 0.5) * SIM_TEXEL.x, 1.0 - (i.y + 0.5) * SIM_TEXEL.y);
  vec2 uv10 = vec2((i.x + 1.5) * SIM_TEXEL.x, 1.0 - (i.y + 0.5) * SIM_TEXEL.y);
  vec2 uv01 = vec2((i.x + 0.5) * SIM_TEXEL.x, 1.0 - (i.y + 1.5) * SIM_TEXEL.y);
  vec2 uv11 = vec2((i.x + 1.5) * SIM_TEXEL.x, 1.0 - (i.y + 1.5) * SIM_TEXEL.y);
  float d00 = decode16(texture2D(simTex, uv00).rg);
  float d10 = decode16(texture2D(simTex, uv10).rg);
  float d01 = decode16(texture2D(simTex, uv01).rg);
  float d11 = decode16(texture2D(simTex, uv11).rg);
  dMin = min(min(d00, d10), min(d01, d11));
  dMax = max(max(d00, d10), max(d01, d11));
}

float eddyPsi(vec2 p, float t) {
  vec2 q = vec2(p.x * 16.0, (p.y - 0.72) * 28.0);
  return fbm4(q + vec2(11.4 - t * 0.014, t * 0.011));
}

vec2 dayVelocity(sampler2D flowTex, vec2 p, float t) {
  vec3 fs = texture2D(flowTex, clamp(p, vec2(0.001), vec2(0.999))).rgb;
  vec2 base = fs.rg * 2.0 - 1.0;
  float spd = length(base);
  if (spd < 0.004) return vec2(0.0);
  float interior = fs.b;
  float eps = 0.007;
  float pN = eddyPsi(p + vec2(0.0, eps), t);
  float pS = eddyPsi(p - vec2(0.0, eps), t);
  float pE = eddyPsi(p + vec2(eps, 0.0), t);
  float pW = eddyPsi(p - vec2(eps, 0.0), t);
  vec2 curl = vec2(pN - pS, -(pE - pW)) / (2.0 * eps);
  vec2 combined = base + curl * (0.042 * interior * interior * spd);
  return vec2(combined.x, combined.y * (16.0 / 9.0)) * DAY_FLOW_SPEED;
}

vec2 traceRK2(sampler2D flowTex, vec2 p, float dt, float t) {
  vec2 v1 = dayVelocity(flowTex, p, t);
  vec2 mid = clamp(p - v1 * (dt * 0.5), vec2(0.001), vec2(0.999));
  vec2 v2 = dayVelocity(flowTex, mid, t);
  return clamp(p - v2 * dt, vec2(0.001), vec2(0.999));
}

float dayPlumeField(vec2 p, float t) {
  float depthScale = mix(1.42, 0.86, smoothstep(0.77, 0.99, p.y));
  vec2 q = vec2((p.x - 0.5) * 7.8 * depthScale - t * 0.014, (p.y - 0.74) * 24.0 * depthScale);
  vec2 warp = vec2(
    fbm4(q * 0.56 + vec2(11.6, t * 0.011)) - 0.5,
    fbm4(q * 0.56 + vec2(17.1, -t * 0.009)) - 0.5
  );
  vec2 qw = q + warp * 1.15;
  float broad = fbm4(qw * 0.82);
  float roll = fbm4(qw * 1.85 - warp * 0.50 + vec2(4.2, 9.7));
  float wisp = fbm4(qw * 3.55 + warp * 0.38 + vec2(9.6, 16.5));
  return smoothstep(0.24, 0.79, broad * 0.54 + roll * 0.30 + wisp * 0.16);
}
`;

const DAY_SEED_FRAG_SRC = `
${DAY_SHARED_GLSL}
varying vec2 vUv;
void main() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y);
  gl_FragColor = vec4(encode16(dayPlumeField(p, 0.0)), 0.0, 1.0);
}
`;

const DAY_ADVECT_FRAG_SRC = `
${DAY_SHARED_GLSL}
varying vec2 vUv;
uniform sampler2D uSrc;
uniform sampler2D uDayFlow;
uniform float uDt;
uniform float uTime;

void main() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y);
  if (p.y < 0.72) {
    gl_FragColor = vec4(encode16(0.5), 0.0, 1.0);
    return;
  }
  vec2 pd = traceRK2(uDayFlow, p, uDt, uTime);
  gl_FragColor = vec4(encode16(sampleSim(uSrc, pd)), 0.0, 1.0);
}
`;

const DAY_CORRECT_FRAG_SRC = `
${DAY_SHARED_GLSL}
varying vec2 vUv;
uniform sampler2D uOrig;
uniform sampler2D uFwd;
uniform sampler2D uBwd;
uniform sampler2D uDayFlow;
uniform float uDt;
uniform float uTime;

void main() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y);
  if (p.y < 0.72) {
    gl_FragColor = vec4(encode16(0.5), 0.0, 1.0);
    return;
  }
  float orig = sampleSim(uOrig, p);
  float fwd = sampleSim(uFwd, p);
  float bwd = sampleSim(uBwd, p);
  vec2 pd = traceRK2(uDayFlow, p, uDt, uTime);
  float dMin, dMax;
  sampleSimBounds(uOrig, pd, dMin, dMax);
  float dayD = clamp(fwd + 0.5 * (orig - bwd), dMin, dMax);

  float dLap = 0.25 * (
    sampleSim(uFwd, p + vec2(SIM_TEXEL.x, 0.0)) +
    sampleSim(uFwd, p - vec2(SIM_TEXEL.x, 0.0)) +
    sampleSim(uFwd, p + vec2(0.0, SIM_TEXEL.y)) +
    sampleSim(uFwd, p - vec2(0.0, SIM_TEXEL.y))
  );
  dayD = mix(dayD, dLap, 0.0035);

  float daySource = dayPlumeField(p, uTime);
  float dayLeftIn = smoothstep(0.28, 0.14, p.x) * smoothstep(0.76, 0.84, p.y);
  float dayMidPassIn = smoothstep(0.36, 0.26, p.x) * smoothstep(0.835, 0.785, p.y);
  float dayInterior = texture2D(uDayFlow, p).b;
  float dayWallReset = (1.0 - smoothstep(0.0, 0.07, dayInterior)) * 0.12;
  float dayRelax = clamp(0.010 + max(dayLeftIn, dayMidPassIn) * 0.22 + dayWallReset, 0.0, 0.32);
  dayD = mix(dayD, daySource, dayRelax);

  gl_FragColor = vec4(encode16(dayD), 0.0, 1.0);
}
`;

const DAY_DISPLAY_FRAG_SRC = `
${DAY_SHARED_GLSL}
varying vec2 vUv;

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
uniform float uVeil;
uniform float uReduced;
uniform vec3 uFloor;

vec2 lockedDayUv(vec2 uvTop, vec2 viewRes, vec2 texRes) {
  float viewAspect = viewRes.x / max(1.0, viewRes.y);
  float texAspect = texRes.x / max(1.0, texRes.y);
  float anchorY = mix(0.64, 0.54, smoothstep(0.7, 1.45, viewAspect));
  vec2 anchor = vec2(0.5, anchorY);
  vec2 scale = viewAspect > texAspect
    ? vec2(1.0, texAspect / viewAspect)
    : vec2(viewAspect / texAspect, 1.0);
  return clamp((uvTop - anchor) * scale + anchor, vec2(0.001), vec2(0.999));
}

float sampleFluid(vec2 p, vec2 vel) {
  float a = uReduced > 0.5 ? 1.0 : clamp(uAlpha, 0.0, 1.0);
  vec2 pPrev = p - vel * (a * uStepDt);
  vec2 pCurr = p + vel * ((1.0 - a) * uStepDt);
  return mix(sampleSim(uSimPrev, pPrev), sampleSim(uSimCurr, pCurr), a);
}

void main() {
  vec2 uvTop = vec2(vUv.x, 1.0 - vUv.y);
  vec2 p = lockedDayUv(uvTop, uRes, uTexRes);
  float t = uTime;

  vec3 dayBase = texture2D(uDayTex, p).rgb;
  vec3 mask = texture2D(uDayMask, p).rgb;
  float mSky = mask.r;
  float mFar = smoothstep(0.10, 0.72, mask.g);
  float mNear = smoothstep(0.08, 0.68, mask.b);
  float mFog = clamp(max(mFar, mNear) + 0.28 * min(mFar, mNear), 0.0, 1.0);

  vec3 dayCol = dayBase;

  if (mSky > 0.005) {
    float skyBand = smoothstep(0.16, 0.68, p.y);
    float ceilZ = 1.0 / max(0.28, 0.95 - p.y);
    vec2 skyPlane = vec2((p.x - 0.5) * ceilZ * 0.86, ceilZ * 0.38);
    float sw = fbm4(skyPlane * 0.54 + vec2(-t * 0.008, 2.7));
    float haze = fbm4(skyPlane * vec2(0.70, 0.98) + vec2(-t * 0.015 + sw * 0.52, 0.9));
    dayCol += vec3(0.030, 0.029, 0.026) * (haze - 0.48) * skyBand * mSky;
  }

  if (mFog > 0.005) {
    float interior = texture2D(uDayFlow, p).b;
    vec2 vel = dayVelocity(uDayFlow, p, t);
    float rho = sampleFluid(p, vel);
    float rhoLit = sampleFluid(p + vec2(-0.003, -0.010), vel);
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
    shadedMist += canvasWeave(uDayTex, p, uTexRes, dayBase) * 0.48;

    float fogMix = featherEdge * clamp(0.80 * depthPresence, 0.0, 0.88);
    dayCol = mix(valleyCanvas, shadedMist, fogMix);
  }

  float paperMatch = smoothstep(0.80, 0.20, p.y) * 0.34;
  float centerPad = exp(-pow((uvTop.x - 0.5) / 0.42, 2.0) - pow((uvTop.y - 0.44) / 0.27, 2.0)) * 0.14;
  float lightScrim = clamp(uVeil + paperMatch + centerPad, 0.0, 0.94);
  dayCol = mix(dayCol, uFloor, lightScrim);

  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  dayCol += (ign - 0.5) * (1.4 / 255.0);

  gl_FragColor = vec4(clamp(dayCol, 0.0, 1.0), 1.0);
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
    return { veil: 0.94, speed: 0.42 };
  }
  if (intensity === 'subtle') {
    return {
      veil: state === 'auth' ? (dark ? 0.50 : 0.46) : (dark ? 0.42 : 0.38),
      speed: 0.72,
    };
  }
  if (state === 'auth') {
    return { veil: dark ? 0.36 : 0.32, speed: 0.75 };
  }
  if (state === 'focus') {
    return { veil: dark ? 0.20 : 0.16, speed: 0.80 };
  }
  return { veil: dark ? 0.04 : 0.03, speed: 1.0 };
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

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const inputType = ((target as HTMLInputElement).type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(inputType);
  }
  return false;
}

function detectSoftwareGpu(gl: WebGLRenderingContext): boolean {
  try {
    const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = debugExt
      ? String(gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL) ?? '')
      : String(gl.getParameter(gl.RENDERER) ?? '');
    return /swiftshader|llvmpipe|softpipe|software/i.test(renderer);
  } catch {
    return false;
  }
}

function scheduleAfterFirstPaint(fn: () => void): () => void {
  let cancelled = false;
  let rafId: number | null = null;
  let idleId: number | null = null;
  let timerId: ReturnType<typeof setTimeout> | null = null;

  const run = () => {
    idleId = null;
    timerId = null;
    if (!cancelled) fn();
  };

  rafId = requestAnimationFrame(() => {
    rafId = null;
    if (cancelled) return;
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(run, { timeout: 350 });
    } else {
      timerId = setTimeout(run, 150);
    }
  });

  return () => {
    cancelled = true;
    if (rafId !== null) cancelAnimationFrame(rafId);
    if (idleId !== null && typeof window !== 'undefined' && typeof window.cancelIdleCallback === 'function') {
      window.cancelIdleCallback(idleId);
    }
    if (timerId !== null) clearTimeout(timerId);
  };
}

/**
 * Full-viewport locked-camera living photograph pairing Still Sea and Shrouded
 * Moonrise (dark: backlit drifting coastal stratus crossing a stationary moon,
 * coupled live with dispersed long-period rolling midnight swells while the
 * distant left headlands stay still) and Pale Alpine Mist (light: gentle
 * topography-following morning fog simulation across locked ridges). Renders a
 * single poised still frame under `prefers-reduced-motion: reduce`.
 */
export function AlpinePaintingCanvas({
  state = 'idle',
  intensity = 'full',
  contained = false,
  className = '',
}: AlpinePaintingCanvasProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containedRef = useRef<boolean>(contained);
  const renderNowRef = useRef<(() => void) | null>(null);
  const stateRef = useRef<PaintingStageState>(state);
  const intensityRef = useRef<'full' | 'subtle'>(intensity);
  stateRef.current = state;
  intensityRef.current = intensity;
  containedRef.current = contained;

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
    let inView = true;
    let inputFocused = isEditableTarget(document.activeElement);
    let typingPaused = false;
    let typingResumeTimer: ReturnType<typeof setTimeout> | null = null;
    let blurCheckTimer: ReturnType<typeof setTimeout> | null = null;
    let resizeRaf: number | null = null;

    let onThemeMutated: (() => void) | null = null;
    let onVisibilityStateChange: (() => void) | null = null;
    let onPlaybackGateChange: (() => void) | null = null;
    let cleanupWebGL: (() => void) | null = null;

    const themeObserver = new MutationObserver(() => {
      const nextTheme = sampleTheme();
      theme = nextTheme;
      setIsDarkFallback(theme.dark);
      onThemeMutated?.();
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: THEME_ATTRS,
    });

    const observeTarget = stageRef.current ?? canvas;
    const intersectionObserver =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              const entry = entries[0];
              const nextInView = entry ? entry.isIntersecting : true;
              if (inView === nextInView) return;
              inView = nextInView;
              onPlaybackGateChange?.();
            },
            { rootMargin: '80px' },
          )
        : null;
    intersectionObserver?.observe(observeTarget);

    const onFocusIn = (e: FocusEvent) => {
      if (isEditableTarget(e.target)) {
        if (blurCheckTimer !== null) {
          clearTimeout(blurCheckTimer);
          blurCheckTimer = null;
        }
        if (!inputFocused) {
          inputFocused = true;
          onPlaybackGateChange?.();
        }
      }
    };

    const onFocusOut = () => {
      if (blurCheckTimer !== null) clearTimeout(blurCheckTimer);
      blurCheckTimer = setTimeout(() => {
        blurCheckTimer = null;
        if (disposed) return;
        const nextFocused = isEditableTarget(document.activeElement);
        if (nextFocused !== inputFocused) {
          inputFocused = nextFocused;
          onPlaybackGateChange?.();
        }
      }, 180);
    };

    const onTypingActivity = (e: Event) => {
      if (!isEditableTarget(e.target) && !isEditableTarget(document.activeElement)) return;
      inputFocused = true;
      const wasPaused = typingPaused;
      typingPaused = true;
      if (!wasPaused) onPlaybackGateChange?.();
      if (typingResumeTimer !== null) clearTimeout(typingResumeTimer);
      typingResumeTimer = setTimeout(() => {
        typingResumeTimer = null;
        if (disposed) return;
        typingPaused = false;
        inputFocused = isEditableTarget(document.activeElement);
        onPlaybackGateChange?.();
      }, 800);
    };

    const onVisibility = () => {
      onVisibilityStateChange?.();
    };

    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('keydown', onTypingActivity, { passive: true, capture: true });
    document.addEventListener('input', onTypingActivity, { passive: true, capture: true });
    document.addEventListener('visibilitychange', onVisibility);

    const cancelDeferredBoot = scheduleAfterFirstPaint(() => {
      if (disposed) return;

      const gl = canvas.getContext('webgl', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: 'low-power',
        preserveDrawingBuffer: false,
      });
      if (!gl) return;

      const isSoftwareGpu = detectSoftwareGpu(gl);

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

      // Compile pipelines lazily per theme so Dark Mode never compiles 4 unused
      // alpine fluid shaders or allocates 4 FBO simulation textures on mount.
      let seaPipelineAttempted = false;
      let seaProg: WebGLProgram | null = null;
      let seaLoc: {
        tex: WebGLUniformLocation | null;
        mask: WebGLUniformLocation | null;
        base: WebGLUniformLocation | null;
        res: WebGLUniformLocation | null;
        texRes: WebGLUniformLocation | null;
        time: WebGLUniformLocation | null;
        veil: WebGLUniformLocation | null;
        reduced: WebGLUniformLocation | null;
        floor: WebGLUniformLocation | null;
      } | null = null;

      let dayPipelineAttempted = false;
      let daySeedProg: WebGLProgram | null = null;
      let dayAdvectProg: WebGLProgram | null = null;
      let dayCorrectProg: WebGLProgram | null = null;
      let dayDisplayProg: WebGLProgram | null = null;
      let daySimTargets: Array<SimTarget | null> = [];
      let daySimSupported = false;
      let simPrev: SimTarget | null = null;
      let simCurr: SimTarget | null = null;
      let simFwd: SimTarget | null = null;
      let simBwd: SimTarget | null = null;
      let advLoc: {
        src: WebGLUniformLocation | null;
        flow: WebGLUniformLocation | null;
        dt: WebGLUniformLocation | null;
        time: WebGLUniformLocation | null;
      } | null = null;
      let corLoc: {
        orig: WebGLUniformLocation | null;
        fwd: WebGLUniformLocation | null;
        bwd: WebGLUniformLocation | null;
        flow: WebGLUniformLocation | null;
        dt: WebGLUniformLocation | null;
        time: WebGLUniformLocation | null;
      } | null = null;
      let dayLoc: {
        tex: WebGLUniformLocation | null;
        mask: WebGLUniformLocation | null;
        flow: WebGLUniformLocation | null;
        base: WebGLUniformLocation | null;
        sPrev: WebGLUniformLocation | null;
        sCurr: WebGLUniformLocation | null;
        res: WebGLUniformLocation | null;
        texRes: WebGLUniformLocation | null;
        time: WebGLUniformLocation | null;
        alpha: WebGLUniformLocation | null;
        stepDt: WebGLUniformLocation | null;
        veil: WebGLUniformLocation | null;
        reduced: WebGLUniformLocation | null;
        floor: WebGLUniformLocation | null;
      } | null = null;

      const ensureSeaPipeline = () => {
        if (seaPipelineAttempted || disposed || gl.isContextLost()) return;
        seaPipelineAttempted = true;
        seaProg = createProgram(gl, VERT_SRC, SEA_DISPLAY_FRAG_SRC);
        if (seaProg) {
          seaLoc = {
            tex: gl.getUniformLocation(seaProg, 'uSeaTex'),
            mask: gl.getUniformLocation(seaProg, 'uSeaMask'),
            base: gl.getUniformLocation(seaProg, 'uSeaBase'),
            res: gl.getUniformLocation(seaProg, 'uRes'),
            texRes: gl.getUniformLocation(seaProg, 'uTexRes'),
            time: gl.getUniformLocation(seaProg, 'uTime'),
            veil: gl.getUniformLocation(seaProg, 'uVeil'),
            reduced: gl.getUniformLocation(seaProg, 'uReduced'),
            floor: gl.getUniformLocation(seaProg, 'uFloor'),
          };
        }
      };

      const ensureDayPipeline = () => {
        if (dayPipelineAttempted || disposed || gl.isContextLost()) return;
        dayPipelineAttempted = true;
        daySeedProg = createProgram(gl, VERT_SRC, DAY_SEED_FRAG_SRC);
        dayAdvectProg = createProgram(gl, VERT_SRC, DAY_ADVECT_FRAG_SRC);
        dayCorrectProg = createProgram(gl, VERT_SRC, DAY_CORRECT_FRAG_SRC);
        dayDisplayProg = createProgram(gl, VERT_SRC, DAY_DISPLAY_FRAG_SRC);
        if (daySeedProg && dayAdvectProg && dayCorrectProg && dayDisplayProg) {
          daySimTargets = [
            createSimTarget(gl, SIM_W, SIM_H),
            createSimTarget(gl, SIM_W, SIM_H),
            createSimTarget(gl, SIM_W, SIM_H),
            createSimTarget(gl, SIM_W, SIM_H),
          ];
          daySimSupported = daySimTargets.length === 4 && daySimTargets.every(Boolean);
          if (daySimSupported) {
            simPrev = daySimTargets[0];
            simCurr = daySimTargets[1];
            simFwd = daySimTargets[2];
            simBwd = daySimTargets[3];
          }
          advLoc = {
            src: gl.getUniformLocation(dayAdvectProg, 'uSrc'),
            flow: gl.getUniformLocation(dayAdvectProg, 'uDayFlow'),
            dt: gl.getUniformLocation(dayAdvectProg, 'uDt'),
            time: gl.getUniformLocation(dayAdvectProg, 'uTime'),
          };
          corLoc = {
            orig: gl.getUniformLocation(dayCorrectProg, 'uOrig'),
            fwd: gl.getUniformLocation(dayCorrectProg, 'uFwd'),
            bwd: gl.getUniformLocation(dayCorrectProg, 'uBwd'),
            flow: gl.getUniformLocation(dayCorrectProg, 'uDayFlow'),
            dt: gl.getUniformLocation(dayCorrectProg, 'uDt'),
            time: gl.getUniformLocation(dayCorrectProg, 'uTime'),
          };
          dayLoc = {
            tex: gl.getUniformLocation(dayDisplayProg, 'uDayTex'),
            mask: gl.getUniformLocation(dayDisplayProg, 'uDayMask'),
            flow: gl.getUniformLocation(dayDisplayProg, 'uDayFlow'),
            base: gl.getUniformLocation(dayDisplayProg, 'uDayBase'),
            sPrev: gl.getUniformLocation(dayDisplayProg, 'uSimPrev'),
            sCurr: gl.getUniformLocation(dayDisplayProg, 'uSimCurr'),
            res: gl.getUniformLocation(dayDisplayProg, 'uRes'),
            texRes: gl.getUniformLocation(dayDisplayProg, 'uTexRes'),
            time: gl.getUniformLocation(dayDisplayProg, 'uTime'),
            alpha: gl.getUniformLocation(dayDisplayProg, 'uAlpha'),
            stepDt: gl.getUniformLocation(dayDisplayProg, 'uStepDt'),
            veil: gl.getUniformLocation(dayDisplayProg, 'uVeil'),
            reduced: gl.getUniformLocation(dayDisplayProg, 'uReduced'),
            floor: gl.getUniformLocation(dayDisplayProg, 'uFloor'),
          };
        }
      };

      const seaTex = createImageTexture(gl, [14, 14, 15, 255]);
      const seaMaskTex = createImageTexture(gl, [0, 0, 0, 255]);
      const seaBaseTex = createImageTexture(gl, [22, 22, 22, 255]);
      const dayTex = createImageTexture(gl, [238, 236, 232, 255]);
      const dayMaskTex = createImageTexture(gl, [0, 0, 0, 255]);
      const dayFlowTex = createImageTexture(gl, [128, 128, 0, 255]);
      const dayBaseTex = createImageTexture(gl, [224, 222, 216, 255]);

      const loaded = {
        seaTex: false,
        seaMask: false,
        seaBase: false,
        dayTex: false,
        dayMask: false,
        dayFlow: false,
        dayBase: false,
      };
      let daySeeded = false;
      let seaW = 1280;
      let seaH = 720;
      let dayW = 1280;
      let dayH = 720;

      let rafId: number | null = null;
      let lastTs = performance.now();
      let seaTime = SEA_INIT_TIME;
      let dayClock = 0;
      let dayAccum = 0;
      let prevThemeDark = theme.dark;

      const initial = targetParams(stateRef.current, intensityRef.current, theme.dark);
      let curVeil = initial.veil;
      let curSpeed = initial.speed;
      let curFloor: [number, number, number] = [...theme.floor];

      const runDayAdvect = (src: WebGLTexture, dst: WebGLFramebuffer, dt: number, t: number) => {
        if (!dayAdvectProg || !advLoc) return;
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst);
        gl.viewport(0, 0, SIM_W, SIM_H);
        gl.useProgram(dayAdvectProg);
        bindQuad(dayAdvectProg);
        bindTex(0, src, advLoc.src);
        bindTex(1, dayFlowTex, advLoc.flow);
        gl.uniform1f(advLoc.dt, dt);
        gl.uniform1f(advLoc.time, t);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      };

      const stepDayFluid = () => {
        if (!dayCorrectProg || !corLoc || !simPrev || !simCurr || !simFwd || !simBwd) return;
        runDayAdvect(simCurr.tex, simFwd.fbo, STEP_SEC, dayClock);
        runDayAdvect(simFwd.tex, simBwd.fbo, -STEP_SEC, dayClock + STEP_SEC);
        gl.bindFramebuffer(gl.FRAMEBUFFER, simPrev.fbo);
        gl.viewport(0, 0, SIM_W, SIM_H);
        gl.useProgram(dayCorrectProg);
        bindQuad(dayCorrectProg);
        bindTex(0, simCurr.tex, corLoc.orig);
        bindTex(1, simFwd.tex, corLoc.fwd);
        bindTex(2, simBwd.tex, corLoc.bwd);
        bindTex(3, dayFlowTex, corLoc.flow);
        gl.uniform1f(corLoc.dt, STEP_SEC);
        gl.uniform1f(corLoc.time, dayClock + STEP_SEC);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        const oldPrev = simPrev;
        simPrev = simCurr;
        simCurr = oldPrev;
        dayClock += STEP_SEC;
      };

      const ensureDaySeeded = () => {
        if (daySeeded || !daySimSupported || !daySeedProg || !simPrev || !simCurr || !loaded.dayFlow) return;
        if (disposed || gl.isContextLost()) return;
        daySeeded = true;
        dayClock = 0;
        dayAccum = 0;
        gl.viewport(0, 0, SIM_W, SIM_H);
        gl.useProgram(daySeedProg);
        bindQuad(daySeedProg);
        gl.bindFramebuffer(gl.FRAMEBUFFER, simPrev.fbo);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        gl.bindFramebuffer(gl.FRAMEBUFFER, simCurr.fbo);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        const isNarrow = window.innerWidth <= 768;
        const prewarmBudget = isSoftwareGpu
          ? (reduced ? 6 : 4)
          : isNarrow
            ? (reduced ? 24 : 16)
            : Math.min(PREWARM_STEPS, reduced ? 48 : 36);
        for (let i = 0; i < prewarmBudget; i += 1) {
          stepDayFluid();
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      };

      const isActiveSceneReady = () => {
        if (theme.dark) {
          return Boolean(seaProg && seaLoc && loaded.seaTex && loaded.seaMask && loaded.seaBase);
        }
        return daySimSupported && loaded.dayTex && loaded.dayMask && loaded.dayFlow && loaded.dayBase;
      };

      const canRunLoop = () =>
        !reduced && !document.hidden && !disposed && inView && !inputFocused && !typingPaused;

      const render = (now: number, snapToTarget = false) => {
        if (disposed || gl.isContextLost() || !isActiveSceneReady()) return;
        const dt = Math.min(0.08, Math.max(0, (now - lastTs) / 1000));
        lastTs = now;

        const goal = targetParams(stateRef.current, intensityRef.current, theme.dark);
        const k = reduced || snapToTarget ? 1 : 1 - Math.exp(-dt * 3.0);
        curVeil += (goal.veil - curVeil) * k;
        curSpeed += (goal.speed - curSpeed) * k;
        curFloor = [
          curFloor[0] + (theme.floor[0] - curFloor[0]) * k,
          curFloor[1] + (theme.floor[1] - curFloor[1]) * k,
          curFloor[2] + (theme.floor[2] - curFloor[2]) * k,
        ];

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);

        if (theme.dark) {
          if (!seaProg || !seaLoc) return;
          if (!reduced && !snapToTarget) {
            seaTime += dt * curSpeed;
          }
          gl.useProgram(seaProg);
          bindQuad(seaProg);
          bindTex(0, seaTex, seaLoc.tex);
          bindTex(1, seaMaskTex, seaLoc.mask);
          bindTex(2, seaBaseTex, seaLoc.base);
          gl.uniform2f(seaLoc.res, canvas.width, canvas.height);
          gl.uniform2f(seaLoc.texRes, seaW, seaH);
          gl.uniform1f(seaLoc.time, seaTime);
          gl.uniform1f(seaLoc.veil, curVeil);
          gl.uniform1f(seaLoc.reduced, reduced ? 1 : 0);
          gl.uniform3f(seaLoc.floor, curFloor[0], curFloor[1], curFloor[2]);
          gl.drawArrays(gl.TRIANGLES, 0, 6);
          return;
        }

        if (!dayDisplayProg || !dayLoc || !simPrev || !simCurr) return;
        ensureDaySeeded();
        if (!reduced && !snapToTarget) {
          dayAccum += dt * curSpeed;
          let guard = 0;
          while (dayAccum >= STEP_SEC && guard < 2) {
            stepDayFluid();
            dayAccum -= STEP_SEC;
            guard += 1;
          }
        }
        const displayTime = dayClock - STEP_SEC + (reduced ? STEP_SEC : dayAccum);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.useProgram(dayDisplayProg);
        bindQuad(dayDisplayProg);
        bindTex(0, dayTex, dayLoc.tex);
        bindTex(1, dayMaskTex, dayLoc.mask);
        bindTex(2, dayFlowTex, dayLoc.flow);
        bindTex(3, dayBaseTex, dayLoc.base);
        bindTex(4, simPrev.tex, dayLoc.sPrev);
        bindTex(5, simCurr.tex, dayLoc.sCurr);
        gl.uniform2f(dayLoc.res, canvas.width, canvas.height);
        gl.uniform2f(dayLoc.texRes, dayW, dayH);
        gl.uniform1f(dayLoc.time, displayTime);
        gl.uniform1f(dayLoc.alpha, reduced ? 1 : dayAccum / STEP_SEC);
        gl.uniform1f(dayLoc.stepDt, STEP_SEC);
        gl.uniform1f(dayLoc.veil, curVeil);
        gl.uniform1f(dayLoc.reduced, reduced ? 1 : 0);
        gl.uniform3f(dayLoc.floor, curFloor[0], curFloor[1], curFloor[2]);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      };

      const stop = () => {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
      };

      let lastPaintTs = 0;
      const tick = (now: number) => {
        rafId = null;
        if (!canRunLoop()) return;
        const minFrameInterval = isSoftwareGpu ? 50 : window.innerWidth <= 768 ? 40 : 36;
        if (now - lastPaintTs >= minFrameInterval) {
          lastPaintTs = now;
          render(now);
        }
        if (canRunLoop()) {
          rafId = requestAnimationFrame(tick);
        }
      };

      const start = () => {
        if (!canRunLoop() || rafId !== null) return;
        lastTs = performance.now();
        rafId = requestAnimationFrame(tick);
      };

      const syncPlayback = () => {
        if (canRunLoop()) start();
        else stop();
      };

      const syncReady = () => {
        if (theme.dark) ensureSeaPipeline();
        else ensureDayPipeline();
        if (!theme.dark) ensureDaySeeded();
        const ready = isActiveSceneReady();
        if (ready && inView && !document.hidden && !typingPaused) {
          render(performance.now(), !canRunLoop());
        }
        setGlReady(ready);
        if (ready) syncPlayback();
      };

      const loadTex = (
        url: string,
        tex: WebGLTexture | null,
        key: keyof typeof loaded,
        sizeTarget?: 'sea' | 'day',
      ) => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => {
          if (disposed || !tex || gl.isContextLost()) return;
          if (sizeTarget === 'sea') {
            seaW = img.naturalWidth || seaW;
            seaH = img.naturalHeight || seaH;
          } else if (sizeTarget === 'day') {
            dayW = img.naturalWidth || dayW;
            dayH = img.naturalHeight || dayH;
          }
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
          loaded[key] = true;
          syncReady();
        };
        img.src = url;
      };

      const resize = () => {
        if (disposed || gl.isContextLost()) return;
        const isNarrow = window.innerWidth <= 768;
        const maxDpr = isSoftwareGpu ? 0.75 : isNarrow ? 1.0 : 1.25;
        const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
        const host = containedRef.current ? stageRef.current : null;
        const w = host && host.clientWidth > 0 ? host.clientWidth : window.innerWidth;
        const h = host && host.clientHeight > 0 ? host.clientHeight : window.innerHeight;
        const nextW = Math.max(1, Math.round(w * dpr));
        const nextH = Math.max(1, Math.round(h * dpr));
        if (canvas.width !== nextW || canvas.height !== nextH) {
          canvas.width = nextW;
          canvas.height = nextH;
        }
        if (inView && !document.hidden && !typingPaused) {
          render(performance.now(), !canRunLoop());
        }
      };

      const scheduleResize = () => {
        if (disposed || resizeRaf !== null) return;
        resizeRaf = requestAnimationFrame(() => {
          resizeRaf = null;
          resize();
        });
      };

      const onReducedChange = (e: MediaQueryListEvent) => {
        reduced = e.matches;
        if (reduced) {
          stop();
          if (inView && !document.hidden) render(performance.now(), true);
        } else {
          start();
        }
      };

      const onContextLost = (e: Event) => {
        e.preventDefault();
        stop();
        setGlReady(false);
      };

      let seaLoadedStarted = false;
      let dayLoadedStarted = false;
      const ensureActiveThemeTextures = () => {
        if (theme.dark) {
          ensureSeaPipeline();
          if (!seaLoadedStarted) {
            seaLoadedStarted = true;
            loadTex(stillSeaMoonriseUrl, seaTex, 'seaTex', 'sea');
            loadTex(stillSeaMaskUrl, seaMaskTex, 'seaMask');
            loadTex(stillSeaBaseUrl, seaBaseTex, 'seaBase');
          }
        } else {
          ensureDayPipeline();
          if (!dayLoadedStarted) {
            dayLoadedStarted = true;
            loadTex(paleAlpineMistUrl, dayTex, 'dayTex', 'day');
            loadTex(paleAlpineMaskUrl, dayMaskTex, 'dayMask');
            loadTex(paleAlpineFlowUrl, dayFlowTex, 'dayFlow');
            loadTex(paleAlpineBaseUrl, dayBaseTex, 'dayBase');
          }
        }
      };

      onThemeMutated = () => {
        const modeChanged = theme.dark !== prevThemeDark;
        prevThemeDark = theme.dark;
        if (modeChanged) {
          curFloor = [...theme.floor];
          curVeil = targetParams(stateRef.current, intensityRef.current, theme.dark).veil;
        }
        ensureActiveThemeTextures();
        syncReady();
      };

      onVisibilityStateChange = syncPlayback;
      onPlaybackGateChange = syncPlayback;

      renderNowRef.current = () => {
        if (!typingPaused && inView && !document.hidden && !canRunLoop()) {
          render(performance.now(), true);
        }
      };

      ensureActiveThemeTextures();
      resize();
      syncPlayback();

      const resizeObserver =
        containedRef.current && typeof ResizeObserver !== 'undefined' && stageRef.current
          ? new ResizeObserver(() => scheduleResize())
          : null;
      if (resizeObserver && stageRef.current) {
        resizeObserver.observe(stageRef.current);
      }

      window.addEventListener('resize', scheduleResize, { passive: true });
      reducedMq.addEventListener('change', onReducedChange);
      canvas.addEventListener('webglcontextlost', onContextLost);

      cleanupWebGL = () => {
        renderNowRef.current = null;
        onThemeMutated = null;
        onVisibilityStateChange = null;
        onPlaybackGateChange = null;
        stop();
        if (resizeRaf !== null) {
          cancelAnimationFrame(resizeRaf);
          resizeRaf = null;
        }
        resizeObserver?.disconnect();
        window.removeEventListener('resize', scheduleResize);
        reducedMq.removeEventListener('change', onReducedChange);
        canvas.removeEventListener('webglcontextlost', onContextLost);
        if (!gl.isContextLost()) {
          for (const tex of [seaTex, seaMaskTex, seaBaseTex, dayTex, dayMaskTex, dayFlowTex, dayBaseTex]) {
            if (tex) gl.deleteTexture(tex);
          }
          for (const st of daySimTargets) {
            if (st) {
              gl.deleteFramebuffer(st.fbo);
              gl.deleteTexture(st.tex);
            }
          }
          if (quad) gl.deleteBuffer(quad);
          if (seaProg) gl.deleteProgram(seaProg);
          if (daySeedProg) gl.deleteProgram(daySeedProg);
          if (dayAdvectProg) gl.deleteProgram(dayAdvectProg);
          if (dayCorrectProg) gl.deleteProgram(dayCorrectProg);
          if (dayDisplayProg) gl.deleteProgram(dayDisplayProg);
          gl.getExtension('WEBGL_lose_context')?.loseContext();
        }
      };
    });

    return () => {
      disposed = true;
      cancelDeferredBoot();
      if (typingResumeTimer !== null) {
        clearTimeout(typingResumeTimer);
        typingResumeTimer = null;
      }
      if (blurCheckTimer !== null) {
        clearTimeout(blurCheckTimer);
        blurCheckTimer = null;
      }
      intersectionObserver?.disconnect();
      themeObserver.disconnect();
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      document.removeEventListener('keydown', onTypingActivity, true);
      document.removeEventListener('input', onTypingActivity, true);
      document.removeEventListener('visibilitychange', onVisibility);
      cleanupWebGL?.();
    };
  }, []);

  const fallbackVeil = targetParams(state, intensity, isDarkFallback).veil;

  return (
    <div
      ref={stageRef}
      aria-hidden="true"
      className={`poly-alpine-stage ${className}`.trim()}
      data-painting-state={state}
      data-painting-intensity={intensity}
      style={{
        position: contained ? 'absolute' : 'fixed',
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
        src={isDarkFallback ? stillSeaMoonriseUrl : paleAlpineMistUrl}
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
