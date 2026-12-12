import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SmilePlus } from 'lucide-react';
import '@/styles/shell-tapbacks.css';
import {
  TAPBACK_DEFINITIONS,
  type TapbackKind,
  type TapbackSummary,
} from '@/lib/tapbacks';

/**
 * Crisp custom vector marks modeled after Apple Messages' classic six tapbacks:
 * Love (heart), Like (thumbs up), Dislike (thumbs down), Laugh (stacked HA HA),
 * Emphasize (!!), and Question (?).
 */
export function TapbackGlyph({
  kind,
  size = 16,
  className,
}: {
  kind: TapbackKind;
  size?: number;
  className?: string;
}) {
  switch (kind) {
    case 'heart':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="currentColor"
          className={className}
          aria-hidden="true"
        >
          <path d="M10 17.2c-.34 0-.67-.13-.93-.37C5.2 13.3 2.5 10.72 2.5 7.45 2.5 4.92 4.46 3 6.95 3c1.38 0 2.68.67 3.05 1.72C10.37 3.67 11.67 3 13.05 3 15.54 3 17.5 4.92 17.5 7.45c0 3.27-2.7 5.85-6.57 9.38-.26.24-.59.37-.93.37Z" />
        </svg>
      );
    case 'thumbs_up':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="currentColor"
          className={className}
          aria-hidden="true"
        >
          <path d="M5.25 9.25H3.4c-.5 0-.9.4-.9.9v6.2c0 .5.4.9.9.9h1.85c.5 0 .9-.4.9-.9v-6.2c0-.5-.4-.9-.9-.9ZM16.85 9.4c-.33-.44-.86-.68-1.43-.68h-3.22l.58-2.78c.15-.74-.14-1.5-.73-1.97-.39-.31-.94-.32-1.35-.02-.22.16-.39.39-.49.65L7.9 9.15c-.12.23-.18.48-.18.74v5.76c0 .88.72 1.6 1.6 1.6h4.93c.82 0 1.54-.55 1.75-1.34l1.16-4.47c.16-.62.05-1.29-.31-2.04Z" />
        </svg>
      );
    case 'thumbs_down':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="currentColor"
          className={className}
          aria-hidden="true"
        >
          <path d="M5.25 10.75H3.4c-.5 0-.9-.4-.9-.9v-6.2c0-.5.4-.9.9-.9h1.85c.5 0 .9.4.9.9v6.2c0 .5-.4.9-.9.9ZM16.85 10.6c-.33.44-.86.68-1.43.68h-3.22l.58 2.78c.15.74-.14 1.5-.73 1.97-.39.31-.94.32-1.35.02-.22-.16-.39-.39-.49-.65L7.9 10.85c-.12-.23-.18-.48-.18-.74V4.35c0-.88.72-1.6 1.6-1.6h4.93c.82 0 1.54.55 1.75 1.34l1.16 4.47c.16.62.05 1.29-.31 2.04Z" />
        </svg>
      );
    case 'haha':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 22 20"
          fill="currentColor"
          className={className}
          aria-hidden="true"
        >
          <text
            x="10.2"
            y="9.4"
            textAnchor="middle"
            fontFamily="-apple-system, BlinkMacSystemFont, 'SF Pro Rounded', 'SF Pro Display', system-ui, sans-serif"
            fontWeight="800"
            fontStyle="italic"
            fontSize="8.3"
            letterSpacing="-0.5"
          >
            HA
          </text>
          <text
            x="11.6"
            y="17.3"
            textAnchor="middle"
            fontFamily="-apple-system, BlinkMacSystemFont, 'SF Pro Rounded', 'SF Pro Display', system-ui, sans-serif"
            fontWeight="800"
            fontStyle="italic"
            fontSize="8.3"
            letterSpacing="-0.5"
          >
            HA
          </text>
        </svg>
      );
    case 'exclaim':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="currentColor"
          className={className}
          aria-hidden="true"
        >
          <rect x="5.4" y="2.8" width="2.9" height="9.4" rx="1.45" />
          <circle cx="6.85" cy="15.7" r="1.65" />
          <rect x="11.7" y="2.8" width="2.9" height="9.4" rx="1.45" />
          <circle cx="13.15" cy="15.7" r="1.65" />
        </svg>
      );
    case 'question':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="currentColor"
          className={className}
          aria-hidden="true"
        >
          <path d="M10.05 2.75c-2.66 0-4.4 1.56-4.48 3.92-.02.63.48 1.15 1.12 1.15.58 0 1.07-.44 1.12-1.01.1-1.08.84-1.82 2.14-1.82 1.24 0 2.02.66 2.02 1.65 0 .82-.41 1.3-1.45 1.93-1.26.76-1.8 1.5-1.8 2.9v.38c0 .65.52 1.17 1.17 1.17s1.17-.52 1.17-1.17v-.2c0-.72.33-1.14 1.29-1.72 1.44-.86 2.2-1.84 2.2-3.42 0-2.25-1.8-3.76-4.5-3.76Zm-.16 11.45a1.65 1.65 0 1 0 0 3.3 1.65 1.65 0 0 0 0-3.3Z" />
        </svg>
      );
  }
}

