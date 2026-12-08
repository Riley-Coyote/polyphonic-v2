/**
 * Compact single-cell memory shape mapper for `MemoryDrawing`
 * (ported from Polyphonic Desktop `features/mnemos/mind/drawingShape.ts`).
 */
import type { NotebookMemory } from './types';
import { plural } from './words';

export type HerbariumLink = {
  li: number;
  s: number;
  t: number;
  rel: string;
  w: number;
  bornT: number;
};

export type HerbariumCell = {
  id: string;
  i: number;
  lesson: boolean;
  strength: number;
  stability: number;
  accessibility: number;
  accessCount: number;
  state: string;
  bornT: number;
  /** Links with the other endpoint represented as `-1` (standalone cell). */
  inc: HerbariumLink[];
  links: number;
};

/** Strongest spine cap matching `mnemos/companion/page/shared/specimens.js`. */
export const MOST_SPINES = 64;

/** Converts one standalone `NotebookMemory` into the cell record read by `specimen.js`. */
export function cellOfMemory(memory: NotebookMemory): HerbariumCell {
  const inc: HerbariumLink[] = (memory.ties ?? []).map(
    ([, rel, w, born, , out], k) => ({
      li: k + 1,
      s: out === 1 ? 0 : -1,
      t: out === 1 ? -1 : 0,
      rel,
      w,
      bornT: born ? Date.parse(born) : Number.NaN,
    }),
  );
  const links = inc.length;
  const strongest =
    links > MOST_SPINES
      ? inc
          .slice()
          .sort(
            (a, b) =>
              Number(b.rel === 'distilled_into') -
                Number(a.rel === 'distilled_into') || b.w - a.w,
          )
          .slice(0, MOST_SPINES)
      : inc;
  return {
    id: memory.id,
    i: 0,
    lesson: memory.lesson === true,
    strength: memory.strength ?? 0.5,
    stability: memory.stability ?? 0.5,
    accessibility: memory.acc ?? 0,
    accessCount: memory.recalls ?? 0,
    state: memory.state,
    bornT: memory.born ? Date.parse(memory.born) : Number.NaN,
    inc: strongest,
    links,
  };
}

/** Accessible alt description for a single drawn memory specimen. */
export function drawingWords(memory: NotebookMemory): string {
  const cell = cellOfMemory(memory);
  const parts = [cell.lesson ? 'A lesson' : 'An experience'];
  parts.push(
    cell.links ? `with ${plural(cell.links, 'link')}` : 'tied to nothing yet',
  );
  if (cell.accessCount > 0)
    parts.push(`come back ${plural(cell.accessCount, 'time')}`);
  if (memory.state === 'dormant') parts.push('gone quiet');
  return parts.join(', ');
}

/** First non-empty line, untrimmed by length (for quiet rest/hover lines). */
export function drawingFirstLine(text: string): string {
  return (
    (text || '')
      .split('\n')
      .map((line) => line.trim())
      .find(Boolean) ?? ''
  );
}
