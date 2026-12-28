/**
 * Canonical Polyphonic liquid-ink Orb engine (ported verbatim from
 * `formal-lab/places/orb.js`).
 *
 * A round window into clear water, white inside its back like a lamp's shade,
 * containing black ferrofluid-like ink drops driven by thermal convection
 * (heat low down, buoyancy, drag, wall containment, soft contact repulsion,
 * faint nearby attraction), stepped at 120 Hz and ray-marched per pixel in
 * WebGL 2 with Fresnel reflections and soft overhead shadows.
 */

export interface OrbWeather {
  pace?: number;
  gather?: number;
  at?: [number, number, number];
  lift?: number;
  cool?: number;
  apart?: number;
  lean?: [number, number];
  steady?: number;
  period?: number;
  dusk?: number;
}

interface ResolvedWeather {
  pace: number;
  gather: number;
  at: [number, number, number];
  lift: number;
  cool: number;
  apart: number;
  lean: [number, number];
  steady: number;
  period: number;
  dusk: number;
  t: number;
}

interface Drop {
  r: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  heat: number;
  ph: number;
  warming: boolean;
}

export interface OrbOptions {
  seed?: number;
  still?: boolean;
  warm?: number;
}

const CALM: Omit<ResolvedWeather, 't'> = {
  pace: 1,
  gather: 0,
  at: [0, 0, 0],
  lift: 0,
  cool: 0,
  apart: 0,
  lean: [0, 0],
  steady: 0,
  period: 4.8,
  dusk: 0,
};

/** Deterministic numeric seed matching `data-seed="7"` for Luca. */
export function seedForResident(residentKey: string): number {
  const key = (residentKey || 'luca').trim().toLowerCase();
  if (key === 'luca') return 7;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 997) + 1;
}

export class InkSimulation {
  readonly drops: Drop[];
  private time = 0;
  private weatherCur: ResolvedWeather | null = null;
  private weatherGoal: Omit<ResolvedWeather, 't'> = CALM;
  private weatherEase = 1.4;
  private readonly blobBuffer = new Float32Array(28);
  private readonly stretchBuffer = new Float32Array(21);