export function TapbackPicker({
  open,
  align = 'left',
  selectedKind,
  onSelect,
  onClose,
}: {
  open: boolean;
  align?: 'left' | 'right';
  selectedKind: TapbackKind | null;
  onSelect: (kind: TapbackKind) => void;
  onClose: () => void;
}) {
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const [side, setSide] = useState<'top' | 'bottom'>('top');

  useLayoutEffect(() => {
    if (!open) {
      setSide('top');
      return;
    }
    const node = pickerRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const scrollHost = node.closest('.groups-transcript, .chat-scroll-area');
    const topLimit = scrollHost ? scrollHost.getBoundingClientRect().top + 12 : 76;
    if (rect.top < topLimit) {
      setSide('bottom');
    } else {
      setSide('top');
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;

    prevFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const initialIdx = selectedKind
      ? Math.max(0, TAPBACK_DEFINITIONS.findIndex((d) => d.kind === selectedKind))
      : 0;
    const focusRaf = window.requestAnimationFrame(() => {
      optionRefs.current[initialIdx]?.focus({ preventScroll: true });
    });

    const handlePointerDown = (event: PointerEvent) => {
      const node = pickerRef.current;
      if (node && !node.contains(event.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        prevFocusRef.current?.focus?.({ preventScroll: true });
      }
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.cancelAnimationFrame(focusRaf);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, onClose, selectedKind]);

  if (!open) return null;

  const focusOption = (nextIdx: number) => {
    const count = TAPBACK_DEFINITIONS.length;
    const normalized = ((nextIdx % count) + count) % count;
    optionRefs.current[normalized]?.focus({ preventScroll: true });
  };

  return (
    <div
      ref={pickerRef}
      className="poly-tapback-picker"
      data-align={align}
      data-side={side}
      role="toolbar"
      aria-label="Tapback reactions"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        const currentIdx = optionRefs.current.findIndex((btn) => btn === document.activeElement);
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          focusOption((currentIdx >= 0 ? currentIdx : 0) + 1);
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault();
          focusOption((currentIdx >= 0 ? currentIdx : 0) - 1);
        } else if (event.key === 'Home') {
          event.preventDefault();
          focusOption(0);
        } else if (event.key === 'End') {
          event.preventDefault();
          focusOption(TAPBACK_DEFINITIONS.length - 1);
        }
      }}
    >
      {TAPBACK_DEFINITIONS.map((def, index) => {
        const active = selectedKind === def.kind;
        return (
          <button
            key={def.kind}
            ref={(node) => {
              optionRefs.current[index] = node;
            }}
            type="button"
            className="poly-tapback-option"
            data-kind={def.kind}
            data-active={active ? 'true' : undefined}
            style={{ ['--tb-idx' as string]: index } as React.CSSProperties}
            aria-label={active ? `Remove ${def.label}` : def.label}
            aria-pressed={active}
            title={def.label}
            onClick={(event) => {
              event.stopPropagation();
              onSelect(def.kind);
              onClose();
            }}
          >
            <TapbackGlyph kind={def.kind} size={17} />
          </button>
        );
      })}
    </div>
  );
}

