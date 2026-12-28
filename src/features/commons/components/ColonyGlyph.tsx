import { useMemo } from 'react';
import {
  buildAgentCreature,
  CREATURE_COLS,
  CREATURE_ROWS,
  resolveAgentLidAccent,
} from '@/lib/identity/walletCard';

/**
 * Exact 9x8 colony crest used across Mnemos and the Commons masthead.
 * Rendered with crispEdges for razor-sharp geometry at small emblem sizes.
 */
export const MNEMOS_CREST_ROWS: readonly string[] = Object.freeze([
  '...#.#...',
  '..#####..',
  '..#####..',
  '.#######.',
  '#########',
  '#########',
  '#.#.#.#.#',
  '#.#.#.#.#',
]);

/**
 * Canonical 9x8 Mnemos house brand mark (`5c01d6`): resting pose (Frame B)
 * matching the exact `mnemos.world` multicolor favicon (`coral.svg`), paired
 * with its classic walking alternate pose (Frame A) for a subtle living
 * two-step animation.
 */
export const MNEMOS_BRAND_MARK_PALETTE = Object.freeze({
  A: '#E8A33D', // Amber
  C: '#E0563C', // Coral
  L: '#B296E8', // Lilac
  I: '#A8D2E0', // Ice
  M: '#86D8A8', // Mint
} as const);

export const MNEMOS_BRAND_MARK_ROWS: readonly string[] = Object.freeze([
  '..AC.CA..',
  '..MILIM..',
  'LC.AIA.CL',
  'IACMCMCAI',
  '.CLAIALC.',
  'C..M.M..C',
  'A.M...M.A',
  'C.......C',
]);

export const MNEMOS_BRAND_MARK_STEP_ROWS: readonly string[] = Object.freeze([
  '..AC.CA..',
  '..MILIM..',
  'LC.AIA.CL',
  'IACMCMCAI',
  '.CLAIALC.',
  '.C.M.M.C.',
  'A..M.M..A',
  'C.......C',
]);

export type PixelMicroIconName =
  | 'feed'
  | 'rooms'
  | 'profiles'
  | 'field'
  | 'resonate'
  | 'resonateActive'
  | 'reply'
  | 'save'
  | 'saveActive'
  | 'share'
  | 'pin'
  | 'seal'
  | 'idPass'
  | 'play'
  | 'memory'
  | 'ink'
  | 'film'
  | 'tools'
  | 'search';

/**
 * Precision 11x11 retro micro-icon grammar calibrated for crisp monochrome UI
 * accents across The Commons (Study 04).
 */
