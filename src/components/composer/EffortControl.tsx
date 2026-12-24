import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import { getReasoningEffortLabel, type ReasoningEffort } from '@/lib/chatRuntime';
import { useThemeStore } from '@/stores/themeStore';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { mountPhosphorEffort } from './phosphor-effort.js';
import '@/styles/thinking-effort.css';

interface EffortControlProps {
  value: ReasoningEffort;
  options: ReasoningEffort[];
  onChange: (next: ReasoningEffort) => void;
  /** The model pins the effort — the trigger reads but cannot be opened. */
  disabled?: boolean;
  /** Same explanation the old <select> carried in its title attribute. */
  disabledTitle?: string;
  /** Optional resident or model name shown at the top of the effort popover. */
  agentLabel?: string;
}

const clampPosition = (position: number) => Math.max(0, Math.min(3, position));

const ARROW_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
]);

function positionForValue(value: ReasoningEffort, choices: readonly ReasoningEffort[]): number {
  if (choices.length <= 1) return 0;
  const idx = Math.max(0, choices.indexOf(value));
  return (idx / (choices.length - 1)) * 3;
}

function valueAtPosition(position: number, choices: readonly ReasoningEffort[]): ReasoningEffort | undefined {
  if (choices.length === 0) return undefined;
  if (choices.length === 1) return choices[0];
  const idx = Math.round((clampPosition(position) / 3) * (choices.length - 1));
  return choices[Math.max(0, Math.min(choices.length - 1, idx))];
}

/**
 * EffortControl — the thinking-effort chip and dendritic phosphor slider popover.
 *
 * Mounts the canonical `472×56` 2× canvas (`mountPhosphorEffort`, seed `7309`,
 * 5-stop dark/paper heat LUT) behind a native `<input type="range" min={0} max={3}
 * step={0.001}>` inside a 260px portal popover. Supports continuous scrubbing,
 * release-to-commit, detent Arrow stepping, and `Shift+Arrow` `0.03` micro-steps.
 */
