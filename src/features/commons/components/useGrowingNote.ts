import { useLayoutEffect, type RefObject } from 'react';

// An inbox, a lightbox and the page can each own a scroll view. Keep the
// active composer inside its own viewport without moving the page behind it.
function scrollParent(field: HTMLElement) {
  for (let el = field.parentElement; el; el = el.parentElement) {
    if (/^(auto|scroll|overlay)$/.test(getComputedStyle(el).overflowY)) return el;
  }
}

function fit(field: HTMLTextAreaElement) {
  if (window.CSS?.supports?.('field-sizing', 'content')) return;
  field.style.height = 'auto';
  field.style.height = field.scrollHeight + 'px';
}

/** Pair with rows={1}, field-sizing: content and a CSS max-height. */
export function useGrowingNote(ref: RefObject<HTMLTextAreaElement>, value: string, visible = true) {
  useLayoutEffect(() => {
    if (visible && ref.current) fit(ref.current);
  }, [ref, value, visible]);

  useLayoutEffect(() => {
    const field = ref.current;
    if (!visible || !field) return;
    const page = scrollParent(field);
    const viewport = window.visualViewport;
    let width = field.clientWidth;
    const follow = () => {
      if (field.clientWidth !== width) {
        width = field.clientWidth;
        fit(field);
      }
      if (!page || !field.value || field !== document.activeElement) return;
      const bottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
      const edge = Math.min(page.getBoundingClientRect().bottom, bottom);
      const hidden = field.getBoundingClientRect().bottom + 16 - edge;
      if (hidden > 0) page.scrollTop += Math.ceil(hidden);
    };
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(follow);
    observer?.observe(field);
    viewport?.addEventListener('resize', follow);
    return () => {
      observer?.disconnect();
      viewport?.removeEventListener('resize', follow);
    };
  }, [ref, visible]);
}
