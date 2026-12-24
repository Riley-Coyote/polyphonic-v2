import * as React from 'react';
import './AgentOrb.css';
import { FallbackOrbSvg } from './CompanionOrb';
import { seedForResident } from './companionOrbEngine';
import { getOrbField, normalizeOrbKey, type OrbHandle } from './orbField';

export interface AgentOrbProps {
  /** Stable agent identifier (agent id or Commons handle); the same key gives the same ink everywhere. */
  residentKey: string;
  /** Diameter in CSS pixels. */
  size?: number;
  /** A working mind's ink circulates faster and steadier. */
  working?: boolean;
  className?: string;
}

interface OrbFieldHostInternals {
  host?: unknown;
  lost?: unknown;
}

function getSharedHostCanvas(field: unknown): HTMLCanvasElement | null {
  if (!field || typeof field !== 'object') return null;
  const candidate = (field as OrbFieldHostInternals).host;
  return candidate instanceof HTMLCanvasElement ? candidate : null;
}

function isSharedHostLost(field: unknown): boolean {
  if (!field || typeof field !== 'object') return false;
  return (field as OrbFieldHostInternals).lost === true;
}

const ORB_SCROLL_SETTLE_MS = 160;
const ORB_ATTACH_BATCH_PER_FRAME = 3;

let sharedVisibilityObserver: IntersectionObserver | null = null;
const visibilityCallbacks = new WeakMap<Element, (inView: boolean) => void>();

function observeOrbVisibility(el: Element, cb: (inView: boolean) => void): () => void {
  if (typeof IntersectionObserver === 'undefined') {
    cb(true);
    return () => {};
  }
  if (!sharedVisibilityObserver) {
    sharedVisibilityObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          visibilityCallbacks.get(entry.target)?.(entry.isIntersecting);
        }
      },
      { rootMargin: '48px' },
    );
  }
  visibilityCallbacks.set(el, cb);
  sharedVisibilityObserver.observe(el);
  return () => {
    visibilityCallbacks.delete(el);
    sharedVisibilityObserver?.unobserve(el);
  };
}

const scrollPauseListeners = new Set<(scrolling: boolean) => void>();
let orbScrolling = false;
let orbScrollResumeTimer: ReturnType<typeof setTimeout> | null = null;

const pendingAttachQueue: Array<() => void> = [];
const pendingAttachSet = new Set<() => void>();
let attachDrainRaf: number | null = null;
let attachFrameBudget = ORB_ATTACH_BATCH_PER_FRAME;
let budgetResetScheduled = false;

function scheduleBudgetReset(): void {
  if (budgetResetScheduled || typeof requestAnimationFrame === 'undefined') return;
  budgetResetScheduled = true;
  requestAnimationFrame(() => {
    budgetResetScheduled = false;
    attachFrameBudget = ORB_ATTACH_BATCH_PER_FRAME;
  });
}

function drainAttachQueue(): void {
  attachDrainRaf = null;
  if (orbScrolling) return;
  let ran = 0;
  while (pendingAttachQueue.length > 0 && ran < ORB_ATTACH_BATCH_PER_FRAME) {
    const fn = pendingAttachQueue.shift();
    if (!fn) continue;
    pendingAttachSet.delete(fn);
    fn();
    ran += 1;
  }
  if (pendingAttachQueue.length > 0) {
    attachDrainRaf = requestAnimationFrame(drainAttachQueue);
  }
}

function scheduleOrbAttach(fn: () => void): void {
  if (orbScrolling) return;
  if (attachFrameBudget > 0) {
    attachFrameBudget -= 1;
    scheduleBudgetReset();
    fn();
    return;
  }
  if (pendingAttachSet.has(fn)) return;
  pendingAttachSet.add(fn);
  pendingAttachQueue.push(fn);
  if (attachDrainRaf === null && typeof requestAnimationFrame !== 'undefined') {
    attachDrainRaf = requestAnimationFrame(drainAttachQueue);
  }
}

function cancelOrbAttach(fn: () => void): void {
  if (!pendingAttachSet.delete(fn)) return;
  const idx = pendingAttachQueue.indexOf(fn);
  if (idx !== -1) pendingAttachQueue.splice(idx, 1);
  if (pendingAttachQueue.length === 0 && attachDrainRaf !== null) {
    cancelAnimationFrame(attachDrainRaf);
    attachDrainRaf = null;
  }
}

function handleSharedOrbScroll(): void {
  if (!orbScrolling) {
    orbScrolling = true;
    if (attachDrainRaf !== null) {
      cancelAnimationFrame(attachDrainRaf);
      attachDrainRaf = null;
    }
    pendingAttachQueue.length = 0;
    pendingAttachSet.clear();
    for (const listener of scrollPauseListeners) {
      listener(true);
    }
  }
  if (orbScrollResumeTimer !== null) clearTimeout(orbScrollResumeTimer);
  orbScrollResumeTimer = setTimeout(() => {
    orbScrollResumeTimer = null;
    orbScrolling = false;
    attachFrameBudget = ORB_ATTACH_BATCH_PER_FRAME;
    for (const listener of scrollPauseListeners) {
      listener(false);
    }
  }, ORB_SCROLL_SETTLE_MS);
}