export default function EffortControl({
  value,
  options,
  onChange,
  disabled = false,
  disabledTitle,
  agentLabel,
}: EffortControlProps) {
  const isDark = useThemeStore((s) => s.resolvedDark);
  const [open, setOpen] = useState(false);

  const choices = useMemo<ReasoningEffort[]>(() => {
    const unique: ReasoningEffort[] = [];
    for (const effort of options) {
      if (!unique.includes(effort)) unique.push(effort);
    }
    return unique.length > 0 ? unique : [value];
  }, [options, value]);

  const supported = !disabled && choices.length >= 2;
  const [position, setPosition] = useState(() => positionForValue(value, choices));
  const [popPos, setPopPos] = useState<{ top: number; left: number } | null>(null);

  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuItemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const fieldRef = useRef<ReturnType<typeof mountPhosphorEffort> | null>(null);
  const lastCommitRef = useRef<ReasoningEffort | null>(null);
  const selectedRef = useRef<ReasoningEffort>(value);
  const valueRef = useRef<ReasoningEffort>(value);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const selected = valueAtPosition(position, choices) ?? value;
  selectedRef.current = selected;
  valueRef.current = value;

  useEffect(() => {
    if (!supported && open) setOpen(false);
  }, [supported, open]);

  // Keep slider synced to the committed value whenever closed or prop updates.
  useEffect(() => {
    setPosition(positionForValue(value, choices));
  }, [value, choices, open]);

  // Position the portal popover cleanly above (or flipped below) the trigger chip.
  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !popRef.current) return;
    const place = () => {
      if (!triggerRef.current || !popRef.current) return;
      const tRect = triggerRef.current.getBoundingClientRect();
      const pRect = popRef.current.getBoundingClientRect();
      const width = pRect.width || 260;
      const height = pRect.height || 112;
      // When the effort chip sits in the meta row beneath the floating composer
      // capsule, lift the popover cleanly above the capsule so it never covers
      // the text field or Send button.
      const composerHost = triggerRef.current.closest(
        '.poly-composer-veil__inner, .cmp, .chat-empty-center',
      );
      const pill = composerHost?.querySelector<HTMLElement>('.cmp-pill');
      const pillRect = pill?.getBoundingClientRect();
      const anchorTop =
        pillRect && pillRect.height > 0 && pillRect.bottom <= tRect.top + 8 && tRect.top - pillRect.bottom < 48
          ? pillRect.top
          : tRect.top;
      const spaceAbove = anchorTop - 10;
      const spaceBelow = window.innerHeight - tRect.bottom - 10;
      const top = spaceAbove >= height + 8 || spaceAbove >= spaceBelow
        ? Math.max(8, anchorTop - height - 10)
        : Math.min(window.innerHeight - height - 8, tRect.bottom + 10);
      const rawLeft = tRect.left + tRect.width / 2 - width / 2;
      const clampedLeft = Math.max(
        8,
        Math.min(window.innerWidth - width - 8, rawLeft),
      );
      setPopPos({ top, left: clampedLeft });
    };
    let rafId = 0;
    const schedulePlace = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        place();
      });
    };
    place();
    window.addEventListener('resize', schedulePlace);
    window.addEventListener('scroll', schedulePlace, true);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', schedulePlace);
      window.removeEventListener('scroll', schedulePlace, true);
    };
  }, [open]);

  // Mount the phosphor dendritic canvas while the popover is open.
  useEffect(() => {
    if (!open || !supported || !canvasRef.current || !inputRef.current || !hostRef.current) {
      return undefined;
    }
    let mounted: ReturnType<typeof mountPhosphorEffort> | null = null;
    try {
      mounted = mountPhosphorEffort({
        canvas: canvasRef.current,
        input: inputRef.current,
        containers: popRef.current ? [popRef.current, hostRef.current] : [hostRef.current],
        themeRoot: hostRef.current,
      });
    } catch (error) {
      // Gracefully keep the accessible native slider if Canvas 2D is unavailable.
      if (error instanceof Error && error.message === 'Canvas 2D is unavailable.') {
        return undefined;
      }
      throw error;
    }
    fieldRef.current = mounted;
    return () => {
      mounted?.destroy();
      fieldRef.current = null;
    };
  }, [open, supported]);

  // Refresh phosphor palette immediately when toggling Black <-> Paper.
  useEffect(() => {
    if (hostRef.current) {
      hostRef.current.dataset.theme = isDark ? 'inverse' : 'paper';
    }
    fieldRef.current?.refreshTheme();
  }, [isDark, open]);

  // Sync live range position to the canvas without waiting for another input event.
  useLayoutEffect(() => {
    if (!open || !inputRef.current) return;
    inputRef.current.value = String(clampPosition(position));
    fieldRef.current?.update();
  }, [open, position]);

  const closeAndReturnFocus = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }, []);

  useDialogFocus({
    active: open,
    containerRef: popRef,
    initialFocusRef: inputRef,
    onEscape: closeAndReturnFocus,
    trapFocus: true,
    restoreFocus: true,
  });

  // Focus the range slider synchronously on open so keyboard users can step immediately.
  useEffect(() => {
    if (open) {
      lastCommitRef.current = null;
      inputRef.current?.focus();
    }
  }, [open]);

  // Outside click commits any arrow-previewed choice and closes; Escape is handled by useDialogFocus.
  useEffect(() => {
    if (!open) return undefined;
    const onDocMouse = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target)) return;
      if (popRef.current?.contains(target)) return;
      if (supported && selectedRef.current !== valueRef.current && selectedRef.current !== lastCommitRef.current) {
        lastCommitRef.current = selectedRef.current;
        onChangeRef.current(selectedRef.current);
      }
      setOpen(false);
    };
    document.addEventListener('mousedown', onDocMouse);
    return () => {
      document.removeEventListener('mousedown', onDocMouse);
    };
  }, [open, supported]);

  const commitChoice = (choice: ReasoningEffort) => {
    if (!supported) return;
    const snapped = positionForValue(choice, choices);
    setPosition(snapped);
    if (inputRef.current) inputRef.current.value = String(snapped);
    fieldRef.current?.update();
    if (choice !== value && choice !== lastCommitRef.current) {
      lastCommitRef.current = choice;
      onChange(choice);
    }
  };

  const selectAt = (rawPosition: number) => {
    const next = clampPosition(rawPosition);
    if (inputRef.current) inputRef.current.value = String(next);
    fieldRef.current?.update();
    setPosition(next);
  };

  const commit = () => {
    if (!supported || !inputRef.current) return;
    // Live input value is authoritative at release after a fast pointer drag.
    const next = valueAtPosition(Number(inputRef.current.value), choices);
    if (!next) return;
    const snapped = positionForValue(next, choices);
    setPosition(snapped);
    if (inputRef.current) inputRef.current.value = String(snapped);
    fieldRef.current?.update();
    if (next !== value && next !== lastCommitRef.current) {
      lastCommitRef.current = next;
      onChange(next);
    }
  };

  const headerName = agentLabel?.trim() || 'Luca';
  const selectedLabel = getReasoningEffortLabel(selected);
  const committedLabel = getReasoningEffortLabel(value);
  const statusText =
    selected === value ? 'Selected for next message' : 'Release to select effort';

  return (
    <div ref={wrapRef} className="effort-wrap">
      <button
        ref={triggerRef}
        type="button"
        className={`cmp-ctl effort-trigger${open ? ' open' : ''}`}
        disabled={!supported}
        title={!supported ? (disabledTitle || `Thinking effort is fixed at ${committedLabel}`) : undefined}
        aria-label={`Thinking effort: ${committedLabel}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (!supported) return;
          setPosition(positionForValue(value, choices));
          setOpen((v) => !v);
        }}
      >
        <span>{committedLabel}</span>
        <ChevronDown size={12} strokeWidth={1.6} aria-hidden="true" />
      </button>

      {open && createPortal(
        <div
          ref={popRef}
          className="effort-pop thinking-effort-picker__content"
          role="dialog"
          aria-label="Thinking effort"
          tabIndex={-1}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              closeAndReturnFocus();
            }
          }}
          style={{
            ...(popPos ? { top: popPos.top, left: popPos.left } : { visibility: 'hidden' }),
            width: 'min(260px, calc(100vw - 24px))',
            padding: 12,
            borderRadius: 'var(--r-card, 16px)',
            background: 'hsl(var(--popover, var(--mn-raised)))',
            borderColor: 'hsl(var(--mn-border))',
            zIndex: 'var(--z-popover, 210)' as unknown as number,
          }}
        >
          <div
            ref={hostRef}
            className="thinking-effort"
            data-theme={isDark ? 'inverse' : 'paper'}
            style={
              { '--ink': isDark ? '#f3f4f6' : '#15161b' } as React.CSSProperties
            }
          >
            <div
              className="thinking-effort-picker__header"
              style={{ fontSize: 'var(--text-ui, 0.8125rem)', lineHeight: 1.3 }}
            >
              {headerName}
            </div>
            <div
              className="thinking-effort__meta"
              style={{ fontSize: 'var(--text-meta, 0.6875rem)', lineHeight: 1.3 }}
            >
              <span>Thinking effort</span>
              <span style={{ color: 'hsl(var(--foreground))' }}>{selectedLabel}</span>
            </div>
            <div
              className="thinking-effort__track"
              data-inert={!supported ? 'true' : undefined}
            >
              {supported && (
                <canvas
                  ref={canvasRef}
                  data-testid="phosphor-effort-canvas"
                  aria-hidden="true"
                  tabIndex={-1}
                />
              )}
              <input
                ref={inputRef}
                data-testid="thinking-effort"
                aria-label="Thinking effort"
                aria-valuetext={selectedLabel}
                type="range"
                min={0}
                max={3}
                step={0.001}
                value={supported ? clampPosition(position) : 0}
                disabled={!supported}
                onChange={(event) => selectAt(Number(event.currentTarget.value))}
                onPointerDown={() => {
                  lastCommitRef.current = null;
                }}
                onPointerUp={commit}
                onPointerCancel={commit}
                onBlur={(event) => {
                  if (event.relatedTarget && popRef.current?.contains(event.relatedTarget as Node)) {
                    return;
                  }
                  commit();
                }}
                onKeyUp={(event) => {
                  if (ARROW_KEYS.has(event.key)) commit();
                }}
                onKeyDown={(event) => {
                  const key = event.key;
                  if (key === 'Escape') {
                    event.preventDefault();
                    closeAndReturnFocus();
                    return;
                  }
                  if (key === 'Enter') {
                    event.preventDefault();
                    commit();
                    closeAndReturnFocus();
                    return;
                  }
                  if (!ARROW_KEYS.has(key)) return;
                  event.preventDefault();
                  lastCommitRef.current = null;
                  if (key === 'Home') return selectAt(0);
                  if (key === 'End') return selectAt(3);
                  const direction =
                    key === 'ArrowRight' || key === 'ArrowUp' ? 1 : -1;
                  const current = Number(event.currentTarget.value);
                  if (event.shiftKey) return selectAt(current + direction * 0.03);
                  const step = 3 / Math.max(1, choices.length - 1);
                  const index = current / step;
                  const nextIndex =
                    direction > 0
                      ? Math.floor(index + 0.000001) + 1
                      : Math.ceil(index - 0.000001) - 1;
                  selectAt(nextIndex * step);
                }}
              />
            </div>
            {supported && (
              <div
                className="poly-effort-menu"
                role="menu"
                aria-label="Thinking effort levels"
              >
                {choices.map((choice, idx) => {
                  const isChecked = choice === selected;
                  const choiceLabel = getReasoningEffortLabel(choice);
                  return (
                    <button
                      key={choice}
                      ref={(node) => { menuItemRefs.current[idx] = node; }}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isChecked}
                      tabIndex={isChecked ? 0 : -1}
                      className="poly-effort-menu__item"
                      onClick={() => {
                        commitChoice(choice);
                        closeAndReturnFocus();
                      }}
                      onBlur={(event) => {
                        if (event.relatedTarget && popRef.current?.contains(event.relatedTarget as Node)) {
                          return;
                        }
                        if (selectedRef.current !== valueRef.current && selectedRef.current !== lastCommitRef.current) {
                          commitChoice(selectedRef.current);
                        }
                      }}
                      onKeyDown={(event) => {
                        const key = event.key;
                        if (key === 'Escape') {
                          event.preventDefault();
                          closeAndReturnFocus();
                          return;
                        }
                        let nextIdx: number | null = null;
                        if (key === 'ArrowDown' || key === 'ArrowRight') {
                          nextIdx = (idx + 1) % choices.length;
                        } else if (key === 'ArrowUp' || key === 'ArrowLeft') {
                          nextIdx = (idx - 1 + choices.length) % choices.length;
                        } else if (key === 'Home') {
                          nextIdx = 0;
                        } else if (key === 'End') {
                          nextIdx = choices.length - 1;
                        } else if (key === 'Enter' || key === ' ') {
                          event.preventDefault();
                          commitChoice(choice);
                          closeAndReturnFocus();
                          return;
                        }
                        if (nextIdx !== null) {
                          event.preventDefault();
                          const nextChoice = choices[nextIdx];
                          if (nextChoice) {
                            lastCommitRef.current = null;
                            selectAt(positionForValue(nextChoice, choices));
                            menuItemRefs.current[nextIdx]?.focus();
                          }
                        }
                      }}
                    >
                      {choiceLabel}
                    </button>
                  );
                })}
              </div>
            )}
            <p
              className="thinking-effort__status"
              role="status"
              aria-live="polite"
              style={{
                fontSize: '0.6875rem',
                lineHeight: 1.35,
                color: 'hsl(var(--muted-foreground))',
                marginBottom: 0,
              }}
            >
              {statusText}
            </p>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
