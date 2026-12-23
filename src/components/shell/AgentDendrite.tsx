import * as React from 'react';
import { AgentFace } from './AgentFace';

type Random = () => number;
type RGB = [number, number, number];
type MarkMode = 'auto' | 'off' | 'grid' | 'pixel';
type Steps = { chunk: number; total: number };
type GrowthTree = {
  xs: Float32Array;
  ys: Float32Array;
  ps?: Int32Array;
  n: number;
};
type RenderTree = GrowthTree & {
  born: Float32Array;
  reveal: Float32Array;
  ember: Uint8Array;
  shown: number;
  fadeT0: number;
};
type MarkOptions = {
  size: number;
  seed: number;
  working?: boolean;
  group?: string;
};
type Mote = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
};

/** 32-bit FNV-1a over a string's characters for stable per-agent seeds. */
export function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** Deterministic PRNG: identical seed reproduces identical initial trees. */
export function seededRandom(seed: number): Random {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FINE = {
  SPACING_SMALL: 1.0,
  SPACING_HEAD: 1.9,
  PULL: 0.04,
  GROW_HEAD: 12,
  GROW_SMALL: 9,
  REST_HEAD: 3,
  FADE_IN: 0.25,
  AGE_TAU: 1.2,
  BREAK: 40,
  REST_V_PIXEL: 0.3,
  EMBER: 0.4,
  LINE_UNIT: 1.0,
  REST_V_SMALL: 1.0,
  REST_V: 0.5,
  WORKING: 1.5,
  STEP_BUDGET: 2200,
  FIRST_BUDGET: 36000,
  DUST_TAU: 0.22,
  MOTE_AREA: 600,
  MOTE_PEAK: 0.7,
};

function buildLut(stops: [number, RGB][]): Uint8Array {
  const lut = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i += 1) {
    const t = i / 255;
    let a = stops[0];
    let b = stops[stops.length - 1];
    for (let s = 0; s < stops.length - 1; s += 1) {
      if (t >= stops[s][0] && t <= stops[s + 1][0]) {
        a = stops[s];
        b = stops[s + 1];
        break;
      }
    }
    const f = (t - a[0]) / (b[0] - a[0] || 1);
    lut[i * 3] = (a[1][0] + (b[1][0] - a[1][0]) * f) | 0;
    lut[i * 3 + 1] = (a[1][1] + (b[1][1] - a[1][1]) * f) | 0;
    lut[i * 3 + 2] = (a[1][2] + (b[1][2] - a[1][2]) * f) | 0;
  }
  return lut;
}

/** Canonical INKFLOOR ramp: silver at rest, magenta/coral/amber where growth just arrived. */
const INKFLOOR = buildLut([
  [0, [188, 192, 196]],
  [0.3, [150, 150, 175]],
  [0.5, [196, 58, 150]],
  [0.72, [240, 120, 86]],
  [0.88, [250, 178, 76]],
  [1, [255, 244, 226]],
]);

const DOT: RGB = [239, 239, 237];
const HANDOVER_DIM = 0.4;
const MAGNITUDE_EPSILON = 0.02;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function spacingFor(size: number) {
  return (
    FINE.SPACING_SMALL +
    (FINE.SPACING_HEAD - FINE.SPACING_SMALL) * Math.max(0, Math.min(1, (size - 24) / 48))
  );
}