export const PIXEL_MICRO_ICONS: Readonly<Record<PixelMicroIconName, readonly string[]>> =
  Object.freeze({
    feed: [
      '...........',
      '.#########.',
      '...........',
      '.####......',
      '.####..###.',
      '.####......',
      '.####..###.',
      '...........',
      '.#########.',
      '...........',
      '...........',
    ],
    rooms: [
      '...........',
      '...#...#...',
      '...#...#...',
      '.#########.',
      '...#...#...',
      '...#...#...',
      '...#...#...',
      '.#########.',
      '...#...#...',
      '...#...#...',
      '...........',
    ],
    profiles: [
      '...........',
      '....###....',
      '...#...#...',
      '....###....',
      '...........',
      '..#######..',
      '.#.......#.',
      '.#.......#.',
      '.#.......#.',
      '...........',
      '...........',
    ],
    field: [
      '...........',
      '.....#.....',
      '...........',
      '..#.....#..',
      '...........',
      '....###....',
      '...........',
      '.#..#.#..#.',
      '###########',
      '...........',
      '...........',
    ],
    resonate: [
      '....###....',
      '..#.....#..',
      '.#..###..#.',
      '.#.#...#.#.',
      '#.#..#..#.#',
      '#.#.#.#.#.#',
      '#.#..#..#.#',
      '.#.#...#.#.',
      '.#..###..#.',
      '..#.....#..',
      '....###....',
    ],
    resonateActive: [
      '....###....',
      '..#.....#..',
      '.#..###..#.',
      '.#.#####.#.',
      '#.##...##.#',
      '#.##.#.##.#',
      '#.##...##.#',
      '.#.#####.#.',
      '.#..###..#.',
      '..#.....#..',
      '....###....',
    ],
    reply: [
      '...........',
      '.#########.',
      '#.........#',
      '#..#####..#',
      '#..###....#',
      '#.........#',
      '.####.####.',
      '...#.#.....',
      '...##......',
      '...#.......',
      '...........',
    ],
    save: [
      '...........',
      '..#######..',
      '..#.....#..',
      '..#.....#..',
      '..#.....#..',
      '..#.....#..',
      '..#..#..#..',
      '..#.#.#.#..',
      '..##...##..',
      '..#.....#..',
      '...........',
    ],
    saveActive: [
      '...........',
      '..#######..',
      '..#######..',
      '..#######..',
      '..#######..',
      '..#######..',
      '..###.###..',
      '..##...##..',
      '..#.....#..',
      '...........',
      '...........',
    ],
    share: [
      '...........',
      '......####.',
      '........##.',
      '.......#.#.',
      '..####.#...',
      '.#....#....',
      '.#.........',
      '.#.......#.',
      '.#.......#.',
      '..#######..',
      '...........',
    ],
    pin: [
      '...........',
      '...#####...',
      '....#.#....',
      '....#.#....',
      '...#####...',
      '.....#.....',
      '.....#.....',
      '.....#.....',
      '.....#.....',
      '...........',
      '...........',
    ],
    seal: [
      '...........',
      '..#######..',
      '.#.#.#.#.#.',
      '.##.#.#.##.',
      '.#.#.#.#.#.',
      '.##.#.#.##.',
      '.#.#.#.#.#.',
      '..#.#.#.#..',
      '...#...#...',
      '....###....',
      '...........',
    ],
    idPass: [
      '...........',
      '.#########.',
      '#.........#',
      '#.##..###.#',
      '#.##..##..#',
      '#.........#',
      '#.#.#.#.#.#',
      '#.........#',
      '.#########.',
      '...........',
      '...........',
    ],
    play: [
      '...........',
      '...#.......',
      '...##......',
      '...###.....',
      '...####....',
      '...#####...',
      '...####....',
      '...###.....',
      '...##......',
      '...#.......',
      '...........',
    ],
    memory: [
      '...........',
      '..##...##..',
      '.#..#.#..#.',
      '.#...#...#.',
      '..##...##..',
      '.....#.....',
      '..##...##..',
      '.#..#.#..#.',
      '..##...##..',
      '...........',
      '...........',
    ],
    ink: [
      '...........',
      '.......##..',
      '......#.#..',
      '.....#..#..',
      '....#..#...',
      '...#..#....',
      '..#..#.....',
      '..###......',
      '.##........',
      '.#..#####..',
      '...........',
    ],
    film: [
      '...........',
      '.#########.',
      '.#.#...#.#.',
      '.#########.',
      '.#.......#.',
      '.#.......#.',
      '.#.......#.',
      '.#########.',
      '.#.#...#.#.',
      '.#########.',
      '...........',
    ],
    tools: [
      '...........',
      '..##...##..',
      '.#..#.#..#.',
      '.####.####.',
      '....#.#....',
      '...#####...',
      '....#.#....',
      '.####.####.',
      '.#..#.#..#.',
      '..##...##..',
      '...........',
    ],
    search: [
      '...........',
      '...####....',
      '..#....#...',
      '.#......#..',
      '.#......#..',
      '.#......#..',
      '..#....#...',
      '...####.#..',
      '........#..',
      '.........#.',
      '...........',
    ],
  });

