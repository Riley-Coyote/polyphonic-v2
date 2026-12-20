import { describe, expect, it } from 'vitest';
import {
  adjustBox,
  cornerToward,
  corners,
  fitBox,
  nearestCorner,
  resizedPlacement,
  resizeEdges,
} from '@/components/guide/windowGeometry';

const area = { x: 52, y: 44, width: 1200, height: 800 };
const box = { x: 510, y: 410, width: 354, height: 300 };

describe('floating Polyphonic Guide and agent chat', () => {
  it('can travel over the sidebar without crossing the icon rail, app bar or far edges', () => {
    expect(adjustBox(box, area, 'move', -920, -530)).toEqual({ ...box, x: 52, y: 44 });
    expect(adjustBox(box, area, 'move', 1800, 970)).toEqual({ ...box, x: 898, y: 544 });
    expect(adjustBox(box, area, 'move', -13, 3)).toEqual({ ...box, x: 497, y: 413 });
  });

  it.each(resizeEdges)('moves only the %s edge or corner', (edge) => {
    const next = adjustBox(box, area, edge, 28, -33);
    expect(next.x).toBe(edge.includes('w') ? 538 : 510);
    expect(next.y).toBe(edge.includes('n') ? 377 : 410);
    expect(next.x + next.width).toBe(edge.includes('e') ? 892 : 864);
    expect(next.y + next.height).toBe(edge.includes('s') ? 677 : 710);
  });

  it('holds the opposite corner still at both size limits', () => {
    expect(adjustBox(box, area, 'nw', -1000, -1000)).toEqual({ x: 52, y: 44, width: 812, height: 666 });
    expect(adjustBox(box, area, 'nw', 1000, 1000)).toEqual({ x: 592, y: 478, width: 272, height: 232 });
    expect(adjustBox(box, area, 'se', -1000, -1000)).toEqual({ ...box, width: 272, height: 232 });
    expect(adjustBox(box, area, 'se', 1000, 1000)).toEqual({ ...box, width: 742, height: 434 });
  });

  it.each([
    ['nw', 474, 293, 52, 44],
    ['ne', 476, 293, 898, 44],
    ['sw', 474, 295, 52, 544],
    ['se', 476, 295, 898, 544],
  ] as const)(
    'settles in %s once the window center crosses the halfway point',
    (corner, x, y, pinX, pinY) => {
      const dropped = { ...box, x, y };
      expect(nearestCorner(dropped, area, 'se')).toBe(corner);
      expect(fitBox(corner, dropped, area)).toEqual({ ...box, x: pinX, y: pinY });
    },
  );

  it.each(corners)(
    'keeps %s through ties, temporary constraints and resizing from every handle',
    (corner) => {
      expect(nearestCorner({ ...box, x: 475, y: 294 }, area, corner)).toBe(corner);
      expect(nearestCorner(area, area, corner)).toBe(corner);
      const pinned = fitBox(corner, box, area);
      for (const edge of resizeEdges) {
        const resized = adjustBox(
          pinned,
          area,
          edge,
          edge.includes('w') ? 32 : -32,
          edge.includes('n') ? 20 : -20,
        );
        const next = fitBox(corner, resized, area);
        expect(next.width).toBe(resized.width);
        expect(next.height).toBe(resized.height);
        expect(corner.endsWith('w') ? next.x : next.x + next.width).toBe(corner.endsWith('w') ? 52 : 1252);
        expect(corner.startsWith('n') ? next.y : next.y + next.height).toBe(
          corner.startsWith('n') ? 44 : 844,
        );
      }
    },
  );

  it('moves directly between neighboring corners with the arrow keys', () => {
    expect(cornerToward('se', -16, 0)).toBe('sw');
    expect(cornerToward('sw', 0, -16)).toBe('nw');
    expect(cornerToward('nw', 16, 0)).toBe('ne');
    expect(cornerToward('ne', 0, 16)).toBe('se');
    expect(cornerToward('se', 0, 16)).toBe('se');
  });

  it('keeps a preferred height during a width change with the keyboard open', () => {
    const saved = { corner: 'ne', size: { width: 350, height: 460 } } as const;
    const short = { ...area, height: 200 };
    const start = fitBox(saved.corner, saved.size, short);
    const next = adjustBox(start, short, 'w', 24, 0);
    const resized = resizedPlacement(saved, start, next);
    expect(resized).toEqual({ corner: 'ne', size: { width: 326, height: 460 } });
    expect(fitBox(resized.corner, resized.size, short)).toEqual(next);
    expect(fitBox(resized.corner, resized.size, area)).toEqual({ x: 926, y: 44, width: 326, height: 460 });
  });

  it('clamps temporarily when the keyboard or a narrower workspace leaves less room', () => {
    expect(fitBox('se', box, { x: 8, y: 58, width: 370, height: 320 })).toEqual({
      ...box,
      x: 24,
      y: 78,
    });
    const tiny = { x: 8, y: 58, width: 262, height: 187 };
    expect(fitBox('se', box, tiny)).toEqual(tiny);
    expect(adjustBox(tiny, tiny, 'nw', 18, 27)).toEqual(tiny);
    expect(fitBox('se', box, area)).toEqual({ ...box, x: 898, y: 544 });
  });
});