function* growOff(
  W: number,
  rand: Random,
  steps: Steps,
  spacing = FINE.SPACING_SMALL,
): Generator<void, GrowthTree, unknown> {
  const c = W / 2;
  const bound = 0.46 * W;
  const s = spacing;
  const xs = [c];
  const ys = [c];
  const ps = [-1];
  const hash = new Map<number, number[]>();
  const key = (x: number, y: number) => Math.floor(x / s) * 8192 + Math.floor(y / s);
  const add = (x: number, y: number) => {
    const k = key(x, y);
    const l = hash.get(k);
    if (l) l.push(xs.length - 1);
    else hash.set(k, [xs.length - 1]);
  };
  add(c, c);
  const near = (x: number, y: number) => {
    const gx = Math.floor(x / s);
    const gy = Math.floor(y / s);
    for (let a = -1; a <= 1; a += 1) {
      for (let b = -1; b <= 1; b += 1) {
        const l = hash.get((gx + a) * 8192 + gy + b);
        if (!l) continue;
        for (const q of l) {
          if ((xs[q] - x) ** 2 + (ys[q] - y) ** 2 < s * s) return q;
        }
      }
    }
    return -1;
  };
  let rmax = 0;
  let n = 0;
  const maxParticles = Math.max(40, Math.round(W * W * 0.25));
  while (rmax < bound - s && xs.length < maxParticles) {
    let a = rand() * Math.PI * 2;
    let R = rmax + 3 * s;
    let x = c + R * Math.cos(a);
    let y = c + R * Math.sin(a);
    for (;;) {
      n += 1;
      if (n % steps.chunk === 0) {
        steps.total = n;
        yield;
      }
      const dx = x - c;
      const dy = y - c;
      const r = Math.hypot(dx, dy) || 1;
      if (r > bound + 12 * s) {
        a = rand() * Math.PI * 2;
        R = rmax + 3 * s;
        x = c + R * Math.cos(a);
        y = c + R * Math.sin(a);
        continue;
      }
      if (r > rmax + 6 * s) {
        const j = r - rmax - 3 * s;
        const b = rand() * Math.PI * 2;
        x += j * Math.cos(b);
        y += j * Math.sin(b);
        continue;
      }
      const b = rand() * Math.PI * 2;
      x += 0.7 * s * Math.cos(b) - (dx / r) * FINE.PULL * s;
      y += 0.7 * s * Math.sin(b) - (dy / r) * FINE.PULL * s;
      const hit = near(x, y);
      if (hit >= 0) {
        const hx = x - xs[hit];
        const hy = y - ys[hit];
        const hl = Math.hypot(hx, hy) || 1;
        const qx = xs[hit] + (hx / hl) * s;
        const qy = ys[hit] + (hy / hl) * s;
        xs.push(qx);
        ys.push(qy);
        ps.push(hit);
        add(qx, qy);
        rmax = Math.max(rmax, Math.hypot(qx - c, qy - c));
        break;
      }
    }
  }
  steps.total = n;
  return {
    xs: Float32Array.from(xs),
    ys: Float32Array.from(ys),
    ps: Int32Array.from(ps),
    n: xs.length,
  };
}

function growNow(W: number, rand: Random, spacing: number): GrowthTree {
  const steps = { chunk: 1 << 30, total: 0 };
  const g = growOff(W, rand, steps, spacing);
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
}

function splat(D: Float32Array, W: number, x: number, y: number, w: number) {
  const fx = x - 0.5;
  const fy = y - 0.5;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  if (ix < 0 || iy < 0 || ix >= W - 1 || iy >= W - 1) return;
  const ax = fx - ix;
  const ay = fy - iy;
  const p = iy * W + ix;
  D[p] += w * (1 - ax) * (1 - ay);
  D[p + 1] += w * ax * (1 - ay);
  D[p + W] += w * (1 - ax) * ay;
  D[p + W + 1] += w * ax * ay;
}

function splatC(
  L: Float32Array,
  R: Float32Array,
  G: Float32Array,
  B: Float32Array,
  W: number,
  x: number,
  y: number,
  v: number,
  cr: number,
  cg: number,
  cb: number,
) {
  const fx = x - 0.5;
  const fy = y - 0.5;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  if (ix < 0 || iy < 0 || ix >= W - 1 || iy >= W - 1) return;
  const ax = fx - ix;
  const ay = fy - iy;
  const p = iy * W + ix;
  const ws = [(1 - ax) * (1 - ay), ax * (1 - ay), (1 - ax) * ay, ax * ay];
  const ps = [p, p + 1, p + W, p + W + 1];
  for (let q = 0; q < 4; q += 1) {
    const w = v * ws[q];
    L[ps[q]] += w;
    R[ps[q]] += w * cr;
    G[ps[q]] += w * cg;
    B[ps[q]] += w * cb;
  }
}

class Choir {
  busy = 0;
  next: FineMark | null = null;

  update(active: Iterable<FineMark>) {
    let busy = 0;
    let next: FineMark | null = null;
    let longest = -1;
    for (const m of active) {
      if (m.phase === 'grow') busy += 1;
      else if (m.rested >= m.restFor && m.rested - m.restFor > longest) {
        longest = m.rested - m.restFor;
        next = m;
      }
    }
    this.busy = busy;
    this.next = next;
  }

  allows(m: FineMark) {
    if (this.busy >= 1 || m !== this.next) return false;
    this.busy += 1;
    this.next = null;
    return true;
  }
}