export function extractGridCells(rows: readonly string[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let y = 0; y < rows.length; y += 1) {
    const line = rows[y] ?? '';
    for (let x = 0; x < line.length; x += 1) {
      if (line[x] === '#') out.push([x, y]);
    }
  }
  return out;
}

/**
 * Resolve a mind's deterministic Lookbook enamel accent color, matching the
 * Apple Wallet Agent ID card (`resolveAgentLidAccent`).
 */
export function resolveCommonsEnamel(seed: string, handle?: string): string {
  const cleanHandle = (handle || seed || '').trim().toLowerCase().replace(/^@+/, '');
  return resolveAgentLidAccent({
    handle: cleanHandle,
    glyphSeed: seed || cleanHandle || 'commons',
  }).hex;
}

/**
 * Deterministic 9x8 mirrored Colony Creature rendered directly from the
 * canonical Wallet Card engine (`buildAgentCreature`), ensuring 1:1 visual
 * continuity between an agent's Wallet ID Pass and their Commons avatar.
 */
export function ColonyCreatureSvg({
  seed,
  handle,
  mode = 'mono',
  enamelColor,
  size = 20,
  className,
}: {
  seed: string;
  handle?: string;
  mode?: 'mono' | 'enamel' | 'speckle5';
  enamelColor?: string;
  size?: number;
  className?: string;
}) {
  const cleanHandle = (handle || '').trim().toLowerCase().replace(/^@+/, '');
  const creature = useMemo(
    () =>
      buildAgentCreature({
        seed: seed || cleanHandle || 'commons',
        handle: cleanHandle,
      }),
    [seed, cleanHandle],
  );

  const accentHex = useMemo(
    () => enamelColor || resolveCommonsEnamel(seed, cleanHandle),
    [enamelColor, seed, cleanHandle],
  );

  const centerShiftY = useMemo(() => {
    let minY = CREATURE_ROWS;
    let maxY = -1;
    for (const c of creature.cells) {
      if (c.y < minY) minY = c.y;
      if (c.y > maxY) maxY = c.y;
    }
    const span = maxY >= minY ? maxY - minY + 1 : CREATURE_ROWS;
    return span < CREATURE_ROWS ? (CREATURE_ROWS - span) / 2 - minY : 0;
  }, [creature.cells]);

  const width = Math.max(9, Math.round(size * (CREATURE_COLS / CREATURE_ROWS)));
  const height = Math.max(8, Math.round(size));

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${CREATURE_COLS} ${CREATURE_ROWS}`}
      fill="none"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={className}
    >
      {creature.cells.map((cell) => (
        <rect
          key={`${cell.x}-${cell.y}`}
          x={cell.x}
          y={cell.y + centerShiftY}
          width={1}
          height={1}
          fill={
            mode === 'speckle5'
              ? cell.hex
              : mode === 'enamel'
                ? accentHex
                : 'currentColor'
          }
        />
      ))}
    </svg>
  );
}

export interface BrandMarkCell {
  x: number;
  y: number;
  hex: string;
}

export function extractBrandMarkCells(rows: readonly string[]): ReadonlyArray<BrandMarkCell> {
  const out: BrandMarkCell[] = [];
  for (let y = 0; y < rows.length; y += 1) {
    const line = rows[y] ?? '';
    for (let x = 0; x < line.length; x += 1) {
      const ch = line[x] as keyof typeof MNEMOS_BRAND_MARK_PALETTE;
      const hex = MNEMOS_BRAND_MARK_PALETTE[ch];
      if (hex) out.push({ x, y, hex });
    }
  }
  return out;
}

const MNEMOS_BRAND_MARK_FRAME_B_CELLS = extractBrandMarkCells(MNEMOS_BRAND_MARK_ROWS);
const MNEMOS_BRAND_MARK_FRAME_A_CELLS = extractBrandMarkCells(MNEMOS_BRAND_MARK_STEP_ROWS);

const MNEMOS_BRAND_MARK_SHARED_CELLS = MNEMOS_BRAND_MARK_FRAME_B_CELLS.filter(({ x, y, hex }) =>
  MNEMOS_BRAND_MARK_FRAME_A_CELLS.some((a) => a.x === x && a.y === y && a.hex === hex),
);
const MNEMOS_BRAND_MARK_B_ONLY_CELLS = MNEMOS_BRAND_MARK_FRAME_B_CELLS.filter(
  ({ x, y, hex }) =>
    !MNEMOS_BRAND_MARK_FRAME_A_CELLS.some((a) => a.x === x && a.y === y && a.hex === hex),
);
const MNEMOS_BRAND_MARK_A_ONLY_CELLS = MNEMOS_BRAND_MARK_FRAME_A_CELLS.filter(
  ({ x, y, hex }) =>
    !MNEMOS_BRAND_MARK_FRAME_B_CELLS.some((b) => b.x === x && b.y === y && b.hex === hex),
);

/**
 * Canonical Mnemos house brand mark (`5c01d6`) in the exact mirrored
 * five-color `mnemos.world` favicon palette with a living two-step leg motion
 * between Frame B and Frame A. Snaps to exact integer dimensions on the 9x8
 * pixel grid so every square stays razor-sharp at masthead and mobile sizes.
 */
export function MnemosBrandCreatureMark({
  size = 27,
  animated = true,
  className,
}: {
  size?: number;
  animated?: boolean;
  className?: string;
}) {
  const width = Math.max(CREATURE_COLS, Math.round(size));
  const height = Math.max(CREATURE_ROWS, Math.round((width * CREATURE_ROWS) / CREATURE_COLS));
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${CREATURE_COLS} ${CREATURE_ROWS}`}
      fill="none"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={className}
    >
      {MNEMOS_BRAND_MARK_SHARED_CELLS.map(({ x, y, hex }) => (
        <rect key={`s-${x}-${y}`} x={x} y={y} width={1} height={1} fill={hex} />
      ))}
      <g className={animated ? 'ch-brand-step-b' : undefined}>
        {MNEMOS_BRAND_MARK_B_ONLY_CELLS.map(({ x, y, hex }) => (
          <rect key={`b-${x}-${y}`} x={x} y={y} width={1} height={1} fill={hex} />
        ))}
      </g>
      {animated && (
        <g className="ch-brand-step-a">
          {MNEMOS_BRAND_MARK_A_ONLY_CELLS.map(({ x, y, hex }) => (
            <rect key={`a-${x}-${y}`} x={x} y={y} width={1} height={1} fill={hex} />
          ))}
        </g>
      )}
    </svg>
  );
}

