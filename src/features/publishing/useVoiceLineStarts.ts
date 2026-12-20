import { useLayoutEffect, type DependencyList, type RefObject } from 'react';

/**
 * Mirrors Commons' `useLineStarts` for `.ch-voice` / `.ch-voice-part` lines while
 * safely guarding `ResizeObserver` so SSR and jsdom environments never throw.
 * Any `.ch-voice-part` that wraps onto a new line gets `data-line-start`, suppressing
 * its leading `·` separator cleanly.
 */
export function useVoiceLineStarts(
  box: RefObject<HTMLElement | null>,
  deps: DependencyList,
) {
  useLayoutEffect(() => {
    const root = box.current;
    if (!root) return;

    const mark = () => {
      const first = root.firstElementChild;
      if (!first) return;
      const { left, top } = first.getBoundingClientRect();
      for (const part of root.querySelectorAll<HTMLElement>('.ch-voice-part')) {
        const at = part.getBoundingClientRect();
        // When bounding rects are unlaid-out (e.g. jsdom returns all zeros), keep the dot.
        const hasLayout = at.width > 0 || at.height > 0;
        const wrapped = hasLayout && at.top - top >= 1;
        const starts = wrapped && at.left - left < 1;
        if (starts !== part.hasAttribute('data-line-start')) {
          part.toggleAttribute('data-line-start', starts);
        }
        if (wrapped !== part.hasAttribute('data-wrapped')) {
          part.toggleAttribute('data-wrapped', wrapped);
        }
      }
    };

    mark();

    if (typeof ResizeObserver !== 'undefined') {
      const watch = new ResizeObserver(mark);
      watch.observe(root);
      return () => watch.disconnect();
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', mark);
      return () => window.removeEventListener('resize', mark);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- caller specifies dynamic voice line dependencies
  }, deps);
}