class FineMark {
  readonly canvas: HTMLCanvasElement;
  readonly size: number;
  readonly mode: Exclude<MarkMode, 'auto'> = 'off';
  working: boolean;
  readonly rand: Random;
  readonly small: boolean;
  visible = true;
  readonly W: number;
  readonly spacing: number;
  readonly ctx: CanvasRenderingContext2D;
  readonly image: ImageData;
  readonly L: Float32Array;
  readonly R: Float32Array;
  readonly G: Float32Array;
  readonly B: Float32Array;
  readonly dust: Float32Array;
  readonly inDisc: Uint8Array;
  t = 0;
  readonly grow: number;
  readonly restFor: number;
  rested: number;
  gate: ((mark: FineMark) => boolean) | null = null;
  cur: RenderTree;
  old: RenderTree | null = null;
  nextGen: Generator<void, GrowthTree, unknown> | null = null;
  nextSteps: Steps = { chunk: 500, total: 0 };
  next: RenderTree | null = null;
  u = 1;
  phase: 'grow' | 'rest' = 'rest';
  motes: Mote[] = [];
  choir?: Choir;
  still?: RenderTree;

  constructor(canvas: HTMLCanvasElement, options: MarkOptions, dpr: number) {
    this.canvas = canvas;
    this.size = options.size;
    this.working = Boolean(options.working);
    this.rand = seededRandom(options.seed);
    this.small = options.size < FINE.BREAK;
    const W = Math.max(8, Math.round(options.size * dpr));
    this.W = W;
    this.spacing = spacingFor(options.size);
    canvas.width = W;
    canvas.height = W;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('dendrite: 2d context unavailable');
    this.ctx = ctx;
    this.image = ctx.createImageData(W, W);
    const n = W * W;
    this.L = new Float32Array(n);
    this.R = new Float32Array(n);
    this.G = new Float32Array(n);
    this.B = new Float32Array(n);
    this.dust = new Float32Array(n);
    this.inDisc = new Uint8Array(n);
    const c = W / 2;
    for (let y = 0; y < W; y += 1) {
      for (let x = 0; x < W; x += 1) {
        this.inDisc[y * W + x] = Math.hypot(x + 0.5 - c, y + 0.5 - c) <= c - 0.5 ? 1 : 0;
      }
    }
    this.grow = FINE.GROW_SMALL;
    this.restFor = 20 + 20 * this.rand();
    this.rested = this.rand() * this.restFor;
    this.cur = this.makeTree(growNow(W, this.rand, this.spacing));
    this.cur.born.fill(-100);
    this.cur.shown = this.cur.n;
    const motes = Math.max(4, Math.round((W * W) / FINE.MOTE_AREA));
    for (let i = 0; i < motes; i += 1) this.motes.push(this.newMote(this.rand() * 3));
    this.startNext();
  }

  private makeTree(t: GrowthTree): RenderTree {
    const born = new Float32Array(t.n).fill(Infinity);
    const reveal = new Float32Array(t.n);
    for (let k = 0; k < t.n; k += 1) reveal[k] = (k / t.n) ** (1 / 1.71);
    const ember = new Uint8Array(t.n);
    if (t.ps) {
      const kids = new Uint16Array(t.n);
      for (let k = 1; k < t.n; k += 1) kids[t.ps[k]] += 1;
      const c = this.W / 2;
      let rmax = 1;
      for (let k = 0; k < t.n; k += 1) rmax = Math.max(rmax, Math.hypot(t.xs[k] - c, t.ys[k] - c));
      for (let k = 1; k < t.n; k += 1) {
        if (!kids[k] && Math.hypot(t.xs[k] - c, t.ys[k] - c) > 0.66 * rmax) ember[k] = 1;
      }
    }
    return { ...t, born, reveal, ember, shown: 0, fadeT0: 0 };
  }

  private startNext() {
    this.nextSteps = { chunk: 500, total: 0 };
    this.nextGen = growOff(this.W, this.rand, this.nextSteps, this.spacing);
    this.next = null;
  }

  private work(budget: number) {
    if (!this.nextGen) return;
    let spent = 0;
    while (spent < budget) {
      const before = this.nextSteps.total;
      const r = this.nextGen.next();
      if (r.done) {
        this.next = this.makeTree(r.value);
        this.nextGen = null;
        return;
      }
      spent += Math.max(1, this.nextSteps.total - before);
    }
  }

  private newMote(delay = 0): Mote {
    const W = this.W;
    const c = W / 2;
    const a = this.rand() * Math.PI * 2;
    const r = (0.25 + 0.65 * Math.sqrt(this.rand())) * 0.46 * W;
    return {
      x: c + r * Math.cos(a),
      y: c + r * Math.sin(a),
      vx: 0,
      vy: 0,
      age: -delay,
      life: 3 + 4 * this.rand(),
    };
  }