  constructor(seed: number) {
    let s = Math.imul(seed | 0, 2654435761) >>> 0 || 1;
    const rnd = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 9; i++) rnd();
    const turn = [0, 3, 1, 4, 2];
    this.drops = [0.23, 0.19, 0.17, 0.21, 0.145].map((r, i) => {
      const a = (i / 5) * 6.283 + rnd() * 0.9;
      const h = ((turn[i] + rnd() * 0.6) / 5) * 1.1;
      return {
        r,
        x: Math.cos(a) * 0.3,
        y: -0.55 + h * 0.95,
        z: Math.sin(a) * 0.3,
        vx: 0,
        vy: 0,
        vz: 0,
        heat: h,
        ph: rnd() * 6.28,
        warming: false,
      };
    });
  }

  get dusk(): number {
    return this.weatherCur ? this.weatherCur.dusk : 0;
  }

  weather(next: OrbWeather | null, ease = 1.4): this {
    this.weatherGoal = {
      ...CALM,
      ...(next ?? {}),
      at: next?.at ? [...next.at] : [...CALM.at],
      lean: next?.lean ? [...next.lean] : [...CALM.lean],
    };
    this.weatherEase = ease;
    if (!this.weatherCur) {
      this.weatherCur = {
        ...CALM,
        at: [...CALM.at],
        lean: [...CALM.lean],
        t: 0,
      };
    }
    this.weatherCur.period = this.weatherGoal.period;
    return this;
  }

  step(dt: number): void {
    const W = this.weatherCur;
    if (W) {
      const G = this.weatherGoal;
      const k = 1 - Math.exp(-dt / this.weatherEase);
      W.pace += (G.pace - W.pace) * k;
      W.gather += (G.gather - W.gather) * k;
      W.lift += (G.lift - W.lift) * k;
      W.cool += (G.cool - W.cool) * k;
      W.apart += (G.apart - W.apart) * k;
      W.steady += (G.steady - W.steady) * k;
      W.dusk += (G.dusk - W.dusk) * k;
      for (let i = 0; i < 3; i++) W.at[i] += (G.at[i] - W.at[i]) * k;
      for (let i = 0; i < 2; i++) W.lean[i] += (G.lean[i] - W.lean[i]) * k;
      W.t += dt * W.pace;
    }

    const h = W ? dt * W.pace : dt;
    this.time += h;
    const d = this.drops;

    for (let i = 0; i < d.length; i++) {
      const p = d[i];
      if (p.y - p.r < -0.45 && p.heat < 0.5) p.warming = true;
      if (p.warming) {
        p.heat += h * 0.4;
        if (p.heat >= 1.1) p.warming = false;
      } else {
        p.heat += h * (-0.035 - (p.y > 0.3 ? (0.09 * (p.y - 0.3)) / 0.6 : 0));
      }
      if (W && W.cool > 0.001) {
        p.heat -= W.cool * h * 0.5 * (p.heat + 0.15);
      }
      if (W && W.steady > 0.001) {
        const u = W.t / W.period + i / d.length;
        p.heat += (0.5 + 0.62 * Math.sin(u * 6.2832) - p.heat) * Math.min(1, h * 2.2) * W.steady;
      }
      p.heat = Math.min(1.15, Math.max(-0.15, p.heat));

      const lift = 0.42 * (p.heat - 0.5);
      const out = Math.hypot(p.x, p.z) + 1e-4;
      const cool = 0.5 - p.heat;
      let ax = (0.1 * cool * p.x) / out - 0.05 * p.x;
      let az = (0.1 * cool * p.z) / out - 0.05 * p.z;
      let ay = lift;
      ax += 0.02 * Math.sin(this.time * 0.23 + p.ph);
      az += 0.02 * Math.cos(this.time * 0.19 + p.ph * 1.7);

      let drag = 2.2;
      if (W) {
        ax += W.lean[0];
        ay += W.lift + W.lean[1];
        if (W.gather > 0.001) {
          ax += W.gather * (W.at[0] - p.x);
          ay += W.gather * (W.at[1] - p.y);
          az += W.gather * (W.at[2] - p.z);
          drag += 0.9 * W.gather;
        }
        const l = Math.hypot(p.x, p.y) + 1e-5;
        const edge = 0.84 - p.r;
        if (l > edge) {
          const k = (l - edge) * 8;
          ax -= (p.x / l) * k;
          ay -= (p.y / l) * k;
        }
      }
      if (p.y - p.r < -0.72) {
        ay += 3 * (-0.72 - (p.y - p.r));
      }
      p.vx += ax * h;
      p.vy += ay * h;
      p.vz += az * h;
      const dr = Math.exp(-drag * h);
      p.vx *= dr;
      p.vy *= dr;
      p.vz *= dr;
    }

    for (let i = 0; i < d.length; i++) {
      for (let j = i + 1; j < d.length; j++) {
        const a = d[i];
        const b = d[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const l = Math.hypot(dx, dy, dz) + 1e-5;
        const ap = W ? W.apart : 0;
        const m = (a.r + b.r) * (0.9 + 0.25 * ap);
        if (l < m) {
          const f = ((m - l) * 1.4 * (1 + 2 * ap) * h) / l;
          a.vx -= dx * f;
          a.vy -= dy * f;
          a.vz -= dz * f;
          b.vx += dx * f;
          b.vy += dy * f;
          b.vz += dz * f;
        } else if (l < (a.r + b.r) * 1.4) {
          const f = (0.02 * (1 - Math.min(1, ap)) * h) / l;
          a.vx += dx * f;
          a.vy += dy * f;
          a.vz += dz * f;
          b.vx -= dx * f;
          b.vy -= dy * f;
          b.vz -= dz * f;
        }
        if (ap > 0.001 && l < (a.r + b.r) * 1.9) {
          const f = (-0.16 * ap * ((a.r + b.r) * 1.9 - l) * h) / l;
          a.vx += dx * f;
          a.vy += dy * f * 0.3;
          a.vz += dz * f;
          b.vx -= dx * f;
          b.vy -= dy * f * 0.3;
          b.vz -= dz * f;
        }
      }
    }

    for (const p of d) {
      p.x += p.vx * h;
      p.y += p.vy * h;
      p.z += p.vz * h;
      const l = Math.hypot(p.x, p.y, p.z);
      const max = 0.9 - p.r;
      if (l > max) {
        const nx = p.x / l;
        const ny = p.y / l;
        const nz = p.z / l;
        const vn = p.vx * nx + p.vy * ny + p.vz * nz;
        p.x = nx * max;
        p.y = ny * max;
        p.z = nz * max;
        if (vn > 0) {
          p.vx -= vn * nx;
          p.vy -= vn * ny;
          p.vz -= vn * nz;
        }
      }
    }
  }

  blobs(): Float32Array {
    this.blobBuffer.fill(0);
    for (let i = 0; i < this.drops.length; i++) {
      const p = this.drops[i];
      const o = i * 4;
      this.blobBuffer[o] = p.x;
      this.blobBuffer[o + 1] = p.y;
      this.blobBuffer[o + 2] = p.z;
      this.blobBuffer[o + 3] = p.r;
    }
    return this.blobBuffer;
  }

  stretch(): Float32Array {
    this.stretchBuffer.fill(1);
    for (let i = 0; i < this.drops.length; i++) {
      const s = Math.min(0.3, Math.abs(this.drops[i].vy) * 1.6);
      const o = i * 3;
      this.stretchBuffer[o] = 1 - s * 0.3;
      this.stretchBuffer[o + 1] = 1 + s;
      this.stretchBuffer[o + 2] = 1 - s * 0.3;
    }
    return this.stretchBuffer;
  }
}

