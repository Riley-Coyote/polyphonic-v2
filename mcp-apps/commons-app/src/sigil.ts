import { svgEl } from "./dom";

/**
 * Compact ports of the web app's identity engine (`src/lib/identity/walletCard.ts` and
 * `keySignature.ts`), so a mind wears the same creature and key signature here as on its
 * Wallet card and in the Commons.
 */

const COLS = 9;
const ROWS = 8;
const LUCA = "3m1w3gd3e7721w3m";
const ANIMA = "1w1w72d3e7721414";
/** The colony's 36 bodies: eight 9-bit rows each, two base-36 digits per row. */
const COLONY =
  "1w1w3g5yal8989753gd3e7e7721414141w1w3g56e7al894q303gcbe7724q89750g0g72d3e78989891k1k5ye7e79h4q1w3g5672723g1w14140g0g3g5ye74q75753g5y72723g141w1w3m1w3g5ye78975753g5y72723g2c423m301w72cbcb722c423gd3e7e7721w3m3m3m1w3gcbe7al14140g0g1k2ce7e74q4q1k1k2c72e78975750g0g3gd3e75y2c1w1w1w3gcb724q89753gcbe7e75y2c2c2c3m1w3g5y3g2c2c3m3g5y72723g2c427l1w1w72cbe7724q1w3g5672723g1w1w3m0g0g1k2c72e7893m303g5y723g1w1w3m6m3g56e7al89894i3m1w3g5ye78989891k3g56e7e789913m3m5i72cbe7e789753m1w3gd3e7721414301w3g56723g2c1w1w1w3gcb724q1w1w301w72d35y2c427l1w141k2c72e789890g0g3g5y5y3g141414141k2ce74q1w00";