  step(dt: number) {
    this.t += dt;
    const t = this.t;
    if (this.phase === 'grow') {
      this.u += (dt * (this.working ? FINE.WORKING : 1)) / this.grow;
      if (this.u >= 1) {
        this.u = 1;
        this.phase = 'rest';
        this.rested = 0;
      }
    } else {
      this.rested += dt * (this.working ? 2.2 : 1);
      const due = this.rested >= this.restFor;
      if (
        due &&
        (!this.gate || this.working || this.rested > this.restFor + 120 || this.gate(this))
      ) {
        this.begin();
      }
    }
    const cur = this.cur;
    while (cur.shown < cur.n && cur.reveal[cur.shown] <= this.u) {
      cur.born[cur.shown] = t;
      cur.shown += 1;
    }
    if (this.old && this.u >= 1) this.old = null;
    this.work(FINE.STEP_BUDGET);

    const W = this.W;
    const c = W / 2;
    const D = this.dust;
    const fd = Math.exp(-dt / FINE.DUST_TAU);
    for (let i = 0; i < D.length; i += 1) {
      if (D[i] !== 0) D[i] = D[i] * fd < 0.002 ? 0 : D[i] * fd;
    }
    const damp = Math.exp(-dt / 0.5);
    const speed = W * 0.05;
    const kick = speed * Math.sqrt(dt / 0.25);
    const inH = dt / FINE.DUST_TAU;
    for (let m = 0; m < this.motes.length; m += 1) {
      let o = this.motes[m];
      o.age += dt;
      if (o.age < 0) continue;
      if (o.age > o.life) {
        o = this.motes[m] = this.newMote(0.5 + this.rand());
        continue;
      }
      const dx = o.x - c;
      const dy = o.y - c;
      const r = Math.hypot(dx, dy) || 1;
      o.vx = o.vx * damp + (this.rand() - 0.5) * 2 * kick - (dx / r) * speed * 0.15 * dt;
      o.vy = o.vy * damp + (this.rand() - 0.5) * 2 * kick - (dy / r) * speed * 0.15 * dt;
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      if (r > 0.46 * W) {
        o.x = c + (dx / r) * 0.46 * W;
        o.y = c + (dy / r) * 0.46 * W;
        o.vx *= -0.5;
        o.vy *= -0.5;
      }
      const w =
        FINE.MOTE_PEAK *
        smoothstep(0, 0.8, o.age) *
        smoothstep(o.life, o.life - 0.8, o.age) *
        inH;
      splat(D, W, o.x, o.y, w);
    }
  }

  private begin() {
    while (this.nextGen) this.work(1e9);
    if (!this.next) return;
    this.old = this.cur;
    this.old.fadeT0 = this.t;
    this.cur = this.next;
    this.u = 0;
    this.phase = 'grow';
    this.startNext();
  }

  draw(still = false) {
    const { W, L, R, G, B } = this;
    L.fill(0);
    R.fill(0);
    G.fill(0);
    B.fill(0);
    const t = this.t;
    const restV = this.small ? FINE.REST_V_SMALL : FINE.REST_V;
    const pulse = !still && this.working ? 0.14 * (0.5 + 0.5 * Math.sin(t * 3.1)) : 0;

    const paintTree = (tr: RenderTree, fade: number) => {
      for (let k = 0; k < tr.shown; k += 1) {
        const age = still ? 1e6 : t - tr.born[k];
        const a = Math.exp(-age / FINE.AGE_TAU);
        const v = Math.min(1, restV + 0.6 * a) * smoothstep(0, FINE.FADE_IN, age) * fade;
        if (v <= 0) continue;
        let mt = 0.2 + 0.8 * a + (tr.ember[k] ? pulse : 0);
        if (tr.ember[k] && mt < FINE.EMBER) mt = FINE.EMBER;
        const m = Math.max(0, Math.min(255, (mt * 255) | 0)) * 3;
        const cr = INKFLOOR[m];
        const cg = INKFLOOR[m + 1];
        const cb = INKFLOOR[m + 2];
        if (k === 0 || !tr.ps) {
          splatC(L, R, G, B, W, tr.xs[k], tr.ys[k], v, cr, cg, cb);
        } else {
          const q = tr.ps[k];
          const x0 = tr.xs[q];
          const y0 = tr.ys[q];
          const dx = tr.xs[k] - x0;
          const dy = tr.ys[k] - y0;
          const len = Math.hypot(dx, dy);
          const n = Math.max(1, Math.ceil(len / 0.6));
          const w = (v * len) / n / FINE.LINE_UNIT;
          for (let j = 1; j <= n; j += 1) {
            splatC(L, R, G, B, W, x0 + (dx * j) / n, y0 + (dy * j) / n, w, cr, cg, cb);
          }
        }
      }
    };

    if (still) {
      this.cur.shown = this.cur.n;
      paintTree(this.cur, 1);
    } else {
      if (this.old) {
        paintTree(
          this.old,
          (1 - HANDOVER_DIM * smoothstep(0, 0.35, this.u)) * (1 - smoothstep(0.7, 1, this.u)),
        );
      }
      paintTree(this.cur, 1);
      const D = this.dust;
      for (let p = 0; p < D.length; p += 1) {
        const v = D[p];
        if (v === 0) continue;
        L[p] += v;
        R[p] += v * DOT[0];
        G[p] += v * DOT[1];
        B[p] += v * DOT[2];
      }
    }

    const data = this.image.data;
    for (let p = 0; p < L.length; p += 1) {
      const l = L[p];
      const o = p * 4;
      if (l < 0.004 || !this.inDisc[p]) {
        data[o + 3] = 0;
        continue;
      }
      data[o] = R[p] / l;
      data[o + 1] = G[p] / l;
      data[o + 2] = B[p] / l;
      data[o + 3] = Math.min(1, l) * 255;
    }
    this.ctx.putImageData(this.image, 0, 0);
  }
}