export const ORB_VS = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`;

export const ORB_FS = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 uRes;
uniform vec4 uB[7];
uniform vec3 uS[7];
uniform int uSS;
uniform float uWhite;

const float K = .17;
const vec3 LIGHT = vec3(-.38, .9, .12);
const vec3 SIDE = vec3(.95, .12, -.18);
const vec3 BOX = vec3(-.5, .84, -.3);
const float RL = .965;
const float SIG = .03;
const vec3 WHITE = vec3(.99, .995, 1.), HAZE = vec3(.8, .805, .81);
const float CUT = .06;
const float R0 = .07;

float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float ell(vec3 p, vec3 r) { float k0 = length(p / r), k1 = length(p / (r * r)); return k0 * (k0 - 1.) / max(k1, 1e-5); }

float ink(vec3 p) {
  float d = 1e3;
  for (int i = 0; i < 7; i++) {
    if (uB[i].w <= 0.) continue;
    d = smin(d, ell(p - uB[i].xyz, uB[i].w * uS[i]), K);
  }
  return d;
}

vec3 inkN(vec3 p) {
  const vec2 e = vec2(.002, -.002);
  return normalize(e.xyy * ink(p + e.xyy) + e.yyx * ink(p + e.yyx) + e.yxy * ink(p + e.yxy) + e.xxx * ink(p + e.xxx));
}

float box(vec3 d, vec3 c, vec3 up, vec2 hw, float soft) {
  vec3 x = normalize(cross(up, c)), y = cross(c, x);
  float f = dot(d, c);
  if (f <= 0.) return 0.;
  vec2 q = vec2(dot(d, x), dot(d, y)) / f;
  vec2 e = abs(q) - hw;
  float r = length(max(e, 0.)) + min(max(e.x, e.y), 0.);
  return 1. - smoothstep(-soft, soft, r);
}

vec3 room(vec3 d) {
  vec3 c = vec3(.010, .011, .013) + vec3(.022) * smoothstep(-.1, .9, d.y);
  vec3 bd = normalize(BOX);
  float bx = box(d, bd, vec3(0, 0, -1), vec2(.34, .2), .035);
  c += vec3(9.) * bx * (.82 + .18 * smoothstep(-.2, .2, dot(d - bd, vec3(0, 1, 0))));
  c += vec3(2.2) * box(d, normalize(SIDE), vec3(0, 1, 0), vec2(.07, .55), .04);
  return c;
}

float toEdge(vec3 p, vec3 d) {
  float b = dot(p, d), c = dot(p, p) - RL * RL;
  return -b + sqrt(max(b * b - c, 0.));
}

float shadow(vec3 p, vec3 L) {
  float res = 1., t = .02;
  for (int i = 0; i < 28; i++) {
    float h = ink(p + L * t);
    res = min(res, 5. * h / t);
    t += clamp(h, .015, .14);
    if (res < .002 || t > 2.2) break;
  }
  return clamp(res, 0., 1.);
}

vec3 back(vec3 q) {
  vec3 n = -q / RL, L = normalize(LIGHT);
  float lamp = .52 + .2 * smoothstep(1., .1, length(q.xy));
  float sun = max(dot(n, L), 0.) * shadow(q + n * .012, L);
  return WHITE * uWhite * (lamp + sun);
}

vec3 edge(vec3 q, vec3 dir) {
  float wb = smoothstep(CUT + .3, CUT - .3, q.z);
  if (wb > .999) return back(q);
  vec3 x = refract(dir, -q / RL, 1.33);
  vec3 front = dot(x, x) < .5 ? back(vec3(q.xy, -abs(q.z))) * .7 : room(x);
  return wb < .001 ? front : mix(front, back(q), wb);
}

vec3 shade(vec2 uv) {
  vec3 ro = vec3(0., .85, 3.45), ta = vec3(0., -.05, 0.);
  vec3 w = normalize(ta - ro), u = normalize(cross(w, vec3(0, 1, 0))), v = cross(u, w);
  vec3 rd = normalize(w + .318 * (uv.x * u + uv.y * v));
  float b = dot(ro, rd), h = max(b * b - dot(ro, ro) + 1., 0.);
  vec3 P = ro + rd * (-b - sqrt(h)), N = normalize(P);
  vec3 g = refract(rd, N, 1. / 1.5);
  float b2 = dot(P, g), h2 = b2 * b2 - dot(P, P) + RL * RL;
  vec3 d = refract(rd, N, 1. / 1.33), p = P;
  if (h2 > 0.) {
    vec3 P2 = P + g * (-b2 - sqrt(h2));
    d = refract(g, normalize(P2), 1.5 / 1.33);
    p = P2;
  }
  vec3 haze = HAZE * uWhite, inside;
  {
    float s = 0., far = -2. * dot(p, d);
    bool hit = false;
    for (int i = 0; i < 100; i++) {
      float dd = ink(p + d * s);
      if (dd < .0012) { hit = true; break; }
      s += max(dd * .95, .004);
      if (s >= far) { s = far; break; }
    }
    vec3 q = p + d * s, surf;
    if (hit) {
      vec3 n = inkN(q);
      float ci = clamp(dot(n, -d), 0., 1.);
      float Fi = R0 + (1. - R0) * pow(1. - ci, 5.);
      vec3 r = reflect(d, n), q0 = q + n * .01;
      float te = toEdge(q0, r), s2 = 0.;
      bool shut = false;
      for (int j = 0; j < 32; j++) {
        float dd = ink(q0 + r * s2);
        if (dd < .0015) { shut = true; break; }
        s2 += max(dd * .9, .01);
        if (s2 > te) break;
      }
      vec3 seen = shut ? vec3(.003) : edge(q0 + r * te, r);
      float tr = exp(-SIG * min(s2, te));
      surf = vec3(.003) + Fi * (seen * tr + haze * (1. - tr));
    } else {
      surf = edge(q, d);
    }
    float T = exp(-SIG * s);
    inside = surf * T + haze * (1. - T);
  }
  return inside;
}

void main() {
  vec2 f = gl_FragCoord.xy;
  float sc = .5 * min(uRes.x, uRes.y);
  vec2 uv = (f - .5 * uRes) / sc;
  vec3 ro = vec3(0., .85, 3.45);
  vec3 ta = vec3(0., -.05, 0.), w = normalize(ta - ro), u = normalize(cross(w, vec3(0, 1, 0))), v = cross(u, w);
  vec3 rd = normalize(w + .318 * (uv.x * u + uv.y * v));
  float px = 2. * .318 * length(ro) / min(uRes.x, uRes.y);
  float cover = clamp(.5 - (length(cross(ro, rd)) - 1.) / px, 0., 1.);
  if (cover <= 0.) { o = vec4(0); return; }
  vec3 C = vec3(0.);
  int n = uSS;
  for (int i = 0; i < 2; i++) for (int j = 0; j < 2; j++) {
    if (i >= n || j >= n) continue;
    vec2 jt = n == 1 ? vec2(0.) : (vec2(i, j) - .5) * .5;
    C += shade(uv + jt / sc);
  }
  C /= float(n * n);
  C = C * (2.51 * C + .03) / (C * (2.43 * C + .59) + .14);
  C = pow(clamp(C, 0., 1.), vec3(1. / 2.2));
  o = vec4(C * cover, cover);
}`;

