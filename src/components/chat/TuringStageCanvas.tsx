import { useEffect, useRef } from 'react';
import { useThemeStore } from '@/stores/themeStore';

type SurfaceColor = [number, number, number];

type SurfaceBox = {
  x: number;
  y: number;
  halfWidth: number;
  halfHeight: number;
  radius?: number;
};

type SurfaceBody = {
  x: number;
  y: number;
  radius: number;
};

type Program = {
  program: WebGLProgram;
  uniform: (name: string) => WebGLUniformLocation | null;
};

/** Pearson's Gray-Scott reaction-diffusion regimes (feed F, kill k). */
const LIVES = `
const vec2 SPOTS = vec2(0.035, 0.065);
const vec2 DIVIDING = vec2(0.0367, 0.0649);
const vec2 LABYRINTH = vec2(0.029, 0.057);
const vec2 WELL = vec2(0.0, 0.12);`;

/** Wells (words, composer) and optional ink body kept clear by the reaction. */
const PLACES = `
uniform vec4 uWell[12];
uniform int uWells;
uniform vec4 uBody;
uniform vec4 uGlass;
uniform vec2 uGlassShape;
uniform vec2 uSize;

float box(vec2 p, vec2 c, vec2 extent, float r) {
  vec2 q = abs(p - c) - extent + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float clearOf(vec2 p) {
  float d = 1e4;
  for (int i = 0; i < 12; i++) {
    if (i >= uWells) break;
    vec4 r = uWell[i];
    d = min(d, box(p, r.xy, r.zw * 0.5 + vec2(4.0, 3.0), 4.0));
  }
  if (uBody.w > 0.001) d = min(d, length(p - uBody.xy) - uBody.z - 2.5);
  if (uGlassShape.y > 0.5) d = min(d, box(p, uGlass.xy, uGlass.zw + 3.0, uGlassShape.x + 3.0));
  return d;
}`;

const QUAD_VERT = `#version 300 es
layout(location = 0) in vec2 aCorner;
void main() { gl_Position = vec4(aCorner, 0.0, 1.0); }`;

const SIM_FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uState;
uniform ivec2 uGrid;
uniform float uCell;
uniform vec4 uHand[4];
uniform vec2 uHandV;
uniform vec4 uSeed[8];
uniform int uSeeds;
${LIVES}
${PLACES}
out vec4 outState;

vec2 at(ivec2 c) { return texelFetch(uState, clamp(c, ivec2(0), uGrid - 1), 0).xy; }
vec2 bilinear(vec2 q) {
  q -= 0.5;
  ivec2 i = ivec2(floor(q));
  vec2 f = fract(q);
  return mix(mix(at(i), at(i + ivec2(1, 0)), f.x), mix(at(i + ivec2(0, 1)), at(i + ivec2(1, 1)), f.x), f.y);
}

vec2 fk(vec2 p) {
  float near = clearOf(p);
  vec2 life = mix(LABYRINTH, DIVIDING, 1.0 - smoothstep(10.0, 70.0, near));
  vec2 q = (p - 0.5 * uSize) / (0.5 * uSize);
  life = mix(life, SPOTS, 0.9 * smoothstep(0.62, 1.02, length(q * vec2(0.86, 1.0))));
  return mix(life, WELL, 1.0 - smoothstep(0.0, 6.0, near));
}

void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec2 p = gl_FragCoord.xy * uCell;
  vec2 s = at(c);
  vec2 lap = 0.2 * (at(c + ivec2(1, 0)) + at(c - ivec2(1, 0)) + at(c + ivec2(0, 1)) + at(c - ivec2(0, 1)))
           + 0.05 * (at(c + ivec2(1, 1)) + at(c - ivec2(1, 1)) + at(c + ivec2(1, -1)) + at(c + ivec2(-1, 1))) - s;
  vec2 disp = vec2(0.0);
  float clearing = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 h = uHand[i];
    if (h.w <= 0.001) continue;
    vec2 d = p - h.xy;
    float r2 = h.z * h.z, fall = exp(-dot(d, d) / r2);
    float len = max(length(d), 0.001);
    disp += (d / len) * 0.32 * uCell * h.w * fall * smoothstep(0.0, 0.5 * h.z, len);
    if (i == 0) disp += uHandV * fall;
    clearing = max(clearing, h.w * h.w * exp(-dot(d, d) / (0.3 * r2)));
  }
  if (dot(disp, disp) > 1e-6) s = bilinear(gl_FragCoord.xy - disp / uCell);
  vec2 FK = fk(p);
  float uvv = s.x * s.y * s.y;
  float u = s.x + lap.x - uvv + FK.x * (1.0 - s.x);
  float v = s.y + 0.5 * lap.y + uvv - (FK.x + FK.y) * s.y;
  v *= 1.0 - 0.14 * clearing;
  u += (1.0 - u) * 0.14 * clearing;
  for (int i = 0; i < 8; i++) {
    if (i >= uSeeds) break;
    vec4 q = uSeed[i];
    if (length(p - q.xy) < q.z) { u = 0.5; v = max(v, q.w); }
  }
  outState = vec4(clamp(u, 0.0, 1.0), clamp(v, 0.0, 1.0), 0.0, 1.0);
}`;

const SOW_FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uOld;
uniform ivec2 uOldGrid;
uniform float uCell;
uniform float uDensity;
uniform float uSeed;
${PLACES}
out vec4 outState;
float hash(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7)) + uSeed) * 43758.5453); }
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  if (c.x < uOldGrid.x && c.y < uOldGrid.y) {
    outState = vec4(texelFetch(uOld, c, 0).xy, 0.0, 1.0);
    return;
  }
  vec2 p = gl_FragCoord.xy * uCell;
  vec2 b = floor(p / 7.0);
  float near = clearOf(p);
  float ring = uBody.w > 0.001 ? step(abs(length(p - uBody.xy) - uBody.z - 12.0), 5.0) : 0.0;
  float live = max(ring * step(0.5, hash(b + 1.7)), step(hash(b), uDensity)) * step(6.0, near);
  outState = vec4(mix(1.0, 0.5, live), live * (0.25 + 0.05 * hash(b + 3.1)), 0.0, 1.0);
}`;