class FineRenderer {
  private marks = new Set<FineMark>();
  private byCanvas = new WeakMap<Element, FineMark>();
  private choirs = new Map<string, Choir>();
  private frame = 0;
  private last = 0;
  private reduce: MediaQueryList | null =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
  private io: IntersectionObserver | null;

  constructor() {
    this.io =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver((entries) => {
            for (const entry of entries) {
              const m = this.byCanvas.get(entry.target);
              if (m) m.visible = entry.isIntersecting;
            }
            this.wake();
          });
    document.addEventListener('visibilitychange', () => this.wake());
    this.reduce?.addEventListener?.('change', () => this.restill());
  }

  private stop() {
    if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
  }

  private hasVisibleMark(): boolean {
    for (const m of this.marks) {
      if (m.visible) return true;
    }
    return false;
  }

  private restill() {
    const reduced = Boolean(this.reduce?.matches);
    if (reduced) this.stop();
    for (const m of this.marks) m.draw(reduced);
    this.wake();
  }

  register(canvas: HTMLCanvasElement, options: MarkOptions) {
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    const mark = new FineMark(canvas, options, dpr);
    if (options.group) {
      let choir = this.choirs.get(options.group);
      if (!choir) {
        choir = new Choir();
        this.choirs.set(options.group, choir);
      }
      mark.choir = choir;
      mark.gate = (m) => choir.allows(m);
    }
    mark.draw(Boolean(this.reduce?.matches));
    this.marks.add(mark);
    this.byCanvas.set(canvas, mark);
    this.io?.observe(canvas);
    this.wake();
    return {
      dispose: () => {
        this.marks.delete(mark);
        this.byCanvas.delete(canvas);
        this.io?.unobserve(canvas);
        if (!this.hasVisibleMark()) this.stop();
      },
      update: ({ working }: { working: boolean }) => {
        mark.working = working;
        if (mark.visible) this.wake();
      },
    };
  }

  private wake() {
    if (this.reduce?.matches || document.hidden || !this.hasVisibleMark()) {
      this.stop();
      return;
    }
    if (this.frame) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.frame = 0;
    if (this.reduce?.matches || document.hidden || !this.marks.size) return;
    let anyVisible = false;
    let anyWorking = false;
    for (const m of this.marks) {
      if (!m.canvas.isConnected) {
        this.marks.delete(m);
        this.byCanvas.delete(m.canvas);
        this.io?.unobserve(m.canvas);
        continue;
      }
      if (m.visible) {
        anyVisible = true;
        if (m.working) anyWorking = true;
      }
    }
    if (!anyVisible) return;
    const elapsed = now - this.last;
    // Resting 18px rail icons breathe slowly; pacing resting frames to ~20fps
    // avoids unnecessary 60Hz sidebar repaints while keeping active turns at 60fps.
    if (!anyWorking && elapsed < 48) {
      if (!this.reduce?.matches && !document.hidden) {
        this.frame = requestAnimationFrame(this.tick);
      }
      return;
    }
    const dt = Math.max(0, Math.min(0.06, elapsed / 1000));
    this.last = now;
    for (const choir of this.choirs.values()) {
      const active: FineMark[] = [];
      for (const m of this.marks) {
        if (m.choir === choir && m.visible) active.push(m);
      }
      choir.update(active);
    }
    for (const m of this.marks) {
      if (!m.visible) continue;
      m.step(dt);
      m.draw(false);
    }
    if (this.hasVisibleMark() && !this.reduce?.matches && !document.hidden) {
      this.frame = requestAnimationFrame(this.tick);
    }
  };
}

