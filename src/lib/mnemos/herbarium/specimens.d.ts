import type { RawHerbariumFamily } from './figure.js';
import type { RawHerbariumModel } from './specimen.js';

export function herbariumOf(
  mems: ReadonlyArray<{
    id: string;
    lesson?: boolean;
    strength?: number;
    stability?: number;
    acc?: number;
    recalls?: number;
    state: string;
    born: string | null;
    ties?: ReadonlyArray<readonly [string, string, number, string | null, string, 0 | 1]>;
  }>,
): RawHerbariumModel;

export function lifeOf(
  model: RawHerbariumModel,
  i: number,
): RawHerbariumFamily;

export function lifeWords(
  model: RawHerbariumModel,
  i: number,
  life: RawHerbariumFamily,
): string;

export function mountLife(
  canvas: HTMLCanvasElement,
  model: RawHerbariumModel,
  i: number,
  options?: {
    open?: (id: string) => void;
    again?: boolean;
    instant?: boolean;
  },
): void;