function subscribeOrbScrollPause(cb: (scrolling: boolean) => void): () => void {
  if (typeof document === 'undefined') return () => {};
  if (scrollPauseListeners.size === 0) {
    document.addEventListener('scroll', handleSharedOrbScroll, { passive: true, capture: true });
  }
  scrollPauseListeners.add(cb);
  return () => {
    scrollPauseListeners.delete(cb);
    if (scrollPauseListeners.size === 0) {
      document.removeEventListener('scroll', handleSharedOrbScroll, true);
      if (orbScrollResumeTimer !== null) {
        clearTimeout(orbScrollResumeTimer);
        orbScrollResumeTimer = null;
      }
      if (attachDrainRaf !== null) {
        cancelAnimationFrame(attachDrainRaf);
        attachDrainRaf = null;
      }
      pendingAttachQueue.length = 0;
      pendingAttachSet.clear();
      orbScrolling = false;
    }
  };
}

/**
 * Every mind's identity mark: their own living lava-lamp ink orb, seeded from
 * their key and always moving. All orbs share one GPU context (`orbField.ts`).
 */
export const AgentOrb = React.memo(function AgentOrb({
  residentKey,
  size = 18,
  working = false,
  className,
}: AgentOrbProps) {
  const key = normalizeOrbKey(residentKey);
  const seed = React.useMemo(() => seedForResident(key), [key]);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const handleRef = React.useRef<OrbHandle | null>(null);
  const workingRef = React.useRef(working);
  workingRef.current = working;
  const [unsupported, setUnsupported] = React.useState(false);
  const [contextLost, setContextLost] = React.useState(false);
  const [restoreSeq, setRestoreSeq] = React.useState(0);

  React.useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || unsupported) return undefined;

    const field = getOrbField();
    if (!field || !field.supported) {
      setUnsupported(true);
      return undefined;
    }

    const host = getSharedHostCanvas(field);
    const initiallyLost = isSharedHostLost(field);
    setContextLost(initiallyLost);

    const reducedMq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    let disposed = false;
    let inView = typeof IntersectionObserver === 'undefined';
    let hasPaintedOnce = false;

    const detach = () => {
      cancelOrbAttach(attach);
      const current = handleRef.current;
      if (!current) return;
      handleRef.current = null;
      current.dispose();
    };

    const attach = () => {
      if (disposed || handleRef.current || !inView || orbScrolling) return;
      let handle: OrbHandle | null = null;
      try {
        handle = field.register(canvas, key, size, workingRef.current);
      } catch {
        handle = null;
      }
      if (!handle) {
        setUnsupported(true);
        return;
      }
      handleRef.current = handle;
      hasPaintedOnce = true;
    };

    const unobserveVisibility = observeOrbVisibility(canvas, (visible) => {
      if (disposed) return;
      inView = visible;
      if (visible) {
        if (!orbScrolling && !handleRef.current) {
          scheduleOrbAttach(attach);
        }
      } else {
        detach();
      }
    });

    const unsubscribeScroll = subscribeOrbScrollPause((scrolling) => {
      if (disposed) return;
      if (scrolling) {
        cancelOrbAttach(attach);
        // Under reduced motion the shared field has 0 rAF; keep an already-painted
        // orb registered so scroll-end never triggers a redundant redraw.
        if (!(reducedMq?.matches && hasPaintedOnce)) {
          detach();
        }
      } else if (inView && !handleRef.current) {
        scheduleOrbAttach(attach);
      }
    });

    if (inView && !orbScrolling) {
      scheduleOrbAttach(attach);
    }

    const handleContextLost = (ev: Event) => {
      ev.preventDefault();
      setContextLost(true);
    };

    const handleHostRestored = () => {
      if (isSharedHostLost(field)) {
        setContextLost(true);
        return;
      }
      setContextLost(false);
    };

    const handleCanvasRestored = () => {
      setContextLost(false);
      setRestoreSeq((n) => n + 1);
    };

    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleCanvasRestored);
    canvas.addEventListener('contextlost', handleContextLost);
    canvas.addEventListener('contextrestored', handleCanvasRestored);
    if (host && host !== canvas) {
      host.addEventListener('webglcontextlost', handleContextLost);
      host.addEventListener('webglcontextrestored', handleHostRestored);
    }

    return () => {
      disposed = true;
      unobserveVisibility();
      unsubscribeScroll();
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleCanvasRestored);
      canvas.removeEventListener('contextlost', handleContextLost);
      canvas.removeEventListener('contextrestored', handleCanvasRestored);
      if (host && host !== canvas) {
        host.removeEventListener('webglcontextlost', handleContextLost);
        host.removeEventListener('webglcontextrestored', handleHostRestored);
      }
      detach();
    };
  }, [key, size, unsupported, restoreSeq]);

  React.useEffect(() => {
    handleRef.current?.setWorking(working);
  }, [working]);

  const showFallback = unsupported || contextLost;

  return (
    <span
      aria-hidden="true"
      className={`poly-agent-orb${working ? ' poly-agent-orb--working' : ''}${className ? ` ${className}` : ''}`}
      data-agent-orb={key}
      style={{ width: size, height: size }}
    >
      {showFallback ? <FallbackOrbSvg seed={seed} size={size} /> : null}
      {unsupported ? null : (
        <canvas
          ref={canvasRef}
          style={contextLost ? { display: 'none' } : undefined}
        />
      )}
    </span>
  );
});

export default AgentOrb;
