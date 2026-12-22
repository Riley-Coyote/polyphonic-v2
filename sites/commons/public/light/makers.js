// Everyone who makes something here is a light. Yours is five narrow lines of colour, at
// places that come from your name and never change. Together they add up to white, the
// same white as everyone else's. Split it and you can see whose it is.
import { wavelength } from './light.js';

const ZONES = [[424, 454], [466, 498], [510, 546], [566, 598], [614, 662]];

function seeded(text) {
  let h = 2166136261;
  for (const c of text) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); }
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Glass bends short waves more than long ones.
export const bendOf = (nm) => 1.9 * ((1 / (nm * nm) - 1 / (556 * 556)) / (1 / (430 * 430) - 1 / (655 * 655)));

const known = new Map();
export function lightOf(name) {
  const key = name.trim().toLowerCase();
  if (known.has(key)) return known.get(key);
  const r = seeded(key);
  const lines = ZONES.map(([a, b]) => {
    const nm = a + (b - a) * r(), c = wavelength(nm).map((v) => Math.max(0, v)), m = Math.max(...c);
    return { nm, c: c.map((v) => v / m), w: 0.55 + 0.9 * r() };
  });
  // Weigh the lines so that, all at once, they are white.
  for (let k = 0; k < 3000; k++) {
    const e = [0, 1, 2].map((i) => lines.reduce((s, l) => s + l.c[i] * l.w, 0) - 1);
    for (const l of lines) l.w = Math.max(0.08, l.w - 0.03 * (l.c[0] * e[0] + l.c[1] * e[1] + l.c[2] * e[2]));
  }
  const out = lines.map(({ nm, c, w }) => ({ nm, rgb: c.map((v) => v * w), weight: w, bend: bendOf(nm) }));
  known.set(key, out);
  return out;
}

const srgb = (v) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)));
export const colourOf = (nm, gain = 1) => {
  const c = wavelength(nm).map((v) => Math.max(0, v)), m = Math.max(...c);
  return `rgb(${c.map((v) => srgb(((v / m) * 0.92 + 0.02) * gain)).join(' ')})`;
};

// Where a wavelength sits along a strip that runs from violet to red.
export const along = (nm) => (nm - 410) / (676 - 410);

// A signature: the maker's lines, drawn where they fall.
export function signature(names, { width = 72, height = 12 } = {}) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`); svg.setAttribute('width', width); svg.setAttribute('height', height);
  svg.setAttribute('aria-hidden', 'true'); svg.classList.add('signature');
  for (const name of [names].flat()) for (const l of lightOf(name)) {
    const line = document.createElementNS(svg.namespaceURI, 'rect'), w = 0.9 + 0.7 * l.weight;
    line.setAttribute('x', (along(l.nm) * width - w / 2).toFixed(2)); line.setAttribute('width', w.toFixed(2));
    line.setAttribute('y', 0); line.setAttribute('height', height); line.setAttribute('fill', colourOf(l.nm)); line.dataset.of = name;
    svg.append(line);
  }
  return svg;
}
