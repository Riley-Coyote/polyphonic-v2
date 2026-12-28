import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import {
  adjustBox,
  corners,
  cornerToward,
  fitBox,
  minimumSize,
  nearestCorner,
  resizedPlacement,
  type Box,
  type Placement,
  type WindowAction,
} from './windowGeometry';
import { springEasing, springTime } from './spring';

function loadPlacement(key: string): Placement | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || 'null');
    // Free-floating coordinates from the old window don't describe a pin.
    if (!corners.includes(saved?.corner)) return;
    const { corner, size } = saved;
    if (
      Number.isFinite(size?.width) &&
      Number.isFinite(size?.height) &&
      size.width >= minimumSize.width &&
      size.height >= minimumSize.height
    )
      return { corner, size: { width: size.width, height: size.height } };
    return { corner };
  } catch {
    // Storage may be unavailable in an embedded browser.
  }
}

function bounds(panel: HTMLElement, host: HTMLElement | null, card: HTMLElement | null) {
  const rect = card?.getBoundingClientRect();
  const stage = host?.getBoundingClientRect();
  const viewport = window.visualViewport;
  const style = getComputedStyle(panel);
  const left = parseFloat(style.left);
  const top = parseFloat(style.top);
  const width = card?.clientWidth || rect?.width || viewport?.width || window.innerWidth;
  const height = card?.clientHeight || rect?.height || viewport?.height || window.innerHeight;
  return {
    // The card includes the sidebar. CSS margins start inside the stage.
    origin: { x: (stage?.x ?? 0) + left, y: (stage?.y ?? 0) + top },
    area: {
      x: (rect ? rect.x + (card?.clientLeft ?? 0) : viewport?.offsetLeft ?? 0) + left,
      y: (rect ? rect.y + (card?.clientTop ?? 0) : viewport?.offsetTop ?? 0) + top,
      width: Math.max(0, width - left - parseFloat(style.right)),
      height: Math.max(0, height - top - parseFloat(style.bottom)),
    },
  };
}

function handleFor(target: EventTarget) {
  if (!(target instanceof Element) || target.closest('button, a, input, textarea, select')) return;
  return target.closest<HTMLElement>('.ch-chat-head, [data-chat-resize]');
}

type Gesture = {
  pointer: number;
  handle: HTMLElement;
  action: WindowAction;
  start: Box;
  x: number;
  y: number;
  next?: Box;
};

// Only an explicit minimize gets an exit. Leaving the workspace or changing
// accounts must remove its contents immediately, including during a snap.
export function useWindowControls(visible: boolean, minimize: () => void) {
  const [exiting, setExiting] = useState(false);
  const finishExit = useCallback(() => setExiting(false), []);
  useLayoutEffect(() => {
    if (visible) finishExit();
  }, [visible, finishExit]);
  return {
    visible,
    exiting: exiting && !visible,
    finishExit,
    minimize() {
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) setExiting(true);
      minimize();
    },
  };
}

export type WindowControls = ReturnType<typeof useWindowControls>;

