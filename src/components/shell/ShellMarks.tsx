import { useLayoutEffect, useRef } from 'react';
import { MarkEngine, type MarkGroup, type Rect } from './marks';

function relativeRect(target: Element, container: Element): Rect {
  const tr = target.getBoundingClientRect();
  const cr = container.getBoundingClientRect();
  return {
    x: tr.left - cr.left + (container instanceof HTMLElement ? container.scrollLeft : 0),
    y: tr.top - cr.top + (container instanceof HTMLElement ? container.scrollTop : 0),
    w: tr.width,
    h: tr.height,
  };
}

interface ShellMarksLayerProps {
  /** Selector for the single currently active button inside the parent element. */
  selector: string;
  /** CSS class added to the animated mark piece. */
  pieceClassName: string;
  /** `"plate"` on solid frames/rails; `"card"` on Backdrop Glass places rail. */
  material: 'plate' | 'card';
  /** Dependency token(s) that trigger a fresh position sync. */
  watchKey: string;
}

/**
 * Mounts inside a `position: relative; isolation: isolate` container (the 44px
 * places column or 220px scrollable context rail) and smoothly glides a solid
 * squircle mark between active items using Polyphonic Desktop's 240 Hz spring engine.
 */
export function ShellMarksLayer({
  selector,
  pieceClassName,
  material,
  watchKey,
}: ShellMarksLayerProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<MarkEngine | null>(null);
  const groupRef = useRef<MarkGroup | null>(null);

  useLayoutEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const engine = new MarkEngine(layer);
    const group = engine.group(pieceClassName);
    engineRef.current = engine;
    groupRef.current = group;
    return () => {
      engine.stop();
      engineRef.current = null;
      groupRef.current = null;
    };
  }, [pieceClassName]);

  useLayoutEffect(() => {
    const layer = layerRef.current;
    const parent = layer?.parentElement;
    if (!layer || !parent) return;

    let pendingRaf = 0;
    let trackRaf = 0;
    let trackUntil = 0;

    const sync = () => {
      pendingRaf = 0;
      const group = groupRef.current;
      if (!group) return;
      const active = parent.querySelector<HTMLElement>(selector);
      if (!active) {
        group.show(null, null);
        return;
      }
      const id = active.dataset.markId || active.getAttribute('aria-label') || active.textContent || 'active';
      const rect = relativeRect(active, parent);
      group.show(id, rect);
    };

    const scheduleSync = () => {
      if (pendingRaf) return;
      pendingRaf = requestAnimationFrame(sync);
    };

    const trackFold = () => {
      trackRaf = 0;
      sync();
      const hasAnimatingFold = Boolean(
        parent.querySelector('[data-fold="opening"], [data-fold="closing"]'),
      );
      if (hasAnimatingFold || performance.now() < trackUntil) {
        trackRaf = requestAnimationFrame(trackFold);
      }
    };

    const kickFoldTrack = () => {
      trackUntil = Math.max(trackUntil, performance.now() + 280);
      if (!trackRaf) trackRaf = requestAnimationFrame(trackFold);
    };

    const onTransitionOrAnimEnd = () => {
      scheduleSync();
    };

    sync();
    scheduleSync();
    if (parent.querySelector('[data-fold="opening"], [data-fold="closing"]')) {
      kickFoldTrack();
    }

    const ro = new ResizeObserver(scheduleSync);
    ro.observe(parent);

    const mo = new MutationObserver(() => {
      scheduleSync();
      if (parent.querySelector('[data-fold="opening"], [data-fold="closing"]')) {
        kickFoldTrack();
      }
    });
    mo.observe(parent, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-current', 'data-active', 'data-fold'],
    });

    parent.addEventListener('transitionend', onTransitionOrAnimEnd, true);
    parent.addEventListener('animationend', onTransitionOrAnimEnd, true);

    return () => {
      if (pendingRaf) cancelAnimationFrame(pendingRaf);
      if (trackRaf) cancelAnimationFrame(trackRaf);
      ro.disconnect();
      mo.disconnect();
      parent.removeEventListener('transitionend', onTransitionOrAnimEnd, true);
      parent.removeEventListener('animationend', onTransitionOrAnimEnd, true);
    };
  }, [selector, watchKey, material]);

  return (
    <div
      ref={layerRef}
      aria-hidden="true"
      className="luca-marks"
      data-mark-material={material}
    />
  );
}
