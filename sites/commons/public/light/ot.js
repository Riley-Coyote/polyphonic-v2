// Where every bit of light has to go, so that an even sheet of it lands as a picture.
//
// This is the shape of a "magic window": clear glass that looks like nothing until
// light passes through it. The least-effort map from an even sheet to a picture is
// the gradient of a convex function (Brenier, 1987), which is exactly the kind of
// map one smooth sheet of glass can make. Solved with the back-and-forth method
// (Jacobs and Léger, 2020): two potentials, each corrected in turn.
//
// Runs the same in a browser worker and in Node. Grid sides must be powers of two.

class FFT {
  constructor(n) {
    this.n = n;
    this.cos = new Float64Array(n / 2);
    this.sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / n);
      this.sin[i] = -Math.sin((2 * Math.PI * i) / n);
    }
    this.rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
      this.rev[i] = r;
    }
  }
  // In place. `dir` is 1 for forward, -1 for inverse (unscaled).
  run(re, im, dir) {
    const { n, rev, cos, sin } = this;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let s = 0; s < n; s += size) {
        for (let k = 0, w = 0; k < half; k++, w += step) {
          const wr = cos[w], wi = dir * sin[w];
          const a = s + k, b = a + half;
          const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr; im[b] = im[a] - xi;
          re[a] += xr; im[a] += xi;
        }
      }
    }
  }
}

// Cosine transforms, two real rows at a time.
class Cosine {
  constructor(n) {
    this.n = n;
    this.fft = new FFT(n);
    this.re = new Float64Array(n);
    this.im = new Float64Array(n);
    this.c = new Float64Array(n);
    this.s = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      this.c[k] = Math.cos((Math.PI * k) / (2 * n));
      this.s[k] = Math.sin((Math.PI * k) / (2 * n));
    }
  }
  forward(a, b) {
    const { n, re, im, c, s } = this;
    for (let i = 0; i < n / 2; i++) {
      re[i] = a[2 * i]; re[n - 1 - i] = a[2 * i + 1];
      im[i] = b[2 * i]; im[n - 1 - i] = b[2 * i + 1];
    }
    this.fft.run(re, im, 1);
    for (let k = 0; k < n; k++) {
      const m = (n - k) % n;
      const ar = (re[k] + re[m]) / 2, ai = (im[k] - im[m]) / 2;
      const br = (im[k] + im[m]) / 2, bi = (re[m] - re[k]) / 2;
      a[k] = ar * c[k] + ai * s[k];
      b[k] = br * c[k] + bi * s[k];
    }
  }
  inverse(a, b) {
    const { n, re, im, c, s } = this;
    for (let k = 0; k < n; k++) {
      const m = n - k;
      const a1 = a[k], a2 = k ? a[m] : 0, b1 = b[k], b2 = k ? b[m] : 0;
      const ar = a1 * c[k] + a2 * s[k], ai = a1 * s[k] - a2 * c[k];
      const br = b1 * c[k] + b2 * s[k], bi = b1 * s[k] - b2 * c[k];
      re[k] = ar - bi; im[k] = ai + br;
    }
    this.fft.run(re, im, -1);
    for (let i = 0; i < n / 2; i++) {
      a[2 * i] = re[i] / n; a[2 * i + 1] = re[n - 1 - i] / n;
      b[2 * i] = im[i] / n; b[2 * i + 1] = im[n - 1 - i] / n;
    }
  }
}