const LIGHT_FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uState;
uniform ivec2 uGrid;
uniform float uCell;
uniform float uScale;
uniform float uLight;
uniform float uRelief;
uniform vec3 uGround;
uniform float uDark;
uniform vec4 uGlassFill;
uniform float uTime;
uniform vec4 uVortex;
uniform vec3 uReveal;
uniform float uDrainReach;
${PLACES}
out vec4 outColor;

const vec2 TO_LIGHT = vec2(0.0, -1.0);
const float INK_DEPTH = 0.35;

float cellV(ivec2 c) { return texelFetch(uState, clamp(c, ivec2(0), uGrid - 1), 0).y; }

// V and its slope (per cell) from a cubic B-spline of the sixteen surrounding cells.
vec3 spline(vec2 q) {
  q -= 0.5;
  vec2 i = floor(q), f = q - i;
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w2 = (1.0 + 3.0 * f + 3.0 * f2 - 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 d0 = (-1.0 + 2.0 * f - f2) / 2.0;
  vec2 d1 = (-4.0 * f + 3.0 * f2) / 2.0;
  vec2 d2 = (1.0 + 2.0 * f - 3.0 * f2) / 2.0;
  vec2 d3 = f2 / 2.0;
  float wx[4] = float[4](w0.x, w1.x, w2.x, w3.x), wy[4] = float[4](w0.y, w1.y, w2.y, w3.y);
  float dx[4] = float[4](d0.x, d1.x, d2.x, d3.x), dy[4] = float[4](d0.y, d1.y, d2.y, d3.y);
  ivec2 b = ivec2(i) - 1;
  vec3 r = vec3(0.0);
  for (int y = 0; y < 4; y++) {
    vec3 row = vec3(0.0);
    for (int x = 0; x < 4; x++) {
      float v = cellV(b + ivec2(x, y));
      row += v * vec3(wx[x], dx[x], wx[x]);
    }
    r += vec3(row.x * wy[y], row.y * wy[y], row.z * dy[y]);
  }
  return r;
}

vec3 ink(vec2 p) {
  vec3 s = spline(p / uCell);
  vec2 g = s.yz / uCell;
  float gm = max(length(g), 1e-4);
  float d = clamp((s.x - 0.2) / gm, -9.0, 9.0);
  vec2 n = -g / gm;
  if (uBody.w > 0.001) {
    vec2 to = p - uBody.xy;
    float len = max(length(to), 1e-3);
    float a = -d, b = len - uBody.z, k = 7.0;
    float h = max(k - abs(a - b), 0.0) / k;
    float m = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
    n = normalize(mix(to / len, n, m) + 1e-5);
    d = -(min(a, b) - h * h * k * 0.25);
  }
  return vec3(d, n);
}

vec3 drawnFrom(vec2 p) {
  if (uVortex.z <= 0.0) return vec3(p, 1.0);
  vec2 d = p - uVortex.xy;
  float r = length(d);
  float squeeze = exp(uVortex.z * (1.0 + 0.32 * sin(3.0 * atan(d.y, d.x) + 1.6 * uVortex.z + r / 90.0)));
  float turn = uVortex.w * 160.0 / (r + 160.0);
  float c = cos(turn), s = sin(turn);
  vec2 q = vec2(c * d.x - s * d.y, s * d.x + c * d.y) * squeeze;
  float edge = uDrainReach * (1.0 + 0.2 * sin(5.0 * atan(q.y, q.x) + 3.0 * uVortex.w));
  float left = 1.0 - smoothstep(edge - 60.0, edge, length(q));
  return vec3(uVortex.xy + q, squeeze / max(left, 1e-3));
}

vec3 shade(vec2 p, float squeeze, float light) {
  vec3 e = ink(p);
  float inSurface = step(0.0, p.x) * step(0.0, p.y) * step(p.x, uSize.x) * step(p.y, uSize.y);
  float drawn = (1.0 - smoothstep(1.6, 7.0, squeeze)) * inSurface * light;
  float cover = clamp(0.5 + e.x * uScale / squeeze, 0.0, 1.0) * drawn;
  float inside = max(e.x, 0.0);
  float face = dot(e.yz, TO_LIGHT);
  float up = smoothstep(0.08, 0.95, face);
  if (uDark > 0.5) {
    float rim = exp(-inside / 0.9) * up * 0.34;
    float sky = exp(-inside / 6.0) * up * 0.045;
    float slope = 0.5625 * exp(-inside / 1.6);
    float shoulder = (slope - 0.26) / 0.05;
    float wet = exp(-shoulder * shoulder) * smoothstep(0.7, 0.98, face) * 0.3;
    float body = uBody.w > 0.001 ? 1.0 - smoothstep(-2.0, 5.0, length(p - uBody.xy) - uBody.z) : 0.0;
    return mix(uGround, vec3(0.0), cover * mix(INK_DEPTH * uRelief, 0.94, body)) + (rim + sky + wet) * cover * mix(uRelief, 1.0, body);
  }
  float down = smoothstep(0.08, 0.95, -face);
  float lit = exp(-inside / 0.9) * up * 0.55 * cover;
  float pressed = (exp(-inside / 1.6) * down * 0.11 + 0.02) * cover;
  float body = uBody.w > 0.001 ? 1.0 - smoothstep(-0.5, 0.5, length(p - uBody.xy) - uBody.z) : 0.0;
  vec3 paper = uGround * (1.0 - pressed * uRelief) + (1.0 - uGround) * lit * uRelief;
  return mix(paper, vec3(0.03) + lit * 0.5, body * cover);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uSize.y * uScale - gl_FragCoord.y) / uScale;
  float light = uLight * (1.0 - smoothstep(uReveal.z - 160.0, uReveal.z, length(p - uReveal.xy)));
  vec3 from = drawnFrom(p);
  vec3 color = shade(from.xy, from.z, light);
  if (uGlassShape.y > 0.5) {
    float g = box(p, uGlass.xy, uGlass.zw, uGlassShape.x);
    if (g < 1.5) {
      vec2 ex = vec2(0.5, 0.0), ey = vec2(0.0, 0.5);
      vec2 n = normalize(vec2(
        box(p + ex, uGlass.xy, uGlass.zw, uGlassShape.x) - box(p - ex, uGlass.xy, uGlass.zw, uGlassShape.x),
        box(p + ey, uGlass.xy, uGlass.zw, uGlassShape.x) - box(p - ey, uGlass.xy, uGlass.zw, uGlassShape.x)) + 1e-5);
      float depth = max(-g, 0.0);
      float bend = 1.0 - smoothstep(0.0, 16.0, depth);
      vec3 lens = drawnFrom(p + n * 9.0 * bend * bend);
      vec3 behind = shade(lens.xy, lens.z, light);
      vec3 glass = uDark > 0.5 ? 0.30 * behind + 20.0 / 255.0 : 0.955 * behind + 0.04 * (1.0 - behind);
      float drinking = uGlassFill.a * (1.0 - uGlassFill.a) * 4.0;
      glass = mix(glass, vec3(0.0), 0.8 * drinking * uDark);
      glass = mix(glass, uGlassFill.rgb, smoothstep(0.5, 1.0, uGlassFill.a));
      float up = smoothstep(0.08, 0.95, dot(n, TO_LIGHT));
      float rim = exp(-depth / 0.9) * (0.34 * up + 0.05 * (1.0 - up));
      glass += (uDark > 0.5 ? rim : rim * 0.6) * (1.0 - 0.6 * uGlassFill.a + 1.2 * drinking);
      color = mix(color, glass, clamp(0.5 - g * uScale, 0.0, 1.0));
    }
  }
  float noise = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
  outColor = vec4(color + (noise - 0.5) / 255.0, 1.0);
}`;

const CELL = 1.3;
const STEPS_PER_SECOND = 480;
const OPENING_STEPS_PER_SECOND = 5400;
const OPENING_SECONDS = 1.4;
const MAX_STEPS_PER_FRAME = 96;
const PACED_FIRST = 24;
const PACED_LEAST = 8;
const UNSEEN_SECONDS = 0.28;
const REVEAL_SECONDS = 1.05;
const HAND_RADIUS = 26;
const SOW_DENSITY = 0.12;
export const TURING_DRAIN_SECONDS = 0.75;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

class TuringSurface {
  private readonly gl: WebGL2RenderingContext;
  private readonly canvas: HTMLCanvasElement;
  private readonly useHalfFloat: boolean;
  private readonly sim: Program;
  private readonly sowing: Program;
  private readonly light: Program;
  private readonly quad: WebGLBuffer;
  private readonly vao: WebGLVertexArrayObject;
  private targets: { texture: WebGLTexture; framebuffer: WebGLFramebuffer }[] = [];
  private current = 0;
  private gridW = 0;
  private gridH = 0;
  private width = 1;
  private height = 1;
  private ground: SurfaceColor = [0.024, 0.024, 0.024];
  private dark = true;
  private relief = 0.68;
  private sown = false;
  private sinceSown = 0;
  private stepsSinceSown = 0;
  private owed = 0;
  private time = 0;
  private readonly wells = new Float32Array(48);
  private wellCount = 0;
  private body: { x: number; y: number; r: number } | null = null;
  private glass: { x: number; y: number; hw: number; hh: number; r: number } | null = null;
  private glassFill: SurfaceColor = [0.047, 0.047, 0.047];
  private readonly hands = new Float32Array(16);
  private pointer = { x: -1e4, y: -1e4, strength: 0, pressed: false, travelX: 0, travelY: 0 };
  private readonly arrivals: { x: number; y: number; age: number }[] = [];
  private readonly seeds: { x: number; y: number }[] = [];
  private handTravel: [number, number] = [0, 0];
  private drain: { age: number } | null = null;
  private share = PACED_FIRST;
  private fence: WebGLSync | null = null;
  private behind = false;

  static create(canvas: HTMLCanvasElement): TuringSurface | null {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      powerPreference: 'low-power',
      stencil: false,
    });
    if (!gl) return null;
    const hasFloat = Boolean(gl.getExtension('EXT_color_buffer_float'));
    const hasHalf = hasFloat || Boolean(gl.getExtension('EXT_color_buffer_half_float'));
    if (!hasHalf) return null;
    try {
      return new TuringSurface(canvas, gl, !hasFloat);
    } catch {
      return null;
    }
  }

  private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, useHalfFloat: boolean) {
    this.canvas = canvas;
    this.gl = gl;
    this.useHalfFloat = useHalfFloat;
    this.sim = this.program(SIM_FRAG);
    this.sowing = this.program(SOW_FRAG);
    this.light = this.program(LIGHT_FRAG);
    const quad = gl.createBuffer();
    const vao = gl.createVertexArray();
    if (!quad || !vao) throw new Error('turing: no buffers');
    this.quad = quad;
    this.vao = vao;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.resize();
  }

  configure(surface: SurfaceColor, lightStrength = 0.68) {
    this.ground = surface;
    this.relief = Number.isFinite(lightStrength) ? Math.max(0, Math.min(1, lightStrength)) : 0.68;
    this.dark = 0.2126 * surface[0] + 0.7152 * surface[1] + 0.0722 * surface[2] < 0.5;
  }

  setWells(boxes: readonly SurfaceBox[]) {
    this.wells.fill(0);
    const list = boxes.slice(0, 12);
    list.forEach((b, i) => {
      this.wells.set(
        [
          b.x * this.width,
          (1 - b.y) * this.height,
          b.halfWidth * 2 * this.width,
          b.halfHeight * 2 * this.height,
        ],
        i * 4,
      );
    });
    this.wellCount = list.length;
  }

  setBody(body: SurfaceBody | null) {
    if (this.drain) return;
    this.body = body
      ? { x: body.x * this.width, y: (1 - body.y) * this.height, r: body.radius * this.width }
      : null;
  }

  stir(x: number, y: number, dx: number, dy: number) {
    const px = x * this.width;
    const py = (1 - y) * this.height;
    const travel = Math.hypot(dx * this.width, dy * this.height);
    this.pointer.x = px;
    this.pointer.y = py;
    this.pointer.travelX += dx * this.width;
    this.pointer.travelY -= dy * this.height;
    this.pointer.strength = Math.max(this.pointer.strength, Math.min(0.42, travel / 22));
  }

  press(x: number, y: number, down: boolean) {
    this.pointer.x = x * this.width;
    this.pointer.y = (1 - y) * this.height;
    this.pointer.pressed = down;
  }

  pulse(x: number, y: number) {
    if (this.drain) return;
    const at = { x: x * this.width, y: (1 - y) * this.height };
    this.seeds.push(at);
    if (this.seeds.length > 8) this.seeds.shift();
    this.arrivals.push({ ...at, age: 0 });
    if (this.arrivals.length > 3) this.arrivals.shift();
  }

  warm(seconds: number, paced = false): boolean {
    if (!this.sow()) return false;
    const gl = this.gl;
    const life = Math.round(seconds * STEPS_PER_SECOND);
    let steps = life - this.stepsSinceSown;
    if (paced && steps > 0) {
      if (this.fence) {
        if (gl.getSyncParameter(this.fence, gl.SYNC_STATUS) !== gl.SIGNALED) {
          if (!this.behind) this.share = Math.max(PACED_LEAST, this.share / 2);
          this.behind = true;
          return false;
        }
        gl.deleteSync(this.fence);
        this.fence = null;
        if (!this.behind) this.share = Math.min(MAX_STEPS_PER_FRAME, this.share * 2);
        this.behind = false;
      }
      steps = Math.min(steps, this.share);
    }
    while (steps > 0) {
      const n = Math.min(400, steps);
      this.step(n);
      steps -= n;
    }
    if (this.stepsSinceSown < life) {
      if (paced) {
        this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
      }
      return false;
    }
    this.sinceSown = Math.max(OPENING_SECONDS, UNSEEN_SECONDS + REVEAL_SECONDS);
    return true;
  }

  renderStill(fade = 1) {
    this.draw(fade);
  }

  frame(dt: number, fade: number) {
    this.time += dt;
    if (!this.sown && !this.sow()) {
      this.draw(fade);
      return;
    }
    if (this.drain) {
      this.advance(dt, 0);
      this.draw(fade);
      return;
    }
    this.sinceSown += dt;
    const rate =
      this.sinceSown < OPENING_SECONDS
        ? OPENING_STEPS_PER_SECOND
        : this.sinceSown < OPENING_SECONDS + 0.8
          ? STEPS_PER_SECOND +
            (OPENING_STEPS_PER_SECOND - STEPS_PER_SECOND) *
              (1 - smoothstep(OPENING_SECONDS, OPENING_SECONDS + 0.8, this.sinceSown))
          : STEPS_PER_SECOND;
    this.owed = Math.min(MAX_STEPS_PER_FRAME, this.owed + dt * rate);
    const steps = Math.floor(this.owed);
    this.owed -= steps;
    this.advance(dt, steps);
    if (steps > 0) this.step(steps);
    this.draw(fade);
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.max(1, this.canvas.clientWidth);
    const cssH = Math.max(1, this.canvas.clientHeight);
    const pixelW = Math.round(cssW * dpr);
    const pixelH = Math.round(cssH * dpr);
    if (this.canvas.width === pixelW && this.canvas.height === pixelH) return;
    this.canvas.width = pixelW;
    this.canvas.height = pixelH;
    this.width = cssW;
    this.height = cssH;
    const gridW = Math.max(4, Math.ceil(cssW / CELL));
    const gridH = Math.max(4, Math.ceil(cssH / CELL));
    if (gridW === this.gridW && gridH === this.gridH) return;
    const previous = this.targets;
    const grown = this.sown ? previous[this.current] : undefined;
    const from = { w: this.gridW, h: this.gridH };
    this.gridW = gridW;
    this.gridH = gridH;
    this.allocate();
    if (grown) this.lay(grown.texture, from.w, from.h);
    else this.sown = false;
    const gl = this.gl;
    for (const t of previous) {
      gl.deleteTexture(t.texture);
      gl.deleteFramebuffer(t.framebuffer);
    }
  }

  dispose() {
    const gl = this.gl;
    if (this.fence) gl.deleteSync(this.fence);
    this.fence = null;
    for (const t of this.targets) {
      gl.deleteTexture(t.texture);
      gl.deleteFramebuffer(t.framebuffer);
    }
    gl.deleteBuffer(this.quad);
    gl.deleteVertexArray(this.vao);
    for (const p of [this.sim, this.sowing, this.light]) gl.deleteProgram(p.program);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  private advance(dt: number, steps: number) {
    const p = this.pointer;
    p.strength = p.pressed
      ? Math.min(1, p.strength + dt / 0.3)
      : p.strength * Math.exp(-dt * 3.2);
    const per = Math.max(1, steps);
    this.hands.set([p.x, p.y, HAND_RADIUS, p.strength], 0);
    this.handTravel = [p.travelX / per, p.travelY / per];
    p.travelX = 0;
    p.travelY = 0;
    for (const a of this.arrivals) a.age += dt;
    while (this.arrivals.length && (this.arrivals[0]?.age ?? 0) > 0.9) this.arrivals.shift();
    for (let i = 0; i < 3; i += 1) {
      const a = this.arrivals[i];
      this.hands.set(a ? [a.x, a.y, 9, (1 - a.age / 0.9) * 0.7] : [0, 0, 1, 0], (i + 1) * 4);
    }
    if (this.drain) this.drain.age += dt;
  }

  private sow() {
    if (this.sown) return true;
    if (!this.gridW || !this.targets.length) return false;
    if (!this.lay(null, 0, 0)) return false;
    this.sown = true;
    this.sinceSown = 0;
    this.stepsSinceSown = 0;
    return true;
  }

  private lay(from: WebGLTexture | null, fromW: number, fromH: number) {
    const gl = this.gl;
    const target = this.targets[0];
    if (!target) return false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, this.gridW, this.gridH);
    gl.useProgram(this.sowing.program);
    const u = this.sowing.uniform;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, from);
    gl.uniform1i(u('uOld'), 0);
    gl.uniform2i(u('uOldGrid'), from ? fromW : 0, from ? fromH : 0);
    gl.uniform1f(u('uCell'), CELL);
    gl.uniform1f(u('uDensity'), SOW_DENSITY);
    gl.uniform1f(u('uSeed'), 1.7);
    this.places(this.sowing);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    this.current = 0;
    return true;
  }

  private step(n: number) {
    const gl = this.gl;
    gl.useProgram(this.sim.program);
    const u = this.sim.uniform;
    gl.bindVertexArray(this.vao);
    gl.viewport(0, 0, this.gridW, this.gridH);
    gl.uniform2i(u('uGrid'), this.gridW, this.gridH);
    gl.uniform1f(u('uCell'), CELL);
    gl.uniform4fv(u('uHand'), this.hands);
    gl.uniform2f(u('uHandV'), this.handTravel[0], this.handTravel[1]);
    const seeds = new Float32Array(32);
    this.seeds.slice(0, 8).forEach((s, i) => {
      seeds.set([s.x, s.y, 3.4, 0.3], i * 4);
    });
    gl.uniform4fv(u('uSeed'), seeds);
    this.places(this.sim);
    gl.uniform1i(u('uState'), 0);
    gl.activeTexture(gl.TEXTURE0);
    for (let i = 0; i < n; i += 1) {
      gl.uniform1i(u('uSeeds'), i === 0 ? Math.min(8, this.seeds.length) : 0);
      const from = this.targets[this.current];
      const to = this.targets[1 - this.current];
      if (!from || !to) break;
      gl.bindTexture(gl.TEXTURE_2D, from.texture);
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.framebuffer);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.current = 1 - this.current;
    }
    this.seeds.length = 0;
    this.stepsSinceSown += n;
    gl.bindVertexArray(null);
  }

  private draw(fade: number) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.light.program);
    const u = this.light.uniform;
    const state = this.targets[this.current];
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, state?.texture ?? null);
    gl.uniform1i(u('uState'), 0);
    gl.uniform2i(u('uGrid'), Math.max(1, this.gridW), Math.max(1, this.gridH));
    gl.uniform1f(u('uCell'), CELL);
    gl.uniform1f(u('uScale'), this.canvas.width / this.width);
    gl.uniform1f(u('uLight'), this.sown ? fade : 0);
    gl.uniform1f(u('uRelief'), this.relief);
    const from = this.body ?? this.glass ?? { x: this.width / 2, y: this.height / 2 };
    const farthest = Math.hypot(
      Math.max(from.x, this.width - from.x),
      Math.max(from.y, this.height - from.y),
    );
    const shown = smoothstep(UNSEEN_SECONDS, UNSEEN_SECONDS + REVEAL_SECONDS, this.sinceSown);
    const reach =
      this.sinceSown <= UNSEEN_SECONDS ? 0 : (farthest + 200) * (1 - (1 - shown) ** 2.2);
    gl.uniform3f(u('uReveal'), from.x, from.y, reach);
    gl.uniform3f(u('uGround'), this.ground[0], this.ground[1], this.ground[2]);
    gl.uniform1f(u('uDark'), this.dark ? 1 : 0);
    const drawn = this.drain ? smoothstep(0, TURING_DRAIN_SECONDS, this.drain.age) : 0;
    const fill = smoothstep(0.15, 1, drawn);
    gl.uniform4f(u('uGlassFill'), this.glassFill[0], this.glassFill[1], this.glassFill[2], fill);
    const glass = this.glass;
    gl.uniform4f(u('uVortex'), glass?.x ?? 0, glass?.y ?? 0, 4.6 * drawn ** 1.8, 2.4 * drawn ** 1.4);
    gl.uniform1f(
      u('uDrainReach'),
      this.drain ? Math.hypot(this.width, this.height) * (1 - drawn) ** 0.7 + 1 : 1e5,
    );
    gl.uniform1f(u('uTime'), this.time);
    this.places(this.light);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  private places(program: Program) {
    const gl = this.gl;
    const u = program.uniform;
    gl.uniform4fv(u('uWell'), this.wells);
    gl.uniform1i(u('uWells'), this.wellCount);
    const body = this.body;
    gl.uniform4f(u('uBody'), body?.x ?? 0, body?.y ?? 0, body?.r ?? 0, body && body.r > 0.5 ? 1 : 0);
    const glass = this.glass;
    gl.uniform4f(u('uGlass'), glass?.x ?? 0, glass?.y ?? 0, glass?.hw ?? 0, glass?.hh ?? 0);
    gl.uniform2f(u('uGlassShape'), glass?.r ?? 0, glass ? 1 : 0);
    gl.uniform2f(u('uSize'), this.width, this.height);
  }

  private allocate() {
    const gl = this.gl;
    const internalFormat = this.useHalfFloat ? gl.RG16F : gl.RG32F;
    const type = this.useHalfFloat ? gl.HALF_FLOAT : gl.FLOAT;
    this.targets = [0, 1].map(() => {
      const texture = gl.createTexture();
      const framebuffer = gl.createFramebuffer();
      if (!texture || !framebuffer) throw new Error('turing: no state target');
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, this.gridW, this.gridH, 0, gl.RG, type, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        throw new Error('turing: float state unavailable');
      }
      return { texture, framebuffer };
    });
    this.current = 0;
  }

  private program(fragment: string): Program {
    const gl = this.gl;
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('turing: no shader');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        throw new Error(`turing: ${gl.getShaderInfoLog(shader)}`);
      }
      return shader;
    };
    const program = gl.createProgram();
    if (!program) throw new Error('turing: no program');
    const vs = compile(gl.VERTEX_SHADER, QUAD_VERT);
    const fs = compile(gl.FRAGMENT_SHADER, fragment);
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`turing: ${gl.getProgramInfoLog(program)}`);
    }
    const cache = new Map<string, WebGLUniformLocation | null>();
    return {
      program,
      uniform: (name) => {
        if (!cache.has(name)) cache.set(name, gl.getUniformLocation(program, name));
        return cache.get(name) ?? null;
      },
    };
  }
}

function parseRgbColor(value: string): SurfaceColor | null {
  const match = value.match(/rgba?\(([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\)/);
  if (!match || (match[4] !== undefined && Number(match[4]) <= 0.5)) return null;
  return [Number(match[1]) / 255, Number(match[2]) / 255, Number(match[3]) / 255];
}

function readSurfaceGround(canvas: HTMLCanvasElement, fallbackDark: boolean): SurfaceColor {
  const card = document.querySelector<HTMLElement>('[data-luca-one-card]');
  if (card) {
    const parsed = parseRgbColor(getComputedStyle(card).backgroundColor);
    if (parsed) return parsed;
  }
  let node: HTMLElement | null = canvas.parentElement;
  while (node) {
    const parsed = parseRgbColor(getComputedStyle(node).backgroundColor);
    if (parsed) return parsed;
    node = node.parentElement;
  }
  return fallbackDark ? [0.024, 0.024, 0.024] : [0.988, 0.984, 0.976];
}

/**
 * Lightweight 2D Canvas fallback drawing overhead-lit reaction-diffusion-like
 * ridges and edge droplets when WebGL2 float framebuffers are unavailable.
 */
function paintFallback2D(
  canvas: HTMLCanvasElement,
  ground: SurfaceColor,
  isDark: boolean,
  relief: number,
  t: number,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const cssW = Math.max(1, canvas.clientWidth);
  const cssH = Math.max(1, canvas.clientHeight);
  const scale = 0.5;
  const w = Math.max(16, Math.floor(cssW * scale));
  const h = Math.max(16, Math.floor(cssH * scale));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const img = ctx.createImageData(w, h);
  const data = img.data;
  const gr = ground[0] * 255;
  const gg = ground[1] * 255;
  const gb = ground[2] * 255;
  const phase = t * 0.08;
  const invCx = 1 / Math.max(1, w * 0.5);
  const invCy = 1 / Math.max(1, h * 0.5);

  const sample = (x: number, y: number) => {
    const nx = (x - w * 0.5) * invCx;
    const ny = (y - h * 0.5) * invCy;
    const radial = Math.hypot(nx * 0.86, ny);
    const freq = 0.145;
    const fx = x * freq;
    const fy = y * freq;
    const warpX = fx + Math.sin(fy * 0.55 + phase) * 1.45 + Math.cos(fx * 0.38 - phase * 0.7) * 0.9;
    const warpY = fy + Math.cos(fx * 0.52 - phase * 0.8) * 1.45 + Math.sin(fy * 0.42 + phase * 0.6) * 0.9;
    const lab = Math.sin(warpX) * Math.cos(warpY) + 0.55 * Math.sin((warpX - warpY) * 0.72);
    const spots = Math.cos(fx * 1.15) * Math.cos(fy * 1.15);
    const mixAmt = Math.min(1, Math.max(0, (radial - 0.58) / 0.44));
    return lab * (1 - mixAmt * 0.8) + spots * (mixAmt * 0.8);
  };

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const v = sample(x, y);
      const vy = sample(x, y - 1) - sample(x, y + 1);
      const o = (y * w + x) * 4;
      const inside = v > 0.28 ? 1 : 0;
      const dist = Math.abs(v - 0.28);
      const edge = Math.exp(-dist * 7.5);
      const up = vy < 0 ? Math.min(1, -vy * 1.9) : 0;
      const down = vy > 0 ? Math.min(1, vy * 1.9) : 0;

      if (isDark) {
        const drop = inside * 0.35 * relief;
        const rim = edge * up * 58 * relief;
        data[o] = Math.min(255, gr * (1 - drop) + rim);
        data[o + 1] = Math.min(255, gg * (1 - drop) + rim);
        data[o + 2] = Math.min(255, gb * (1 - drop) + rim);
      } else {
        const press = (edge * down * 0.042 + inside * 0.008) * relief;
        const lit = edge * up * 0.24 * relief;
        data[o] = Math.min(255, gr * (1 - press) + (255 - gr) * lit);
        data[o + 1] = Math.min(255, gg * (1 - press) + (255 - gg) * lit);
        data[o + 2] = Math.min(255, gb * (1 - press) + (255 - gb) * lit);
      }
      data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

export interface TuringStageCanvasProps {
  /** Overhead meniscus relief strength (0..1). Defaults to calm obsidian / paper balance. */
  strength?: number;
  className?: string;
}

/**
 * Overhead-lit Gray-Scott reaction-diffusion "black liquid" empty stage canvas,
 * ported from Polyphonic Desktop beta.14 (`turingSurface.ts`).
 * - WebGL2 float simulation with half-float and 2D-canvas fallback
 * - Subtle light-mode pressed relief on Paper palettes
 * - Frozen settled frame under `prefers-reduced-motion: reduce`
 * - Pauses RAF when off-screen (`IntersectionObserver`) or tab hidden
 * - Dims quietly via CSS when `.chat-view--empty:focus-within`
 */
export function TuringStageCanvas({ strength, className }: TuringStageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const resolvedDark = useThemeStore((s) => s.resolvedDark);
  const activePaletteId = useThemeStore((s) => s.activePaletteId);
  const emptyCenterpiece = useThemeStore((s) => s.emptyCenterpiece);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    if (!parent) return;

    const mq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    let reduceMotion = Boolean(mq?.matches);
    let visible = true;
    let disposed = false;
    let rafId = 0;
    let lastNow = performance.now();
    let fallbackTime = 0;
    let lastFallbackDraw = 0;
    let lastPointer: { x: number; y: number } | null = null;

    const effectiveRelief = strength ?? (resolvedDark ? 0.66 : 0.56);
    const ground = readSurfaceGround(canvas, resolvedDark);
    const surface = TuringSurface.create(canvas);
    let reducedWarmed = false;

    const syncGeometry = () => {
      if (!surface) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      const toBox = (r: DOMRect): SurfaceBox => ({
        x: (r.left + r.width / 2 - rect.left) / rect.width,
        y: 1 - (r.top + r.height / 2 - rect.top) / rect.height,
        halfWidth: r.width / 2 / rect.width,
        halfHeight: r.height / 2 / rect.height,
      });

      const wells: SurfaceBox[] = [];
      const headings = parent.querySelectorAll<HTMLElement>(
        '.chat-empty-hero h1, .chat-empty-hero p, .chat-empty-composer .cmp-pill',
      );
      headings.forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width > 4 && r.height > 4) wells.push(toBox(r));
      });
      surface.setWells(wells);

      const eyesEl =
        emptyCenterpiece === 'eyes'
          ? parent.querySelector<HTMLElement>('.poly-eyes-drop')
          : null;
      if (eyesEl) {
        const er = eyesEl.getBoundingClientRect();
        if (er.width > 4) {
          surface.setBody({
            x: (er.left + er.width / 2 - rect.left) / rect.width,
            y: 1 - (er.top + er.height / 2 - rect.top) / rect.height,
            radius: er.width / 2 / rect.width,
          });
        } else {
          surface.setBody(null);
        }
      } else {
        surface.setBody(null);
      }
    };

    if (surface) {
      surface.configure(ground, effectiveRelief);
      surface.resize();
      syncGeometry();
    } else {
      paintFallback2D(canvas, ground, resolvedDark, effectiveRelief, 0);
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
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      if (surface) {
        surface.resize();
        if (reduceMotion) {
          if (!reducedWarmed) {
            reducedWarmed = surface.warm(4.2, true);
            if (reducedWarmed) {
              surface.renderStill(1);
              return;
            }
            rafId = requestAnimationFrame(tick);
          } else {
            surface.renderStill(1);
          }
          return;
        }
        surface.frame(dt, 1);
        rafId = requestAnimationFrame(tick);
        return;
      }

      if (reduceMotion) return;
      if (now - lastFallbackDraw >= 120) {
        fallbackTime += dt;
        lastFallbackDraw = now;
        paintFallback2D(canvas, ground, resolvedDark, effectiveRelief, fallbackTime);
      }
      rafId = requestAnimationFrame(tick);
    };

    const wake = () => {
      if (disposed || !visible || document.hidden || rafId) return;
      if (reduceMotion && (!surface || reducedWarmed)) return;
      lastNow = performance.now();
      rafId = requestAnimationFrame(tick);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!surface || reduceMotion) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      const x = (e.clientX - rect.left) / rect.width;
      const y = 1 - (e.clientY - rect.top) / rect.height;
      const dx = lastPointer ? x - lastPointer.x : 0;
      const dy = lastPointer ? y - lastPointer.y : 0;
      lastPointer = { x, y };
      surface.stir(x, y, dx, dy);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!surface || reduceMotion) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, input, textarea, a, [role="button"], .cmp-pill')) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      surface.press(
        (e.clientX - rect.left) / rect.width,
        1 - (e.clientY - rect.top) / rect.height,
        true,
      );
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!surface) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      surface.press(
        (e.clientX - rect.left) / rect.width,
        1 - (e.clientY - rect.top) / rect.height,
        false,
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!surface || reduceMotion || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.length !== 1) return;
      const pill = parent.querySelector<HTMLElement>('.chat-empty-composer .cmp-pill');
      if (!pill) return;
      const pr = pill.getBoundingClientRect();
      const cr = canvas.getBoundingClientRect();
      if (cr.width < 2 || cr.height < 2) return;
      const jitter = (Math.random() - 0.5) * pr.width * 0.7;
      surface.pulse(
        (pr.left + pr.width / 2 + jitter - cr.left) / cr.width,
        1 - (pr.bottom + 8 - cr.top) / cr.height,
      );
    };

    const onVisibility = () => {
      if (document.hidden) stop();
      else wake();
    };

    const onReduceChange = () => {
      reduceMotion = Boolean(mq?.matches);
      if (reduceMotion) {
        stop();
        if (surface) {
          reducedWarmed = false;
          wake();
        } else {
          paintFallback2D(canvas, ground, resolvedDark, effectiveRelief, 0);
        }
      } else {
        wake();
      }
    };

    const ro = new ResizeObserver(() => {
      if (disposed) return;
      if (surface) {
        surface.resize();
        syncGeometry();
        if (reduceMotion && reducedWarmed) surface.renderStill(1);
      } else {
        paintFallback2D(canvas, ground, resolvedDark, effectiveRelief, fallbackTime);
      }
    });
    ro.observe(parent);

    const io =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver((entries) => {
            visible = entries.some((entry) => entry.isIntersecting);
            if (visible) wake();
            else stop();
          })
        : null;
    io?.observe(canvas);

    parent.addEventListener('pointermove', onPointerMove, { passive: true });
    parent.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    parent.addEventListener('keydown', onKeyDown, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    mq?.addEventListener?.('change', onReduceChange);

    wake();

    return () => {
      disposed = true;
      stop();
      ro.disconnect();
      io?.disconnect();
      parent.removeEventListener('pointermove', onPointerMove);
      parent.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      parent.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('visibilitychange', onVisibility);
      mq?.removeEventListener?.('change', onReduceChange);
      surface?.dispose();
    };
  }, [resolvedDark, activePaletteId, emptyCenterpiece, strength]);

  return (
    <canvas
      ref={canvasRef}
      className={`poly-turing-canvas${className ? ` ${className}` : ''}`}
      data-testid="turing-stage-canvas"
      aria-hidden="true"
    />
  );
}
