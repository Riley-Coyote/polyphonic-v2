import { useEffect, useRef, useState } from 'react';
import { useShellStore } from '@/stores/shellStore';
import { SecondarySplitPane } from './SecondarySplitPane';

const MIN_SPLIT_CONTAINER_PX = 880;

interface SplitChatWrapperProps {
  children: React.ReactNode;
  primaryLabel?: string;
}

/**
 * Hosts optional side-by-side 2-pane split view inside the unified one-card.
 * Auto-collapses cleanly to single pane below 880px container width (matching
 * desktop's 440px minimum usable pane width).
 */
export function SplitChatWrapper({ children, primaryLabel }: SplitChatWrapperProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const split = useShellStore((s) => s.split);
  const setSplitFocused = useShellStore((s) => s.setSplitFocused);
  const setSplitRatio = useShellStore((s) => s.setSplitRatio);

  const [wideEnough, setWideEnough] = useState(true);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      setWideEnough(el.getBoundingClientRect().width >= MIN_SPLIT_CONTAINER_PX);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const showSplit = split.enabled && wideEnough;

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = containerRef.current;
    if (!el) return;
    e.preventDefault();
    setDragging(true);
    const rect = el.getBoundingClientRect();
    const onMove = (ev: PointerEvent) => {
      const next = (ev.clientX - rect.left) / Math.max(1, rect.width);
      setSplitRatio(next);
    };
    const onUp = () => {
      setDragging(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div ref={containerRef} className="poly-split-grid">
      <div
        className="poly-split-pane"
        style={{
          flex: showSplit ? `0 0 ${(split.ratio * 100).toFixed(2)}%` : '1 1 100%',
        }}
        data-focused={!showSplit || split.focusedPane === 'primary' ? 'true' : undefined}
        onPointerDown={() => {
          if (showSplit) setSplitFocused('primary');
        }}
      >
        {showSplit && primaryLabel && split.focusedPane === 'secondary' ? (
          <div className="poly-split-pane-label">{primaryLabel}</div>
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
            aria-valuemin={25}
            aria-valuemax={75}
            aria-valuenow={Math.round(split.ratio * 100)}
            className="poly-split-divider"
            data-dragging={dragging ? 'true' : undefined}
            onPointerDown={startDrag}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                setSplitRatio(split.ratio - 0.04);
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                setSplitRatio(split.ratio + 0.04);
              } else if (e.key === 'Home') {
                e.preventDefault();
                setSplitRatio(0.5);
              }
            }}
          />
          <SecondarySplitPane />
        </>
      ) : null}
    </div>
  );
}
