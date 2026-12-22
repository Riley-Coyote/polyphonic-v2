import { useCallback, useRef } from 'react';

/**
 * One mark that slides to whichever option is chosen (a segmented control's
 * thumb, the line under a row of tabs) instead of each option lighting its
 * own. Put the returned ref on the container. It finds the chosen option with
 * `selector`, writes where it sits to `--mark-x` and `--mark-w`, and marks the
 * container `data-mark`: "set" while the mark is first drawn in place, "live"
 * from the next frame, so it only ever moves between two real positions. The
 * stylesheet draws and moves the mark (shell-motion.css) and positions the
 * containers it knows, which offsetLeft needs.
 */
export function useSlidingMark<T extends HTMLElement>(selector: string) {
  const stop = useRef<(() => void) | null>(null);

  return useCallback(
    (node: T | null) => {
      stop.current?.();
      stop.current = null;
      if (!node) return;

      let watched: HTMLElement | null = null;
      let frame = 0;
      const sizes = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => place()) : null;

      function place() {
        if (!node) return;
        const chosen = node.querySelector<HTMLElement>(selector);
        if (chosen !== watched) {
          if (watched) sizes?.unobserve(watched);
          if (chosen) sizes?.observe(chosen);
          watched = chosen;
        }
        if (!chosen) {
          delete node.dataset.mark;
          return;
        }
        const first = !node.dataset.mark;
        if (first) node.dataset.mark = 'set';
        node.style.setProperty('--mark-x', `${chosen.offsetLeft}px`);
        node.style.setProperty('--mark-w', `${chosen.offsetWidth}px`);
        if (first) {
          // Lay the mark down where it belongs before anything may move it.
          void node.offsetWidth;
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(() => {
            if (node.dataset.mark === 'set') node.dataset.mark = 'live';
          });
        }
      }

      place();
      sizes?.observe(node);
      const changes = new MutationObserver(place);
      changes.observe(node, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['aria-checked', 'aria-pressed', 'aria-selected'],
      });
      stop.current = () => {
        cancelAnimationFrame(frame);
        changes.disconnect();
        sizes?.disconnect();
      };
    },
    [selector],
  );
}
