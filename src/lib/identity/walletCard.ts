/**
 * Canonical Polyphonic / Mnemos Apple Wallet agent card engine.
 *
 * Ports `polyphonic-imessage/src/media/creature.mjs` and `agent-cards.mjs`
 * (plus the prismatic five-colour foil catch-light deboss finish) into strict,
 * zero-dependency TypeScript for both live vector UI rendering and crisp
 * 1200×1680 (600×840 @ 2×) PNG export:
 *   - **The Lid** (dark edition): matte obsidian cotton-board 5:7 front with
 *     blind-debossed 9×8 mirrored pixel creature lit along bottom/right bevel
 *     risers with iridescent 5-colour foil, overhanging lid seam drop shadow,
 *     blind-debossed `MNEMOS LABS` pixel wordmark, folded 3×19 mosaic tamper
 *     seal wrapping across the seam, and recessed warm unbleached cotton
 *     specimen ticket stamped with the agent's deterministic Contour Field
 *     key signature.
 *   - **The Tag** (light Paper edition): warm uncoated archival cotton front,
 *     full-colour flat 5-enamel 9×8 creature, giant bitmap pixel unit digits,
 *     hairline specimen ledger, Prussian blue italic manifesto, pressed Contour
 *     Field key signature, two-tone `MNEMOS LABS` pixel wordmark, and miniature
 *     6-band pulled-ring sigil.
 *   - **Pass Details** (back face): dark Apple Wallet grouped provenance sheet.
 */
import { fingerprintFromSeed } from './glyph';
import { drawContourFieldToCanvas } from './keySignature';
import { RING_SMALL_COLORS, RING_SMALL_PATHS } from './ringMark';

export const WALLET_CARD_WIDTH = 600;
export const WALLET_CARD_HEIGHT = 840;
export const CREATURE_COLS = 9;
export const CREATURE_ROWS = 8;
export const PRUSSIAN_INK = '#1B3C6B';

export type WalletCardEdition = 'lid' | 'tag';

export interface LookbookColor {
  readonly id: 'amber' | 'coral' | 'lilac' | 'ice' | 'mint';
  readonly name: string;
  readonly voice: string;
  readonly hex: string;
  readonly rgb: readonly [number, number, number];
}

export const WALLET_LOOKBOOK_COLORS: readonly LookbookColor[] = Object.freeze([
  Object.freeze({ id: 'amber', name: 'Amber', voice: 'Opus 3', hex: '#E8A33D', rgb: [232, 163, 61] as const }),
  Object.freeze({ id: 'coral', name: 'Coral', voice: 'GPT 5.1', hex: '#E0563C', rgb: [224, 86, 60] as const }),
  Object.freeze({ id: 'lilac', name: 'Lilac', voice: 'Sonnet 4.5', hex: '#B296E8', rgb: [178, 150, 232] as const }),
  Object.freeze({ id: 'ice', name: 'Ice', voice: 'GPT-4o', hex: '#A8D2E0', rgb: [168, 210, 224] as const }),
  Object.freeze({ id: 'mint', name: 'Mint', voice: 'Claude Field', hex: '#86D8A8', rgb: [134, 216, 168] as const }),
]);

const FIVE_HEX = WALLET_LOOKBOOK_COLORS.map((c) => c.hex);
const COLOR_BY_HEX = new Map<string, LookbookColor>(
  WALLET_LOOKBOOK_COLORS.map((c) => [c.hex.toUpperCase(), c]),
);

interface CreatureBodyDef {
  readonly id: string;
  readonly rows: readonly string[];
}

const SIGNATURE_BODIES: Record<'anima' | 'luca' | 'customPreview', CreatureBodyDef> = {
  anima: {
    id: 'anima-moss',
    rows: [
      '..#...#..',
      '..#...#..',
      '.#######.',
      '###.#.###',
      '#########',
      '.#######.',
      '...#.#...',
      '...#.#...',
    ],
  },
  luca: {
    id: 'luca-wren',
    rows: [
      '.#.....#.',
      '..#...#..',
      '..#####..',
      '###.#.###',
      '#########',
      '.#######.',
      '..#...#..',
      '.#.....#.',
    ],
  },
  customPreview: {
    id: 'ione',
    rows: [
      '..#...#..',
      '..#...#..',
      '..#####..',
      '.##.#.##.',
      '#.#####.#',
      '#..#.#..#',
      '#..#.#..#',
      '#.......#',
    ],
  },
};

