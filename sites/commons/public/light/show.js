// The opening. One thing after another that somebody made, each gathering out of the same
// drifting light, becoming itself, and letting go.
import { Light, readMap } from './light.js';
import { lightOf } from './makers.js';

const GATHER = 3.4, HOLD = 5.0, OUT = 2.6, OVERLAP = 1.5;
const EACH = GATHER + HOLD + OUT - OVERLAP;

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const mix = (a, b, t) => a + (b - a) * t;

// A lens finding focus: it runs a little past, and comes back.
function focus(t, zeta = 0.74, w = 2.35) {
  if (t <= 0) return 0;
  const d = w * Math.sqrt(1 - zeta * zeta);
  return 1 - Math.exp(-zeta * w * t) * (Math.cos(d * t) + ((zeta * w) / d) * Math.sin(d * t));
}
// Letting go starts slowly, the way ice does.
const letGo = (t) => { const x = clamp(t / OUT); return x * x * x * (x * (6 * x - 15) + 10); };

export class Show {
  constructor(canvas, works, { onWork, reduced = false } = {}) {
    this.works = works; this.onWork = onWork; this.reduced = reduced; this.canvas = canvas;
    const small = Math.min(innerWidth, innerHeight) < 620;
    this.light = new Light(canvas, { grid: small ? [320, 160] : [512, 256] });
    this.light.state.touch = 1;
    this.small = small; this.t = -0.6; this.at = -1; this.ready = new Set(); this.loading = new Map();
    this.ratio = Math.min(devicePixelRatio || 1, small ? 2 : 1.5);
    this.slow = 0; this.running = false;
  }

  async load(id) {
    if (this.loading.has(id)) return this.loading.get(id);
    const job = Promise.all([
      readMap(`/light/maps/${id}.bin`).then((m) => this.light.addMap(id, m)),
      fetch(`/light/true/${id}.webp`).then((r) => r.blob()).then((b) => createImageBitmap(b, { colorSpaceConversion: 'none' })).then((i) => this.light.addPicture(id, i)),
    ]).then(() => this.ready.add(id));
    this.loading.set(id, job);
    return job;
  }

  async start() {
    this.fit();
    addEventListener('resize', () => this.fit());
    await this.load(this.works[0].id);
    this.running = true;
    let last = performance.now();
    const loop = (now) => {
      if (!this.running) return;
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (!this.held) this.step(dt, now);
      this.frame = requestAnimationFrame(loop);
    };
    this.frame = requestAnimationFrame(loop);
    this.works.slice(1, 3).forEach((w) => this.load(w.id));
  }

  stop() { this.running = false; cancelAnimationFrame(this.frame); }

  fit() {
    const box = this.canvas.getBoundingClientRect(), w = box.width, h = box.height, wide = w / h > 1.08;
    // Pictures sit a little right of the middle of the sheet; hang the sheet so they land where we want them.
    const size = wide ? Math.min(1.02, (0.62 * w) / (0.95 * h)) : Math.min(0.9, (1.02 * w) / (0.97 * h));
    const want = wide ? [0.665, 0.47] : [0.5, 0.335], s = this.light.state;
    s.size = size; s.x = want[0] - (0.17 * size * h) / w; s.y = want[1];
    this.light.resize(w, h, this.ratio);
  }

  // Everything about one moment follows from the time.
  pose(t) {
    const n = this.works.length, i = Math.max(0, Math.floor(t / EACH)), u = t - i * EACH;
    const now = this.works[i % n], before = i > 0 ? this.works[(i - 1) % n] : null;
    const came = focus(u), going = letGo(u - GATHER - HOLD), here = came * (1 - going);
    const left = before ? 1 - letGo(u + OUT - OVERLAP) : 0;
    const held = Math.max(clamp(here), left), hand = smooth(u / (OVERLAP * 0.9) + 0.15);
    const loose = Math.pow(1 - clamp(held, 0, 1), 1.35);
    return {
      i, now, before, here, left, hand,
      ripple: 0.0045 + 1.05 * loose,
      spread: 0.045 * (1 - Math.pow(clamp(held), 7)),
      exposure: mix(3.1, 1.75, smooth(held)) * smooth((t + 0.6) / 1.6),
      reveal: smooth((u - GATHER + 0.75) / 1.35) * (1 - smooth((u - GATHER - HOLD + 0.55) / 0.8)),
    };
  }

  step(dt, now) {
    const { light } = this, s = light.state;
    const next = this.works[(Math.floor(Math.max(0, this.t) / EACH) + 1) % this.works.length];
    this.t += this.reduced ? 0 : dt;
    // Never gather toward a picture that hasn't arrived.
    if ((Math.max(0, this.t) % EACH) > EACH - 0.1 && !this.ready.has(next.id)) { this.load(next.id); this.t -= dt; }
    const p = this.pose(this.reduced ? GATHER + 2 : this.t);
    if (p.i !== this.at) {
      this.at = p.i; this.onWork?.(p.now, p.i);
      this.load(this.works[(p.i + 1) % this.works.length].id);
    }
    const power = 0.052, lines = [];
    for (const [w, k] of [[p.now, p.before ? p.hand : 1], [p.before, 1 - p.hand]]) {
      if (!w || k < 0.004) continue;
      w.makers.forEach((m) => lightOf(m).forEach((l) => lines.push({ ...l, power: (power * k) / w.makers.length })));
    }
    s.layers = [{ a: p.now.id, b: p.before?.id, mix: [p.here, p.left], lines, ripple: p.ripple, spreadWork: p.spread, spreadRipple: 0.034 }];
    s.exposure = p.exposure; s.toe = 0.05; s.picture = p.now.id; s.reveal = p.reveal;
    light.draw(dt);
    this.watch(now);
  }

  // If the machine is struggling, ask for fewer pixels before anyone notices.
  watch(now) {
    const gap = now - (this.last ?? now); this.last = now;
    if (gap > 26 && gap < 400) this.slow++; else this.slow = Math.max(0, this.slow - 0.25);
    if (this.slow > 24 && this.ratio > 0.75) { this.ratio *= 0.8; this.slow = 0; this.fit(); }
  }

  touch(x, y, press = 1) {
    const b = this.canvas.getBoundingClientRect(), l = this.light;
    l.touchTo = l.toSheet((x - b.left) / b.width, (y - b.top) / b.height);
    l.press = 0.0011 * press;
  }
}
export const timing = { GATHER, HOLD, OUT, OVERLAP, EACH };
