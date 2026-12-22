// Turn a picture into the glass that would make it.
//   node tools/make-light.mjs <picture.raw> <W> <H> <aspect> <out.bin> [every]
// The .raw file is W×H 32-bit floats of brightness, in linear light.
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { Transport, beam } from '../public/light/ot.js';

const [raw, w, h, a, out, every = '2', steps = '60'] = process.argv.slice(2);
const W = +w, H = +h, aspect = +a, skip = +every;
const buf = readFileSync(raw), target = new Float32Array(buf.buffer, buf.byteOffset, W * H);
const start = performance.now();
const r = new Transport(W, H, aspect).solve(target, { source: beam(W, H), steps: +steps });
const GW = W / skip, GH = H / skip, n = (GW + 1) * (GH + 1);
let scale = 0;
for (let i = 0; i < r.dx.length; i++) scale = Math.max(scale, Math.abs(r.dx[i]), Math.abs(r.dy[i]));
const lo = Buffer.alloc(n * 2), hi = Buffer.alloc(n * 2);
[r.dx, r.dy].forEach((d, c) => {
  for (let j = 0; j <= GH; j++) {
    let last = 0;
    for (let i = 0; i <= GW; i++) {
      const v = Math.round((d[j * skip * (W + 1) + i * skip] / scale) * 32767);
      const step = (v - last) & 0xffff, k = c * n + j * (GW + 1) + i;
      lo[k] = step & 255; hi[k] = step >> 8; last = v;
    }
  }
});
const head = Buffer.from(new Float32Array([GW, GH, aspect, scale]).buffer);
const packed = gzipSync(Buffer.concat([head, lo, hi]), { level: 9 });
writeFileSync(out, packed);
console.log(`${out.split('/').pop()}  ${(r.error * 100).toFixed(1)}% out of place after ${r.steps} steps, ${((performance.now() - start) / 1000).toFixed(1)}s, ${(packed.length / 1024) | 0} KB`);
