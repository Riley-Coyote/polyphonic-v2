import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Beta.14 loading reveal threshold: suppress skeletons and panel busy marks
 * for fast loads so brief transitions stay completely still.
 */
export const LOADING_REVEAL_DELAY_MS = 250;

function useDelayedFlag(active: boolean, delayMs: number): boolean {
  const [visible, setVisible] = useState(active && delayMs <= 0);

  useEffect(() => {
    if (!active) {
      setVisible(false);
      return;
    }
    if (delayMs <= 0) {
      setVisible(true);
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [active, delayMs]);

  return visible;
}

/**
 * Quiet house busy indicator for surface-level waits (panels, drawers, views).
 * Styling lives under `:root[data-luca-shell]` in `src/styles/shell-tokens.css`
 * with automatic `prefers-reduced-motion` settling.
 */
export function BusyMark({
  label,
  accessibleName = 'Working',
  className,
  delayMs = 0,
}: {
  label?: string;
  accessibleName?: string;
  className?: string;
  delayMs?: number;
}) {
  const show = useDelayedFlag(true, delayMs);
  if (!show) return null;

  return (
    <span
      className={cn('poly-busy-mark', className)}
      role="status"
      aria-live="polite"
      aria-label={label ? undefined : accessibleName}
    >
      <span className="poly-busy-mark__dots" aria-hidden="true">
        <span className="poly-busy-mark__dot" />
        <span className="poly-busy-mark__dot" />
        <span className="poly-busy-mark__dot" />
      </span>
      {label ? <span>{label}</span> : null}
    </span>
  );
}

/**
 * Minimal stroke spinner reserved strictly for micro-waits inside buttons.
 */
export function Spinner({
  size = 14,
  label = 'Loading',
  className,
}: {
  size?: number;
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={cn('poly-spinner', className)}
      style={{ width: size, height: size }}
      role="status"
      aria-label={label}
    />
  );
}

/**
 * Neutral luminance-pulsing placeholder bar (`1000ms`, zero diagonal sweep).
 */
export function SkeletonBar({
  className,
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  return <span className={cn('poly-skel-bar', className)} style={style} aria-hidden="true" />;
}

/**
 * Coordinates delayed skeleton display (`LOADING_REVEAL_DELAY_MS`) and the
 * `400ms` 2px blur-resolve crossfade once content transitions from loading to ready.
 */
export function SkeletonReveal({
  loading,
  fallback,
  children,
  delayMs = LOADING_REVEAL_DELAY_MS,
  className,
}: {
  loading: boolean;
  fallback: ReactNode;
  children: ReactNode;
  delayMs?: number;
  className?: string;
}) {
  const showFallback = useDelayedFlag(loading, delayMs);
  const sawFallbackRef = useRef(false);
  const [animateIn, setAnimateIn] = useState(false);

  useEffect(() => {
    if (loading && showFallback) {
      sawFallbackRef.current = true;
      setAnimateIn(false);
    } else if (!loading && sawFallbackRef.current) {
      sawFallbackRef.current = false;
      setAnimateIn(true);
    }
  }, [loading, showFallback]);

  if (loading) {
    return showFallback ? <div className={className}>{fallback}</div> : null;
  }

  return (
    <div className={cn(animateIn && 'poly-skel-reveal', className)}>
      {children}
    </div>
  );
}