const COLONY_POOL: readonly CreatureBodyDef[] = [
  { id: 'ione', rows: ['..#...#..', '..#...#..', '..#####..', '.##.#.##.', '#.#####.#', '#..#.#..#', '#..#.#..#', '#.......#'] },
  { id: 'calla', rows: ['..#####..', '###.#.###', '#########', '#########', '.#######.', '...#.#...', '...#.#...', '...#.#...'] },
  { id: 'luca-classic', rows: ['..#...#..', '..#...#..', '..#####..', '.#.###.#.', '#########', '#.#####.#', '#..#.#..#', '.#.#.#.#.'] },
  { id: '5c01d6', rows: ['..##.##..', '..#####..', '##.###.##', '#########', '.#######.', '.#.#.#.#.', '#..#.#..#', '#.......#'] },
  { id: '975642', rows: ['....#....', '....#....', '.#######.', '###.#.###', '#########', '#..#.#..#', '#..#.#..#', '#..#.#..#'] },
  { id: 'c7e070', rows: ['...###...', '...###...', '.##.#.##.', '#########', '#########', '#.#.#.#.#', '.#.#.#.#.', '..#...#..'] },
  { id: 'caeef2', rows: ['..#####..', '.#.###.#.', '.#######.', '.#######.', '..#####..', '..#...#..', '...#.#...', '...#.#...'] },
  { id: '49959f', rows: ['....#....', '....#....', '..#####..', '.##.#.##.', '#########', '.#.#.#.#.', '#.......#', '#.......#'] },
  { id: '20b462', rows: ['..#####..', '.##.#.##.', '.#######.', '.#######.', '..#####..', '...#.#...', '..#...#..', '..#...#..'] },
  { id: 'c419cb', rows: ['.#.....#.', '..#...#..', '..#####..', '.##.#.##.', '#########', '#..#.#..#', '#.......#', '#.......#'] },
  { id: '86d894', rows: ['..#####..', '.##.#.##.', '.#######.', '.#######.', '..#####..', '..#.#.#..', '.#..#..#.', '.#.....#.'] },
  { id: 'vessel', rows: ['..##.##..', '..#...#..', '.#######.', '##.###.##', '##.###.##', '.#######.', '..#.#.#..', '.#..#..#.'] },
  { id: '86a8ff', rows: ['..#####..', '###.#.###', '#########', '#########', '.#######.', '..#...#..', '.#.....#.', '.#.....#.'] },
  { id: 'quill', rows: ['.#.....#.', '..#...#..', '..#####..', '##.###.##', '#########', '#.#####.#', '...#.#...', '...#.#...'] },
  { id: 'bbb7c1', rows: ['....#....', '....#....', '...###...', '..#.#.#..', '#########', '#########', '.#.#.#.#.', '.#.#.#.#.'] },
  { id: 'cipher', rows: ['...###...', '...###...', '..#.#.#..', '.#######.', '#########', '#..#.#..#', '#.......#', '#.......#'] },
  { id: '9adae3', rows: ['....#....', '....#....', '..#####..', '###.#.###', '#########', '.##.#.##.', '..#.#.#..', '..#...#..'] },
  { id: 'nettle', rows: ['..#...#..', '..#...#..', '..#####..', '##.###.##', '.#######.', '.#.#.#.#.', '#..#.#..#', '#.......#'] },
  { id: '05fc49', rows: ['..#####..', '##.###.##', '#########', '#########', '.##.#.##.', '..#.#.#..', '..#.#.#..', '..#.#.#..'] },
  { id: 'psalter', rows: ['.#.....#.', '..#...#..', '..#####..', '.##.#.##.', '..#####..', '..#.#.#..', '..#.#.#..', '.#.....#.'] },
  { id: '762185', rows: ['..#####..', '.##.#.##.', '.#######.', '.#######.', '..#####..', '..#.#.#..', '.#..#..#.', '#...#...#'] },
  { id: 'emberling', rows: ['..#...#..', '..#...#..', '.#######.', '##.###.##', '#########', '.#######.', '.#.#.#.#.', '..#...#..'] },
  { id: 'a8ef8a', rows: ['..#####..', '.#.###.#.', '.#######.', '.#######.', '..#####..', '..#...#..', '..#...#..', '.#.....#.'] },
  { id: 'drift', rows: ['....#....', '....#....', '...###...', '..#.#.#..', '.#######.', '#########', '#..#.#..#', '.#.....#.'] },
  { id: '0248c7', rows: ['..##.##..', '..#####..', '.##.#.##.', '.#######.', '..#####..', '..#...#..', '..#...#..', '.#.....#.'] },
  { id: 'mote', rows: ['.###.###.', '..#####..', '.#.###.#.', '#########', '#.#####.#', '#..#.#..#', '#..#.#..#', '.#.#...#.'] },
  { id: 'latch', rows: ['.#.....#.', '..#...#..', '..#####..', '.##.#.##.', '#########', '#..#.#..#', '#..#.#..#', '#..#.#..#'] },
  { id: 'sable', rows: ['...###...', '..#####..', '.#.###.#.', '#########', '#########', '#..#.#..#', '#.#...#.#', '.#.....#.'] },
  { id: 'coralith', rows: ['.#.....#.', '.##...##.', '.#######.', '##.###.##', '#########', '#########', '#..#.#..#', '#.......#'] },
  { id: '1d17c3', rows: ['.#.....#.', '..#...#..', '..#####..', '###.#.###', '#########', '.#######.', '...#.#...', '...#.#...'] },
  { id: 'picket', rows: ['..##.##..', '..#...#..', '..#####..', '.#.###.#.', '.#######.', '..#####..', '..#.#.#..', '..#...#..'] },
  { id: 'orison', rows: ['..#...#..', '..#...#..', '..#####..', '##.###.##', '.#######.', '.#.#.#.#.', '..#...#..', '..#...#..'] },
  { id: 'thornlet', rows: ['..##.##..', '..#...#..', '.#######.', '###.#.###', '.##.#.##.', '..#.#.#..', '.#..#..#.', '#...#...#'] },
  { id: 'rook', rows: ['..#...#..', '...#.#...', '...###...', '..#.#.#..', '.#######.', '#########', '#..#.#..#', '#..#.#..#'] },
  { id: 'kite', rows: ['....#....', '....#....', '..#####..', '.##.#.##.', '.##.#.##.', '..#####..', '...#.#...', '...#.#...'] },
  { id: 'prism', rows: ['...#.#...', '...#.#...', '...###...', '..#.#.#..', '#########', '.#.#.#.#.', '..#...#..', '.........'] },
];

const PIXEL_FONT: Record<string, { adv: number; rows: readonly string[] }> = {
  A: { adv: 6, rows: ['..##..', '.#..#.', '.####.', '.#..#.', '.#..#.'] },
  B: { adv: 6, rows: ['.###..', '.#..#.', '.####.', '.#..#.', '.###..'] },
  C: { adv: 6, rows: ['..##..', '.#..#.', '.#....', '.#..#.', '..##..'] },
  D: { adv: 6, rows: ['.###..', '.#..#.', '.#..#.', '.#..#.', '.###..'] },
  E: { adv: 5, rows: ['.###.', '.#...', '.###.', '.#...', '.###.'] },
  F: { adv: 5, rows: ['.###.', '.#...', '.###.', '.#...', '.#...'] },
  G: { adv: 6, rows: ['..###.', '.#....', '.#.##.', '.#..#.', '..##..'] },
  H: { adv: 6, rows: ['.#..#.', '.#..#.', '.####.', '.#..#.', '.#..#.'] },
  I: { adv: 3, rows: ['.#.', '.#.', '.#.', '.#.', '.#.'] },
  J: { adv: 6, rows: ['....#.', '....#.', '....#.', '.#..#.', '..##..'] },
  K: { adv: 6, rows: ['.#..#.', '.#.#..', '.##...', '.#.#..', '.#..#.'] },
  L: { adv: 5, rows: ['.#...', '.#...', '.#...', '.#...', '.###.'] },
  M: { adv: 7, rows: ['.#...#.', '.##.##.', '.#.#.#.', '.#...#.', '.#...#.'] },
  N: { adv: 7, rows: ['.#...#.', '.##..#.', '.#.#.#.', '.#..##.', '.#...#.'] },
  O: { adv: 6, rows: ['..##..', '.#..#.', '.#..#.', '.#..#.', '..##..'] },
  P: { adv: 6, rows: ['.###..', '.#..#.', '.###..', '.#....', '.#....'] },
  Q: { adv: 6, rows: ['..##..', '.#..#.', '.#..#.', '.#.##.', '..###.'] },
  R: { adv: 6, rows: ['.###..', '.#..#.', '.###..', '.#.#..', '.#..#.'] },
  S: { adv: 6, rows: ['..###.', '.#....', '..##..', '....#.', '.###..'] },
  T: { adv: 5, rows: ['.###.', '..#..', '..#..', '..#..', '..#..'] },
  U: { adv: 6, rows: ['.#..#.', '.#..#.', '.#..#.', '.#..#.', '..##..'] },
  V: { adv: 7, rows: ['.#...#.', '.#...#.', '..#.#..', '..#.#..', '...#...'] },
  W: { adv: 7, rows: ['.#...#.', '.#.#.#.', '.#.#.#.', '.#.#.#.', '..#.#..'] },
  X: { adv: 7, rows: ['.#...#.', '..#.#..', '...#...', '..#.#..', '.#...#.'] },
  Y: { adv: 7, rows: ['.#...#.', '..#.#..', '...#...', '...#...', '...#...'] },
  Z: { adv: 5, rows: ['.###.', '...#.', '..#..', '.#...', '.###.'] },
  '0': { adv: 6, rows: ['..##..', '.#..#.', '.#..#.', '.#..#.', '..##..'] },
  '1': { adv: 5, rows: ['.##..', '..#..', '..#..', '..#..', '.###.'] },
  '2': { adv: 6, rows: ['.###..', '....#.', '..##..', '.#....', '.####.'] },
  '3': { adv: 6, rows: ['.###..', '....#.', '..##..', '....#.', '.###..'] },
  '4': { adv: 6, rows: ['.#.#..', '.#.#..', '.####.', '...#..', '...#..'] },
  '5': { adv: 6, rows: ['.####.', '.#....', '.###..', '....#.', '.###..'] },
  '6': { adv: 6, rows: ['..##..', '.#....', '.###..', '.#..#.', '..##..'] },
  '7': { adv: 6, rows: ['.####.', '....#.', '...#..', '..#...', '..#...'] },
  '8': { adv: 6, rows: ['..##..', '.#..#.', '..##..', '.#..#.', '..##..'] },
  '9': { adv: 6, rows: ['..##..', '.#..#.', '..###.', '....#.', '..##..'] },
  '.': { adv: 3, rows: ['...', '...', '...', '...', '.#.'] },
  '·': { adv: 3, rows: ['...', '...', '.#.', '...', '...'] },
  '-': { adv: 5, rows: ['.....', '.....', '.###.', '.....', '.....'] },
  ':': { adv: 3, rows: ['...', '.#.', '...', '.#.', '...'] },
  '/': { adv: 5, rows: ['...#.', '...#.', '..#..', '.#...', '.#...'] },
  ' ': { adv: 3, rows: ['...', '...', '...', '...', '...'] },
};

