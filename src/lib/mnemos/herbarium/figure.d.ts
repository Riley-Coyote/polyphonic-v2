import type {
  RawHerbariumAnchor,
  RawHerbariumLink,
  RawHerbariumModel,
  RawHerbariumSlot,
  RawHerbariumSpec,
} from './specimen.js';

export interface RawHerbariumFamilyPair {
  pi: number;
  a: number;
  b: number;
  link: RawHerbariumLink;
}

export interface RawHerbariumFamily {
  nodes: number[];
  pairs: RawHerbariumFamilyPair[];
  gen: Map<number, number>;
  depth: number;
}

export interface RawHerbariumNodeLayout {
  n: number;
  spec: RawHerbariumSpec;
  g: number;
  x: number;
  y: number;
  R: number;
  rot: number;
  slots: RawHerbariumSlot[];
}

export interface RawHerbariumStalk {
  p: RawHerbariumFamilyPair;
  A: RawHerbariumNodeLayout;
  B: RawHerbariumNodeLayout;
  from: RawHerbariumAnchor;
  to: RawHerbariumAnchor;
  skip: boolean;
  ctrl: number | null;
}

export interface RawHerbariumBox {
  w: number;
  h: number;
  x0?: number;
}

export interface RawHerbariumFigure {
  family: RawHerbariumFamily;
  nodes: Map<number, RawHerbariumNodeLayout>;
  stalks: RawHerbariumStalk[];
  K: number;
  box: RawHerbariumBox;
  G: number;
  cols: number[][];
  vertical: boolean;
}

export interface RawDrawFamilyOptions {
  ink: number[];
  paper: string;
  signal: string;
  t?: number;
  progress?: number;
  lean?: { x: number; y: number; k: number } | null;
  hover?: number | null;
  hoverSpine?: { n: number; li: number } | null;
}

export interface RawPickResult {
  spine: {
    n: number;
    li: number;
    s: RawHerbariumSlot;
    x: number;
    y: number;
  } | null;
  body: number | null;
}

export function composeFamily(
  model: RawHerbariumModel,
  family: RawHerbariumFamily,
  box: RawHerbariumBox,
  options?: { kMax?: number; pad?: number; dir?: 'h' | 'v' },
): RawHerbariumFigure;

export function drawFamily(
  ctx: CanvasRenderingContext2D,
  fig: RawHerbariumFigure,
  options: RawDrawFamilyOptions,
): void;

export function pickFamily(
  fig: RawHerbariumFigure,
  px: number,
  py: number,
): RawPickResult;
