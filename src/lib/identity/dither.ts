/**
 * CPU error-diffusion dithering (Bill Atkinson and Floyd-Steinberg) and
 * Ulichney void-and-cluster blue-noise threshold tiles.
 *
 * Byte-for-byte algorithmic port of `polyphonic-imessage/src/media/dither.mjs`.
 */

export type DitherKind = 'atkinson' | 'floyd';

type KernelTap = readonly [dx: number, dy: number, share: number];

const KERNELS: Record<DitherKind, readonly KernelTap[]> = {
  floyd: [
    [1, 0, 7 / 16],
    [-1, 1, 3 / 16],
    [0, 1, 5 / 16],
    [1, 1, 1 / 16],
  ],
  // Bill Atkinson's lighter hand from the original Macintosh: drops 2/8 of error
  // so highlights stay crisp and dark voids stay open.
  atkinson: [
    [1, 0, 1 / 8],
    [2, 0, 1 / 8],
    [-1, 1, 1 / 8],
    [0, 1, 1 / 8],
    [1, 1, 1 / 8],
    [0, 2, 1 / 8],
  ],
};

/**
 * Diffuse a continuous `[0, 1]` intensity buffer into a 1-bit `Uint8Array` (`0 | 1`).
 */
export function diffuse(
  ink: ArrayLike<number>,
  w: number,
  h: number,
  kind: DitherKind = 'atkinson',
): Uint8Array {
  const e = Float32Array.from(ink);
  const out = new Uint8Array(w * h);

  if (kind === 'atkinson') {
    const wm1 = w - 1;
    const wm2 = w - 2;
    const hm1 = h - 1;
    const hm2 = h - 2;
    for (let y = 0; y < h; y++) {
      const row = y * w;
      const hasY1 = y < hm1;
      const hasY2 = y < hm2;
      const row1 = row + w;
      const row2 = row1 + w;
      for (let x = 0; x < w; x++) {
        const j = row + x;
        const v = e[j];
        const on = v > 0.5 ? 1 : 0;
        out[j] = on;
        const s = (v - on) * 0.125;
        if (s === 0) continue;
        if (x < wm1) e[j + 1] += s;
        if (x < wm2) e[j + 2] += s;
        if (hasY1) {
          if (x > 0) e[row1 + x - 1] += s;
          e[row1 + x] += s;
          if (x < wm1) e[row1 + x + 1] += s;
        }
        if (hasY2) e[row2 + x] += s;
      }
    }
    return out;
  }

  const kernel = KERNELS[kind] || KERNELS.floyd;
  for (let y = 0; y < h; y++) {
    const back = kind === 'floyd' && (y & 1) === 1;
    for (let i = 0; i < w; i++) {
      const x = back ? w - 1 - i : i;
      const j = y * w + x;
      const v = e[j];
      const on = v > 0.5 ? 1 : 0;
      const err = v - on;
      out[j] = on;
      if (err === 0) continue;
      for (let k = 0; k < kernel.length; k++) {
        const tap = kernel[k];
        const xx = x + (back ? -tap[0] : tap[0]);
        const yy = y + tap[1];
        if (xx >= 0 && xx < w && yy < h) {
          e[yy * w + xx] += err * tap[2];
        }
      }
    }
  }
  return out;
}

/**
 * Blue noise by void-and-cluster (Ulichney): thresholds whose dots are evenly
 * dispersed at every tonal level, producing tactile photographic grain rather
 * than regular halftone screening.
 */
export function blueNoise(n = 32, sigma = 1.5, initialSeed = 7): Float32Array {
  const N = n * n;
  const K = new Float32Array(N);
  const denom = 2 * sigma * sigma;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = Math.min(x, n - x);
      const dy = Math.min(y, n - y);
      K[y * n + x] = Math.exp(-(dx * dx + dy * dy) / denom);
    }
  }

  const splat = (E: Float32Array, idx: number, sign: number): void => {
    const ix = idx % n;
    const iy = (idx / n) | 0;
    for (let y = 0; y < n; y++) {
      const ry = (y - iy + n) % n;
      const row = y * n;
      const krow = ry * n;
      for (let x = 0; x < n; x++) {
        E[row + x] += sign * K[krow + ((x - ix + n) % n)];
      }
    }
  };

  let seed = initialSeed >>> 0;
  const rnd = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const bits = new Uint8Array(N);
  const E = new Float32Array(N);
  const ones = Math.max(1, Math.floor(N * 0.1));
  for (let k = 0; k < ones; ) {
    const i = Math.floor(rnd() * N);
    if (!bits[i]) {
      bits[i] = 1;
      splat(E, i, 1);
      k++;
    }
  }

  const tightest = (B: Uint8Array, En: Float32Array): number => {
    let best = -1;
    let val = -Infinity;
    for (let i = 0; i < N; i++) {
      if (B[i] && En[i] > val) {
        val = En[i];
        best = i;
      }
    }
    return best;
  };

  const loosest = (B: Uint8Array, En: Float32Array): number => {
    let best = -1;
    let val = Infinity;
    for (let i = 0; i < N; i++) {
      if (!B[i] && En[i] < val) {
        val = En[i];
        best = i;
      }
    }
    return best;
  };

  for (let guard = 0; guard < N; guard++) {
    const c = tightest(bits, E);
    bits[c] = 0;
    splat(E, c, -1);
    const v = loosest(bits, E);
    if (v === c) {
      bits[c] = 1;
      splat(E, c, 1);
      break;
    }
    bits[v] = 1;
    splat(E, v, 1);
  }

  const rank = new Float32Array(N);
  {
    const B = bits.slice();
    const En = E.slice();
    for (let r = ones - 1; r >= 0; r--) {
      const c = tightest(B, En);
      B[c] = 0;
      splat(En, c, -1);
      rank[c] = r;
    }
  }
  {
    const B = bits.slice();
    const En = E.slice();
    for (let r = ones; r < N; r++) {
      const v = loosest(B, En);
      B[v] = 1;
      splat(En, v, 1);
      rank[v] = r;
    }
  }

  for (let i = 0; i < N; i++) {
    rank[i] = (rank[i] + 0.5) / N;
  }
  return rank;
}

const tileCache = new Map<string, Float32Array>();

/**
 * Retrieve a cached tileable blue-noise rank array (size `n * n`).
 */
export function getBlueNoiseTile(n = 32, sigma = 1.5): Float32Array {
  const key = `${n}:${sigma}`;
  let tile = tileCache.get(key);
  if (!tile) {
    tile = blueNoise(n, sigma);
    tileCache.set(key, tile);
  }
  return tile;
}