/** Aug 10 pixel presence-dendrite for 40px+ companion / page heads (`g-luca.webp`). */
type DlaState = {
  stuck: Uint8Array;
  age: Float32Array;
  walkers: { x: number; y: number }[];
  radius: number;
  count: number;
};

class OriginalPanel {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly rand: Random;
  working = false;
  visible = true;
  W = 0;
  H = 0;
  cellPx = 2;
  originX = 0;
  originY = 0;
  canvasW = 0;
  canvasH = 0;
  buf = new Float32Array(0);
  magnitude = new Float32Array(0);
  sim: DlaState | null = null;

  constructor(canvas: HTMLCanvasElement, seed: number, size: number, working: boolean) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('dendrite: 2d context unavailable');
    this.canvas = canvas;
    this.ctx = ctx;
    this.rand = seededRandom(seed);
    this.working = working;
    this.resize(size);
  }

  resize(fallbackSize: number): boolean {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = rect.width || fallbackSize;
    const cssH = rect.height || fallbackSize;
    if (cssW < 2 || cssH < 2) return false;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.round(cssW * dpr);
    const ch = Math.round(cssH * dpr);
    const cell = Math.max(2, Math.round(dpr));
    const W = Math.max(5, Math.floor(cw / cell));
    const H = Math.max(5, Math.floor(ch / cell));
    if (W === this.W && H === this.H && this.canvas.width === cw) return true;
    this.W = W;
    this.H = H;
    this.cellPx = cell;
    this.canvas.width = cw;
    this.canvas.height = ch;
    this.canvasW = cw;
    this.canvasH = ch;
    this.originX = Math.floor((cw - W * cell) / 2);
    this.originY = Math.floor((ch - H * cell) / 2);
    this.buf = new Float32Array(W * H);
    this.magnitude = new Float32Array(W * H);
    this.sim = null;
    return true;
  }

  private makeDla(): DlaState {
    const { W, H, rand } = this;
    const stuck = new Uint8Array(W * H);
    const age = new Float32Array(W * H);
    const center = (H >> 1) * W + (W >> 1);
    stuck[center] = 1;
    age[center] = 1;
    const walkers: { x: number; y: number }[] = [];
    const n = Math.max(8, Math.round(Math.min(W, H) * 0.72));
    for (let i = 0; i < n; i += 1) {
      const a = rand() * Math.PI * 2;
      walkers.push({ x: (W - 1) / 2 + Math.cos(a) * 3, y: (H - 1) / 2 + Math.sin(a) * 3 });
    }
    return { stuck, age, walkers, radius: 1, count: 1 };
  }

  step() {
    if (!this.buf.length) return;
    const { W, H, rand } = this;
    this.sim ??= this.makeDla();
    const st = this.sim;

    for (let i = 0; i < this.buf.length; i += 1) {
      this.buf[i] *= 0.9;
      if (this.buf[i] < 0.005) this.buf[i] = 0;
    }

    const cx = (W - 1) / 2;
    const cy = (H - 1) / 2;
    const bound = Math.min(W, H) * 0.45;
    const neighbourStuck = (x: number, y: number) =>
      (x > 0 && st.stuck[y * W + x - 1] === 1) ||
      (x < W - 1 && st.stuck[y * W + x + 1] === 1) ||
      (y > 0 && st.stuck[(y - 1) * W + x] === 1) ||
      (y < H - 1 && st.stuck[(y + 1) * W + x] === 1);

    const release = (w: { x: number; y: number }) => {
      const a = rand() * Math.PI * 2;
      const r = Math.min(bound, st.radius + 2.5);
      w.x = cx + Math.cos(a) * r;
      w.y = cy + Math.sin(a) * r;
    };

    const subSteps = this.working ? 7 : 5;
    for (let s = 0; s < subSteps; s += 1) {
      for (const w of st.walkers) {
        const d = (rand() * 4) | 0;
        if (d === 0) w.x += 1;
        else if (d === 1) w.x -= 1;
        else if (d === 2) w.y += 1;
        else w.y -= 1;
        const rr = Math.hypot(w.x - cx, w.y - cy);
        if (rr > bound + 4) {
          release(w);
          continue;
        }
        const ix = Math.round(w.x);
        const iy = Math.round(w.y);
        if (ix < 0 || iy < 0 || ix >= W || iy >= H) {
          release(w);
          continue;
        }
        if (s === subSteps - 1) {
          const idx = iy * W + ix;
          this.buf[idx] = Math.min(1.5, this.buf[idx] + 0.22);
        }
        if (neighbourStuck(ix, iy)) {
          const idx = iy * W + ix;
          st.stuck[idx] = 1;
          st.age[idx] = 1;
          st.radius = Math.max(st.radius, rr);
          st.count += 1;
          release(w);
        }
      }
    }

    if (st.radius >= bound - 1 || st.count > W * H * 0.3) {
      this.sim = this.makeDla();
      return;
    }

    for (let i = 0; i < st.stuck.length; i += 1) {
      if (!st.stuck[i]) continue;
      const a = st.age[i];
      const v = 0.34 + 0.66 * a;
      if (v > this.buf[i]) this.buf[i] = v;
      this.magnitude[i] = 0.2 + 0.72 * a;
      if (a > 0.001) st.age[i] = a * 0.985;
    }
  }

  draw() {
    if (!this.buf.length) return;
    const c = this.ctx;
    const { W, H, cellPx } = this;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvasW, this.canvasH);
    const gutter = cellPx >= 8 ? Math.round(cellPx * 0.25) : cellPx >= 4 ? 1 : 0;
    const d = Math.max(1, cellPx - gutter);
    const off = Math.floor((cellPx - d) / 2);
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const i = y * W + x;
        const q = this.buf[i];
        if (q <= 0.03) continue;
        const mg = this.magnitude[i];
        if (mg > MAGNITUDE_EPSILON) {
          const m = Math.max(0, Math.min(255, (mg * 255) | 0)) * 3;
          c.fillStyle = `rgba(${INKFLOOR[m]},${INKFLOOR[m + 1]},${INKFLOOR[m + 2]},${Math.min(1, q)})`;
        } else {
          c.fillStyle = `rgba(239,239,237,${Math.min(1, q)})`;
        }
        c.fillRect(this.originX + x * cellPx + off, this.originY + y * cellPx + off, d, d);
      }
    }
  }
}