interface Uniforms {
  uRes: WebGLUniformLocation | null;
  uB: WebGLUniformLocation | null;
  uS: WebGLUniformLocation | null;
  uSS: WebGLUniformLocation | null;
  uWhite: WebGLUniformLocation | null;
}

function detectSoftwareWebGL2(gl: WebGL2RenderingContext): boolean {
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

export class CompanionOrbRenderer {
  readonly ink: InkSimulation;
  readonly supported: boolean;
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext | null = null;
  private readonly program: WebGLProgram | null = null;
  private readonly shaders: WebGLShader[] = [];
  private readonly buffer: WebGLBuffer | null = null;
  private readonly uniforms: Uniforms = { uRes: null, uB: null, uS: null, uSS: null, uWhite: null };
  private readonly softwareGpu: boolean = false;
  private raf = 0;
  private seen = true;
  private scrolling = false;
  private scrollTimer: ReturnType<typeof setTimeout> | null = null;
  private lastTime = 0;
  private acc = 0;
  private io: IntersectionObserver | null = null;
  private ro: ResizeObserver | null = null;
  private narrowMql: MediaQueryList | null = null;
  private reducedMql: MediaQueryList | null = null;
  private isNarrow = false;
  private reducedMotion = false;
  private readonly stillOption: boolean;
  private readonly onNarrowChange: () => void;
  private readonly onReducedChange: () => void;
  private readonly onContextLost: (e: Event) => void;
  private readonly onVisibility: () => void;
  private readonly onScroll: () => void;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, { seed = 7, still = false, warm = 40 }: OrbOptions = {}) {
    this.canvas = canvas;
    this.ink = new InkSimulation(seed);
    this.stillOption = still;
    this.isNarrow = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 768px)').matches
      : typeof window !== 'undefined' && window.innerWidth <= 768;
    this.reducedMotion = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;
    this.onNarrowChange = () => {
      if (this.narrowMql) this.isNarrow = this.narrowMql.matches;
    };
    this.onReducedChange = () => {
      const next = Boolean(this.reducedMql?.matches);
      if (this.reducedMotion === next) return;
      this.reducedMotion = next;
      const effectiveStill = this.stillOption || this.reducedMotion;
      this.canvas.dataset.orb = effectiveStill ? 'still' : 'live';
      if (effectiveStill) {
        this.cancelRaf();
        this.draw();
      } else if (this.canAnimate()) {
        this.loop();
      }
    };
    this.onContextLost = (e: Event) => {
      e.preventDefault();
      this.cancelRaf();
    };
    this.onVisibility = () => {
      if (document.hidden) {
        this.cancelRaf();
      } else if (this.canAnimate()) {
        this.loop();
      }
    };
    this.onScroll = () => {
      if (this.disposed || this.stillOption || this.reducedMotion) return;
      if (!this.scrolling) {
        this.scrolling = true;
        this.cancelRaf();
      }
      if (this.scrollTimer !== null) clearTimeout(this.scrollTimer);
      this.scrollTimer = setTimeout(() => {
        this.scrollTimer = null;
        this.scrolling = false;
        if (this.canAnimate()) this.loop();
      }, 140);
    };

    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false });
    } catch {
      gl = null;
    }
    if (!gl) {
      this.supported = false;
      canvas.dataset.orb = 'fallback';
      return;
    }

    const compile = (type: number, source: string): WebGLShader | null => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    };

    const vs = compile(gl.VERTEX_SHADER, ORB_VS);
    const fs = compile(gl.FRAGMENT_SHADER, ORB_FS);
    const program = vs && fs ? gl.createProgram() : null;
    if (!vs || !fs || !program) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      if (program) gl.deleteProgram(program);
      this.supported = false;
      canvas.dataset.orb = 'fallback';
      return;
    }

    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      this.supported = false;
      canvas.dataset.orb = 'fallback';
      return;
    }

    const buffer = gl.createBuffer();
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    this.gl = gl;
    this.softwareGpu = detectSoftwareWebGL2(gl);
    this.program = program;
    this.shaders = [vs, fs];
    this.buffer = buffer;
    this.uniforms = {
      uRes: gl.getUniformLocation(program, 'uRes'),
      uB: gl.getUniformLocation(program, 'uB'),
      uS: gl.getUniformLocation(program, 'uS'),
      uSS: gl.getUniformLocation(program, 'uSS'),
      uWhite: gl.getUniformLocation(program, 'uWhite'),
    };
    this.supported = true;
    const effectiveStill = still || this.reducedMotion;
    canvas.dataset.orb = effectiveStill ? 'still' : 'live';
    canvas.addEventListener('webglcontextlost', this.onContextLost, false);
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.narrowMql = window.matchMedia('(max-width: 768px)');
      this.isNarrow = this.narrowMql.matches;
      this.narrowMql.addEventListener?.('change', this.onNarrowChange);
      if (!still) {
        this.reducedMql = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.reducedMotion = this.reducedMql.matches;
        this.reducedMql.addEventListener?.('change', this.onReducedChange);
      }
    }

    // Settle convection using a 1/20s warm step (well within stability limits; 6x fewer steps).
    const warmSteps = Math.max(0, Math.round(Math.min(warm, 20) * 20));
    for (let i = 0; i < warmSteps; i++) this.ink.step(1 / 20);
    this.size();
    this.draw();

    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => {
        if (this.disposed) return;
        const prevW = this.canvas.width;
        const prevH = this.canvas.height;
        this.size();
        if ((this.stillOption || this.reducedMotion) && (this.canvas.width !== prevW || this.canvas.height !== prevH)) {
          this.draw();
        }
      });
      this.ro.observe(canvas.parentElement ?? canvas);
    }

    if (still) {
      return;
    }

    if (typeof IntersectionObserver !== 'undefined') {
      this.io = new IntersectionObserver(
        (entries) => {
          if (this.disposed) return;
          this.seen = entries[0]?.isIntersecting ?? true;
          if (!this.seen) {
            this.cancelRaf();
          } else if (this.canAnimate()) {
            this.loop();
          }
        },
        { rootMargin: '10%' },
      );
      this.io.observe(canvas);
    }
    document.addEventListener('visibilitychange', this.onVisibility);
    document.addEventListener('scroll', this.onScroll, { passive: true, capture: true });
    if (this.canAnimate()) this.loop();
  }

  private cancelRaf(): void {
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }

  private canAnimate(): boolean {
    return (
      !this.disposed &&
      !this.stillOption &&
      !this.reducedMotion &&
      !this.scrolling &&
      this.seen &&
      !document.hidden &&
      !this.raf
    );
  }

  private size(): void {
    const host = this.canvas.parentElement ?? this.canvas;
    const rect = host.getBoundingClientRect();
    const rawDpr = (typeof window !== 'undefined' ? window.devicePixelRatio : 2) || 2;
    const dpr = this.softwareGpu ? 1 : Math.min(2, Math.max(1.5, rawDpr));
    const cssW = Math.min(512, rect.width || host.clientWidth || 44);
    const cssH = Math.min(512, rect.height || host.clientHeight || 44);
    const w = Math.min(1024, Math.max(2, Math.round(cssW * dpr)));
    const h = Math.min(1024, Math.max(2, Math.round(cssH * dpr)));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  private loop(): void {
    if (this.disposed || this.stillOption || this.reducedMotion || this.scrolling) return;
    this.lastTime = performance.now();
    let lastDraw = this.lastTime;
    const tick = (now: number) => {
      this.raf = 0;
      if (this.disposed || this.reducedMotion || this.scrolling || !this.seen || document.hidden) return;
      const minInterval = this.softwareGpu ? 50 : this.isNarrow ? 32 : 24;
      if (now - lastDraw >= minInterval) {
        const dt = Math.min(0.1, Math.max(0, (now - this.lastTime) / 1000));
        this.acc += dt;
        this.lastTime = now;
        lastDraw = now;
        while (this.acc >= 1 / 120) {
          this.ink.step(1 / 120);
          this.acc -= 1 / 120;
        }
        this.draw();
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  draw(): void {
    const gl = this.gl;
    if (!gl || this.disposed || gl.isContextLost()) return;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.uniform2f(this.uniforms.uRes, this.canvas.width, this.canvas.height);
    gl.uniform4fv(this.uniforms.uB, this.ink.blobs());
    gl.uniform3fv(this.uniforms.uS, this.ink.stretch());
    gl.uniform1i(
      this.uniforms.uSS,
      !this.softwareGpu && !this.isNarrow && Math.min(this.canvas.width, this.canvas.height) < 160 ? 2 : 1,
    );
    gl.uniform1f(this.uniforms.uWhite, 1 - 0.45 * this.ink.dusk);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  stop(): void {
    this.disposed = true;
    this.io?.disconnect();
    this.ro?.disconnect();
    this.narrowMql?.removeEventListener?.('change', this.onNarrowChange);
    this.narrowMql = null;
    this.reducedMql?.removeEventListener?.('change', this.onReducedChange);
    this.reducedMql = null;
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost, false);
    this.cancelRaf();
    if (this.scrollTimer !== null) {
      clearTimeout(this.scrollTimer);
      this.scrollTimer = null;
    }
    document.removeEventListener('visibilitychange', this.onVisibility);
    document.removeEventListener('scroll', this.onScroll, true);
    if (this.gl) {
      if (!this.gl.isContextLost()) {
        if (this.buffer) this.gl.deleteBuffer(this.buffer);
        if (this.program) this.gl.deleteProgram(this.program);
        for (const s of this.shaders) this.gl.deleteShader(s);
        this.gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
    }
  }
}