export function TapbackBadges({
  summaries,
  placement,
  align = 'left',
  onToggleKind,
  onOpenPicker,
}: {
  summaries: readonly TapbackSummary[];
  placement: 'corner' | 'inline';
  align?: 'left' | 'right';
  onToggleKind: (kind: TapbackKind) => void;
  onOpenPicker?: () => void;
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const pressTimerRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);

  const clearPressTimer = useCallback(() => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearPressTimer, [clearPressTimer]);

  useEffect(() => {
    if (!detailsOpen) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (hostRef.current && !hostRef.current.contains(event.target as Node)) {
        setDetailsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setDetailsOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [detailsOpen]);

  if (!summaries.length) return null;

  const totalReactions = summaries.reduce((acc, s) => acc + s.count, 0);
  const hasMultipleOrOther = totalReactions > 1 || summaries.some((s) => !s.reactedBySelf);
  const srSummary = summaries.map((s) => s.tooltip).join('. ');

  return (
    <div
      ref={hostRef}
      className="poly-tapback-badges"
      data-placement={placement}
      data-align={align}
      onClick={(event) => event.stopPropagation()}
    >
      {summaries.map((item) => (
        <button
          key={item.kind}
          type="button"
          className="poly-tapback-badge"
          data-kind={item.kind}
          data-self={item.reactedBySelf ? 'true' : undefined}
          title={item.tooltip}
          aria-label={item.reactedBySelf ? `${item.tooltip}. Click to remove.` : `${item.tooltip}. Click to react.`}
          aria-pressed={item.reactedBySelf}
          onContextMenu={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setDetailsOpen((v) => !v);
          }}
          onPointerDown={(event) => {
            if (event.pointerType !== 'touch') return;
            longPressedRef.current = false;
            clearPressTimer();
            pressTimerRef.current = window.setTimeout(() => {
              longPressedRef.current = true;
              setDetailsOpen(true);
            }, 360);
          }}
          onPointerUp={clearPressTimer}
          onPointerCancel={clearPressTimer}
          onClick={(event) => {
            event.stopPropagation();
            if (longPressedRef.current) {
              longPressedRef.current = false;
              return;
            }
            onToggleKind(item.kind);
          }}
        >
          <TapbackGlyph kind={item.kind} size={13} />
          {item.count > 1 && <span className="poly-tapback-badge__count">{item.count}</span>}
        </button>
      ))}
      {hasMultipleOrOther ? (
        <button
          type="button"
          className="poly-tapback-who-btn"
          aria-label="See who reacted"
          aria-expanded={detailsOpen}
          title="Who reacted"
          onClick={(event) => {
            event.stopPropagation();
            setDetailsOpen((v) => !v);
          }}
        >
          ···
        </button>
      ) : null}
      {placement === 'inline' && onOpenPicker ? (
        <button
          type="button"
          className="poly-tapback-add"
          aria-label="Add tapback reaction"
          title="React"
          onClick={(event) => {
            event.stopPropagation();
            onOpenPicker();
          }}
        >
          <SmilePlus size={12} strokeWidth={1.75} aria-hidden="true" />
        </button>
      ) : null}
      {detailsOpen ? (
        <div
          className="poly-tapback-details"
          data-align={align}
          role="dialog"
          aria-label="Who reacted"
        >
          <div className="poly-tapback-details__head">Reactions</div>
          <div className="poly-tapback-details__list">
            {summaries.map((item) => (
              <button
                key={item.kind}
                type="button"
                className="poly-tapback-details__row"
                data-self={item.reactedBySelf ? 'true' : undefined}
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleKind(item.kind);
                }}
              >
                <span className="poly-tapback-details__glyph" data-kind={item.kind}>
                  <TapbackGlyph kind={item.kind} size={14} />
                </span>
                <span className="poly-tapback-details__copy">
                  <span className="poly-tapback-details__actors">{item.actors.join(', ')}</span>
                  <span className="poly-tapback-details__label">
                    {item.label}{item.reactedBySelf ? ' · Tap to remove' : ''}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <span className="sr-only" role="status" aria-live="polite">
        {srSummary}
      </span>
    </div>
  );
}

export function TapbackQuickTrigger({
  open,
  onToggle,
  className,
}: {
  open: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={className ? `poly-tapback-trigger ${className}` : 'poly-tapback-trigger'}
      data-active={open ? 'true' : undefined}
      aria-label="Add tapback reaction"
      aria-expanded={open}
      title="Tapback"
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
    >
      <SmilePlus size={13} strokeWidth={1.7} aria-hidden="true" />
    </button>
  );
}

/**
 * Natural iMessage trigger gestures for any message surface:
 * - Right-click when no text is highlighted opens Tapbacks cleanly
 * - Double-click (for compact bubbles) pops Tapbacks directly
 * - Touch long-press (~380ms without drag) pops Tapbacks on mobile/tablet
 */
export function useTapbackGestures({
  enabled,
  enableDoubleClick = false,
  onOpen,
}: {
  enabled: boolean;
  enableDoubleClick?: boolean;
  onOpen: () => void;
}) {
  const timerRef = useRef<number | null>(null);
  const startPointRef = useRef<{ x: number; y: number } | null>(null);

  const clearLongPress = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPointRef.current = null;
  }, []);

  useEffect(() => clearLongPress, [clearLongPress]);

  const onContextMenu = useCallback(
    (event: React.MouseEvent) => {
      if (!enabled) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('a, button, input, textarea, pre, code')) return;
      const selection = window.getSelection?.()?.toString().trim();
      if (selection) return;
      event.preventDefault();
      onOpen();
    },
    [enabled, onOpen],
  );

  const onDoubleClick = useCallback(
    (event: React.MouseEvent) => {
      if (!enabled || !enableDoubleClick) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('a, button, input, textarea, pre, code')) return;
      window.getSelection?.()?.removeAllRanges();
      onOpen();
    },
    [enabled, enableDoubleClick, onOpen],
  );

  const onPointerDown = useCallback(
    (event: React.PointerEvent) => {
      if (!enabled || event.pointerType !== 'touch') return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('a, button, input, textarea')) return;
      clearLongPress();
      startPointRef.current = { x: event.clientX, y: event.clientY };
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        startPointRef.current = null;
        try {
          navigator.vibrate?.(10);
        } catch {
          // Optional tactile feedback.
        }
        onOpen();
      }, 380);
    },
    [enabled, clearLongPress, onOpen],
  );

  const onPointerMove = useCallback(
    (event: React.PointerEvent) => {
      const origin = startPointRef.current;
      if (!origin) return;
      const dx = event.clientX - origin.x;
      const dy = event.clientY - origin.y;
      if (dx * dx + dy * dy > 100) {
        clearLongPress();
      }
    },
    [clearLongPress],
  );

  return {
    onContextMenu,
    onDoubleClick,
    onPointerDown,
    onPointerMove,
    onPointerUp: clearLongPress,
    onPointerCancel: clearLongPress,
  };
}
