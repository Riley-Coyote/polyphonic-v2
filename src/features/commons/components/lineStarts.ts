import { useLayoutEffect, type DependencyList, type RefObject } from 'react';

/**
 * A line of parts joined by a drawn "·" (a credit, the voice line) may wrap, and a wrapped line never begins with
 * the dot. Each part that now starts a line gets `data-line-start`, and its stylesheet stops drawing that part's dot.
 * The dot sits in the gap outside the part's own box, so marking a part never moves anything or changes the wrap.
 * A part below the first line also gets `data-wrapped`, for anything that must know it no longer shares that line.
 *
 * `parts` selects the parts to mark inside `box`. A line starts where the box's first part starts.
 */
export function useLineStarts(box: RefObject<HTMLElement>, parts: string, deps: DependencyList) {
  useLayoutEffect(() => {
    const root = box.current;
    if (!root) return;
    const mark = () => {
      const first = root.firstElementChild;
      if (!first) return;
      const { left, top } = first.getBoundingClientRect();
      const nodes = Array.from(root.querySelectorAll<HTMLElement>(parts));
      const measurements = nodes.map((part) => {
        const at = part.getBoundingClientRect();
        return {
          part,
          starts: at.left - left < 1,
          wrapped: at.top - top >= 1,
        };
      });
      for (const { part, starts, wrapped } of measurements) {
        if (starts !== part.hasAttribute('data-line-start')) part.toggleAttribute('data-line-start', starts);
        if (wrapped !== part.hasAttribute('data-wrapped')) part.toggleAttribute('data-wrapped', wrapped);
      }
    };
    mark();
    // A wrap changes the box's height, whether the window or the words changed.
    const watch = new ResizeObserver(mark);
    watch.observe(root);
    return () => watch.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the caller names what changes its parts
  }, deps);
}
