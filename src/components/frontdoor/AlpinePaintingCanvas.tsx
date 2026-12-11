import { useEffect, useRef, useState } from 'react';
import silentPeaksNightUrl from '@/assets/frontdoor/silent-peaks-night.jpg';
import silentPeaksMaskUrl from '@/assets/frontdoor/silent-peaks-mask.png';
import paleAlpineMistUrl from '@/assets/frontdoor/pale-alpine-mist.jpg';
import paleAlpineMaskUrl from '@/assets/frontdoor/pale-alpine-mask.png';

export type PaintingStageState = 'idle' | 'focus' | 'auth' | 'handoff';

export interface AlpinePaintingCanvasProps {
  /** Gently calms pace and softly deepens contrast when typing, signing in, or entering chat. */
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
uniform sampler2D uNightMask;
uniform sampler2D uDayTex;
uniform sampler2D uDayMask;
uniform vec2 uRes;
uniform vec2 uTexRes;
uniform float uTime;
uniform float uLightMix;
uniform float uVeil;
uniform float uReduced;
uniform vec3 uFloor;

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
    p = rot * p * 2.03 + vec2(17.3, 11.7);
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
    p = rot * p * 2.02 + vec2(13.1, 21.4);
    a *= 0.5;
  }
  return v;
}

// Locked tripod aspect-fill projection — zero zoom, drift, or stretch.
vec2 lockedCoverUv(vec2 uv, vec2 viewRes, vec2 texRes) {
  float viewAspect = viewRes.x / max(1.0, viewRes.y);
  float texAspect = texRes.x / max(1.0, texRes.y);
  float anchorY = mix(0.64, 0.54, smoothstep(0.7, 1.45, viewAspect));
  vec2 anchor = vec2(0.5, anchorY);
  vec2 scale = viewAspect > texAspect
    ? vec2(1.0, texAspect / viewAspect)
    : vec2(viewAspect / texAspect, 1.0);
  return clamp((uv - anchor) * scale + anchor, vec2(0.001), vec2(0.999));
}

// Divergence-free painterly curl warp in valley-plane coordinates so fog billows
// organically around spurs instead of sliding horizontally like a rigid strip.
vec2 valleyCurl(vec2 q, float t) {
  float n1 = fbm4(q * 0.50 + vec2(-t * 0.085, t * 0.032));
  float n2 = fbm4(q * 0.50 + vec2(4.7 - t * 0.068, 9.2 - t * 0.028));
  return vec2(n1 - 0.5, (n2 - 0.5) * 0.92);
}

// Dual-phase Vlachos flow advection strictly guarded by the valley mask channel
// so dark mountain silhouettes and snow crests never smear into flowing mist.
vec3 advectMaskedMist(
  sampler2D photoTex,
  sampler2D maskTex,
  vec2 p,
  vec3 baseCol,
  vec2 flowUv,
  float cycleTime,
  float phaseJitter,
  float maskWeight,
  bool isNearChannel
) {
  if (maskWeight <= 0.01) return baseCol;

  float t0 = fract(cycleTime + phaseJitter);
  float t1 = fract(cycleTime + phaseJitter + 0.5);
  float blend = abs(2.0 * t0 - 1.0);
  blend = blend * blend * (3.0 - 2.0 * blend);

  vec2 uv0 = clamp(p - flowUv * (t0 - 0.5), vec2(0.002), vec2(0.998));
  vec2 uv1 = clamp(p - flowUv * (t1 - 0.5), vec2(0.002), vec2(0.998));

  vec3 m0v = texture2D(maskTex, uv0).rgb;
  vec3 m1v = texture2D(maskTex, uv1).rgb;
  float m0 = isNearChannel ? m0v.b : m0v.g;
  float m1 = isNearChannel ? m1v.b : m1v.g;

  // Reject taps that step onto stationary rock faces, preserving crisp occlusion.
  float w0 = smoothstep(0.14, 0.58, m0);
  float w1 = smoothstep(0.14, 0.58, m1);

  vec3 c0 = mix(baseCol, texture2D(photoTex, uv0).rgb, w0);
  vec3 c1 = mix(baseCol, texture2D(photoTex, uv1).rgb, w1);
  vec3 flowed = mix(c0, c1, blend);

  return mix(baseCol, flowed, maskWeight);
}

