import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { hasOpenOverlay } from '../overlays';
import type { CommonsPost } from '../types';
import { isIdeaMap } from './ideas';
import { isSampleReader, paperSections } from './model';

export function jump(target: HTMLElement | undefined | null) {
  if (!target) return;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'start' });
}

function outline(post: CommonsPost) {
  const { article } = post.edition;
  return [
    { id: 'opening', heading: 'Title' },
    ...(article.kind === 'paper' && article.abstract ? [{ id: 'abstract', heading: 'Abstract' }] : []),
    ...(article.figure ? [{ id: 'figure-1', heading: 'Figure 1' }] : []),
    ...paperSections(post.body)
      .filter((s) => s.heading || article.figure)
      .map(({ id, heading }) => ({ id, heading: heading || 'Opening paragraphs' })),
    ...((article.references ?? []).length ? [{ id: 'references', heading: 'References' }] : []),
    { id: 'idea-trail', heading: isSampleReader(post) ? 'More to read' : 'Idea trail' },
  ];
}

// The member shell owns the scroll view. Public links use the guest scroll view.
export function scrollView(el: HTMLElement | null | undefined) {
  return el?.closest<HTMLElement>('.ch-main') ?? el?.closest<HTMLElement>('.pc-scroll') ?? null;
}

// A figure a reply sends you to lands with its top a third of the way down the free reading height,
// clear of the toolbar's rule; one too tall for that rises only as far as it must to fit. `floor` is
// where the free height ends when something (a lowered sheet) will cover the bottom of the page.
export function bringFigure(destination: HTMLElement, floor?: number) {
  const figure = destination.querySelector<HTMLElement>('.cl-figure');
  const view = scrollView(destination);
  if (!figure || !view) return jump(destination);
  destination.focus({ preventScroll: true });
  const frame = view.getBoundingClientRect();
  const ceiling = view.querySelector('.cl-reading-bar')?.getBoundingClientRect().bottom ?? frame.top;
  const bottom = Math.min(floor ?? frame.bottom, frame.bottom);
  const box = figure.getBoundingClientRect();
  const clear = 24;
  const top = Math.max(ceiling + clear, Math.min(ceiling + (bottom - ceiling) / 3, bottom - clear - box.height));
  view.scrollTop += box.top - top;
}

// Following an inline citation is an explicit request to see the source.
// Leave the pinned window alone when the page can do the moving. A tall
// data table may follow the chart, but only the plot needs to fit at once.
// A sheet on its way to a new height passes the top it will settle at.
export function revealCitation(target: HTMLElement, minimize: () => void, sheetTop?: number) {
  const view = scrollView(target);
  const panel = document.getElementById('commons-agent-chat');
  if (!view || !panel || panel.hidden || panel.inert) return;
  const frame = view.getBoundingClientRect();
  const bar = view.querySelector('.cl-reading-bar')?.getBoundingClientRect().bottom ?? frame.top;
  const chat =
    sheetTop === undefined
      ? panel.getBoundingClientRect()
      : { left: frame.left, right: frame.right, top: sheetTop, bottom: frame.bottom };
  const content = target.querySelector('.cl-chart') ?? target;
  const source = content.getBoundingClientRect();
  const gap = 10;
  if (
    source.left < chat.right &&
    source.right > chat.left &&
    source.top < chat.bottom + gap &&
    source.bottom > chat.top - gap
  ) {
    const above = chat.top - bar;
    const below = frame.bottom - chat.bottom;
    const top = above > below ? chat.top - gap - source.height : chat.bottom + gap;
    const next = view.scrollTop + source.top - top;
    if (
      Math.max(above, below) >= source.height + 2 * gap &&
      next >= 0 &&
      next <= view.scrollHeight - view.clientHeight
    ) {
      view.scrollTop = next;
    } else {
      minimize();
      target.focus({ preventScroll: true });
    }
  }
  // A figure revealed below a top pin can sit far below the usual outline
  // threshold. Keep both the outline and the next question on that source
  // until the reader scrolls, including when the chat gets focus again.
  const box = content.getBoundingClientRect();
  view.dispatchEvent(new CustomEvent('readingcitation', { detail: box.top - frame.top + box.height / 2 }));
}

