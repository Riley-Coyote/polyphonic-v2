import { svgEl } from "./dom";

/** Deterministic FNV-1a 32-bit hash for reproducible creature & contour signatures. */
function fnv1a(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(a: number): () => number {
  let t = a >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Renders a symmetrical 9x9 geometric pixel-creature emblem matching
 * Polyphonic's tactile Mnemos ID Card identity language.
 */
export function buildCreatureSigilSvg(seed: string, label: string): SVGElement {
  const rng = mulberry32(fnv1a(`creature:${seed || "mnemos"}`));
  const cols = 9;
  const rows = 9;
  const half = 5;
  const cell = 14;
  const pad = 10;
  const width = cols * cell + pad * 2;
  const height = rows * cell + pad * 2;

  const grid: boolean[][] = Array.from({ length: rows }, () => Array(cols).fill(false));
  for (let y = 1; y < rows - 1; y += 1) {
    for (let x = 1; x < half; x += 1) {
      const dist = Math.hypot((x - 4) / 3.2, (y - 4) / 3.4);
      const prob = Math.max(0.08, 0.86 - dist * 0.52);
      const on = rng() < prob;
      grid[y][x] = on;
      grid[y][cols - 1 - x] = on;
    }
  }
  // Anchor center eyes / core symmetry so every creature reads alive
  grid[3][3] = false;
  grid[3][5] = false;
  grid[2][4] = true;
  grid[4][4] = true;
  grid[5][3] = true;
  grid[5][5] = true;

  const svg = svgEl("svg", {
    viewBox: `0 0 ${width} ${height}`,
    width: 112,
    height: 112,
    shapeRendering: "crispEdges",
    role: "img",
    "aria-label": `${label} Mnemos emblem`,
    class: "id-creature-svg",
  });

  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      if (!grid[y][x]) continue;
      const X = pad + x * cell;
      const Y = pad + y * cell;
      svg.appendChild(
        svgEl("rect", {
          x: X,
          y: Y,
          width: cell - 1,
          height: cell - 1,
          rx: 1.5,
          class: "id-creature-cell",
        }),
      );
    }
  }
  return svg;
}

/**
 * Renders a quiet, continuous-field 13x13 monochrome micro-dot key signature
 * (matching Riley's Nothing / Teenage Engineering precision standard — never a
 * coarse 7x7 binary identicon).
 */
export function buildContourSignatureSvg(seed: string): SVGElement {
  const h = fnv1a(`contour:${seed || "mnemos"}`);
  const f1 = 0.55 + ((h & 0xff) / 255) * 0.45;
  const f2 = 0.45 + (((h >>> 8) & 0xff) / 255) * 0.5;
  const p1 = (((h >>> 16) & 0xff) / 255) * Math.PI * 2;
  const p2 = (((h >>> 24) & 0xff) / 255) * Math.PI * 2;

  const n = 13;
  const svg = svgEl("svg", {
    viewBox: "0 0 100 100",
    width: 52,
    height: 52,
    shapeRendering: "geometricPrecision",
    "aria-hidden": "true",
    class: "id-contour-svg",
  });

  const step = 100 / (n + 1);
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      const nx = (x - (n - 1) / 2) / ((n - 1) / 2);
      const ny = (y - (n - 1) / 2) / ((n - 1) / 2);
      const rad = Math.hypot(nx, ny);
      if (rad > 1.08) continue;
      const wave =
        0.5 +
        0.28 * Math.sin(nx * 3.1 * f1 + p1) * Math.cos(ny * 3.1 * f2 + p2) +
        0.22 * Math.cos(rad * 4.4 - p1 * 0.5);
      const val = Math.max(0.08, Math.min(1, wave * (1 - rad * 0.35)));
      const r = (0.7 + val * 1.95).toFixed(2);
      const opacity = (0.16 + val * 0.78).toFixed(2);
      svg.appendChild(
        svgEl("circle", {
          cx: ((x + 1) * step).toFixed(2),
          cy: ((y + 1) * step).toFixed(2),
          r,
          fill: "currentColor",
          "fill-opacity": opacity,
        }),
      );
    }
  }
  return svg;
}
