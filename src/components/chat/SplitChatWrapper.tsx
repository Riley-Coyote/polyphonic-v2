import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useShellStore } from '@/stores/shellStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import type { Message } from '@/stores/threadStore';

const SecondarySplitPane = lazy(() =>
  import('./SecondarySplitPane').then((m) => ({ default: m.SecondarySplitPane })),
);

const MIN_SPLIT_CONTAINER_PX = 880;
const MIN_SPLIT_RATIO = 0.28;
const MAX_SPLIT_RATIO = 0.72;

function clampSplitRatio(ratio: number): number {
  return Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, ratio));
}

interface SplitChatWrapperProps {
  children: React.ReactNode;
  primaryLabel?: string;
  previewMessages?: (id: string) => Message[];
}

/**
 * Hosts optional side-by-side 2-pane split view inside the unified one-card.
 * - Returns `{children}` directly in Classic shell mode.
 * - Auto-collapses cleanly to single pane below 880px container width (matching
 *   desktop's 440px minimum usable pane width).
 * - Uses a zero-width opaque inset `-0.5px` hairline on the primary pane plus
 *   a 10px hover-only drag handle with `setPointerCapture` + `pointercancel`.
 * - Transfers lip focus on both pointer down and keyboard focus (`onFocusCapture`).
 */
export function SplitChatWrapper({ children, primaryLabel, previewMessages }: SplitChatWrapperProps) {
  const shellVersion = useShellVersionStore((s) => s.version);
  const containerRef = useRef<HTMLDivElement>(null);
  const split = useShellStore((s) => s.split);
  const setSplitFocused = useShellStore((s) => s.setSplitFocused);
  const setSplitRatio = useShellStore((s) => s.setSplitRatio);

  const [wideEnough, setWideEnough] = useState(true);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (shellVersion !== 'desktop') return undefined;
    const el = containerRef.current;
    if (!el) return undefined;
    const update = () => {
      setWideEnough(el.getBoundingClientRect().width >= MIN_SPLIT_CONTAINER_PX);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [shellVersion]);

  if (shellVersion === 'classic') {
    return <>{children}</>;
  }

  const showSplit = split.enabled && wideEnough;
  const clampedRatio = clampSplitRatio(split.ratio);
  const ratioPercent = Math.round(clampedRatio * 100);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const next = clampSplitRatio((e.clientX - rect.left) / Math.max(1, rect.width));
    setSplitRatio(next);
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
  };

  return (
    <div ref={containerRef} className="poly-split-grid">
      <div
        className="poly-split-pane poly-split-pane--primary"
        style={{
          flex: showSplit ? `0 0 ${(clampedRatio * 100).toFixed(2)}%` : '1 1 100%',
        }}
        data-split-active={showSplit ? 'true' : undefined}
        data-focused={!showSplit || split.focusedPane === 'primary' ? 'true' : undefined}
        onPointerDownCapture={() => {
          if (showSplit) setSplitFocused('primary');
        }}
        onFocusCapture={() => {
          if (showSplit) setSplitFocused('primary');
        }}
      >
        {showSplit && split.focusedPane === 'secondary' ? (
          <div className="poly-split-pane-label">
            <span className="poly-split-pane-label__text">{primaryLabel || 'Conversation'}</span>
          </div>
        ) : null}
        {children}
      </div>

      {showSplit ? (
        <>
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Resize split panes"
            aria-valuemin={28}
            aria-valuemax={72}
            aria-valuenow={ratioPercent}
            className="poly-split-divider"
            data-dragging={dragging ? 'true' : undefined}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onDoubleClick={() => setSplitRatio(0.5)}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 0.05 : 0.02;
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                setSplitRatio(clampSplitRatio(clampedRatio - step));
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                setSplitRatio(clampSplitRatio(clampedRatio + step));
              } else if (e.key === 'Home') {
                e.preventDefault();
                setSplitRatio(0.5);
              }
            }}
          />
          <Suspense fallback={null}>
            <SecondarySplitPane previewMessages={previewMessages} />
          </Suspense>
        </>
      ) : null}
    </div>
  );
}
