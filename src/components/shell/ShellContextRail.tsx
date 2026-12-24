import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { useSidebarStore } from '@/stores/sidebarStore';
import { resolveShellPlace, SHELL_FRAME_EDGE, SHELL_FRAME_PLACES_WIDTH, useShellStore } from '@/stores/shellStore';

const LazyChatsRail = lazy(() => import('./rails/ChatsRail').then((m) => ({ default: m.ChatsRail })));
const LazyAgentsRail = lazy(() => import('./rails/AgentsRail').then((m) => ({ default: m.AgentsRail })));
const LazyMailRail = lazy(() => import('./rails/MailRail'));
const LazyMemoryRail = lazy(() => import('./rails/MemoryRail'));
const LazyCommonsRail = lazy(() => import('./rails/CommonsRail').then((m) => ({ default: m.CommonsRail })));
const LazyResearchRail = lazy(() => import('./rails/ResearchRail').then((m) => ({ default: m.ResearchRail })));
const LazyProfileRail = lazy(() => import('./rails/ProfileRail').then((m) => ({ default: m.ProfileRail })));
const LazySettingsRail = lazy(() => import('./rails/SettingsRail').then((m) => ({ default: m.SettingsRail })));

const RAIL_WIDTH_KEY = 'polyphonic:railWidth';
const RAIL_DEFAULT = 220;
const RAIL_MIN = 180;
const RAIL_MAX = 420;
const clampRail = (w: number) => Math.round(Math.min(RAIL_MAX, Math.max(RAIL_MIN, w)));

function railLimit(minStageWidth: number) {
  if (!minStageWidth || typeof window === 'undefined') return RAIL_MAX;
  return clampRail(window.innerWidth - SHELL_FRAME_PLACES_WIDTH - SHELL_FRAME_EDGE - minStageWidth);
}

function loadRailWidth(): number {
  try {
    const raw = Number(localStorage.getItem(RAIL_WIDTH_KEY));
    return Number.isFinite(raw) && raw > 0 ? clampRail(raw) : RAIL_DEFAULT;
  } catch {
    return RAIL_DEFAULT;
  }
}

function renderRailForPlace(pathname: string) {
  const place = resolveShellPlace(pathname);
  switch (place) {
    case 'agents':
      return <LazyAgentsRail />;
    case 'mail':
      return <LazyMailRail />;
    case 'memory':
      return <LazyMemoryRail />;
    case 'commons':
      return <LazyCommonsRail />;
    case 'research':
      return <LazyResearchRail />;
    case 'profile':
      return <LazyProfileRail />;
    case 'settings':
      return <LazySettingsRail />;
    case 'chats':
    default:
      return <LazyChatsRail />;
  }
}

/**
 * Fixed 220px context rail sitting transparently on the left of the shared
 * one-card surface, divided by a 0.5px inset hairline. Collapses inward over
 * 460ms (rows clipped, never reflowed) and peeks smoothly on left-edge hover.
 */
export function ShellContextRail({ children, minStageWidth = 0 }: { children?: React.ReactNode; minStageWidth?: number }) {
  const location = useLocation();
  const open = useSidebarStore((s) => s.visible);
  const peeking = useShellStore((s) => s.railPeeking);
  const setPeeking = useShellStore((s) => s.setRailPeeking);
  const leaveTimer = useRef<number | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const asideRef = useRef<HTMLElement>(null);
  const hidden = !open && !peeking;
  const [preferredWidth, setRailWidth] = useState(loadRailWidth);
  const [maxWidth, setMaxWidth] = useState(() => railLimit(minStageWidth));
  const railWidth = Math.min(preferredWidth, maxWidth);
  const [dragging, setDragging] = useState(false);

  // A narrow window can constrain the rail without overwriting a wider
  // desktop preference. Keep the keyboard range and actual divider in sync.
  useLayoutEffect(() => {
    const fit = () => setMaxWidth(railLimit(minStageWidth));
    fit();
    if (!minStageWidth) return;
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [minStageWidth]);
  useLayoutEffect(() => {
    document.documentElement.style.setProperty('--luca-frame-rail', `${railWidth}px`);
  }, [railWidth]);
  useEffect(() => {
    try { localStorage.setItem(RAIL_WIDTH_KEY, String(preferredWidth)); } catch { /* ignore */ }
  }, [preferredWidth]);

  const onHandlePointerDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dragCleanupRef.current?.();
    const startX = e.clientX;
    const startW = asideRef.current?.getBoundingClientRect().width ?? railWidth;
    setDragging(true);
    document.body.dataset.railResizing = '';
    const move = (ev: PointerEvent) => setRailWidth(Math.min(maxWidth, clampRail(startW + ev.clientX - startX)));
    const cleanup = () => {
      setDragging(false);
      delete document.body.dataset.railResizing;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
    };
    dragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  }, [railWidth, maxWidth]);

  const onHandleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 40 : 12;
    if (e.key === 'ArrowLeft') { e.preventDefault(); setRailWidth(clampRail(railWidth - step)); }
    if (e.key === 'ArrowRight') { e.preventDefault(); setRailWidth(Math.min(maxWidth, railWidth + step)); }
  };

  useEffect(() => {
    const el = asideRef.current;
    if (!el) return;
    if (hidden) el.setAttribute('inert', '');
    else el.removeAttribute('inert');
  }, [hidden]);

  useEffect(() => {
    if (open && peeking) setPeeking(false);
  }, [open, peeking, setPeeking]);

  useEffect(() => () => {
    if (leaveTimer.current !== null) window.clearTimeout(leaveTimer.current);
    dragCleanupRef.current?.();
  }, []);

  const scheduleClosePeek = () => {
    if (leaveTimer.current !== null) window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(() => setPeeking(false), 220);
  };

  const cancelClosePeek = () => {
    if (leaveTimer.current !== null) {
      window.clearTimeout(leaveTimer.current);
      leaveTimer.current = null;
    }
  };

  return (
    <>
      {!open && !peeking ? (
        <div
          className="poly-rail-peek-zone"
          aria-hidden="true"
          onPointerEnter={() => {
            cancelClosePeek();
            setPeeking(true);
          }}
        />
      ) : null}

      <aside
        ref={asideRef}
        className="poly-rail-slot"
        data-open={open ? 'true' : 'false'}
        data-peek={!open && peeking ? 'true' : undefined}
        aria-label="Section sidebar"
        aria-hidden={hidden ? true : undefined}
        onPointerEnter={cancelClosePeek}
        onPointerLeave={() => {
          if (!open && peeking) scheduleClosePeek();
        }}
      >
        <div className="poly-rail-inner">
          {children ?? <Suspense fallback={null}>{renderRailForPlace(location.pathname)}</Suspense>}
        </div>
        {open ? (
          <div
            className="poly-rail-resize"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            aria-valuemin={RAIL_MIN}
            aria-valuemax={maxWidth}
            aria-valuenow={railWidth}
            tabIndex={0}
            data-dragging={dragging ? 'true' : undefined}
            onPointerDown={onHandlePointerDown}
            onKeyDown={onHandleKeyDown}
            onDoubleClick={() => setRailWidth(RAIL_DEFAULT)}
          />
        ) : null}
      </aside>
    </>
  );
}