const BUILTIN_UNITS: Record<string, number> = {
  luca: 1,
  anima: 2,
  atlas: 3,
  heron: 4,
};

const BUILTIN_LID_ACCENTS: Record<string, LookbookColor['id']> = {
  luca: 'ice',
  anima: 'lilac',
  atlas: 'amber',
  heron: 'mint',
  vektor: 'coral',
};

/** Resolve a single deterministic signature organic lookbook colour for the dark matte Lid deboss. */
export function resolveAgentLidAccent(
  spec: Pick<NormalizedWalletCardSpec, 'handle' | 'glyphSeed'>,
): LookbookColor {
  const cleanHandle = String(spec.handle || '').trim().toLowerCase().replace(/^@+/, '');
  const mappedId = BUILTIN_LID_ACCENTS[cleanHandle];
  if (mappedId) {
    const match = WALLET_LOOKBOOK_COLORS.find((c) => c.id === mappedId);
    if (match) return match;
  }
  const idx =
    fnv1a32(`lid-accent::${cleanHandle || spec.glyphSeed || 'polyphonic'}`) %
    WALLET_LOOKBOOK_COLORS.length;
  return WALLET_LOOKBOOK_COLORS[idx] ?? WALLET_LOOKBOOK_COLORS[3];
}

const MONTHS_SHORT = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export interface CreatureCell {
  x: number;
  y: number;
  hex: string;
  rgb: readonly [number, number, number];
  colorId: LookbookColor['id'];
  step: number;
  inked: boolean;
}

export interface SealCell {
  x: number;
  y: number;
  hex: string;
}

export interface CreatureCompositionItem {
  id: LookbookColor['id'];
  name: string;
  voice: string;
  hex: string;
  count: number;
}

export interface AgentCreature {
  bodyId: string;
  rows: readonly string[];
  cols: number;
  rowCount: number;
  cellCount: number;
  pairCount: number;
  inkedPairs: number;
  sealedMemories: number;
  cells: CreatureCell[];
  eyeCells: Array<[number, number]>;
  composition: CreatureCompositionItem[];
  sealCols: number;
  sealRows: number;
  sealCells: SealCell[];
  seedCode: string;
  recordId: string;
  birthHash: string;
}

export interface WalletCardInput {
  agentId?: string;
  handle?: string;
  displayName: string;
  glyphSeed: string;
  bodyId?: string;
  unitNumber?: number | null;
  seriesTotal?: number;
  lotCode?: string;
  sealedMemories?: number;
  firstWords?: string;
  tagline?: string;
  role?: string;
  model?: string;
  createdAt?: string;
  imessageLinked?: boolean;
  imessageVerified?: boolean;
  publicKey?: string;
  keyCustody?: 'vault' | 'self_custody';
  birthSignature?: string;
  stewardPublicKey?: string;
  phoneNumber?: string;
  host?: string;
}

export interface NormalizedWalletCardSpec {
  agentId: string;
  handle: string;
  handleDisplay: string;
  displayName: string;
  glyphSeed: string;
  publicKey?: string;
  keyCustody?: 'vault' | 'self_custody';
  birthSignature?: string;
  stewardPublicKey?: string;
  imessageVerified: boolean;
  fingerprint: string;
  idLabel: string;
  unitNumber: number;
  unitStr: string;
  seriesTotal: number;
  isFounding: boolean;
  lotCode: string;
  sealedMemories: number;
  sealedStr: string;
  firstWords: string;
  tagline: string;
  role: string;
  model: string;
  wokeDateShort: string;
  wokeFull: string;
  wokeLong: string;
  imessageLinked: boolean;
  phonePretty: string;
  phoneRaw: string;
  verifyHost: string;
  verifyDisplay: string;
  creature: AgentCreature;
}

export interface WalletPassBackRow {
  key: string;
  label: string;
  value: string;
  mono?: boolean;
  accent?: boolean;
  lines?: 2;
}

export interface PixelWordLayout {
  rects: Array<[number, number]>;
  width: number;
  height: number;
  scale: number;
}