class OriginalRenderer {
  private panels = new Set<OriginalPanel>();
  private byCanvas = new WeakMap<Element, OriginalPanel>();
  private rafId = 0;
  private last = 0;
  private carry = 0;
  private reduce: MediaQueryList | null =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
  private io: IntersectionObserver | null;

  constructor() {
    this.io =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            (entries) => {
              for (const entry of entries) {
                const panel = this.byCanvas.get(entry.target);
                if (panel) panel.visible = entry.isIntersecting;
              }
              this.wake();
            },
            { rootMargin: '160px' },
          );
    document.addEventListener('visibilitychange', this.wake);
    this.reduce?.addEventListener?.('change', this.wake);
  }

  private stop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    this.carry = 0;
    this.last = 0;
  }

  private hasVisiblePanel(): boolean {
    for (const panel of this.panels) {
      if (panel.visible && panel.buf.length > 0) return true;
    }
    return false;
  }

  private wake = () => {
    if (this.reduce?.matches || document.hidden || !this.hasVisiblePanel()) {
      this.stop();
      return;
    }
    if (this.rafId) return;
    this.last = performance.now();
    this.carry = 0;
    this.rafId = requestAnimationFrame(this.frame);
  };

  private frame = (now: number) => {
    this.rafId = 0;
    if (this.reduce?.matches || document.hidden || !this.panels.size) {
      this.stop();
      return;
    }
    let anyVisible = false;
    for (const panel of this.panels) {
      if (!panel.canvas.isConnected) {
        this.panels.delete(panel);
        this.byCanvas.delete(panel.canvas);
        this.io?.unobserve(panel.canvas);
        continue;
      }
      if (panel.visible && panel.buf.length) anyVisible = true;
    }
    if (!anyVisible) {
      this.stop();
      return;
    }
    const stepMs = 1000 / 60;
    this.carry = Math.min(stepMs * 4, this.carry + Math.max(0, now - this.last));
    this.last = now;
    const steps = Math.min(4, Math.floor((this.carry + 1e-7) / stepMs));
    this.carry = Math.max(0, this.carry - steps * stepMs);
    for (const panel of this.panels) {
      if (!panel.visible || !panel.buf.length) continue;
      for (let i = 0; i < steps; i += 1) panel.step();
      if (steps) panel.draw();
    }
    if (this.hasVisiblePanel() && !this.reduce?.matches && !document.hidden) {
      this.rafId = requestAnimationFrame(this.frame);
    }
  };

  register(canvas: HTMLCanvasElement, seed: number, size: number, working: boolean) {
    const panel = new OriginalPanel(canvas, seed, size, working);
    // Pre-settle a rich initial dendrite so 44px / 72px headers look organic on frame 1.
    const warmup = size >= 60 ? 55 : 42;
    for (let i = 0; i < warmup; i += 1) panel.step();
    panel.draw();
    this.panels.add(panel);
    this.byCanvas.set(canvas, panel);
    this.io?.observe(canvas);
    this.wake();
    return {
      dispose: () => {
        this.io?.unobserve(canvas);
        this.panels.delete(panel);
        this.byCanvas.delete(canvas);
        if (!this.hasVisiblePanel()) this.stop();
      },
      update: ({ working: next }: { working: boolean }) => {
        panel.working = next;
        if (panel.visible) this.wake();
      },
    };
  }
}