// The figure a reply sends you to catches the light for a moment, so you can tell where you were
// sent. The light itself lives in reading.css; this only lets it play again.
const litFigures = new WeakMap<HTMLElement, () => void>();
export function lightFigure(destination: HTMLElement) {
  const figure = destination.querySelector<HTMLElement>('.cl-figure');
  if (!figure) return;
  litFigures.get(figure)?.();
  delete figure.dataset.lit;
  void figure.offsetWidth;
  figure.dataset.lit = '';
  // With reduced motion the mark is a still outline, held for a second.
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const timer = still ? window.setTimeout(() => settle(), 1000) : undefined;
  function settle(event?: AnimationEvent) {
    if (event && event.target !== figure) return;
    window.clearTimeout(timer);
    delete figure.dataset.lit;
    figure.removeEventListener('animationend', settle);
    litFigures.delete(figure);
  }
  if (!still) figure.addEventListener('animationend', settle);
  litFigures.set(figure, () => {
    window.clearTimeout(timer);
    figure.removeEventListener('animationend', settle);
  });
}

// Like the Library, retain only reading coordinates for a bounded set of
// browser history entries. Never retain the contents of a post or draft.
const places = new Map<string, { top: number; focus: boolean }>();

export function hasReadingPosition(key: string, postId: string) {
  return places.has(key + '/' + postId);
}

function rememberPlace(slot: string, view: HTMLElement, focus: boolean) {
  places.set(slot, { top: view.scrollTop, focus });
  if (places.size > 64) places.delete(places.keys().next().value);
}