// Layered volumetric fog billows in gently foreshortened valley-plane space.
// Avoids steep vertical compression so distant fog curls like soft mist banks, not water lines.
float mistCloud(vec2 worldXZ, float t, vec2 wind, float scale) {
  vec2 q = worldXZ * scale;
  vec2 warp = valleyCurl(q * 0.68, t);
  vec2 pBroad = q * vec2(0.84, 0.68) - wind * t + warp * 1.18;
  vec2 pWisp = q * vec2(1.34, 1.08) - wind * (t * 1.38) - warp * 0.88 + vec2(6.3, 2.8);
  float broad = fbm5(pBroad);
  float wisp = fbm4(pWisp);
  float combined = broad * 0.64 + wisp * 0.36;
  return smoothstep(0.31, 0.79, combined);
}

// Organic high-altitude optical scintillation on a real fixed painted star.
// Both dims slightly below and brightens softly above the original painted dot
// so the star genuinely twinkles against crisp locked mountain air.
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
  if (abs(delta.x) > 0.016 || abs(delta.y) > 0.028 || skyMask < 0.5) {
    return col;
  }

  vec2 metric = vec2(delta.x * texAspect, delta.y);
  float dist = length(metric);

  // Calm baseline modulated by three incommensurate atmospheric waves plus occasional crisp peak.
  float f1 = 0.72 + fract(seed * 1.37) * 0.68;
  float f2 = 1.63 + fract(seed * 2.91) * 1.15;
  float f3 = 3.11 + fract(seed * 5.23) * 1.65;
  float wave =
    0.46 * sin(t * f1 + seed * 19.7) +
    0.34 * sin(t * f2 + seed * 43.3) +
    0.20 * sin(t * f3 + seed * 71.9);
  float glint = pow(clamp(wave * 0.5 + 0.5, 0.0, 1.0), 2.8);
  float dipFactor = mix(1.0, 0.44 + 0.56 * (wave * 0.5 + 0.5), motion);
  float lift = mix(0.0, glint * (0.28 + 0.48 * strength), motion);

  float coreRad = 0.0019 + 0.0010 * strength;
  float coreMask = smoothstep(coreRad * 2.05, coreRad * 0.25, dist);

  // Sample smooth surrounding charcoal sky ring to dim the painted dot realistically.
  vec2 ring = vec2(4.2) / uTexRes;
  vec3 localSky = 0.25 * (
    texture2D(uNightTex, center + vec2(ring.x, 0.0)).rgb +
    texture2D(uNightTex, center - vec2(ring.x, 0.0)).rgb +
    texture2D(uNightTex, center + vec2(0.0, ring.y)).rgb +
    texture2D(uNightTex, center - vec2(0.0, ring.y)).rgb
  );

  vec3 dimmed = mix(localSky, col, dipFactor);
  vec3 outCol = mix(col, dimmed, coreMask * (0.68 + 0.26 * strength));

  // Soft airy refractive bloom during brightness crests — crisp circular optics, no cartoon flares.
  float tightPin = smoothstep(coreRad * 1.15, 0.00018, dist);
  float airHalo = exp(-dist * dist / (2.0 * pow(0.0028 + 0.0022 * strength, 2.0)));
  vec3 starTint = mix(vec3(0.90, 0.93, 0.98), vec3(0.97, 0.95, 0.91), fract(seed * 3.7) * 0.35);
  outCol += starTint * (tightPin * 0.88 + airHalo * 0.26) * lift * skyMask;

  return outCol;
}