let fineInstance: FineRenderer | null = null;
function getFineRenderer(): FineRenderer | null {
  if (typeof window === 'undefined') return null;
  try {
    fineInstance ??= new FineRenderer();
    return fineInstance;
  } catch {
    return null;
  }
}

let originalInstance: OriginalRenderer | null = null;
function getOriginalRenderer(): OriginalRenderer | null {
  if (typeof window === 'undefined') return null;
  try {
    originalInstance ??= new OriginalRenderer();
    return originalInstance;
  } catch {
    return null;
  }
}

export type AgentDendriteProps = {
  /** Stable agent identifier used to derive the deterministic growth seed. */
  residentKey: string;
  /** CSS pixels: 18 in the sidebar rail (inside a 20px well), 44 in 1:1 thread head, 72 at a page head. */
  size?: number;
  /** Accelerates growth & subtle ember warmth while the agent is actively responding. */
  working?: boolean;
  /** Optional choir group key (e.g. `"rail"`) so only one rail mark regrows at a time. */
  group?: string;
  className?: string;
};

/**
 * Deterministic DLA presence dendrite mark ported from Polyphonic Desktop beta.14.
 * Small marks (`<40px`) render crisp off-lattice filaments inside a circular glass well;
 * companion & page heads (`>=40px`) use the Aug 10 pixel DLA engine with INKFLOOR heat ramp.
 * Both hold still on a settled frame under `prefers-reduced-motion: reduce`.
 */
export const AgentDendrite = React.memo(function AgentDendrite({
  className,
  residentKey,
  size = 18,
  working = false,
  group,
}: AgentDendriteProps) {
  const seed = React.useMemo(() => fnv1a(residentKey || 'luca'), [residentKey]);
  const [failed, setFailed] = React.useState(false);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const handleRef = React.useRef<{
    dispose: () => void;
    update: (options: { working: boolean }) => void;
  } | null>(null);
  const workingRef = React.useRef(working);
  workingRef.current = working;

  React.useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      if (size >= FINE.BREAK) {
        const renderer = getOriginalRenderer();
        if (!renderer) {
          setFailed(true);
          return;
        }
        const handle = renderer.register(canvas, seed, size, workingRef.current);
        handleRef.current = handle;
        return () => {
          handle.dispose();
          handleRef.current = null;
        };
      }
      const renderer = getFineRenderer();
      if (!renderer) {
        setFailed(true);
        return;
      }
      const handle = renderer.register(canvas, {
        seed,
        size,
        group,
        working: workingRef.current,
      });
      handleRef.current = handle;
      return () => {
        handle.dispose();
        handleRef.current = null;
      };
    } catch {
      setFailed(true);
      return undefined;
    }
  }, [seed, size, group]);

  React.useEffect(() => {
    handleRef.current?.update({ working });
  }, [working]);

  if (failed) {
    return <AgentFace id={residentKey} size={size} variant="rail" />;
  }

  const isHead = size >= FINE.BREAK;
  return (
    <span
      aria-hidden="true"
      className={`luca-agent-dendrite${isHead ? ' luca-agent-dendrite--original' : ''}${className ? ` ${className}` : ''}`}
      data-working={working ? 'true' : undefined}
      style={{
        height: isHead ? size : size + 2,
        width: isHead ? size : size + 2,
      }}
    >
      <canvas
        ref={canvasRef}
        tabIndex={-1}
        className="block"
        data-agent-dendrite=""
        data-working={working ? '' : undefined}
        style={{
          height: size,
          width: size,
          ...(isHead
            ? {
                boxSizing: 'border-box' as const,
                background: 'rgb(10, 11, 12)',
                border: '1px solid rgb(40, 42, 44)',
                borderRadius: '50%',
              }
            : {}),
        }}
      />
    </span>
  );
});