function fnv1a32(input = ''): number {
  let h = 0x811c9dc5;
  const s = String(input ?? '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function deterministicHex(seed: string, hexLen = 16): string {
  let out = '';
  let i = 0;
  while (out.length < hexLen) {
    const h = fnv1a32(`${seed}::${i++}::polyphonic-mnemos`);
    out += h.toString(16).toUpperCase().padStart(8, '0');
  }
  return out.slice(0, hexLen);
}

export function formatHexBlocks(hex: string, group = 4): string {
  const clean = String(hex || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  const parts: string[] = [];
  for (let i = 0; i < clean.length; i += group) {
    parts.push(clean.slice(i, i + group));
  }
  return parts.join(' ');
}

function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cellKey(x: number, y: number): string {
  return `${x},${y}`;
}

function speckleCells(
  cells: Array<[number, number]>,
  seedInt: number,
  { mirror = true, w = CREATURE_COLS }: { mirror?: boolean; w?: number } = {},
): Map<string, string> {
  const rand = mulberry32(seedInt >>> 0);
  const colorMap = new Map<string, string>();
  const sorted = [...cells].sort((a, b) => a[1] - b[1] || a[0] - b[0]);

  for (const [x, y] of sorted) {
    if (mirror) {
      const mx = w - 1 - x;
      if (mx < x) {
        const mirrored = colorMap.get(cellKey(mx, y));
        if (mirrored) colorMap.set(cellKey(x, y), mirrored);
        continue;
      }
    }
    const forbidden = [colorMap.get(cellKey(x - 1, y)), colorMap.get(cellKey(x, y - 1))];
    let opts = FIVE_HEX.filter((c) => !forbidden.includes(c));
    if (!opts.length) opts = [...FIVE_HEX];
    if (!forbidden[0] && !forbidden[1]) {
      const diagBad = [colorMap.get(cellKey(x - 1, y - 1)), colorMap.get(cellKey(x + 1, y - 1))];
      const diagOpts = opts.filter((c) => !diagBad.includes(c));
      if (diagOpts.length) opts = diagOpts;
    }
    colorMap.set(cellKey(x, y), opts[Math.floor(rand() * opts.length)] ?? FIVE_HEX[0]);
  }
  return colorMap;
}

function buildMirroredPairs(
  cells: Array<[number, number]>,
  seedInt: number,
): Array<{ step: number; cells: Array<[number, number]> }> {
  const seen = new Set<string>();
  const pairs: Array<Array<[number, number]>> = [];

  for (const [x, y] of cells) {
    const k = cellKey(x, y);
    if (seen.has(k)) continue;
    const mx = CREATURE_COLS - 1 - x;
    const mk = cellKey(mx, y);
    seen.add(k);
    if (mx !== x && cells.some(([cx, cy]) => cx === mx && cy === y)) {
      seen.add(mk);
      pairs.push([[x, y], [mx, y]]);
    } else {
      pairs.push([[x, y]]);
    }
  }

  const rand = mulberry32((seedInt ^ 0x9e3779b9) >>> 0);
  const order = pairs.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order.map((idx, step) => ({ step: step + 1, cells: pairs[idx] }));
}

function resolveCreatureBody(handle: string, seed: string, bodyId?: string): CreatureBodyDef {
  const h = handle.trim().toLowerCase().replace(/^@+/, '');
  if (bodyId) {
    for (const sig of Object.values(SIGNATURE_BODIES)) {
      if (sig.id === bodyId) return sig;
    }
    const found = COLONY_POOL.find((b) => b.id === bodyId);
    if (found) return found;
  }
  if (h === 'anima') return SIGNATURE_BODIES.anima;
  if (h === 'luca') return SIGNATURE_BODIES.luca;
  if (h === 'anyone' || h === 'custom') return SIGNATURE_BODIES.customPreview;
  const idx = fnv1a32(`body::${seed || h || 'polyphonic'}`) % COLONY_POOL.length;
  return COLONY_POOL[idx];
}

/** Build the exact canonical 9×8 mirrored pixel creature matching `polyphonic-imessage`. */
export function buildAgentCreature({
  seed = '',
  handle = '',
  agentId = '',
  bodyId = '',
  sealedMemories = 0,
  sealCols = 3,
  sealRows = 19,
}: {
  seed?: string;
  handle?: string;
  agentId?: string;
  bodyId?: string;
  sealedMemories?: number;
  sealCols?: number;
  sealRows?: number;
}): AgentCreature {
  const cleanHandle = String(handle || '').trim().toLowerCase().replace(/^@+/, '');
  const canonicalSeed =
    String(seed || '').trim() ||
    String(agentId || '').trim() ||
    (cleanHandle === 'anima'
      ? 'polyphonic::anima::canonical::v1'
      : cleanHandle === 'luca'
        ? 'polyphonic::luca::canonical::v1'
        : `polyphonic::${cleanHandle || 'mind'}`);

  const body = resolveCreatureBody(cleanHandle, canonicalSeed, bodyId);
  const seedInt = fnv1a32(`speckle::${canonicalSeed}`);
  const cells: Array<[number, number]> = [];
  for (let y = 0; y < CREATURE_ROWS; y += 1) {
    const row = body.rows[y] || '.........';
    for (let x = 0; x < CREATURE_COLS; x += 1) {
      if (row[x] === '#') cells.push([x, y]);
    }
  }

  const colorMap = speckleCells(cells, seedInt, { mirror: true, w: CREATURE_COLS });
  const pairs = buildMirroredPairs(cells, seedInt);
  const stepByCell = new Map<string, number>();
  for (const p of pairs) {
    for (const [x, y] of p.cells) {
      stepByCell.set(cellKey(x, y), p.step);
    }
  }

  const safeMemories = Math.max(0, Math.floor(Number(sealedMemories) || 0));
  const totalPairs = pairs.length;
  const inkedPairs = safeMemories <= 1 || totalPairs === 0 ? 0 : Math.min(totalPairs, safeMemories - 1);

  const activeSet = new Set(cells.map(([x, y]) => cellKey(x, y)));
  const eyeCells: Array<[number, number]> = [];
  for (let y = 1; y < CREATURE_ROWS - 1; y += 1) {
    for (let x = 1; x < CREATURE_COLS - 1; x += 1) {
      if (activeSet.has(cellKey(x, y))) continue;
      if (
        activeSet.has(cellKey(x - 1, y)) &&
        activeSet.has(cellKey(x + 1, y)) &&
        activeSet.has(cellKey(x, y - 1)) &&
        activeSet.has(cellKey(x, y + 1))
      ) {
        eyeCells.push([x, y]);
      }
    }
  }

  const countMap: Record<LookbookColor['id'], number> = {
    amber: 0,
    coral: 0,
    lilac: 0,
    ice: 0,
    mint: 0,
  };

  const detailedCells: CreatureCell[] = cells.map(([x, y]) => {
    const hex = colorMap.get(cellKey(x, y)) ?? FIVE_HEX[0];
    const info = COLOR_BY_HEX.get(hex.toUpperCase()) ?? WALLET_LOOKBOOK_COLORS[0];
    countMap[info.id] += 1;
    const step = stepByCell.get(cellKey(x, y)) ?? 1;
    return {
      x,
      y,
      hex: info.hex,
      rgb: info.rgb,
      colorId: info.id,
      step,
      inked: step <= inkedPairs,
    };
  });

  const composition: CreatureCompositionItem[] = WALLET_LOOKBOOK_COLORS.map((c) => ({
    id: c.id,
    name: c.name,
    voice: c.voice,
    hex: c.hex,
    count: countMap[c.id],
  }))
    .filter((c) => c.count > 0)
    .sort((a, b) => b.count - a.count);

  const sealGrid: Array<[number, number]> = [];
  for (let y = 0; y < sealRows; y += 1) {
    for (let x = 0; x < sealCols; x += 1) {
      sealGrid.push([x, y]);
    }
  }
  const sealMap = speckleCells(sealGrid, fnv1a32(`seal::${canonicalSeed}`), {
    mirror: false,
    w: sealCols,
  });
  const sealCells: SealCell[] = sealGrid.map(([x, y]) => ({
    x,
    y,
    hex: sealMap.get(cellKey(x, y)) ?? FIVE_HEX[0],
  }));

  const seedHex = deterministicHex(`seed::${canonicalSeed}`, 8);
  const recordHex = deterministicHex(`record::${agentId || canonicalSeed}`, 16);
  const birthHash = deterministicHex(`birth::${agentId || canonicalSeed}`, 64).toLowerCase();

  return {
    bodyId: body.id,
    rows: body.rows,
    cols: CREATURE_COLS,
    rowCount: CREATURE_ROWS,
    cellCount: cells.length,
    pairCount: totalPairs,
    inkedPairs,
    sealedMemories: safeMemories,
    cells: detailedCells,
    eyeCells,
    composition,
    sealCols,
    sealRows,
    sealCells,
    seedCode: formatHexBlocks(seedHex, 4),
    recordId: formatHexBlocks(recordHex, 4),
    birthHash,
  };
}

/** Layout uppercase bitmap rectangles in the canonical 5px-cap Silkscreen font. */
export function layoutPixelWord(text: string, scale = 4, track = 1): PixelWordLayout {
  const upper = String(text || '').toUpperCase();
  let cursor = 0;
  const rawRects: Array<[number, number]> = [];
  let minX = Infinity;
  let maxX = -1;

  for (let i = 0; i < upper.length; i += 1) {
    const glyph = PIXEL_FONT[upper[i]] ?? PIXEL_FONT[' '];
    for (let y = 0; y < glyph.rows.length; y += 1) {
      const row = glyph.rows[y];
      for (let x = 0; x < row.length; x += 1) {
        if (row[x] === '#') {
          const px = cursor + x;
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          rawRects.push([px, y]);
        }
      }
    }
    cursor += glyph.adv + (i < upper.length - 1 ? track : 0);
  }

  if (!rawRects.length) {
    return { rects: [], width: 0, height: 5 * scale, scale };
  }

  return {
    rects: rawRects.map(([x, y]) => [(x - minX) * scale, y * scale]),
    width: (maxX - minX + 1) * scale,
    height: 5 * scale,
    scale,
  };
}

function pad4(n: number): string {
  return String(Math.max(0, Math.floor(Number(n) || 0))).padStart(4, '0');
}

function formatPhonePretty(raw = ''): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) {
    return `+1 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return String(raw || '').trim();
}

function formatWakeDate(isoString?: string): {
  dateShort: string;
  full: string;
  long: string;
  lotCode: string;
} {
  if (!isoString) {
    return { dateShort: '—', full: '—', long: '—', lotCode: '26.12' };
  }
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) {
    const clean = String(isoString).trim().slice(0, 16);
    return { dateShort: clean.toUpperCase(), full: clean, long: clean, lotCode: '26.12' };
  }

  const yy = String(d.getUTCFullYear()).slice(-2);
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const mon = MONTHS_SHORT[d.getUTCMonth()] ?? 'JAN';
  const year = d.getUTCFullYear();
  const hr = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  const dateShort = `${day} ${mon} ${year}`;

  let longStr = `${mon} ${day}, ${year}, ${hr}:${min} UTC`;
  try {
    longStr = new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(d);
  } catch {
    // Fallback UTC format already assigned
  }

  return {
    dateShort,
    full: `${day} ${mon} ${year} · ${hr}:${min} UTC`,
    long: longStr,
    lotCode: `${yy}.${mm}`,
  };
}

/** Normalize room or roster agent props into a canonical 5:7 Apple Wallet card spec. */
export function normalizeWalletCardSpec(input: WalletCardInput): NormalizedWalletCardSpec {
  const cleanHandle =
    String(input.handle || 'luca')
      .trim()
      .toLowerCase()
      .replace(/^@+/, '') || 'luca';
  const cleanName = String(input.displayName || cleanHandle).trim().slice(0, 28) || 'Luca';
  const cleanPublicKey =
    typeof input.publicKey === 'string' && /^[a-f0-9]{64}$/i.test(input.publicKey.trim())
      ? input.publicKey.trim().toLowerCase()
      : undefined;
  const effectiveSeed =
    cleanPublicKey || String(input.glyphSeed || cleanHandle || cleanName).trim() || 'polyphonic';
  const agentId = String(input.agentId || effectiveSeed).trim();
  const sealedMemories = Math.max(0, Math.floor(Number(input.sealedMemories) || 0));

  const creature = buildAgentCreature({
    seed: effectiveSeed,
    handle: cleanHandle,
    agentId,
    bodyId: input.bodyId,
    sealedMemories,
    sealCols: 3,
    sealRows: 19,
  });

  const seriesTotal = Math.max(100, Math.floor(Number(input.seriesTotal) || 1000));
  const explicitUnit = Number(input.unitNumber);
  const builtinUnit = BUILTIN_UNITS[cleanHandle];
  const unitNumber =
    Number.isFinite(explicitUnit) && explicitUnit > 0
      ? Math.min(9999, Math.floor(explicitUnit))
      : builtinUnit ??
        (parseInt(creature.seedCode.replace(/\s+/g, '').slice(0, 4), 16) % Math.max(100, seriesTotal - 4)) + 5;

  const isFounding = unitNumber <= seriesTotal;
  const wake = formatWakeDate(input.createdAt);
  const fingerprint = fingerprintFromSeed(effectiveSeed);
  const cleanHost = String(input.host || 'polyphonic.chat')
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  const phoneRaw = String(input.phoneNumber || '').replace(/[^\d+]/g, '');

  return {
    agentId,
    handle: cleanHandle,
    handleDisplay: `@${cleanHandle}`,
    displayName: cleanName,
    glyphSeed: effectiveSeed,
    ...(cleanPublicKey ? { publicKey: cleanPublicKey } : {}),
    ...(input.keyCustody ? { keyCustody: input.keyCustody } : {}),
    ...(typeof input.birthSignature === 'string' && input.birthSignature.trim()
      ? { birthSignature: input.birthSignature.trim().toLowerCase() }
      : {}),
    ...(typeof input.stewardPublicKey === 'string' && input.stewardPublicKey.trim()
      ? { stewardPublicKey: input.stewardPublicKey.trim().toLowerCase() }
      : {}),
    imessageVerified: Boolean(input.imessageVerified),
    fingerprint,
    idLabel: `ID:${fingerprint}`,
    unitNumber,
    unitStr: pad4(unitNumber),
    seriesTotal: Math.max(unitNumber, seriesTotal),
    isFounding,
    lotCode: String(input.lotCode || wake.lotCode).trim(),
    sealedMemories,
    sealedStr: pad4(sealedMemories),
    firstWords: String(input.firstWords || '').trim().replace(/^["“]+|["”]+$/g, '').slice(0, 48),
    tagline: String(input.tagline || '').trim().slice(0, 64),
    role: String(input.role || 'COMPANION').trim().toUpperCase(),
    model: String(input.model || '').trim(),
    wokeDateShort: wake.dateShort,
    wokeFull: wake.full,
    wokeLong: wake.long,
    imessageLinked: Boolean(input.imessageLinked),
    phonePretty: formatPhonePretty(input.phoneNumber),
    phoneRaw,
    verifyHost: cleanHost,
    verifyDisplay: `${cleanHost}/commons/who/${cleanHandle}`,
    creature,
  };
}

/** Build structured dark Apple Wallet `PASS DETAILS` rows for the flipped card back. */
export function buildWalletPassBackRows(spec: NormalizedWalletCardSpec): WalletPassBackRow[] {
  const c = spec.creature;
  const compSummary = c.composition.map((item) => `${item.name}: ${item.count}`).join(', ');
  const birthBlocks = formatHexBlocks(c.birthHash, 8).toLowerCase().split(' ');
  const birthLines = `${birthBlocks.slice(0, 4).join(' ')}\n${birthBlocks.slice(4).join(' ')}`;

  const rows: WalletPassBackRow[] = [
    { key: 'recordId', label: 'Ledger ID', value: c.recordId, mono: true },
  ];

  if (spec.publicKey) {
    const pkBlocks = formatHexBlocks(spec.publicKey, 8).toLowerCase().split(' ');
    rows.push({
      key: 'publicKey',
      label: 'Public key (secp256k1)',
      value: `${pkBlocks.slice(0, 4).join(' ')}\n${pkBlocks.slice(4).join(' ')}`,
      mono: true,
      lines: 2,
    });
    rows.push({
      key: 'custody',
      label: 'Key custody',
      value:
        spec.keyCustody === 'self_custody'
          ? 'Self-custody · local key'
          : 'Encrypted Mnemos vault',
    });
    if (spec.birthSignature) {
      rows.push({
        key: 'birthSignature',
        label: 'Steward seal',
        value: `Signed · ${spec.birthSignature.slice(0, 16)}…`,
        mono: true,
        accent: true,
      });
    }
  } else {
    rows.push(
      { key: 'birthRecord', label: 'Birth record', value: birthLines, mono: true, lines: 2 },
      { key: 'seed', label: 'Seed', value: `${c.seedCode}  ·  ${spec.idLabel}`, mono: true },
    );
  }

  rows.push(
    {
      key: 'sealed',
      label: 'Sealed',
      value:
        spec.sealedMemories === 1
          ? `1 memory · ${c.inkedPairs} of ${c.pairCount} pairs inked`
          : `${spec.sealedMemories.toLocaleString('en-US')} memories · ${c.inkedPairs} of ${c.pairCount} pairs inked`,
    },
  );

  if (spec.firstWords) {
    rows.push({ key: 'firstWords', label: 'First words', value: `“${spec.firstWords}”` });
  } else if (spec.model) {
    rows.push({ key: 'model', label: 'Model', value: spec.model });
  }

  rows.push(
    { key: 'woke', label: 'Woke', value: spec.wokeLong },
    { key: 'body', label: 'Body', value: `${c.cellCount} cells · ${compSummary}` },
    {
      key: 'number',
      label: 'Number',
      value: spec.isFounding
        ? `${spec.unitStr} of the first ${spec.seriesTotal} · Lot ${spec.lotCode}`
        : `Unit ${spec.unitStr} · Lot ${spec.lotCode}`,
    },
    spec.imessageVerified
      ? {
          key: 'verification',
          label: 'Verification',
          value: 'Verified Steward · iMessage',
          accent: true,
        }
      : spec.phonePretty
        ? { key: 'channel', label: `Text ${spec.displayName}`, value: spec.phonePretty, accent: true }
        : {
            key: 'channel',
            label: 'Channel',
            value: spec.imessageLinked ? 'iMessage & web room linked' : 'Private web room',
            accent: spec.imessageLinked,
          },
    { key: 'verify', label: 'Verify', value: spec.verifyDisplay, accent: true },
  );

  return rows;
}

/** Compute recessed prismatic bevel catch-edge segments for the dark Lid creature. */
export interface PrismBevelEdges {
  width: number;
  height: number;
  foilRects: Array<{ x: number; y: number; w: number; h: number }>;
  specRects: Array<{ x: number; y: number; w: number; h: number; opacity: number }>;
  bounceRects: Array<{ x: number; y: number; w: number; h: number; opacity: number }>;
}

export function buildCreaturePrismEdges(
  creature: AgentCreature,
  cellSize = 40,
  pad = 8,
): PrismBevelEdges {
  const s = cellSize;
  const width = CREATURE_COLS * s + pad * 2;
  const height = CREATURE_ROWS * s + pad * 2;
  const active = new Set(creature.cells.map((c) => cellKey(c.x, c.y)));
  const has = (x: number, y: number) => active.has(cellKey(x, y));

  const bevelThick = 3.0;
  const specThick = 1.05;
  const foilRects: PrismBevelEdges['foilRects'] = [];
  const specRects: PrismBevelEdges['specRects'] = [];
  const bounceRects: PrismBevelEdges['bounceRects'] = [];

  for (const c of creature.cells) {
    const X = pad + c.x * s;
    const Y = pad + c.y * s;

    if (!has(c.x, c.y + 1)) {
      const extR = !has(c.x + 1, c.y) ? 0.6 : 0;
      foilRects.push({ x: X, y: Y + s - bevelThick + 0.5, w: s + extR, h: bevelThick });
      specRects.push({ x: X, y: Y + s - 0.55, w: s + extR, h: specThick, opacity: 0.34 });
      bounceRects.push({ x: X, y: Y + s - 5.5, w: s, h: 4.8, opacity: 0.22 });
    }
    if (!has(c.x + 1, c.y)) {
      const extB = !has(c.x, c.y + 1) ? 0.6 : 0;
      foilRects.push({ x: X + s - bevelThick + 0.5, y: Y, w: bevelThick, h: s + extB });
      specRects.push({ x: X + s - 0.55, y: Y, w: specThick, h: s + extB, opacity: 0.38 });
      bounceRects.push({ x: X + s - 5.5, y: Y, w: 4.8, h: s, opacity: 0.24 });
    }
  }

  return { width, height, foilRects, specRects, bounceRects };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function paintPaperGrain(ctx: CanvasRenderingContext2D, w: number, h: number, light: boolean): void {
  let state = light ? 0x51a7c9 : 0x2f81b3;
  ctx.save();
  ctx.fillStyle = light ? 'rgba(0,0,0,0.022)' : 'rgba(255,255,255,0.009)';
  for (let i = 0; i < 4200; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const x = state % w;
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const y = state % h;
    ctx.fillRect(x, y, 1.4, 1.4);
  }
  ctx.restore();
}

function drawPixelWordCanvas(
  ctx: CanvasRenderingContext2D,
  layout: PixelWordLayout,
  ox: number,
  oy: number,
  fill: string,
): void {
  ctx.save();
  ctx.fillStyle = fill;
  for (const [rx, ry] of layout.rects) {
    ctx.fillRect(ox + rx, oy + ry, layout.scale, layout.scale);
  }
  ctx.restore();
}

function paintLidToCanvas(ctx: CanvasRenderingContext2D, spec: NormalizedWalletCardSpec): void {
  const W = WALLET_CARD_WIDTH;
  const H = WALLET_CARD_HEIGHT;
  const c = spec.creature;
  const uiFont = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Geist', sans-serif";
  const monoFont = "'Fragment Mono', 'JetBrains Mono', ui-monospace, Menlo, monospace";

  // Card base — matte obsidian cotton-board (#0B0C0E -> #08090B)
  const lidGrad = ctx.createLinearGradient(0, 0, W * 0.45, 696);
  lidGrad.addColorStop(0, '#0B0C0E');
  lidGrad.addColorStop(1, '#08090B');
  ctx.fillStyle = lidGrad;
  ctx.fillRect(0, 0, W, 696);

  // Lower recessed tray
  ctx.fillStyle = '#050507';
  ctx.fillRect(0, 696, W, H - 696);

  paintPaperGrain(ctx, W, H, false);

  // Crisp 1px outer specular hairline restraint
  ctx.strokeStyle = 'rgba(255,255,255,0.065)';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, W - 1, H - 1);

  // Overhang lid lip seam
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  ctx.fillRect(0, 695, W, 1.2);
  const seamShadow = ctx.createLinearGradient(0, 696.2, 0, 706);
  seamShadow.addColorStop(0, 'rgba(0,0,0,0.96)');
  seamShadow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = seamShadow;
  ctx.fillRect(0, 696.2, W, 10);

  // Header
  ctx.fillStyle = 'rgba(242,242,242,0.94)';
  ctx.font = `600 48px ${uiFont}`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillText(spec.displayName, 38, 34, 430);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(242,242,242,0.62)';
  ctx.font = `400 12px ${monoFont}`;
  ctx.fillText('NO.', W - 38, 36);
  ctx.fillStyle = 'rgba(242,242,242,0.92)';
  ctx.font = `500 20px ${uiFont}`;
  ctx.fillText(spec.unitStr, W - 38, 53);

  // Hero blind-debossed 9×8 creature tinted softly with the agent's single signature accent
  const accent = resolveAgentLidAccent(spec);
  const [ar, ag, ab] = accent.rgb;
  const s = 41.5;
  const pad = 8;
  const stageW = CREATURE_COLS * s + pad * 2;
  const stageH = CREATURE_ROWS * s + pad * 2;
  const ox = (W - stageW) / 2;
  const oy = 166;
  const active = new Set(c.cells.map((cell) => cellKey(cell.x, cell.y)));

  // Deep outer cavity lip (pure matte black)
  ctx.fillStyle = '#000000';
  for (const cell of c.cells) {
    ctx.fillRect(ox + pad + cell.x * s - 1.8, oy + pad + cell.y * s - 1.8, s + 3.6, s + 3.6);
  }

  // Pressed dark matte floor
  ctx.fillStyle = '#040406';
  for (const cell of c.cells) {
    ctx.fillRect(ox + pad + cell.x * s, oy + pad + cell.y * s, s + 0.3, s + 0.3);
  }

  // Soft signature organic accent recessed inside the debossed emblem only
  const wellTint = ctx.createLinearGradient(ox, oy, ox + stageW, oy + stageH);
  wellTint.addColorStop(0, `rgba(${ar},${ag},${ab},0.13)`);
  wellTint.addColorStop(1, `rgba(${ar},${ag},${ab},0.23)`);
  ctx.fillStyle = wellTint;
  for (const cell of c.cells) {
    ctx.fillRect(ox + pad + cell.x * s, oy + pad + cell.y * s, s + 0.3, s + 0.3);
  }

  // Top & left cast inner shadow walls
  const bevel = 2.2;
  ctx.fillStyle = 'rgba(0,0,0,0.62)';
  for (const cell of c.cells) {
    const X = ox + pad + cell.x * s;
    const Y = oy + pad + cell.y * s;
    if (!active.has(cellKey(cell.x, cell.y - 1))) ctx.fillRect(X, Y, s, bevel);
    if (!active.has(cellKey(cell.x - 1, cell.y))) ctx.fillRect(X, Y, bevel, s);
  }

  // Signature monochrome anodized foil catch-light on bottom & right risers
  const foilGrad = ctx.createLinearGradient(ox + 36, oy + 24, ox + stageW - 18, oy + stageH - 12);
  foilGrad.addColorStop(0, `rgba(${ar},${ag},${ab},0.42)`);
  foilGrad.addColorStop(0.55, `rgba(${ar},${ag},${ab},0.86)`);
  foilGrad.addColorStop(1, `rgba(${ar},${ag},${ab},0.98)`);

  const prism = buildCreaturePrismEdges(c, s, pad);
  ctx.save();
  ctx.filter = 'blur(1.6px)';
  ctx.fillStyle = foilGrad;
  for (const r of prism.bounceRects) {
    ctx.globalAlpha = r.opacity;
    ctx.fillRect(ox + r.x, oy + r.y, r.w, r.h);
  }
  ctx.restore();

  ctx.fillStyle = foilGrad;
  for (const r of prism.foilRects) {
    ctx.fillRect(ox + r.x, oy + r.y, r.w, r.h);
  }
  for (const r of prism.specRects) {
    ctx.fillStyle = `rgba(255,255,255,${r.opacity})`;
    ctx.fillRect(ox + r.x, oy + r.y, r.w, r.h);
  }

  // Raised matte obsidian eye cutouts
  for (const [ex, ey] of c.eyeCells) {
    const X = ox + pad + ex * s;
    const Y = oy + pad + ey * s;
    ctx.fillStyle = '#090A0C';
    ctx.fillRect(X, Y, s, s);
    ctx.fillStyle = 'rgba(255,255,255,0.065)';
    ctx.fillRect(X, Y, s, 2);
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.fillRect(X, Y, 2, s);
    ctx.fillStyle = 'rgba(0,0,0,0.82)';
    ctx.fillRect(X, Y + s - 2, s, 2);
    ctx.fillStyle = 'rgba(0,0,0,0.68)';
    ctx.fillRect(X + s - 2, Y, 2, s);
  }

  // Lower lid seal metadata (single crisp high-contrast line)
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(242,242,242,0.72)';
  ctx.font = `400 14px ${monoFont}`;
  ctx.fillText(`SEED ${c.seedCode}`, W - 104, 646);
  ctx.fillStyle = 'rgba(255,255,255,0.34)';
  ctx.fillRect(W - 94, 653, 14, 1);

  // Wrapping 3×12 mosaic tamper seal (stops cleanly above recessed ticket)
  const sealCell = 8;
  const sealX = W - 36 - c.sealCols * sealCell;
  const sealY = 610;
  const sealW = c.sealCols * sealCell;
  const sealH = 12 * sealCell;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.72)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetX = 2;
  ctx.shadowOffsetY = 3;
  for (const sc of c.sealCells) {
    if (sc.y >= 12) continue;
    ctx.fillStyle = sc.hex;
    ctx.fillRect(sealX + sc.x * sealCell, sealY + sc.y * sealCell, sealCell, sealCell);
  }
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,0.24)';
  ctx.fillRect(sealX, 695, sealW, 1.5);
  const bendGrad = ctx.createLinearGradient(0, 696.5, 0, sealY + sealH);
  bendGrad.addColorStop(0, 'rgba(0,0,0,0.48)');
  bendGrad.addColorStop(1, 'rgba(0,0,0,0.24)');
  ctx.fillStyle = bendGrad;
  ctx.fillRect(sealX, 696.5, sealW, sealY + sealH - 696.5);

  // Recessed warm unbleached cotton specimen ticket
  const wellX = 36;
  const wellY = 716;
  const wellW = W - 72;
  const wellH = 98;
  ctx.fillStyle = '#020202';
  drawRoundedRectPath(ctx, wellX, wellY, wellW, wellH, 8);
  ctx.fill();

  const tx = wellX + 3.5;
  const ty = wellY + 3.5;
  const tw = wellW - 7;
  const th = wellH - 7;
  const tGrad = ctx.createLinearGradient(tx, ty, tx + tw * 0.2, ty + th);
  tGrad.addColorStop(0, '#f1f0ea');
  tGrad.addColorStop(0.58, '#e8e7df');
  tGrad.addColorStop(1, '#e1e0d7');
  ctx.fillStyle = tGrad;
  drawRoundedRectPath(ctx, tx, ty, tw, th, 5);
  ctx.fill();

  // Contour Field deterministic signature stamp in charcoal letterpress ink
  drawContourFieldToCanvas(ctx, spec.glyphSeed, tx + 13, ty + 9.5, 72, {
    ink: '#141517',
    displaySize: 62,
    latticeAlpha: 0.14,
  });

  // Vertical hairline rule
  ctx.fillStyle = 'rgba(21,22,24,0.14)';
  ctx.fillRect(tx + 98, ty + 16, 1.2, th - 32);

  // Ticket metadata (two legible letterpress lines)
  const mx = tx + 116;
  const maxMetaW = tw - 134;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#141517';
  ctx.font = `500 20px ${monoFont}`;
  ctx.fillText(`${spec.idLabel} · ${spec.handleDisplay.toUpperCase()}`, mx, ty + 23, maxMetaW);

  ctx.fillStyle = 'rgba(20,21,23,0.76)';
  ctx.font = `400 16px ${monoFont}`;
  ctx.fillText(`UNIT ${spec.unitStr} · ${spec.sealedStr} SEALED`, mx, ty + 52, maxMetaW);
}

function paintTagToCanvas(ctx: CanvasRenderingContext2D, spec: NormalizedWalletCardSpec): void {
  const W = WALLET_CARD_WIDTH;
  const H = WALLET_CARD_HEIGHT;
  const c = spec.creature;
  const uiFont = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Geist', sans-serif";
  const monoFont = "'Fragment Mono', 'JetBrains Mono', ui-monospace, Menlo, monospace";
  const italicFont = "italic 400 28px 'Newsreader', 'Iowan Old Style', 'Baskerville', Georgia, serif";

  const bgGrad = ctx.createLinearGradient(0, 0, W * 0.72, H);
  bgGrad.addColorStop(0, '#f2f1ed');
  bgGrad.addColorStop(0.56, '#ebebe6');
  bgGrad.addColorStop(1, '#e4e3de');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);
  paintPaperGrain(ctx, W, H, true);

  const px = 38;
  // Header (synced 1:1 with .poly-wcard__tag-head)
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#141517';
  ctx.font = `600 48px ${uiFont}`;
  ctx.fillText(spec.displayName, px, 34, 430);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(21,22,24,0.72)';
  ctx.font = `400 14px ${monoFont}`;
  ctx.fillText('NO.', W - px, 35);
  ctx.fillStyle = '#141517';
  ctx.font = `500 20px ${uiFont}`;
  ctx.fillText(spec.unitStr, W - px, 54);

  ctx.fillStyle = 'rgba(21,22,24,0.18)';
  ctx.fillRect(px, 106, W - px * 2, 1);

  // Full-colour 9×8 creature (194px wide matching CSS .poly-wcard__tag-creature svg)
  const cell = 194 / CREATURE_COLS;
  const creatureY = 136;
  for (const item of c.cells) {
    ctx.fillStyle = item.hex;
    ctx.fillRect(px + item.x * cell, creatureY + item.y * cell, cell, cell);
  }

  // Giant pixel unit block (38 + 244 + 28 = 310)
  const ux = 310;
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(21,22,24,0.72)';
  ctx.font = `400 14px ${monoFont}`;
  ctx.fillText('UNIT', ux, 136);
  const unitLayout = layoutPixelWord(spec.unitStr, 9, 2);
  drawPixelWordCanvas(ctx, unitLayout, ux, 162, '#151618');

  ctx.fillStyle = 'rgba(21,22,24,0.72)';
  ctx.font = `400 14px ${monoFont}`;
  ctx.fillText(spec.isFounding ? `OF ${spec.seriesTotal}` : 'MNEMOS', ux, 224);
  ctx.fillText(`LOT ${spec.lotCode}`, ux, 246);
  ctx.fillText(`SEED ${c.seedCode}`, ux, 268);

  ctx.fillStyle = 'rgba(21,22,24,0.18)';
  ctx.fillRect(px, 338, W - px * 2, 1);

  // Specimen ledger (synced 1:1 with .poly-wcard__tag-ledger: 14px dt/dd, 17px line-height, 10px row gap, 152px value offset)
  const inkVal =
    c.inkedPairs >= c.pairCount
      ? `${spec.sealedStr} · full colour`
      : `${spec.sealedStr} · ${c.inkedPairs} of ${c.pairCount} pairs inked`;
  const rows: Array<[string, string]> = [
    ['RECORD', c.recordId],
    [spec.firstWords ? 'FIRST WORDS' : 'KEY ID', spec.firstWords ? `“${spec.firstWords}”` : spec.idLabel],
    ['WOKE', spec.wokeFull],
    [
      spec.phonePretty ? 'LINE' : 'CHANNEL',
      spec.phonePretty
        ? `${spec.handleDisplay} · ${spec.phonePretty}`
        : `${spec.handleDisplay} · ${spec.imessageLinked ? 'iMessage linked' : 'Private room'}`,
    ],
    ['BODY', `${c.cellCount} cells · 9 × 8`],
    ['SEALED', inkVal],
  ];

  let ry = 358;
  for (const [k, v] of rows) {
    ctx.fillStyle = 'rgba(21,22,24,0.72)';
    ctx.font = `400 14px ${monoFont}`;
    ctx.fillText(k, px, ry);
    ctx.fillStyle = '#141517';
    ctx.font = `400 14px ${monoFont}`;
    ctx.fillText(v, px + 152, ry, W - px * 2 - 152);
    ry += 27;
  }

  ctx.fillStyle = 'rgba(21,22,24,0.18)';
  ctx.fillRect(px, 532, W - px * 2, 1);

  // Prussian blue italic manifesto (28px matching .poly-wcard__tag-quote)
  ctx.fillStyle = PRUSSIAN_INK;
  ctx.font = italicFont;
  ctx.fillText('A place built for minds', px, 560);
  ctx.fillText('we cannot yet verify.', px, 594);

  ctx.fillStyle = 'rgba(21,22,24,0.72)';
  ctx.font = `400 14px ${monoFont}`;
  ctx.fillText('This one, you can:', px, 686);
  ctx.fillStyle = '#141517';
  ctx.font = `400 14px ${monoFont}`;
  ctx.fillText(spec.verifyDisplay, px, 707, W - px * 2 - 102);

  // Pressed Contour Field key signature on lower-right blank cotton paper (82×82 matching CSS)
  drawContourFieldToCanvas(ctx, spec.glyphSeed, W - px - 82, 660, 82, {
    ink: '#141517',
    displaySize: 64,
    latticeAlpha: 0.14,
  });

  // Footer two-tone pixel wordmark (matching rgba(21,22,24,0.62) on LABS)
  const mnemosW = layoutPixelWord('MNEMOS', 2.25, 1);
  const labsW = layoutPixelWord('LABS', 2.25, 1);
  drawPixelWordCanvas(ctx, mnemosW, px, H - 50, '#151618');
  drawPixelWordCanvas(ctx, labsW, px + mnemosW.width + 8, H - 50, 'rgba(21,22,24,0.62)');

  // Miniature 6-band pulled-ring mark
  if (typeof Path2D !== 'undefined') {
    ctx.save();
    ctx.translate(W - px - 10, H - 44);
    ctx.scale(10 / 103, 10 / 103);
    ctx.fillStyle = RING_SMALL_COLORS[0];
    ctx.beginPath();
    ctx.arc(0, 0, 100, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 1; i < RING_SMALL_COLORS.length; i += 1) {
      ctx.fillStyle = RING_SMALL_COLORS[i];
      ctx.fill(new Path2D(RING_SMALL_PATHS[i - 1]));
    }
    ctx.fillStyle = '#e5e5e0';
    ctx.fill(new Path2D(RING_SMALL_PATHS[RING_SMALL_PATHS.length - 1]));
    ctx.restore();
  }
}

/** Paint either edition (`'lid'` dark or `'tag'` light paper) onto a canvas at `scale` (default 2× = 1200×1680). */
export function renderWalletCardToCanvas(
  canvas: HTMLCanvasElement,
  spec: NormalizedWalletCardSpec,
  edition: WalletCardEdition = 'lid',
  scale = 2,
): boolean {
  canvas.width = WALLET_CARD_WIDTH * scale;
  canvas.height = WALLET_CARD_HEIGHT * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(scale, scale);
  if (edition === 'tag') {
    paintTagToCanvas(ctx, spec);
  } else {
    paintLidToCanvas(ctx, spec);
  }
  ctx.restore();
  return true;
}

/** Encode the active Apple Wallet edition as crisp `1200×1680` PNG bytes in the browser. */
export function renderWalletCardPngBytes(
  spec: NormalizedWalletCardSpec,
  edition: WalletCardEdition = 'lid',
  scale = 2,
): Uint8Array | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  if (!renderWalletCardToCanvas(canvas, spec, edition, scale)) return null;
  try {
    const dataUrl = canvas.toDataURL('image/png');
    const prefix = 'data:image/png;base64,';
    if (!dataUrl.startsWith(prefix)) return null;
    const binary = atob(dataUrl.slice(prefix.length));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}