// Sparse faint background stars revealed gently in clear upper sky corners.
float subtleFieldStars(vec2 p, float texAspect, float t, float motion, float skyMask) {
  float upper = skyMask * smoothstep(0.58, 0.14, p.y) * smoothstep(0.02, 0.08, p.y);
  if (upper <= 0.001) return 0.0;

  // Keep the band directly behind the hairline POLYPHONIC wordmark calm and undisturbed.
  float wordmarkQuiet = smoothstep(0.08, 0.24, length((p - vec2(0.50, 0.39)) * vec2(1.0, 2.1)));
  vec2 grid = vec2(24.0, 10.0);
  vec2 id = floor(p * grid);
  vec2 f = fract(p * grid);

  float seed = hash21(id + vec2(14.3, 27.9));
  if (seed < 0.915) return 0.0;

  vec2 pos = vec2(
    0.20 + 0.60 * hash21(id + vec2(5.1, 41.2)),
    0.20 + 0.60 * hash21(id + vec2(63.4, 8.7))
  );
  vec2 d = (f - pos) / grid * vec2(texAspect, 1.0);
  float dist = length(d);
  float pin = smoothstep(0.00165, 0.00022, dist);
  float halo = smoothstep(0.0044, 0.0005, dist) * 0.14;

  float rate = 0.55 + fract(seed * 19.1) * 0.85;
  float rate2 = 1.41 + fract(seed * 37.7) * 1.12;
  float pulse = 0.5 + 0.5 * (0.65 * sin(t * rate + seed * 53.0) + 0.35 * sin(t * rate2 + seed * 17.0));
  float twinkle = mix(0.22, pow(pulse, 2.4), motion);
  float mag = 0.14 + 0.22 * fract(seed * 61.3);

  return (pin + halo) * mag * twinkle * upper * wordmarkQuiet;
}