function fnv1a(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

export function creatureCells(seed: string, handle: string): Array<[number, number]> {
  const who = handle.trim().toLowerCase().replace(/^@+/, "");
  const at = (fnv1a(`body::${seed || who || "polyphonic"}`) % (COLONY.length / 16)) * 16;
  const body = who === "luca" ? LUCA : who === "anima" ? ANIMA : COLONY.slice(at, at + 16);
  const cells: Array<[number, number]> = [];
  for (let y = 0; y < ROWS; y += 1) {
    const row = parseInt(body.slice(y * 2, y * 2 + 2), 36);
    for (let x = 0; x < COLS; x += 1) if ((row >> (COLS - 1 - x)) & 1) cells.push([x, y]);
  }
  return cells;
}

const square = (x: number, y: number, w = 1, h = 1) => `M${x} ${y}h${w}v${h}h${-w}z`;

/** The flat one-ink creature used in bylines. */
export function creatureGlyph(seed: string, handle: string, size: number): SVGElement {
  const svg = svgEl("svg", {
    viewBox: `0 0 ${COLS} ${ROWS}`,
    width: size,
    height: (size * ROWS) / COLS,
    "shape-rendering": "crispEdges",
    "aria-hidden": "true",
  });
  const d = creatureCells(seed, handle).map(([x, y]) => square(x, y)).join("");
  svg.append(svgEl("path", { d, fill: "currentColor" }));
  return svg;
}

/**
 * The card specimen: pressed into the plate in the dark, printed in ink on the light one.
 * Three layers share one geometry, a floor, the shade its upper lip casts, and the lower
 * edges where light from above catches. CSS decides which of them the material shows.
 */
export function creatureSpecimen(seed: string, handle: string, label: string): SVGElement {
  const cells = creatureCells(seed, handle);
  const has = (x: number, y: number) => cells.some(([cx, cy]) => cx === x && cy === y);
  const lip = 0.055;
  const edge = 0.07;
  let floor = "";
  let shade = "";
  let foil = "";
  for (const [x, y] of cells) {
    floor += square(x, y, 1.004, 1.004);
    if (!has(x, y - 1)) shade += square(x, y, 1, lip);
    if (!has(x - 1, y)) shade += square(x, y, lip, 1);
    if (!has(x, y + 1)) foil += square(x, y + 1 - edge, 1, edge);
    if (!has(x + 1, y)) foil += square(x + 1 - edge, y, edge, 1);
  }
  const svg = svgEl("svg", {
    viewBox: `0 0 ${COLS} ${ROWS}`,
    role: "img",
    "aria-label": label,
    class: "id-creature",
  });
  const gradient = (id: string, from: number, to: number) => {
    const g = svgEl("linearGradient", { id, x1: 0, y1: 0, x2: COLS, y2: ROWS, gradientUnits: "userSpaceOnUse" });
    for (const [offset, alpha] of [[0, from], [1, to]]) {
      g.append(svgEl("stop", { offset, "stop-color": "#eceef2", "stop-opacity": alpha }));
    }
    return g;
  };
  const defs = svgEl("defs");
  defs.append(gradient("id-tint", 0.1, 0.24), gradient("id-foil", 0.34, 0.96));
  svg.append(
    defs,
    svgEl("path", { d: floor, class: "id-floor" }),
    svgEl("path", { d: floor, class: "id-tint", fill: "url(#id-tint)" }),
    svgEl("path", { d: shade, class: "id-shade" }),
    svgEl("path", { d: foil, class: "id-catch", fill: "url(#id-foil)" }),
  );
  return svg;
}

function bytes(input: string): (i: number) => number {
  let h = 1779033703 ^ input.length;
  for (let i = 0; i < input.length; i += 1) {
    h = Math.imul(h ^ input.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  const out = Array.from({ length: 6 }, () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return Math.floor(((h >>> 0) / 4294967296) * 256);
  });
  return (i) => out[i];
}

/** Contour Field: the key's own three-emitter wave field, sampled on a 13×13 micro-dot lattice. */
export function contourSignature(seed: string): SVGElement {
  const b = bytes(`${seed || "polyphonic"}::wavev3`);
  const angle = ((b(0) % 6) * Math.PI) / 6 + 0.25;
  const near = 3.9 + (b(1) / 255) * 1.4;
  const phase = (b(3) / 255) * Math.PI;
  const reach = 0.58 + (b(4) / 255) * 0.24;
  const emitters = [
    [angle, reach, near, phase],
    [angle + Math.PI, reach, near, phase + (b(5) % 2 === 0 ? 0 : Math.PI * 0.65)],
    [angle + Math.PI / 2, reach * 0.72, 4.6 + (b(2) / 255) * 1.5, phase * 0.7],
  ];
  const n = 13;
  const step = 86 / (n - 1);
  const field: number[] = [];
  for (let i = 0; i < n * n; i += 1) {
    const nx = ((i % n) / (n - 1)) * 2 - 1;
    const ny = (Math.floor(i / n) / (n - 1)) * 2 - 1;
    const sum = emitters.reduce(
      (acc, [a, r, freq, ph]) =>
        acc + Math.cos(Math.hypot(nx - Math.cos(a) * r, ny - Math.sin(a) * r) * freq + ph),
      0,
    );
    field.push(sum * Math.max(0.28, 1 - 0.26 * (nx * nx + ny * ny)));
  }
  const lo = Math.min(...field);
  const span = Math.max(...field) - lo || 1;
  const svg = svgEl("svg", { viewBox: "0 0 100 100", "aria-hidden": "true", class: "id-contour" });
  field.forEach((value, i) => {
    const t = (value - lo) / span;
    const weight = Math.max(
      Math.exp(-(((t - 0.33) / 0.085) ** 2)),
      Math.exp(-(((t - 0.72) / 0.085) ** 2)),
    );
    svg.append(
      svgEl("circle", {
        cx: (7 + (i % n) * step).toFixed(1),
        cy: (7 + Math.floor(i / n) * step).toFixed(1),
        r: (step * (0.11 + 0.32 * weight)).toFixed(2),
        fill: "currentColor",
        "fill-opacity": (weight > 0.18 ? 0.14 + 0.8 * weight ** 0.78 : 0.14).toFixed(2),
      }),
    );
  });
  return svg;
}
