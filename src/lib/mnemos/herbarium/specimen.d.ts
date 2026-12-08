export interface RawHerbariumLink {
  li: number;
  s: number;
  t: number;
  rel: string;
  w: number;
  bornT: number;
}

export interface RawHerbariumCell {
  id: string;
  i: number;
  lesson: boolean;
  strength: number;
  stability: number;
  accessibility: number;
  accessCount: number;
  state: string;
  bornT: number;
  inc: RawHerbariumLink[];
  links: number;
}

export interface RawHerbariumModel {
  cells: RawHerbariumCell[];
  index: Map<string, number>;
}

export interface RawHerbariumSpine {
  li: number;
  rel: string;
  w: number;
  bornT: number;
  other: number;
  out: boolean;
}

export interface RawHerbariumSlot extends RawHerbariumSpine {
  ang: number;
}

export interface RawHerbariumThread {
  len: number;
  bend: number;
  ph: number;
  sp: number;
}

export interface RawHerbariumSpec {
  model: RawHerbariumModel | null;
  i: number;
  c: RawHerbariumCell;
  seed: number;
  round: boolean;
  strength: number;
  stab: number;
  reach: number;
  rings: number;
  dormant: boolean;
  spines: RawHerbariumSpine[];
  dots: Float32Array;
  core: Float32Array;
  thread: RawHerbariumThread[];
  wall: Path2D;
}

export interface RawHerbariumAnchor {
  x: number;
  y: number;
  a: number;
}

export const TIP: number;
export function hash(str: string): number;
export function rng(seed: number): () => number;
export function ease(x: number): number;
export function rgba(c: number[], a: number): string;
export function makeSpec(model: RawHerbariumModel, i: number): RawHerbariumSpec;
export function specFromCell(
  c: RawHerbariumCell,
  spines: RawHerbariumSpine[],
): RawHerbariumSpec;
export function wallR(spec: Pick<RawHerbariumSpec, 'round'>, ang: number): number;
export function slotSpines(
  spec: RawHerbariumSpec,
  bearings?: Record<number, number>,
): RawHerbariumSlot[];
export function spineLen(s: Pick<RawHerbariumSpine, 'w'>, R: number): number;
export function anchor(
  spec: RawHerbariumSpec,
  slot: RawHerbariumSlot,
  o: { x: number; y: number; R: number; rot: number },
): RawHerbariumAnchor;
export function drawCorona(
  ctx: CanvasRenderingContext2D,
  spec: RawHerbariumSpec,
  o: {
    x: number;
    y: number;
    R: number;
    rot: number;
    ink: number[];
    alpha?: number;
    t?: number;
    grow?: number;
    lean?: { x: number; y: number; k: number } | null;
  },
): void;
export function drawSpines(
  ctx: CanvasRenderingContext2D,
  spec: RawHerbariumSpec,
  slots: RawHerbariumSlot[],
  o: {
    x: number;
    y: number;
    R: number;
    rot: number;
    ink: number[];
    alpha?: number;
    spineK?: ((s: RawHerbariumSlot) => number) | null;
    signalLi?: number | null;
    signal?: string | null;
  },
): void;
export function drawBody(
  ctx: CanvasRenderingContext2D,
  spec: RawHerbariumSpec,
  o: {
    x: number;
    y: number;
    R: number;
    rot: number;
    ink: number[];
    paper: string;
    alpha?: number;
    grow?: number;
    signal?: string | null;
    live?: boolean;
    glow?: boolean;
  },
): void;
export function drawSpecimen(
  ctx: CanvasRenderingContext2D,
  spec: RawHerbariumSpec,
  slots: RawHerbariumSlot[],
  o: Record<string, unknown>,
): void;
export function drawStalk(
  ctx: CanvasRenderingContext2D,
  from: RawHerbariumAnchor,
  to: RawHerbariumAnchor,
  o: Record<string, unknown>,
): { c1: { x: number; y: number }; c2: { x: number; y: number } } | undefined;