void main() {
  float motion = 1.0 - uReduced;
  float t = uTime;
  float texAspect = uTexRes.x / max(1.0, uTexRes.y);
  vec2 p = lockedCoverUv(vUv, uRes, uTexRes);

  vec3 nightBase = texture2D(uNightTex, p).rgb;
  vec3 dayBase = texture2D(uDayTex, p).rgb;
  vec3 nightCol = nightBase;
  vec3 dayCol = dayBase;

  // --- Nocturnal Silent Peaks Under Starlight ---
  if (uLightMix < 0.999) {
    vec3 mask = texture2D(uNightMask, p).rgb;
    float mSky = mask.r;
    float mFar = smoothstep(0.11, 0.72, mask.g);
    float mNear = smoothstep(0.09, 0.68, mask.b);
    float phaseJitter = fbm4(p * vec2(7.5, 11.0)) * 0.38;

    // 1. Faint high-altitude cloud veil gliding slowly eastward strictly behind the granite peaks.
    if (mSky > 0.005) {
      float skyHorizonBand = smoothstep(0.18, 0.66, p.y) * smoothstep(0.81, 0.71, p.y);
      float ceilZ = 1.0 / max(0.24, 0.92 - p.y);
      vec2 skyPlane = vec2((p.x - 0.5) * ceilZ * 0.95, ceilZ * 0.42);
      float veilWarp = fbm4(skyPlane * 0.62 + vec2(-t * 0.032, 1.4));
      float cirrus = fbm4(skyPlane * vec2(0.78, 1.05) + vec2(-t * 0.058 + veilWarp * 0.62, 3.2));
      float cirrusSoft = smoothstep(0.35, 0.82, cirrus);
      float centerGlow = 0.52 + 0.48 * smoothstep(0.62, 0.06, abs(p.x - 0.48));
      nightCol += vec3(0.052, 0.055, 0.060) * (cirrusSoft - 0.38) * skyHorizonBand * centerGlow * mSky;

      // Whisper-gentle twilight breath tucked directly behind the distant central saddle.
      float saddleBreath = exp(-pow((p.x - 0.48 - sin(t * 0.14) * 0.045 * motion) / 0.24, 2.0))
        * exp(-pow((p.y - 0.735) / 0.065, 2.0));
      nightCol += vec3(0.024, 0.026, 0.029) * saddleBreath * (0.55 + 0.45 * sin(t * 0.27) * motion) * mSky;
    }

    // 2. Real painted upper-sky stars (exact detected centroids in silent-peaks-night.jpg).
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

    // 3. Perspective ground-plane valley fog — locked mountain ridges occlude each plane in depth.
    if (mFar > 0.005 || mNear > 0.005) {
      float depthZ = 1.0 / max(0.115, p.y - 0.648);
      vec2 worldXZ = vec2((p.x - 0.50) * depthZ * 1.18, depthZ * 0.46);

      // Far alpine saddle river pouring softly out of the pass behind the dark mid-ground slopes.
      if (mFar > 0.005) {
        vec2 farSwirl = valleyCurl(worldXZ * 0.42 + vec2(1.9, 0.4), t * 0.68);
        vec2 farFlow = vec2(0.038, 0.007) + farSwirl * vec2(0.022, 0.011);
        nightCol = advectMaskedMist(
          uNightTex, uNightMask, p, nightCol, farFlow, t * 0.082, phaseJitter, mFar * 0.90, false
        );

        float dFar = mistCloud(worldXZ, t, vec2(0.24, -0.048), 0.96);
        float dFarUp = mistCloud(worldXZ + vec2(-0.10, 0.22), t, vec2(0.24, -0.048), 0.96);
        float farLit = clamp((dFar - dFarUp) * 1.75 + 0.54, 0.0, 1.0);
        vec3 farShade = vec3(0.20, 0.21, 0.23);
        vec3 farHighlight = vec3(0.52, 0.54, 0.58);
        vec3 farPigment = mix(farShade, farHighlight, farLit);
        nightCol = mix(nightCol, farPigment, dFar * 0.40 * mFar);
      }

      // Near foothill sea of fog rolling closer & noticeably faster around the dark knoll and pines.
      if (mNear > 0.005) {
        vec2 nearSwirl = valleyCurl(worldXZ * 0.62 + vec2(8.3, 3.1), t * 0.95);
        float fanX = (p.x - 0.48) * 0.022;
        vec2 nearFlow = vec2(0.064 + fanX, 0.012) + nearSwirl * vec2(0.032, 0.016);
        nightCol = advectMaskedMist(
          uNightTex, uNightMask, p, nightCol, nearFlow, t * 0.118, phaseJitter * 1.15 + 0.27, mNear * 0.96, true
        );

        float dNear = mistCloud(worldXZ + vec2(3.1, -1.4), t, vec2(0.46, -0.105), 1.04);
        float dNearUp = mistCloud(worldXZ + vec2(2.98, -1.16), t, vec2(0.46, -0.105), 1.04);
        float nearLit = clamp((dNear - dNearUp) * 1.95 + 0.54, 0.0, 1.0);
        vec3 nearShade = vec3(0.16, 0.17, 0.19);
        vec3 nearHighlight = vec3(0.55, 0.57, 0.61);
        vec3 nearPigment = mix(nearShade, nearHighlight, nearLit);

        // Soft curling tendrils rolling across the crest of the lower mist basin.
        float tendrils = smoothstep(
          0.52,
          0.86,
          fbm4(worldXZ * vec2(1.55, 1.48) - vec2(t * 0.68, -t * 0.15) + nearSwirl * 1.35)
        );
        float nearAlpha = clamp(dNear * 0.44 + tendrils * 0.19, 0.0, 0.64) * mNear;
        nightCol = mix(nightCol, nearPigment + vec3(0.055) * tendrils, nearAlpha);
      }
    }

    // Soft gallery vignette anchoring top corners & keeping headline legible without dulling valley mist.
    float centerPad = exp(-pow((vUv.x - 0.5) / 0.38, 2.0) - pow((vUv.y - 0.43) / 0.25, 2.0));
    float topEdge = smoothstep(0.22, 0.0, vUv.y);
    float sideEdge = smoothstep(0.36, 0.86, length((vUv - vec2(0.5, 0.60)) * vec2(1.05, 0.95)));
    float valleyClear = mix(1.0, 0.42, smoothstep(0.72, 0.92, vUv.y));
    float darkScrim = clamp(uVeil + centerPad * 0.15 + topEdge * 0.24 + sideEdge * 0.22 * valleyClear, 0.0, 0.94);
    nightCol = mix(nightCol, uFloor, darkScrim);
  }

  // --- Pale Alpine Mist (Paper, Alabaster, Studio Paper) ---
  if (uLightMix > 0.001) {
    vec3 mask = texture2D(uDayMask, p).rgb;
    float mSky = mask.r;
    float mFar = smoothstep(0.10, 0.72, mask.g);
    float mNear = smoothstep(0.08, 0.68, mask.b);
    float phaseJitter = fbm4(p * vec2(7.0, 10.5) + vec2(2.3, 5.1)) * 0.38;

    vec3 mistCrest = mix(vec3(0.990, 0.986, 0.978), uFloor, 0.30);
    vec3 mistBelly = mix(vec3(0.752, 0.739, 0.715), uFloor, 0.16);

    // 1. Soft slow-drifting high overcast wash strictly behind the furthest distant ridge crest.
    if (mSky > 0.005) {
      float skyBand = smoothstep(0.12, 0.68, p.y);
      float ceilZ = 1.0 / max(0.26, 0.94 - p.y);
      vec2 skyPlane = vec2((p.x - 0.5) * ceilZ * 0.90, ceilZ * 0.40);
      float sw = fbm4(skyPlane * 0.55 + vec2(-t * 0.028, 2.7));
      float haze = fbm4(skyPlane * vec2(0.72, 1.02) + vec2(-t * 0.052 + sw * 0.58, 0.9));
      dayCol += vec3(0.044, 0.042, 0.038) * (haze - 0.48) * skyBand * mSky;
    }

    // 2. Perspective-layered curling morning mist tucked strictly between the taupe ridge tiers.
    if (mFar > 0.005 || mNear > 0.005) {
      float depthZ = 1.0 / max(0.12, p.y - 0.652);
      vec2 worldXZ = vec2((p.x - 0.50) * depthZ * 1.12, depthZ * 0.44);

      if (mFar > 0.005) {
        vec2 farSwirl = valleyCurl(worldXZ * 0.40 + vec2(5.2, 1.3), t * 0.65);
        vec2 farFlow = vec2(0.042, 0.006) + farSwirl * vec2(0.022, 0.011);
        dayCol = advectMaskedMist(
          uDayTex, uDayMask, p, dayCol, farFlow, t * 0.078, phaseJitter, mFar * 0.90, false
        );

        float dFar = mistCloud(worldXZ, t, vec2(0.22, -0.042), 0.92);
        float dFarUp = mistCloud(worldXZ + vec2(-0.10, 0.22), t, vec2(0.22, -0.042), 0.92);
        float farLit = clamp((dFar - dFarUp) * 1.9 + 0.55, 0.0, 1.0);
        vec3 farPigment = mix(mistBelly, mistCrest, farLit);
        dayCol = mix(dayCol, farPigment, dFar * 0.58 * mFar);
      }

      if (mNear > 0.005) {
        vec2 nearSwirl = valleyCurl(worldXZ * 0.58 + vec2(2.7, 7.6), t * 0.92);
        vec2 nearFlow = vec2(0.064, 0.010) + nearSwirl * vec2(0.032, 0.015);
        dayCol = advectMaskedMist(
          uDayTex, uDayMask, p, dayCol, nearFlow, t * 0.112, phaseJitter * 1.15 + 0.31, mNear * 0.96, true
        );

        float dNear = mistCloud(worldXZ + vec2(4.4, -2.1), t, vec2(0.44, -0.095), 0.98);
        float dNearUp = mistCloud(worldXZ + vec2(4.28, -1.86), t, vec2(0.44, -0.095), 0.98);
        float nearLit = clamp((dNear - dNearUp) * 2.1 + 0.55, 0.0, 1.0);
        vec3 nearPigment = mix(mistBelly, mistCrest, nearLit);

        float wisps = smoothstep(
          0.50,
          0.85,
          fbm4(worldXZ * vec2(1.48, 1.40) - vec2(t * 0.64, -t * 0.14) + nearSwirl * 1.28)
        );
        float nearAlpha = clamp(dNear * 0.60 + wisps * 0.24, 0.0, 0.80) * mNear;
        dayCol = mix(dayCol, mix(nearPigment, mistCrest, wisps * 0.66), nearAlpha);
      }
    }

    // Harmonize the airy upper sky gently toward the selected light sheet (Paper, Alabaster, Studio Paper).
    float paperMatch = smoothstep(0.80, 0.20, p.y) * 0.34;
    float centerPad = exp(-pow((vUv.x - 0.5) / 0.42, 2.0) - pow((vUv.y - 0.44) / 0.27, 2.0)) * 0.14;
    float lightScrim = clamp(uVeil + paperMatch + centerPad, 0.0, 0.94);
    dayCol = mix(dayCol, uFloor, lightScrim);
  }

  vec3 color = mix(nightCol, dayCol, uLightMix);

  // Subtle interleaved gradient noise dithering prevents 8-bit banding across dark charcoal skies.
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
  if (state === 'handoff') {
    return { veil: 0.94, speed: 0.35 };
  }
  if (intensity === 'subtle') {
    return {
      veil: state === 'auth' ? (dark ? 0.54 : 0.46) : (dark ? 0.46 : 0.38),
      speed: 0.65,
    };
  }
  if (state === 'auth') {
    return { veil: dark ? 0.40 : 0.32, speed: 0.68 };
  }
  if (state === 'focus') {
    return { veil: dark ? 0.22 : 0.16, speed: 0.72 };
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
 * and Pale Alpine Mist (light). Mountain ridges and foreground peaks stay
 * completely stationary while perspective-layered mist flows and curls strictly
 * inside pixel-mapped valley basins behind occluding ridges, paired with
 * organic atmospheric scintillation on the painting's actual sky stars.
 * Renders a single still frame under `prefers-reduced-motion: reduce`.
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
    const uNightMask = gl.getUniformLocation(program, 'uNightMask');
    const uDayTex = gl.getUniformLocation(program, 'uDayTex');
    const uDayMask = gl.getUniformLocation(program, 'uDayMask');
    const uRes = gl.getUniformLocation(program, 'uRes');
    const uTexRes = gl.getUniformLocation(program, 'uTexRes');
    const uTime = gl.getUniformLocation(program, 'uTime');
    const uLightMix = gl.getUniformLocation(program, 'uLightMix');
    const uVeil = gl.getUniformLocation(program, 'uVeil');
    const uReduced = gl.getUniformLocation(program, 'uReduced');
    const uFloor = gl.getUniformLocation(program, 'uFloor');

    const nightTex = createPlaceholderTexture(gl, [12, 12, 14, 255]);
    const nightMaskTex = createPlaceholderTexture(gl, [0, 0, 0, 255]);
    const dayTex = createPlaceholderTexture(gl, [238, 236, 232, 255]);
    const dayMaskTex = createPlaceholderTexture(gl, [0, 0, 0, 255]);
    let nightLoaded = false;
    let nightMaskLoaded = false;
    let dayLoaded = false;
    let dayMaskLoaded = false;
    let texW = 1280;
    let texH = 720;

    let rafId: number | null = null;
    let lastTs = performance.now();
    let simTime = 14.2;

    const initial = targetParams(stateRef.current, intensityRef.current, theme.dark);
    let curLightMix = theme.dark ? 0 : 1;
    let curVeil = initial.veil;
    let curSpeed = initial.speed;
    let curFloor: [number, number, number] = [...theme.floor];

    const render = (now: number) => {
      if (disposed || gl.isContextLost()) return;
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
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
      gl.bindTexture(gl.TEXTURE_2D, nightMaskTex);
      gl.uniform1i(uNightMask, 1);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, dayTex);
      gl.uniform1i(uDayTex, 2);

      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, dayMaskTex);
      gl.uniform1i(uDayMask, 3);

      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform2f(uTexRes, texW, texH);
      gl.uniform1f(uTime, simTime);
      gl.uniform1f(uLightMix, curLightMix);
      gl.uniform1f(uVeil, curVeil);
      gl.uniform1f(uReduced, reduced ? 1 : 0);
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
      const ready = theme.dark
        ? nightLoaded && nightMaskLoaded
        : dayLoaded && dayMaskLoaded;
      if (ready) {
        render(performance.now());
        setGlReady(true);
      }
    };

    const loadTex = (
      url: string,
      tex: WebGLTexture | null,
      recordSize: boolean,
      onDone: () => void,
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
        onDone();
        maybeReveal();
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
      maybeReveal();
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

    loadTex(silentPeaksNightUrl, nightTex, true, () => {
      nightLoaded = true;
    });
    loadTex(silentPeaksMaskUrl, nightMaskTex, false, () => {
      nightMaskLoaded = true;
    });
    loadTex(paleAlpineMistUrl, dayTex, true, () => {
      dayLoaded = true;
    });
    loadTex(paleAlpineMaskUrl, dayMaskTex, false, () => {
      dayMaskLoaded = true;
    });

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
      if (nightTex) gl.deleteTexture(nightTex);
      if (nightMaskTex) gl.deleteTexture(nightMaskTex);
      if (dayTex) gl.deleteTexture(dayTex);
      if (dayMaskTex) gl.deleteTexture(dayMaskTex);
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