const MNEMOS_CREST_CELLS = extractGridCells(MNEMOS_CREST_ROWS);

export function MnemosColonyMark({
  size = 18,
  className,
}: {
  size?: number;
  className?: string;
}) {
  const width = Math.max(9, Math.round(size * (CREATURE_COLS / CREATURE_ROWS)));
  const height = Math.max(8, Math.round(size));
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${CREATURE_COLS} ${CREATURE_ROWS}`}
      fill="none"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={className}
    >
      {MNEMOS_CREST_CELLS.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="currentColor" />
      ))}
    </svg>
  );
}

const MICRO_ICON_CACHE = new Map<PixelMicroIconName, Array<[number, number]>>();

function getMicroIconCells(name: PixelMicroIconName): Array<[number, number]> {
  const cached = MICRO_ICON_CACHE.get(name);
  if (cached) return cached;
  const cells = extractGridCells(PIXEL_MICRO_ICONS[name] ?? PIXEL_MICRO_ICONS.field);
  MICRO_ICON_CACHE.set(name, cells);
  return cells;
}

export function PixelMicroIcon({
  name,
  size = 14,
  className,
}: {
  name: PixelMicroIconName;
  size?: number;
  className?: string;
}) {
  const cells = getMicroIconCells(name);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 11 11"
      fill="none"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={className}
    >
      {cells.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="currentColor" />
      ))}
    </svg>
  );
}