// A pasted fragment can change without loading a new document. BrowserRouter
// uses the same default key for these native entries. Separate their anchors.
export function useReadingEntry() {
  const { key, hash } = useLocation();
  return { hash, key: key === 'default' && /^#[-\w/]{1,96}$/.test(hash) ? key + hash : key };
}

// Follow the larger visible part of the text column. A window parked in
// either margin doesn't change the reading point at all.
function visibleColumn(view: HTMLElement, reader: HTMLElement, header: number, panel?: HTMLElement) {
  const full = { top: header, bottom: view.clientHeight };
  if (!panel || panel.hidden) return full;
  const chat = panel.getBoundingClientRect();
  const paper = reader.getBoundingClientRect();
  const center = paper.left + paper.width / 2;
  if (chat.left > center || chat.right < center || !chat.height) return full;
  const origin = view.getBoundingClientRect().top;
  const above = chat.top - origin;
  const below = chat.bottom - origin;
  if (above >= full.bottom || below <= header) return full;
  if (above - header < full.bottom - below) return { top: below, bottom: full.bottom };
  return { top: header, bottom: Math.max(header, above) };
}

export function useReadingPosition(post: CommonsPost, cite: boolean, paired = false) {
  const { key, hash } = useReadingEntry();
  const slot = key + '/' + post.id;
  const bar = useRef<HTMLDivElement>(null);
  const items = useMemo(() => outline(post), [post]);
  const [focus, setFocus] = useState(() => places.get(slot)?.focus ?? false);
  const citation = useRef<{ top: number; line: number }>();

  useLayoutEffect(() => {
    citation.current = undefined;
    const header = bar.current;
    const view = scrollView(header);
    if (!header || !view) return;
    const previous = places.get(slot);
    let frame: number;
    // A fresh section URL takes precedence over the initial shell position.
    // On Back, the reader may have carried on past the linked passage.
    if (previous) {
      // The plot chooses its compact geometry at layout time. Restore after
      // that change so scroll anchoring does not move the reader a second time.
      frame = requestAnimationFrame(() => {
        view.scrollTop = previous.top;
      });
    } else if (isIdeaMap(hash)) {
      frame = requestAnimationFrame(() => jump(document.getElementById('idea-trail')));
    } else if (/^#figure-1-[1-9]\d{0,2}-[1-9]\d?$/.test(hash)) {
      frame = requestAnimationFrame(() => jump(document.getElementById('figure-1')));
    } else if (/^#(opening|abstract|section-\d+|figure-1|references|idea-trail|ref-\d+)$/.test(hash))
      frame = requestAnimationFrame(() => jump(document.getElementById(hash.slice(1))));
    else if (!view.classList.contains('ch-main')) view.scrollTop = 0;
    const remember = () => rememberPlace(slot, view, header.hasAttribute('data-focus'));
    view.addEventListener('scroll', remember, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      view.removeEventListener('scroll', remember);
    };
  }, [slot, hash]);
  const [current, setCurrent] = useState(0);
  const [readingAt, setReadingAt] = useState(0);
  const readingLine = useRef(0);
  // Resolve a typesetter offset on Send. No DOM text, draft or private notes
  // are collected. The caller can only match it to the approved edition.
  const paragraphAt = useCallback(() => {
    const header = bar.current;
    const view = header && scrollView(header);
    const reader = header?.parentElement?.querySelector<HTMLElement>('.cl-reader');
    if (!view || !reader || (!view.scrollTop && !citation.current)) return;
    const line = view.getBoundingClientRect().top + (citation.current?.line ?? readingLine.current);
    for (const node of reader.querySelectorAll<HTMLElement>(
      '.cl-section [data-passage], .cl-formula[data-start]',
    )) {
      const rect = node.getBoundingClientRect();
      if (rect.top > line) break;
      if (rect.bottom >= line) return Number(node.dataset.passage ?? node.dataset.start);
    }
  }, []);
  useLayoutEffect(() => {
    const header = bar.current;
    const view = header && scrollView(header);
    const reader = header?.parentElement?.querySelector<HTMLElement>('.cl-reader');
    if (!header || !view || !reader) return;
    const panel = paired ? document.getElementById('commons-agent-chat') : null;
    const anchors = items.map(({ id }) => document.getElementById(id));
    let positions: number[] = [];
    let end = 0;
    let threshold = 0;
    let measuredWidth = 0;
    let measuredHeight = 0;
    let aligned: HTMLElement | undefined;
    const atSection = (element: HTMLElement) =>
      element === document.activeElement ||
      (element.id === 'idea-trail' && element.closest('.cl-trail')?.contains(document.activeElement));
    // A Contents choice moves focus before the browser delivers its first
    // scroll event. Preserve a jump even when rotation wins that race.
    const onFocus = (event: FocusEvent) => {
      if (anchors.includes(event.target as HTMLElement)) aligned = event.target as HTMLElement;
    };
    function update() {
      const y = Math.max(0, view.scrollTop);
      if (citation.current && Math.abs(citation.current.top - y) > 1) citation.current = undefined;
      const line = citation.current?.line;
      const progress = Math.min(1, y / Math.max(end - view.clientHeight, 1));
      header.style.setProperty('--read', String(progress));
      let low = 0,
        high = positions.length;
      while (low + 1 < high) {
        const mid = (high + low) >> 1;
        if (positions[mid] <= y + (line ?? threshold)) low = mid;
        else high = mid;
      }
      // Keep a jump aligned through rotation or text reflow, only until
      // the reader moves away. Scroll anchoring may run before a resize.
      if (view.clientWidth === measuredWidth && reader.offsetHeight === measuredHeight) {
        const here = anchors[low];
        const scrollPad = parseFloat(getComputedStyle(view).scrollPaddingTop) || 0;
        const scrollMargin = here ? parseFloat(getComputedStyle(here).scrollMarginTop) || 0 : 0;
        aligned =
          here &&
          atSection(here) &&
          Math.abs(positions[low] - y - (scrollMargin + scrollPad)) < 2
            ? here
            : undefined;
      }
      setCurrent(low);
      // A revealed quotation sits in the middle of the reading column.
      // Keep the outline at the top edge, but discuss the text in view.
      let middle = low;
      if (y > 0 && !aligned && line == null) {
        while (middle + 1 < positions.length && positions[middle + 1] <= y + readingLine.current) middle++;
      }
      setReadingAt(middle);
      header.toggleAttribute('data-scrolled', y > (positions[0] ?? 0) + 95);
    }
    function onCitation(event: CustomEvent<number>) {
      citation.current = { top: view.scrollTop, line: event.detail };
      update(); // An abstract can already be visible at the start of a paper.
    }
    function locateWindow() {
      const visible = visibleColumn(view, reader, header.offsetHeight, panel);
      threshold = header.offsetHeight + Math.min(90, visible.bottom * 0.15);
      readingLine.current = Math.max(threshold, (visible.top + visible.bottom) / 2);
      update();
    }
    function measure() {
      if (aligned && atSection(aligned) && header.offsetHeight) {
        aligned.scrollIntoView({ block: 'start' });
      }
      measuredWidth = view.clientWidth;
      measuredHeight = reader.offsetHeight;
      const zero = view.getBoundingClientRect().top - view.scrollTop;
      positions = anchors.map((el) => (el ? el.getBoundingClientRect().top - zero : 0));
      end = reader.getBoundingClientRect().bottom - zero;
      locateWindow();
    }
    const observer = new ResizeObserver((entries) => {
      if (entries.some((entry) => entry.target !== panel)) measure();
      else if (!panel.hasAttribute('data-adjusting')) locateWindow();
    });
    observer.observe(view);
    if (panel) observer.observe(panel);
    panel?.addEventListener('guidewindowchange', locateWindow);
    observer.observe(reader);
    observer.observe(header);
    if (anchors[0]) observer.observe(anchors[0]);
    measure();
    view.addEventListener('readingcitation', onCitation);
    view.addEventListener('focusin', onFocus);
    view.addEventListener('scroll', update, { passive: true });
    return () => {
      view.removeEventListener('readingcitation', onCitation);
      observer.disconnect();
      panel?.removeEventListener('guidewindowchange', locateWindow);
      view.removeEventListener('focusin', onFocus);
      view.removeEventListener('scroll', update);
    };
  }, [items, paired]);
  useLayoutEffect(() => {
    const menu = bar.current?.querySelector<HTMLElement>('.cl-margin nav > div');
    if (!menu) return;
    const reveal = () => {
      const item = menu.querySelector<HTMLElement>('[aria-current]');
      if (!item) {
        menu.scrollTop = 0;
        return;
      }
      // Keep the small reading point on the first line, even for wrapped
      // headings. Only measure on a section change or an actual reflow.
      menu.style.setProperty('--cl-location', item.offsetTop + 'px');
      const visible = menu.getBoundingClientRect();
      const target = item.getBoundingClientRect();
      if (target.top < visible.top) menu.scrollTop += target.top - visible.top;
      else if (target.bottom > visible.bottom) menu.scrollTop += target.bottom - visible.bottom;
    };
    const observer = new ResizeObserver(reveal);
    observer.observe(menu);
    reveal();
    return () => observer.disconnect();
  }, [current]);
  const anchor = useRef<{ element: HTMLElement; y: number }>();
  const toggle = useCallback(() => {
    // Changing chrome can reflow a narrow tablet. Keep the same paragraph in view.
    const header = bar.current;
    const view = scrollView(header);
    if (header && view && view.scrollTop > 0 && header.parentElement) {
      const bounds = header.getBoundingClientRect();
      const point = document.elementFromPoint(
        bounds.left + header.parentElement.clientWidth / 2,
        bounds.bottom + 65,
      );
      // A section jump can leave this probe in the gap just below a heading.
      const element = point?.closest<HTMLElement>(
        '[data-passage], h2, .cl-figure, .cl-abstract, .cl-bibliography li, .cl-section',
      );
      if (element) anchor.current = { element, y: element.getBoundingClientRect().top - bounds.bottom };
    }
    setFocus((value) => !value);
  }, []);
  useLayoutEffect(() => {
    const header = bar.current;
    const saved = anchor.current;
    if (saved) {
      const view = scrollView(header);
      if (view && header)
        view.scrollTop +=
          saved.element.getBoundingClientRect().top - header.getBoundingClientRect().bottom - saved.y;
      anchor.current = undefined;
    }
    const view = scrollView(header);
    if (view && (focus || places.has(slot))) rememberPlace(slot, view, focus);
  }, [focus, slot]);
  useEffect(() => {
    if (!focus || cite) return;
    const exit = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !hasOpenOverlay()) toggle();
    };
    document.addEventListener('keydown', exit);
    return () => document.removeEventListener('keydown', exit);
  }, [focus, cite, toggle]);

  return { bar, current, readingAt, paragraphAt, focus, toggle, items };
}
