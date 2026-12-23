import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Plus, SmilePlus } from 'lucide-react';
import '@/styles/shell-tapbacks.css';
import {
  TAPBACK_DEFINITIONS,
  getTapbackEmoji,
  normalizeTapbackKind,
  recordRecentEmoji,
  type TapbackKind,
  type TapbackSummary,
} from '@/lib/tapbacks';

const LazyEmojiReactionDrawer = lazy(() => import('./EmojiReactionDrawer'));

/**
 * Full-color emoji renderer for classic Apple Tapbacks and arbitrary Unicode
 * emoji reactions, optically aligned on native Apple/OS color emoji glyphs.
 */
export function TapbackGlyph({
  kind,
  size = 18,
  className,
}: {
  kind: TapbackKind;
  size?: number;
  className?: string;
}) {
  const emoji = getTapbackEmoji(kind);
  return (
    <span
      className={className ? `poly-emoji-glyph ${className}` : 'poly-emoji-glyph'}
      style={{ fontSize: `${size}px` }}
      aria-hidden="true"
    >
      {emoji}
    </span>
  );
}

export function TapbackPicker({
  open,
  align = 'left',
  selectedKind,
  selectedKinds,
  onSelect,
  onClose,
}: {
  open: boolean;
  align?: 'left' | 'right';
  selectedKind?: TapbackKind | null;
  selectedKinds?: ReadonlySet<TapbackKind>;
  onSelect: (kind: TapbackKind) => void;
  onClose: () => void;
}) {
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const moreBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const [side, setSide] = useState<'top' | 'bottom'>('top');
  const [emojiDrawerOpen, setEmojiDrawerOpen] = useState(false);

  const activeSet = useMemo(() => {
    if (selectedKinds) return selectedKinds;
    const set = new Set<TapbackKind>();
    if (selectedKind) {
      const normalized = normalizeTapbackKind(selectedKind);
      if (normalized) set.add(normalized);
    }
    return set;
  }, [selectedKind, selectedKinds]);

  const hasCustomActive = useMemo(() => {
    const classicKinds = new Set<string>(TAPBACK_DEFINITIONS.map((d) => d.kind));
    for (const kind of activeSet) {
      if (!classicKinds.has(kind)) return true;
    }
    return false;
  }, [activeSet]);

  useEffect(() => {
    if (!open) setEmojiDrawerOpen(false);
  }, [open]);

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

  const activeSetRef = useRef(activeSet);
  activeSetRef.current = activeSet;

  // Capture previously focused element & move initial focus ONLY when picker opens.
  useEffect(() => {
    if (!open) return;

    prevFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const firstActiveIdx = TAPBACK_DEFINITIONS.findIndex((d) => activeSetRef.current.has(d.kind));
    const initialIdx = firstActiveIdx >= 0 ? firstActiveIdx : 0;
    const focusRaf = window.requestAnimationFrame(() => {
      optionRefs.current[initialIdx]?.focus({ preventScroll: true });
    });

    return () => {
      window.cancelAnimationFrame(focusRaf);
    };
  }, [open]);

  // Global outside-click & Escape handling (kept separate so opening EmojiReactionDrawer
  // does not overwrite prevFocusRef or steal focus back from the drawer search input).
  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      const node = pickerRef.current;
      if (node && !node.contains(event.target as Node)) {
        setEmojiDrawerOpen(false);
        onClose();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (emojiDrawerOpen) {
          setEmojiDrawerOpen(false);
          moreBtnRef.current?.focus({ preventScroll: true });
          return;
        }
        onClose();
        prevFocusRef.current?.focus?.({ preventScroll: true });
      }
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, onClose, emojiDrawerOpen]);

  const handleCommitReaction = useCallback(
    (kind: TapbackKind) => {
      recordRecentEmoji(kind);
      onSelect(kind);
      setEmojiDrawerOpen(false);
      onClose();
    },
    [onSelect, onClose],
  );

  if (!open) return null;

  const focusableButtons = (): Array<HTMLButtonElement | null> => [
    ...optionRefs.current.slice(0, TAPBACK_DEFINITIONS.length),
    moreBtnRef.current,
  ];

  const focusOption = (nextIdx: number) => {
    const buttons = focusableButtons();
    const count = buttons.length;
    const normalized = ((nextIdx % count) + count) % count;
    buttons[normalized]?.focus({ preventScroll: true });
  };

  return (
    <div
      ref={pickerRef}
      className="poly-tapback-picker"
      data-align={align}
      data-side={side}
      data-expanded={emojiDrawerOpen ? 'true' : undefined}
      role="toolbar"
      aria-label="Tapback reactions"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (emojiDrawerOpen) return;
        const buttons = focusableButtons();
        const currentIdx = buttons.findIndex((btn) => btn === document.activeElement);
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
          const lastTapbackIdx = TAPBACK_DEFINITIONS.length - 1;
          focusOption(currentIdx === lastTapbackIdx ? buttons.length - 1 : lastTapbackIdx);
        }
      }}
    >
      {TAPBACK_DEFINITIONS.map((def, index) => {
        const active = activeSet.has(def.kind);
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
              handleCommitReaction(def.kind);
            }}
          >
            <TapbackGlyph kind={def.kind} size={20} />
          </button>
        );
      })}
      <span className="poly-tapback-divider" aria-hidden="true" />
      <button
        ref={moreBtnRef}
        type="button"
        className="poly-tapback-more"
        data-active={emojiDrawerOpen || hasCustomActive ? 'true' : undefined}
        style={{ ['--tb-idx' as string]: TAPBACK_DEFINITIONS.length } as React.CSSProperties}
        aria-label="More emoji reactions"
        aria-expanded={emojiDrawerOpen}
        aria-haspopup="dialog"
        title="More emojis"
        onClick={(event) => {
          event.stopPropagation();
          setEmojiDrawerOpen((prev) => !prev);
        }}
      >
        <Plus size={15} strokeWidth={2.1} aria-hidden="true" />
      </button>

      {emojiDrawerOpen ? (
        <Suspense
          fallback={
            <div className="poly-emoji-drawer poly-emoji-drawer--loading" data-align={align} data-side={side}>
              Loading emojis…
            </div>
          }
        >
          <LazyEmojiReactionDrawer
            align={align}
            side={side}
            selectedKinds={activeSet}
            onSelect={handleCommitReaction}
            onClose={() => {
              setEmojiDrawerOpen(false);
              moreBtnRef.current?.focus({ preventScroll: true });
            }}
          />
        </Suspense>
      ) : null}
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
          <TapbackGlyph kind={item.kind} size={placement === 'corner' ? 14.5 : 14} />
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
          aria-label="Add emoji reaction"
          title="Add reaction"
          onClick={(event) => {
            event.stopPropagation();
            onOpenPicker();
          }}
        >
          <SmilePlus size={12.5} strokeWidth={1.75} aria-hidden="true" />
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
                  <TapbackGlyph kind={item.kind} size={15} />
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
      title="React"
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