export class Transport {
  constructor(W, H, aspect) {
    this.W = W; this.H = H; this.aspect = aspect;
    this.hx = aspect / W; this.hy = 1 / H;
    this.cx = new Cosine(W); this.cy = new Cosine(H);
    const N = W * H;
    this.tmp = new Float64Array(N);
    this.pot = new Float64Array(N);
    this.pushed = new Float64Array(N);
    this.gx = new Float64Array((W + 1) * (H + 1));
    this.gy = new Float64Array((W + 1) * (H + 1));
    this.lam = new Float64Array(N);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const l = (2 - 2 * Math.cos((Math.PI * i) / W)) / (this.hx * this.hx)
        + (2 - 2 * Math.cos((Math.PI * j) / H)) / (this.hy * this.hy);
      this.lam[j * W + i] = l > 0 ? 1 / l : 0;
    }
    const M = Math.max(W, H);
    this.v = new Int32Array(M); this.z = new Float64Array(M + 1);
    this.f = new Float64Array(M); this.g = new Float64Array(M);
    this.ra = new Float64Array(M); this.rb = new Float64Array(M);
  }

  // out = (-laplacian)^-1 rho, with edges closed. Returns the squared size of the step.
  poisson(rho, out) {
    const { W, H, cx, cy, lam, ra, rb } = this;
    out.set(rho);
    for (let j = 0; j < H; j += 2) {
      const a = out.subarray(j * W, (j + 1) * W), b = out.subarray((j + 1) * W, (j + 2) * W);
      cx.forward(a, b);
    }
    for (let i = 0; i < W; i += 2) {
      for (let j = 0; j < H; j++) { ra[j] = out[j * W + i]; rb[j] = out[j * W + i + 1]; }
      cy.forward(ra, rb);
      for (let j = 0; j < H; j++) { ra[j] *= lam[j * W + i]; rb[j] *= lam[j * W + i + 1]; }
      cy.inverse(ra, rb);
      for (let j = 0; j < H; j++) { out[j * W + i] = ra[j]; out[j * W + i + 1] = rb[j]; }
    }
    for (let j = 0; j < H; j += 2) {
      const a = out.subarray(j * W, (j + 1) * W), b = out.subarray((j + 1) * W, (j + 2) * W);
      cx.inverse(a, b);
    }
    let s = 0;
    for (let i = 0; i < W * H; i++) s += out[i] * rho[i];
    return s / (W * H);
  }

  // Lower envelope of parabolas: g(x) = min over y of c(x-y)^2 + f(y).
  envelope(n, c) {
    const { f, g, v, z } = this;
    let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < n; q++) {
      const fq = f[q] + c * q * q;
      let s = (fq - f[v[k]] - c * v[k] * v[k]) / (2 * c * (q - v[k]));
      while (s <= z[k]) { k--; s = (fq - f[v[k]] - c * v[k] * v[k]) / (2 * c * (q - v[k])); }
      k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      const d = q - v[k];
      g[q] = c * d * d + f[v[k]];
    }
  }

  // out(x) = min over y of |x-y|^2 / 2 - p(y)
  conjugate(p, out) {
    const { W, H, f, g, tmp } = this;
    const cx = 0.5 * this.hx * this.hx, cy = 0.5 * this.hy * this.hy;
    for (let j = 0; j < H; j++) {
      const o = j * W;
      for (let i = 0; i < W; i++) f[i] = -p[o + i];
      this.envelope(W, cx);
      for (let i = 0; i < W; i++) tmp[o + i] = g[i];
    }
    for (let i = 0; i < W; i++) {
      for (let j = 0; j < H; j++) f[j] = tmp[j * W + i];
      this.envelope(H, cy);
      for (let j = 0; j < H; j++) out[j * W + i] = g[j];
    }
  }

  // The gradient of p at the corners of the cells. Edges stay on edges.
  corners(p) {
    const { W, H, hx, hy, gx, gy } = this;
    for (let j = 0; j <= H; j++) {
      const a = Math.max(0, j - 1) * W, b = Math.min(H - 1, j) * W;
      for (let i = 0; i <= W; i++) {
        const l = Math.max(0, i - 1), r = Math.min(W - 1, i), o = j * (W + 1) + i;
        gx[o] = i === 0 || i === W ? 0 : (p[a + r] - p[a + l] + p[b + r] - p[b + l]) / (2 * hx);
        gy[o] = j === 0 || j === H ? 0 : (p[b + l] - p[a + l] + p[b + r] - p[a + r]) / (2 * hy);
      }
    }
  }

  // Carry `mass` through x -> x - grad p and see where it lands.
  push(p, mass, out) {
    const { W, H, hx, hy, gx, gy } = this;
    this.corners(p);
    out.fill(0);
    const V = W + 1;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const m = mass[j * W + i];
      if (m <= 0) continue;
      const a = j * V + i, b = a + 1, c = a + V, d = c + 1;
      const x0 = i - gx[a] / hx, y0 = j - gy[a] / hy, x1 = i + 1 - gx[b] / hx, y1 = j - gy[b] / hy;
      const x2 = i - gx[c] / hx, y2 = j + 1 - gy[c] / hy, x3 = i + 1 - gx[d] / hx, y3 = j + 1 - gy[d] / hy;
      const ex = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(x3 - x2), Math.abs(y3 - y2));
      const ey = Math.max(Math.abs(x2 - x0), Math.abs(y2 - y0), Math.abs(x3 - x1), Math.abs(y3 - y1));
      const nx = Math.min(96, Math.max(1, Math.ceil(ex * 1.6))), ny = Math.min(96, Math.max(1, Math.ceil(ey * 1.6)));
      const q = m / (nx * ny);
      for (let v = 0; v < ny; v++) {
        const t = (v + 0.5) / ny;
        const lx = x0 + (x2 - x0) * t, ly = y0 + (y2 - y0) * t, rx = x1 + (x3 - x1) * t, ry = y1 + (y3 - y1) * t;
        for (let u = 0; u < nx; u++) {
          const s = (u + 0.5) / nx;
          const X = lx + (rx - lx) * s - 0.5, Y = ly + (ry - ly) * s - 0.5;
          let ix = Math.floor(X), iy = Math.floor(Y);
          const fx = X - ix, fy = Y - iy;
          let jx = ix + 1, jy = iy + 1;
          if (ix < 0) ix = 0; else if (ix > W - 1) ix = W - 1;
          if (jx < 0) jx = 0; else if (jx > W - 1) jx = W - 1;
          if (iy < 0) iy = 0; else if (iy > H - 1) iy = H - 1;
          if (jy < 0) jy = 0; else if (jy > H - 1) jy = H - 1;
          out[iy * W + ix] += q * (1 - fx) * (1 - fy);
          out[iy * W + jx] += q * fx * (1 - fy);
          out[jy * W + ix] += q * (1 - fx) * fy;
          out[jy * W + jx] += q * fx * fy;
        }
      }
    }
  }

  // Where light gathers, many parts of the sheet share one point of the picture. A little
  // softness in the glass spaces them evenly; the picture itself loses nothing.
  soften(g, sigma) {
    if (!(sigma > 0)) return;
    const { W, H } = this, V = W + 1, U = H + 1, r = Math.ceil(sigma * 2.6), w = [];
    let sum = 0;
    for (let i = -r; i <= r; i++) { const v = Math.exp((-0.5 * i * i) / (sigma * sigma)); w.push(v); sum += v; }
    const line = new Float64Array(Math.max(V, U));
    const pass = (n, at) => {
      for (let i = 0; i < n; i++) line[i] = g[at(i)];
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let k = -r; k <= r; k++) {
          const q = i + k; // past an edge, carry on in a straight line
          s += w[k + r] * (q < 0 ? 2 * line[0] - line[Math.min(n - 1, -q)] : q >= n ? 2 * line[n - 1] - line[Math.max(0, 2 * n - 2 - q)] : line[q]);
        }
        g[at(i)] = s / sum;
      }
    };
    for (let j = 0; j < U; j++) pass(V, (i) => j * V + i);
    for (let i = 0; i < V; i++) pass(U, (j) => j * V + i);
  }

  // `target` is brightness in linear light. `source` is the shape of the beam, if it isn't even. Returns how far each corner of the sheet moves.
  solve(target, { source = null, steps = 60, tolerance = 0.004, smooth = 2.2, onStep } = {}) {
    const { W, H, pot, pushed } = this, N = W * H;
    const nu = new Float64Array(N), mu = new Float64Array(N).fill(1);
    let sum = 0;
    for (let i = 0; i < N; i++) sum += target[i];
    let max = 0;
    for (let i = 0; i < N; i++) { nu[i] = (target[i] * N) / sum; if (nu[i] > max) max = nu[i]; }
    if (source) {
      let m = 0;
      for (let i = 0; i < N; i++) m += source[i];
      for (let i = 0; i < N; i++) mu[i] = (source[i] * N) / m;
    }
    const phi = new Float64Array(N), psi = new Float64Array(N), rho = new Float64Array(N), next = new Float64Array(N);
    const value = (p, pc, a, b) => { let s = 0; for (let i = 0; i < N; i++) s += p[i] * a[i] + pc[i] * b[i]; return s / N; };
    let sigma = 4 / max;
    const floor = sigma * 0.01;
    const half = (p, pc, want, have) => {
      // p lives where `want` does; pc is its conjugate, which carries `have` onto it.
      this.push(pc, have, pushed);
      let err = 0;
      for (let i = 0; i < N; i++) { rho[i] = want[i] - pushed[i]; err += Math.abs(rho[i]); }
      const size = this.poisson(rho, pot);
      const before = value(p, pc, want, have), first = sigma;
      for (let tries = 0; ; tries++) {
        for (let i = 0; i < N; i++) next[i] = p[i] + sigma * pot[i];
        this.conjugate(next, pc);
        const gain = value(next, pc, want, have) - before;
        if (gain >= 0.25 * sigma * size) {
          if (gain > 0.75 * sigma * size) sigma *= 1.25;
          break;
        }
        // Near the answer the measured gain is smaller than the grid can resolve.
        if (tries === 4) { sigma = Math.max(first * 0.8, floor); break; }
        sigma *= 0.6;
      }
      this.conjugate(pc, p); // the tidiest potential with this conjugate
      return err / (2 * N);
    };
    this.conjugate(phi, psi);
    const best = new Float64Array(N);
    let err = 1, least = Infinity, stale = 0, k = 0;
    for (; k < steps && stale < 10; k++) {
      best.set(psi, 0);
      err = half(phi, psi, nu, mu);
      if (err < least * 0.998) { least = err; stale = 0; this.keep = Float64Array.from(best); } else stale++;
      if (onStep) onStep(k, err, sigma);
      if (err < tolerance) break;
      half(psi, phi, mu, nu);
      this.conjugate(phi, psi);
    }
    this.corners(this.keep);
    const V = (W + 1) * (H + 1), dx = new Float32Array(V), dy = new Float32Array(V);
    this.soften(this.gx, smooth); this.soften(this.gy, smooth);
    for (let i = 0; i < V; i++) { dx[i] = -this.gx[i]; dy[i] = -this.gy[i]; }
    return { W, H, aspect: this.aspect, dx, dy, error: least, steps: k };
  }
}

// The beam: a soft-edged sheet of light, a little squarer than an ellipse.
export function beam(W, H) {
  const out = new Float64Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) out[j * W + i] = beamAt((i + 0.5) / W, (j + 0.5) / H);
  return out;
}
export function beamAt(u, v) {
  const r = Math.pow(Math.pow(Math.abs(u * 2 - 1), 2.5) + Math.pow(Math.abs(v * 2 - 1), 2.5), 1 / 2.5);
  const t = Math.min(1, Math.max(0, (0.98 - r) / 0.42));
  return t * t * (3 - 2 * t);
}