// The frame owns the gesture, so changing agents never remounts the window.
// Only the window moves on pointermove. No conversation state or drafts are
// read here, and storage is updated once, when the pointer is released.
export function useFloatingWindow({ visible, exiting, finishExit }: WindowControls, workspace: boolean) {
  const ref = useRef<HTMLElement>(null);
  const placement = useRef<Placement>();
  const present = visible || exiting;
  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    panel.inert = exiting;
    if (!exiting) return;
    // A sheet let go below its last stop arrives here already off the screen; the stylesheet takes
    // over the same place, so nothing moves twice.
    panel.style.removeProperty('transform');
    // CSS can reverse the real window on the very next click. No image or
    // copy of a private conversation is kept around for the closing frame.
    // A floating window fades; a docked sheet leaves by moving, never fading.
    const exit = panel
      .getAnimations()
      .filter((a) => a instanceof CSSTransition && ['opacity', 'transform'].includes(a.transitionProperty));
    if (!exit.length) return finishExit();
    let active = true;
    const done = () => active && finishExit();
    void Promise.allSettled(exit.map((a) => a.finished)).then(done);
    return () => {
      active = false;
    };
  }, [exiting, finishExit]);
  useLayoutEffect(() => {
    const panel = ref.current;
    if (!present || !panel) return;
    const host = workspace ? panel.parentElement : null;
    const card = host?.closest<HTMLElement>('.poly-one-card') ?? host;
    const key = 'polyphonic:window:' + panel.id;
    placement.current ??= loadPlacement(key);
    let gesture: Gesture | undefined;
    let snap: Animation | undefined;
    let area: Box;
    let origin: { x: number; y: number };
    const listeners = new AbortController();
    const options = { signal: listeners.signal };

    function paint(box: Box, sized: boolean) {
      if (!panel.hasAttribute('data-placed')) panel.dataset.placed = '';
      const style = panel.style;
      style.margin = `${box.y - origin.y}px auto auto ${box.x - origin.x}px`;
      if (sized) {
        panel.dataset.sized = '';
        style.width = box.width + 'px';
        style.height = box.height + 'px';
      }
    }
    function layout() {
      // A docked window belongs to the page's own layout: no corner, no size of its own.
      if (panel.dataset.docked) {
        if (panel.hasAttribute('data-placed') || panel.hasAttribute('data-sized')) {
          delete panel.dataset.placed;
          delete panel.dataset.sized;
          for (const property of ['margin', 'width', 'height']) panel.style.removeProperty(property);
        }
        return;
      }
      const saved = placement.current;
      panel.dataset.corner = saved?.corner ?? 'se';
      ({ area, origin } = bounds(panel, host, card));
      if (gesture || !area.width || !area.height) return;
      if (!saved?.size) {
        // Moving alone leaves the responsive reading and conversation sizes intact.
        delete panel.dataset.sized;
        panel.style.removeProperty('width');
        panel.style.removeProperty('height');
      }
      if (saved) {
        paint(fitBox(saved.corner, saved.size ?? panel.getBoundingClientRect(), area), !!saved.size);
      } else {
        delete panel.dataset.placed;
        panel.style.removeProperty('margin');
      }
      // ResizeObserver alone cannot report a move across the reading column.
      panel.dispatchEvent(new Event('guidewindowchange'));
    }
    function settle(from?: Box) {
      snap?.cancel();
      snap = undefined;
      layout();
      if (!from || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const to = panel.getBoundingClientRect();
      const dx = from.x - to.x;
      const dy = from.y - to.y;
      if (Math.hypot(dx, dy) < 1) return;
      snap = panel.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], {
        duration: springTime,
        easing: springEasing(),
      });
      snap.onfinish = () => {
        snap = undefined;
        panel.dispatchEvent(new Event('guidewindowchange'));
      };
    }
    function commit(saved?: Placement, from?: Box) {
      placement.current = saved;
      try {
        if (saved) sessionStorage.setItem(key, JSON.stringify(saved));
        else sessionStorage.removeItem(key);
      } catch {
        // Keep the in-memory placement for the lifetime of the window.
      }
      settle(from);
    }
    function finish(cancel: boolean) {
      if (!gesture) return;
      const { pointer, handle, action, start, next } = gesture;
      gesture = undefined;
      delete panel.dataset.adjusting;
      delete panel.dataset.pinning;
      if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
      if (!next || cancel) return settle(next);
      if (action === 'move') {
        const corner = placement.current?.corner ?? 'se';
        commit({ ...placement.current, corner: nearestCorner(next, area, corner) }, next);
      } else if (start.width !== next.width || start.height !== next.height) {
        // Even pulling the pinned edge only changes size, never the chosen corner.
        commit(resizedPlacement(placement.current, start, next), next);
      } else settle(next);
    }
    panel.addEventListener(
      'pointerdown',
      (event) => {
        const handle = handleFor(event.target);
        if (!handle || gesture || event.button !== 0 || !event.isPrimary || panel.dataset.docked) return;
        // Leave a highlighted passage and the composer's focus intact.
        event.preventDefault();
        event.stopPropagation();
        handle.setPointerCapture(event.pointerId);
        const start = panel.getBoundingClientRect();
        // Take over the opening or snap motion at its exact on-screen position.
        const moving = panel.getAnimations();
        if (moving.length) {
          for (const animation of moving) animation.cancel();
          snap = undefined;
          paint(start, false);
        }
        gesture = {
          pointer: event.pointerId,
          handle,
          action: (handle.dataset.chatResize as WindowAction) || 'move',
          start,
          x: event.clientX,
          y: event.clientY,
        };
      },
      options,
    );
    panel.addEventListener(
      'pointermove',
      (event) => {
        if (event.pointerId !== gesture?.pointer) return;
        const dx = event.clientX - gesture.x;
        const dy = event.clientY - gesture.y;
        if (!gesture.next) {
          if (Math.hypot(dx, dy) < 3) return;
          panel.dataset.adjusting = gesture.action;
        }
        gesture.next = adjustBox(gesture.start, area, gesture.action, dx, dy);
        // Hold the grabbed size even if a reply arrives under the pointer.
        // layout() restores automatic height when a move ends.
        paint(gesture.next, true);
        if (gesture.action === 'move') {
          // Trace just the corner the frame will meet on release. Using
          // the same geometry for this cue and the drop keeps ties exact.
          const corner = nearestCorner(gesture.next, area, placement.current?.corner ?? 'se');
          const pin = fitBox(corner, gesture.next, area);
          panel.dataset.pinning = corner;
          panel.style.setProperty('--pin-x', pin.x - gesture.next.x + 'px');
          panel.style.setProperty('--pin-y', pin.y - gesture.next.y + 'px');
        }
      },
      options,
    );
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      panel.addEventListener(
        type,
        (event) => {
          if (event.pointerId === gesture?.pointer) finish(type !== 'pointerup');
        },
        options,
      );
    }
    window.addEventListener('blur', () => finish(true), options);
    panel.addEventListener(
      'dblclick',
      (event) => {
        if (!panel.dataset.docked && handleFor(event.target)?.matches('.ch-chat-head')) commit();
      },
      options,
    );
    window.addEventListener(
      'keydown',
      (event) => {
        if (gesture && event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          finish(true);
          return;
        }
        if (
          gesture ||
          event.altKey ||
          event.metaKey ||
          event.ctrlKey ||
          !(event.target instanceof HTMLElement) ||
          !event.target.matches('.ch-chat-grip') ||
          !panel.contains(event.target)
        )
          return;
        const dx = event.key === 'ArrowRight' ? 16 : event.key === 'ArrowLeft' ? -16 : 0;
        const dy = event.key === 'ArrowDown' ? 16 : event.key === 'ArrowUp' ? -16 : 0;
        if (!dx && !dy && event.key !== 'Home') return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Home') return commit();
        const box = panel.getBoundingClientRect();
        const corner = placement.current?.corner ?? 'se';
        if (!event.shiftKey) {
          const next = cornerToward(corner, dx, dy);
          if (next !== corner) commit({ ...placement.current, corner: next }, box);
          return;
        }
        // Grow away from the pin, even if the last move is still animating.
        const start = fitBox(corner, box, area);
        const west = corner.endsWith('e');
        const north = corner.startsWith('s');
        const edge = dx ? (west ? 'w' : 'e') : north ? 'n' : 's';
        const next = adjustBox(start, area, edge, west ? -dx : dx, north ? -dy : dy);
        if (start.width !== next.width || start.height !== next.height) {
          commit(resizedPlacement(placement.current, start, next));
        }
      },
      { ...options, capture: true },
    );

    layout();
    const observer = new ResizeObserver(layout);
    observer.observe(panel);
    if (host) observer.observe(host);
    if (card) observer.observe(card);
    if (!host) {
      window.addEventListener('resize', layout, options);
      window.visualViewport?.addEventListener('resize', layout, options);
      window.visualViewport?.addEventListener('scroll', layout, options);
    }
    return () => {
      listeners.abort();
      observer.disconnect();
      snap?.cancel();
      if (gesture) {
        const { handle, pointer } = gesture;
        if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
        delete panel.dataset.adjusting;
        delete panel.dataset.pinning;
      }
    };
  }, [present, workspace]);
  return ref;
}
