/**
 * MindStage — Full-bleed WebGL2 Mnemos Mind stage with WP-87a Daylight Ink
 * Print, WP-85 2-minute hidden-window lifecycle + `sameReading` stability,
 * transparent pointer-through head overlay, floating opaque picked-memory
 * plate (right > 860px, wide bottom <= 860px with ordered a/b/c fallback +
 * 16px scroll fade masks), and automatic seamless 2D fallback.
 */
import * as React from 'react';
import { NotebookText, Search, Tag, X } from 'lucide-react';

import './mnemos-mind.css';
import { cn } from '@/lib/utils';
import { drawingFirstLine } from '@/lib/mnemos/drawingShape';
import { searchMindMemories } from '@/lib/mnemos/mindSearch';
import {
  nothingToDraw,
  pulseForFrame,
  sameReading,
  type FeedHoldings,
} from '@/lib/mnemos/mindFeed';
import {
  LET_GO_AFTER_MS,
  browserClockWorld,
  keepSame,
  placeClock,
  type Hold,
} from '@/lib/mnemos/placeClock';
import type {
  NotebookBundle,
  NotebookMemories,
  NotebookMemory,
} from '@/lib/mnemos/types';
import { plural, signedBy, stateWords } from '@/lib/mnemos/words';
import { MemoryDrawing } from '../MemoryDrawing';
import {
  CANNOT_DRAW,
  DRAWING,
  MindFrame,
  coloursOf,
  isDay,
  lightOf,
  mindNumbers,
  type MindInsets,
  type MindState,
} from './mindFrame';

const NARROW_PX = 860;
/** Vertical clearance under a centred memory disc on narrow panes. */
const UNDER_MEMORY = 48;
/** Margin above the `#recall` strip, and above the pane's bottom edge without it. */
const OVER_STRIP = 12;
const OVER_FOOT = 20;

export interface MindStageProps {
  bundle: NotebookBundle;
  agentName: string;
  initialMemoryId?: string | null;
  onOpenMemory?: (memoryId: string) => void;
  onBackToMemories?: () => void;
  fallback2D?: React.ReactNode;
  /** Whether The mind is the active visible room (pauses GPU cleanly when false). */
  shown?: boolean;
  /** Whether initial cloud memories are still loading (avoids flashing an empty state). */
  loading?: boolean;
  /** Optional callback fired when the Mind drawing state updates (used for seamless morph handoffs). */
  onStateChange?: (state: MindState) => void;
  className?: string;
}

function sinceDayLabel(memories: readonly NotebookMemory[]): string | null {
  let earliest = Number.POSITIVE_INFINITY;
  for (const m of memories) {
    if (!m.born) continue;
    const t = Date.parse(m.born);
    if (!Number.isNaN(t) && t < earliest) earliest = t;
  }
  if (!Number.isFinite(earliest)) return null;
  const d = new Date(earliest);
  const now = new Date();
  return d.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

function uniqueLinkCount(memories: readonly NotebookMemory[]): number {
  const index = new Map<string, number>();
  memories.forEach((m, i) => index.set(m.id, i));
  let count = 0;
  memories.forEach((m, s) => {
    const ties = m.ties;
    if (!Array.isArray(ties)) return;
    for (const tie of ties) {
      const t = index.get(tie[0]);
      if (t === undefined) continue;
      const out = tie[5];
      if (out === undefined ? s > t : !out) continue;
      count += 1;
    }
  });
  return count;
}

function bundleNumbers(bundle: NotebookBundle, reach: number): string {
  const memories = bundle.memories.memories;
  const states = bundle.life.memory.states;
  const active =
    states.active > 0 || memories.length === 0
      ? states.active
      : memories.filter((m) => m.state === 'active').length;
  const links = uniqueLinkCount(memories);
  const since = sinceDayLabel(memories);
  const memLabel = plural(reach, 'memory', 'memories');
  const first =
    active !== reach && active > 0
      ? `${memLabel}, ${active.toLocaleString('en-US')} awake`
      : memLabel;
  return [
    first,
    links > 0 ? plural(links, 'link') : null,
    since ? `since ${since}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

function formatKeptDay(iso: string | null | undefined): string {
  if (!iso) return '';
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const now = new Date();
  if (at.toDateString() === now.toDateString()) {
    return `today at ${at.toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    })}`;
  }
  return at.toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: at.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

/** Ensures every memory carries an array `ties` for `mind.js` without copying unnecessarily. */
function ensureTies(reading: NotebookMemories): NotebookMemories {
  let dirty = false;
  for (const m of reading.memories) {
    if (!Array.isArray(m.ties)) {
      dirty = true;
      break;
    }
  }
  if (!dirty) return reading;
  return {
    ...reading,
    memories: reading.memories.map((m) =>
      Array.isArray(m.ties) ? m : { ...m, ties: [] },
    ),
  };
}

// ── DOM hooks (WP-85 clock, theme look key, reduced motion) ──────────

function safeMatchMedia(query: string): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return null;
  }
  return window.matchMedia(query);
}

function usePlaceClockHold(): Hold {
  const clockRef = React.useRef<ReturnType<typeof placeClock> | null>(null);
  if (!clockRef.current) {
    clockRef.current = placeClock(browserClockWorld(), LET_GO_AFTER_MS);
  }
  const clock = clockRef.current;

  React.useEffect(() => {
    const look = () => clock.look();
    document.addEventListener('visibilitychange', look);
    window.addEventListener('focus', look);
    window.addEventListener('pageshow', look);
    window.addEventListener('pagehide', look);
    return () => {
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener('focus', look);
      window.removeEventListener('pageshow', look);
      window.removeEventListener('pagehide', look);
      clock.stop();
    };
  }, [clock]);

  return React.useSyncExternalStore(
    (listener) => clock.subscribe(listener),
    () => clock.snapshot(),
    () => ({ visible: true, hold: 1 }),
  );
}

/** Changes whenever theme/palette/glass shifts so the living frame re-grades atomically. */
function useLookKey(): string {
  return React.useSyncExternalStore(
    (listener) => {
      if (typeof document === 'undefined') return () => {};
      const observer = new MutationObserver(listener);
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: [
          'class',
          'data-theme',
          'data-luca-theme',
          'data-luca-shell',
          'style',
        ],
      });
      const darkMedia = safeMatchMedia('(prefers-color-scheme: dark)');
      darkMedia?.addEventListener('change', listener);
      return () => {
        observer.disconnect();
        darkMedia?.removeEventListener('change', listener);
      };
    },
    () => {
      if (typeof document === 'undefined') return '';
      const root = document.documentElement;
      return [
        root.className,
        root.dataset.theme ?? '',
        root.dataset.lucaTheme ?? '',
        root.dataset.lucaFrameGlass ?? '',
        root.style.getPropertyValue('--mn-surface'),
        root.style.getPropertyValue('--mn-ink'),
        root.style.getPropertyValue('--mn-signal'),
        safeMatchMedia('(prefers-color-scheme: dark)')?.matches ?? false,
      ].join('|');
    },
    () => '',
  );
}

/** Tracked separately because `mind.js` reads `prefers-reduced-motion` once at startup. */
function useReducedMotionKey(): boolean {
  return React.useSyncExternalStore(
    (listener) => {
      const m = safeMatchMedia('(prefers-reduced-motion: reduce)');
      m?.addEventListener('change', listener);
      return () => m?.removeEventListener('change', listener);
    },
    () => safeMatchMedia('(prefers-reduced-motion: reduce)')?.matches ?? false,
    () => false,
  );
}

// ── overlay measurement & narrow a/b/c arrangement ───────────────────

function computeInsets(
  section: HTMLElement,
  axis: HTMLElement,
  head: HTMLElement,
): MindInsets {
  const f = section.getBoundingClientRect();
  const a = axis.getBoundingClientRect();
  const style = getComputedStyle(axis);
  const padLeft = Number.parseFloat(style.paddingLeft) || 0;
  const padRight = Number.parseFloat(style.paddingRight) || 0;
  const left = Math.max(0, a.left + padLeft - f.left);
  let right = Math.max(left, f.right - (a.right - padRight));

  // Clear the floating Quick Chat / guide launcher button if it overlaps the bottom-right.
  const launcher = document.querySelector<HTMLElement>('.luca-guide-launcher');
  if (launcher) {
    const lr = launcher.getBoundingClientRect();
    if (lr.width > 0 && lr.height > 0 && lr.left < f.right && lr.bottom > f.bottom - 96) {
      right = Math.max(right, f.right - lr.left + 16);
    }
  }

  const h = head.getBoundingClientRect();
  return {
    left,
    right,
    head: {
      left: Math.max(0, h.left - f.left),
      top: Math.max(0, h.top - f.top),
      width: h.width,
      height: h.height,
    },
  };
}

function measureNaturalHeight(section: HTMLElement): number | null {
  const panel = section.querySelector<HTMLElement>(
    '.poly-mind-picked:not(.poly-mind-sizer)',
  );
  const ground = panel?.parentElement;
  if (!panel || !ground?.parentElement) return null;
  const width = ground.getBoundingClientRect().width;
  if (width <= 0) return null;

  const copy = panel.cloneNode(true) as HTMLElement;
  copy.classList.add('poly-mind-sizer');
  for (const el of [copy, ...copy.querySelectorAll('[data-testid],[id]')]) {
    el.removeAttribute('data-testid');
    el.removeAttribute('id');
  }
  copy.removeAttribute('tabindex');
  copy.setAttribute('aria-hidden', 'true');
  copy.inert = true;
  copy.style.width = `${width}px`;
  ground.parentElement.append(copy);
  const height = copy.getBoundingClientRect().height;
  copy.remove();
  return height;
}

/**
 * Decides the narrow (`<= 860px`) picked-memory panel step from the container
 * size and the content's natural height with its 72px mark, so it never oscillates:
 * - `a`: above the `#recall` strip
 * - `b`: `#recall` strip fades out (`160ms`), panel takes its room
 * - `c`: `#recall` strip hidden AND 72px mark dropped; scrolls inside w/ 16px masks
 */
function arrangeNarrowPanel(section: HTMLElement): boolean {
  const s = section.getBoundingClientRect();
  const natural = s.width <= NARROW_PX ? measureNaturalHeight(section) : null;
  if (natural === null) {
    delete section.dataset.panel;
    return false;
  }
  const read = (name: string) =>
    Number.parseFloat(section.style.getPropertyValue(name)) || 0;
  const under = read('--mind-under');
  const most = s.height * 0.4;
  const aboveStrip = Math.min(most, s.height - under - (read('--mind-bottom') || OVER_FOOT));
  const inStrip = Math.min(most, s.height - under - OVER_FOOT);
  const panel =
    natural <= aboveStrip + 0.5 ? 'a' : natural <= inStrip + 0.5 ? 'b' : 'c';
  section.dataset.panel = panel;
  return panel !== 'a';
}

function measureStageBoxes(
  section: HTMLElement,
  axis: HTMLElement,
  head: HTMLElement,
  titleEl: HTMLElement | null,
  lineEl: HTMLElement | null,
): { insets: MindInsets; quiet: boolean; narrow: boolean } {
  const s = section.getBoundingClientRect();
  const a = axis.getBoundingClientRect();
  const style = getComputedStyle(axis);
  const padLeft = Number.parseFloat(style.paddingLeft) || 0;
  const padRight = Number.parseFloat(style.paddingRight) || 0;
  const px = (n: number) => `${Math.max(0, Math.round(n))}px`;

  const left = a.left + padLeft - s.left;
  const right = s.right - (a.right - padRight);
  const h = (lineEl ?? head).getBoundingClientRect();
  const n = (titleEl ?? head).getBoundingClientRect();

  section.style.setProperty('--mind-pad-right', px(Math.max(padRight, right)));
  section.style.setProperty('--mind-left', px(left));
  section.style.setProperty('--mind-right', px(right));
  section.style.setProperty('--mind-top', px(h.bottom + 12 - s.top));
  section.style.setProperty('--mind-name-mid', px(n.top + n.height / 2 - s.top));
  section.style.setProperty('--mind-under', px(s.height / 2 + UNDER_MEMORY));

  const quiet = arrangeNarrowPanel(section);
  const insets = computeInsets(section, axis, head);
  return { insets, quiet, narrow: s.width > 0 && s.width <= NARROW_PX };
}

/** Hides a hanging separator dot when what follows wraps onto the next row. */
function keepDotOffLineEnd(dot: HTMLElement): () => void {
  const row = dot.parentElement;
  if (!row) return () => {};
  const check = () => {
    let next = dot.nextElementSibling;
    while (next && next.getClientRects().length === 0) {
      next = next.nextElementSibling;
    }
    const d = dot.getBoundingClientRect();
    const n = next?.getClientRects()[0];
    dot.style.visibility = n && n.top > d.bottom - 2 ? 'hidden' : '';
  };
  check();
  if (typeof ResizeObserver === 'undefined') return () => {};
  const watch = new ResizeObserver(check);
  watch.observe(row);
  return () => watch.disconnect();
}

// ── Main component ───────────────────────────────────────────────────

export function MindStage({
  bundle,
  agentName,
  initialMemoryId = null,
  onOpenMemory,
  onBackToMemories,
  fallback2D,
  shown = true,
  loading = false,
  onStateChange,
  className,
}: MindStageProps): JSX.Element {
  const displayName =
    agentName.trim() ||
    bundle.life.identity.agentName?.trim() ||
    bundle.life.identity.name?.trim() ||
    'Mind';
  const emptyFormatter = nothingToDraw(bundle);

  const emptyRef = React.useRef<HTMLElement>(null);
  const look = useLookKey();
  const [day, setDay] = React.useState(() =>
    typeof document !== 'undefined' && document.body
      ? isDay(coloursOf(document.body))
      : false,
  );

  React.useLayoutEffect(() => {
    if ((!emptyFormatter && !loading) || typeof document === 'undefined') return;
    const target = emptyRef.current ?? document.body;
    if (target) setDay(isDay(coloursOf(target)));
  }, [emptyFormatter, loading, look]);

  if (loading && emptyFormatter) {
    return (
      <section
        ref={emptyRef}
        aria-hidden={shown ? undefined : true}
        aria-label="The mind"
        className={cn('poly-mind-stage', className)}
        data-day={day ? '' : undefined}
        data-shown={String(shown)}
        data-state="drawing"
        data-testid="mnemos-mind"
      >
        <div className="poly-mind-body">
          <div className="poly-mind-head-axis">
            <header className="poly-mind-head">
              <span aria-hidden="true" className="poly-mind-face">
                <NotebookText size={18} strokeWidth={1.6} />
              </span>
              <div className="poly-mind-head-copy">
                <h1 className="poly-mind-title">{displayName}</h1>
                <p className="poly-mind-state">
                  {displayName} remembers with this
                </p>
              </div>
            </header>
          </div>
          <p
            className="poly-mind-note"
            data-testid="mnemos-mind-drawing"
            role="status"
          >
            {DRAWING}
          </p>
        </div>
      </section>
    );
  }

  if (emptyFormatter) {
    return (
      <section
        ref={emptyRef}
        aria-hidden={shown ? undefined : true}
        aria-label="The mind"
        className={cn('poly-mind-stage', className)}
        data-day={day ? '' : undefined}
        data-shown={String(shown)}
        data-state="empty"
        data-testid="mnemos-mind"
      >
        <div className="poly-mind-body">
          <div className="poly-mind-head-axis">
            <header className="poly-mind-head">
              <span aria-hidden="true" className="poly-mind-face">
                <NotebookText size={18} strokeWidth={1.6} />
              </span>
              <div className="poly-mind-head-copy">
                <h1 className="poly-mind-title">{displayName}</h1>
                <p className="poly-mind-state">
                  0 memories · {displayName} remembers with this
                </p>
              </div>
            </header>
          </div>
          <p className="poly-mind-note" data-testid="mnemos-mind-empty">
            {emptyFormatter(displayName)}
            {onBackToMemories ? (
              <>
                {' '}
                <button
                  type="button"
                  className="poly-mind-link"
                  onClick={onBackToMemories}
                >
                  Open Memories
                </button>
              </>
            ) : null}
          </p>
        </div>
      </section>
    );
  }

  return (
    <LiveMindStage
      bundle={bundle}
      className={className}
      day={day}
      displayName={displayName}
      fallback2D={fallback2D}
      initialMemoryId={initialMemoryId}
      look={look}
      onBackToMemories={onBackToMemories}
      onDayChange={setDay}
      onOpenMemory={onOpenMemory}
      onStateChange={onStateChange}
      shown={shown}
    />
  );
}

interface LiveMindStageProps {
  bundle: NotebookBundle;
  displayName: string;
  initialMemoryId: string | null;
  onOpenMemory?: (memoryId: string) => void;
  onBackToMemories?: () => void;
  onStateChange?: (state: MindState) => void;
  fallback2D?: React.ReactNode;
  className?: string;
  look: string;
  day: boolean;
  onDayChange: (day: boolean) => void;
  shown: boolean;
}

function LiveMindStage({
  bundle,
  displayName,
  initialMemoryId,
  onOpenMemory,
  onBackToMemories,
  onStateChange,
  fallback2D,
  className,
  look,
  day,
  onDayChange,
  shown,
}: LiveMindStageProps): JSX.Element {
  const sectionRef = React.useRef<HTMLElement>(null);
  const axisRef = React.useRef<HTMLDivElement>(null);
  const headRef = React.useRef<HTMLElement>(null);
  const titleRef = React.useRef<HTMLHeadingElement>(null);
  const lineRef = React.useRef<HTMLParagraphElement>(null);
  const headDotRef = React.useRef<HTMLSpanElement>(null);
  const hostRef = React.useRef<HTMLDivElement>(null);
  const panelRef = React.useRef<HTMLElement>(null);
  const frameRef = React.useRef<MindFrame | null>(null);

  const [state, setState] = React.useState<MindState>({ kind: 'drawing' });
  const [hovered, setHovered] = React.useState<string | null>(null);
  const [narrow, setNarrow] = React.useState(false);
  const [labelsVisible, setLabelsVisible] = React.useState(true);
  const [interacted, setInteracted] = React.useState(false);
  const [hasRecallStrip, setHasRecallStrip] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [searchFocused, setSearchFocused] = React.useState(false);
  const searchWrapRef = React.useRef<HTMLDivElement>(null);
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const labelsVisibleRef = React.useRef(labelsVisible);
  labelsVisibleRef.current = labelsVisible;

  // WP-85: referential identity preservation so no-op polls never rebuild WebGL.
  const keptRef = React.useRef<NotebookMemories | null>(null);
  const normalized = ensureTies(bundle.memories);
  const stabilized = keepSame(keptRef.current, normalized);
  keptRef.current = stabilized;

  const fedRef = React.useRef<NotebookMemories | null>(null);
  if (!fedRef.current || !sameReading(fedRef.current, stabilized)) {
    fedRef.current = stabilized;
  }

  const memories = fedRef.current.memories;
  const searchHits = React.useMemo(
    () => searchMindMemories(memories, searchQuery, 24),
    [memories, searchQuery],
  );
  const searchActive = searchQuery.trim().length > 0;
  const searchDropdownOpen = searchFocused && searchActive;
  const byId = React.useMemo(
    () => new Map(memories.map((m) => [m.id, m])),
    [memories],
  );
  const idsRef = React.useRef<readonly string[]>([]);
  idsRef.current = React.useMemo(() => memories.map((m) => m.id), [memories]);

  // Selection synced with `initialMemoryId` deep link, without clearing a user
  // click when `bundle.memories` updates while `initialMemoryId` remains null.
  const [pickedId, setPickedId] = React.useState<string | null>(() =>
    initialMemoryId && byId.has(initialMemoryId) ? initialMemoryId : null,
  );
  const pickedByRef = React.useRef<'press' | null>(null);
  const prevInitialRef = React.useRef<string | null>(initialMemoryId);
  const appliedInitialRef = React.useRef<string | null>(
    initialMemoryId && byId.has(initialMemoryId) ? initialMemoryId : null,
  );

  React.useEffect(() => {
    const changed = prevInitialRef.current !== initialMemoryId;
    prevInitialRef.current = initialMemoryId;
    if (initialMemoryId === null) {
      appliedInitialRef.current = null;
      if (changed) setPickedId(null);
      return;
    }
    if (
      byId.has(initialMemoryId) &&
      (changed || appliedInitialRef.current !== initialMemoryId)
    ) {
      appliedInitialRef.current = initialMemoryId;
      setPickedId(initialMemoryId);
    }
  }, [initialMemoryId, byId]);

  React.useEffect(() => {
    if (pickedId && !byId.has(pickedId)) setPickedId(null);
  }, [pickedId, byId]);

  // Latest pulse served in `mind.js`'s exact `{ now, events: [{ key, at, kind, ids }] }` shape.
  const pulseRef = React.useRef(bundle.pulse);
  pulseRef.current = bundle.pulse;
  const readPulse = React.useCallback(async (since: string | null) => {
    const filtered = pulseForFrame(pulseRef.current, since);
    return {
      now: filtered.at ?? new Date().toISOString(),
      events: filtered.events.map((ev, index) => ({
        key: ev.id ?? `${ev.at}:${ev.kind}:${ev.ids.join(',')}:${index}`,
        at: ev.at,
        kind: ev.kind,
        ids: ev.ids,
      })),
    };
  }, []);

  const holdingsRef = React.useRef<FeedHoldings | null>(null);
  holdingsRef.current = {
    life: bundle.life,
    memories: fedRef.current,
    pulse: readPulse,
  };

  // WP-85: 2-minute hidden window lifecycle clock, combined with room visibility.
  const clock = usePlaceClockHold();
  const visible = shown && clock.visible;
  const hold = clock.hold;
  const visibleRef = React.useRef(visible);
  visibleRef.current = visible;

  const reducedMotion = useReducedMotionKey();
  const mindKey = bundle.life.identity.agentId || displayName;

  const dayRef = React.useRef(day);
  dayRef.current = day;
  const onDayChangeRef = React.useRef(onDayChange);
  onDayChangeRef.current = onDayChange;

  const onStateChangeRef = React.useRef(onStateChange);
  onStateChangeRef.current = onStateChange;

  React.useEffect(() => {
    onStateChangeRef.current?.(state);
  }, [state]);

  // Mount one MindFrame per (mindKey, hold, reducedMotion); releasing cleanly
  // after 2 minutes hidden (`hold === null`).
  React.useEffect(() => {
    const el = hostRef.current;
    if (!el || hold === null) return;

    setState({ kind: 'drawing' });
    setHovered(null);
    const initialLight = lightOf(coloursOf(el));
    dayRef.current = initialLight.invert;
    onDayChangeRef.current(initialLight.invert);

    const made = new MindFrame(el, {
      holdings: () => holdingsRef.current,
      light: initialLight,
      ids: () => idsRef.current,
      onState: setState,
      onPick: (id) => {
        pickedByRef.current = 'press';
        setPickedId(id);
      },
      onLetGo: () => setPickedId(null),
      onHover: setHovered,
      onFoot: (fromBottom) => {
        setHasRecallStrip(fromBottom !== null);
        const sec = sectionRef.current;
        if (!sec) return;
        sec.style.setProperty(
          '--mind-bottom',
          `${Math.round(fromBottom === null ? OVER_FOOT : fromBottom + OVER_STRIP)}px`,
        );
        frameRef.current?.quiet(arrangeNarrowPanel(sec));
      },
      labelsVisible: labelsVisibleRef.current,
      onInteract: () => setInteracted(true),
      shown: visibleRef.current,
    });

    if (sectionRef.current && axisRef.current && headRef.current) {
      const measured = measureStageBoxes(
        sectionRef.current,
        axisRef.current,
        headRef.current,
        titleRef.current,
        lineRef.current,
      );
      made.place(measured.insets);
      made.quiet(measured.quiet);
      setNarrow(measured.narrow);
    }

    frameRef.current = made;
    return () => {
      made.destroy();
      if (frameRef.current === made) frameRef.current = null;
    };
  }, [mindKey, hold, reducedMotion]);

  // Zero-flash live theme/palette switching: re-grade the living frame atomically
  // inside patched `Post.finish` instead of tearing down WebGL.
  React.useLayoutEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const nextLight = lightOf(coloursOf(el));
    if (nextLight.invert !== dayRef.current) {
      dayRef.current = nextLight.invert;
      onDayChangeRef.current(nextLight.invert);
    }
    frameRef.current?.setLight(nextLight);
  }, [look]);

  // Forward region-label visibility toggle cleanly without rebuilding WebGL.
  React.useEffect(() => {
    frameRef.current?.setLabelsVisible(labelsVisible);
  }, [labelsVisible]);

  // Forward live search hits into the WebGL2 engine (spotlight + gentle glide).
  React.useEffect(() => {
    if (state.kind !== 'drawn') return;
    if (!searchActive) {
      frameRef.current?.setSearchHighlight(null);
      return;
    }
    setInteracted(true);
    const timer = window.setTimeout(() => {
      frameRef.current?.setSearchHighlight(
        searchHits.map((h) => ({ id: h.memory.id, score: h.score })),
        { focus: true, wave: true },
      );
    }, 120);
    return () => window.clearTimeout(timer);
  }, [searchActive, searchHits, state.kind]);

  // '/' shortcut focuses live mind search when this room is visible.
  React.useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.target as HTMLElement | null)?.isContentEditable) return;
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible]);

  // Close search results dropdown when clicking outside.
  React.useEffect(() => {
    if (!searchFocused) return;
    const onPointerDown = (e: PointerEvent) => {
      if (searchWrapRef.current?.contains(e.target as Node)) return;
      setSearchFocused(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [searchFocused]);

  // Pause/resume RAF & feed polls when tab visibility changes within the 2-min window.
  React.useEffect(() => {
    frameRef.current?.setShown(visible);
    if (!visible) setHovered(null);
  }, [visible]);

  // Immediately dispose failed frame when falling back to 2D.
  React.useEffect(() => {
    if (state.kind === 'cannot') {
      frameRef.current?.destroy();
      frameRef.current = null;
    }
  }, [state.kind]);

  // Forward memory selection to the WebGL2 engine (and focus card on direct click).
  React.useEffect(() => {
    if (!visible) return;
    frameRef.current?.pick(pickedId);
    if (pickedId && pickedByRef.current === 'press') {
      panelRef.current?.focus();
    }
    pickedByRef.current = null;
  }, [pickedId, visible]);

  React.useEffect(() => {
    if (visible && state.kind === 'drawn' && pickedId) {
      frameRef.current?.pick(pickedId);
    }
  }, [state.kind, pickedId, visible]);

  // Measure transparent head box, ink well midline, and narrow panel fallback step.
  const memory = pickedId ? (byId.get(pickedId) ?? null) : null;
  const open = Boolean(memory);

  React.useLayoutEffect(() => {
    const sec = sectionRef.current;
    const axis = axisRef.current;
    const head = headRef.current;
    if (!sec || !axis || !head) return;

    let pending = 0;
    const measure = () => {
      pending = 0;
      const result = measureStageBoxes(
        sec,
        axis,
        head,
        titleRef.current,
        lineRef.current,
      );
      frameRef.current?.quiet(result.quiet);
      frameRef.current?.place(result.insets);
      setNarrow((prev) => (prev === result.narrow ? prev : result.narrow));
    };
    measure();

    if (typeof ResizeObserver === 'undefined') return;
    const later = () => {
      if (!pending) pending = requestAnimationFrame(measure);
    };
    const watch = new ResizeObserver(later);
    watch.observe(sec);
    watch.observe(head);
    return () => {
      watch.disconnect();
      cancelAnimationFrame(pending);
    };
  }, [open, memory?.id, state.kind, look]);

  // Single rest sentence, swapping to hovered memory's first line.
  const reach = React.useMemo(() => {
    const s = bundle.life.memory.states;
    const fromStates = s.active + s.dormant;
    return fromStates > 0
      ? fromStates
      : memories.filter((m) => m.state !== 'archived').length;
  }, [bundle.life.memory.states, memories]);

  const fallbackNumbers = React.useMemo(
    () => bundleNumbers(bundle, reach),
    [bundle, reach],
  );
  const numbersLine =
    state.kind === 'drawn' && state.counts
      ? mindNumbers(reach, state.counts)
      : fallbackNumbers;

  const hoveredMemory = hovered ? byId.get(hovered) : undefined;
  const hoveredLine = hoveredMemory
    ? drawingFirstLine(hoveredMemory.content)
    : null;

  React.useLayoutEffect(() => {
    const dot = headDotRef.current;
    if (!dot || hoveredLine) return;
    return keepDotOffLineEnd(dot);
  }, [numbersLine, hoveredLine, displayName]);

  const showFallback = state.kind === 'cannot';

  const bundleCanvas = (
    <BundleFallbackCanvas
      day={day}
      memories={memories}
      onHover={setHovered}
      onPick={(id) => {
        pickedByRef.current = 'press';
        setPickedId(id);
      }}
      pickedId={pickedId}
      reducedMotion={reducedMotion}
    />
  );

  return (
    <section
      ref={sectionRef}
      aria-hidden={shown ? undefined : true}
      aria-label="The mind"
      className={cn('poly-mind-stage', className)}
      data-day={day ? '' : undefined}
      data-open={open ? '' : undefined}
      data-shown={String(visible)}
      data-state={state.kind}
      data-testid="mnemos-mind"
    >
      <div className="poly-mind-body">
        <div className="poly-mind-head-axis" ref={axisRef}>
          <header className="poly-mind-head" ref={headRef}>
            <span aria-hidden="true" className="poly-mind-face">
              <NotebookText size={18} strokeWidth={1.6} />
            </span>
            <div className="poly-mind-head-copy">
              <h1 className="poly-mind-title" ref={titleRef}>
                {displayName}
              </h1>
              <p className="poly-mind-state" ref={lineRef}>
                {hoveredLine ? (
                  <span
                    className="poly-mind-head-named"
                    data-named=""
                    data-testid="mnemos-mind-count"
                  >
                    {hoveredLine}
                  </span>
                ) : (
                  <>
                    <span data-testid="mnemos-mind-count">{numbersLine}</span>{' '}
                    <span className="poly-mind-head-dot" ref={headDotRef}>
                      ·
                    </span>{' '}
                    <span>{displayName} remembers with this</span>
                  </>
                )}
              </p>
            </div>
            {state.kind === 'drawn' ? (
              <div className="poly-mind-controls" data-testid="mnemos-mind-controls">
                <div
                  className="poly-mind-ask"
                  data-focused={searchFocused ? '' : undefined}
                  data-has-query={searchActive ? '' : undefined}
                  ref={searchWrapRef}
                >
                  <Search aria-hidden="true" className="poly-mind-ask-icon" size={14} strokeWidth={1.75} />
                  <input
                    ref={searchInputRef}
                    aria-label="Search this mind"
                    className="poly-mind-ask-input"
                    data-testid="mnemos-mind-search"
                    placeholder="Search this mind"
                    spellCheck={false}
                    type="search"
                    value={searchQuery}
                    onFocus={() => setSearchFocused(true)}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      if (!searchFocused) setSearchFocused(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.stopPropagation();
                        setSearchQuery('');
                        setSearchFocused(false);
                        frameRef.current?.setSearchHighlight(null);
                        frameRef.current?.hoverMemory(null);
                        searchInputRef.current?.blur();
                      } else if (e.key === 'Enter' && searchHits.length > 0) {
                        e.preventDefault();
                        const first = searchHits[0].memory.id;
                        setSearchFocused(false);
                        frameRef.current?.hoverMemory(null);
                        pickedByRef.current = 'press';
                        setPickedId(first);
                      }
                    }}
                  />
                  {searchActive ? (
                    <button
                      type="button"
                      aria-label="Clear search"
                      className="poly-mind-ask-clear"
                      data-testid="mnemos-mind-search-clear"
                      onClick={() => {
                        setSearchQuery('');
                        frameRef.current?.setSearchHighlight(null);
                        frameRef.current?.hoverMemory(null);
                        searchInputRef.current?.focus();
                      }}
                    >
                      <X size={13} strokeWidth={1.9} />
                    </button>
                  ) : (
                    <kbd aria-hidden="true" className="poly-mind-ask-kbd">/</kbd>
                  )}

                  {searchDropdownOpen ? (
                    <div
                      className="poly-mind-ask-list"
                      data-testid="mnemos-mind-search-results"
                      role="listbox"
                      aria-label="Matching memories"
                    >
                      <div className="poly-mind-ask-meta">
                        {searchHits.length > 0
                          ? `${plural(searchHits.length, 'memory', 'memories')} lit`
                          : 'No memories match'}
                      </div>
                      {searchHits.length > 0 ? (
                        <div className="poly-mind-ask-items">
                          {searchHits.slice(0, 12).map((hit) => (
                            <button
                              key={hit.memory.id}
                              type="button"
                              role="option"
                              aria-selected={pickedId === hit.memory.id}
                              className="poly-mind-ask-hit"
                              onMouseEnter={() => {
                                setHovered(hit.memory.id);
                                frameRef.current?.hoverMemory(hit.memory.id);
                              }}
                              onMouseLeave={() => {
                                setHovered(null);
                                frameRef.current?.hoverMemory(null);
                              }}
                              onClick={() => {
                                setSearchFocused(false);
                                frameRef.current?.hoverMemory(null);
                                pickedByRef.current = 'press';
                                setPickedId(hit.memory.id);
                              }}
                            >
                              <span className="poly-mind-ask-hit-text">{hit.snippet}</span>
                              {hit.memory.born ? (
                                <span className="poly-mind-ask-hit-date">
                                  {formatKeptDay(hit.memory.born)}
                                </span>
                              ) : null}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="poly-mind-ask-empty">
                          Try a shorter phrase or another subject.
                        </p>
                      )}
                    </div>
                  ) : null}
                </div>

                <button
                  type="button"
                  className="poly-mind-tool-btn"
                  data-active={labelsVisible ? 'true' : undefined}
                  data-testid="mnemos-mind-labels-toggle"
                  aria-pressed={labelsVisible}
                  aria-label={labelsVisible ? 'Hide region names' : 'Show region names'}
                  title={labelsVisible ? 'Hide region names' : 'Show region names'}
                  onClick={() => {
                    setInteracted(true);
                    setLabelsVisible((v) => !v);
                  }}
                >
                  <Tag aria-hidden="true" size={14} strokeWidth={1.7} />
                </button>
              </div>
            ) : null}
          </header>
        </div>

        <div className="poly-mind-canvas-layer">
          {!showFallback ? (
            <>
              <div className="poly-mind-host" ref={hostRef} />
              {state.kind === 'drawing' ? (
                <p
                  className="poly-mind-note"
                  data-testid="mnemos-mind-drawing"
                  role="status"
                >
                  {DRAWING}
                </p>
              ) : null}
            </>
          ) : (
            <div
              className="poly-mind-fallback"
              data-testid="mnemos-mind-fallback"
            >
              <FallbackErrorBoundary
                fallback={bundleCanvas}
                onBackToMemories={onBackToMemories}
              >
                {fallback2D !== undefined ? (
                  fallback2D
                ) : (
                  <p className="poly-mind-note" data-testid="mnemos-mind-cannot">
                    {CANNOT_DRAW}
                    {onBackToMemories ? (
                      <>
                        {' '}
                        <button
                          type="button"
                          className="poly-mind-link"
                          onClick={onBackToMemories}
                        >
                          Open Memories
                        </button>
                      </>
                    ) : null}
                  </p>
                )}
              </FallbackErrorBoundary>
            </div>
          )}
        </div>

        {state.kind === 'drawn' && !interacted && !open && !searchActive && !hasRecallStrip ? (
          <p className="poly-mind-hint" data-testid="mnemos-mind-hint" aria-hidden="true">
            Drag to orbit · Scroll to zoom · Click any memory
          </p>
        ) : null}

        {memory ? (
          <PickedMemory
            ref={panelRef}
            allMemories={memories}
            displayName={displayName}
            drawingSize={narrow ? 72 : 112}
            memory={memory}
            model={bundle.life.identity.model}
            onLetGo={() => {
              const picture = hostRef.current?.querySelector('iframe');
              setPickedId(null);
              picture?.focus();
            }}
            onOpen={
              onOpenMemory
                ? () => onOpenMemory(memory.id)
                : onBackToMemories
            }
            onWhole={() => setPickedId(null)}
            person={bundle.life.identity.person}
          />
        ) : null}
      </div>
    </section>
  );
}

// ── Floating opaque picked-memory plate ──────────────────────────────

interface PickedMemoryProps {
  memory: NotebookMemory;
  allMemories: NotebookMemory[];
  displayName: string;
  model?: string;
  person?: string | null;
  drawingSize: number;
  onLetGo: () => void;
  onOpen?: () => void;
  onWhole: () => void;
}

const PickedMemory = React.forwardRef<HTMLElement, PickedMemoryProps>(
  function PickedMemory(
    {
      memory,
      allMemories,
      displayName,
      model,
      person,
      drawingSize,
      onLetGo,
      onOpen,
      onWhole,
    },
    ref,
  ) {
    const ownRef = React.useRef<HTMLElement>(null);
    React.useImperativeHandle(ref, () => ownRef.current as HTMLElement);

    // Independent 16px top/bottom scroll-edge fade masks (WP-87a).
    React.useLayoutEffect(() => {
      const el = ownRef.current;
      if (!el) return;
      const updateEdges = () => {
        const beyond = el.scrollHeight - el.clientHeight - el.scrollTop;
        el.toggleAttribute('data-fade-top', el.scrollTop > 0.5);
        el.toggleAttribute('data-fade-bottom', beyond > 0.5);
      };
      updateEdges();
      el.addEventListener('scroll', updateEdges, { passive: true });
      if (typeof ResizeObserver === 'undefined') {
        return () => el.removeEventListener('scroll', updateEdges);
      }
      const watch = new ResizeObserver(updateEdges);
      watch.observe(el);
      for (const child of el.children) watch.observe(child);
      return () => {
        watch.disconnect();
        el.removeEventListener('scroll', updateEdges);
      };
    }, [memory.id, drawingSize]);

    const paragraphs = React.useMemo(
      () => memory.content.split(/\n\s*\n/).filter((p) => p.trim()),
      [memory.content],
    );
    const kept = formatKeptDay(memory.born);

    return (
      <div className="poly-mind-ground">
        <aside
          ref={ownRef}
          aria-label="The memory picked in the mind"
          className="poly-mind-picked"
          data-testid="mnemos-mind-picked"
          tabIndex={-1}
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || e.defaultPrevented) return;
            e.preventDefault();
            onLetGo();
          }}
        >
          <div className="poly-mind-drawing">
            <MemoryDrawing
              memory={memory}
              allMemories={allMemories}
              size={drawingSize}
            />
          </div>
          <div className="poly-mind-words">
            {paragraphs.map((text, index) => (
              <p key={`${memory.id}-p-${index}`}>{text}</p>
            ))}
          </div>
          <PartsLine
            parts={[
              kept ? `Kept ${kept}` : null,
              stateWords(memory.state),
              signedBy(memory, { name: displayName, model, person }),
            ]}
            testId="mnemos-mind-picked-line"
          />
          <p className="poly-mind-ways">
            {onOpen ? (
              <button
                type="button"
                className="poly-mind-link"
                data-testid="mnemos-mind-open-it"
                onClick={onOpen}
              >
                Open it
              </button>
            ) : null}
            <button
              type="button"
              className="poly-mind-link"
              data-testid="mnemos-mind-whole"
              onClick={onWhole}
            >
              The whole mind
            </button>
          </p>
        </aside>
      </div>
    );
  },
);

function PartsLine({
  parts,
  testId,
}: {
  parts: (string | null | undefined | false)[];
  testId?: string;
}): JSX.Element | null {
  const lineRef = React.useRef<HTMLParagraphElement>(null);
  const said = parts.filter((p): p is string => Boolean(p));
  const key = said.join('\u0000');

  React.useLayoutEffect(() => {
    const el = lineRef.current;
    if (!el) return;
    const check = () => {
      for (const dot of el.querySelectorAll<HTMLElement>('.poly-mind-dot')) {
        const next = dot.parentElement?.nextElementSibling?.getClientRects()[0];
        const at = dot.getBoundingClientRect();
        dot.style.visibility = next && next.top > at.bottom - 2 ? 'hidden' : '';
      }
    };
    check();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(check);
    watch.observe(el);
    return () => watch.disconnect();
  }, [key]);

  if (!said.length) return null;
  return (
    <p className="poly-mind-parts" data-testid={testId} ref={lineRef}>
      {said.map((part, i) =>
        i < said.length - 1 ? (
          <React.Fragment key={`${i}-${part}`}>
            <span className="poly-mind-part">
              {part}
              {'\u00a0'}
              <span className="poly-mind-dot">·</span>
            </span>{' '}
          </React.Fragment>
        ) : (
          <span className="poly-mind-part" key={`${i}-${part}`}>
            {part}
          </span>
        ),
      )}
    </p>
  );
}

// ── Quiet inline Canvas 2D fallback for offline/sample bundles ───────

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

interface FallbackNode {
  id: string;
  x: number;
  y: number;
  r: number;
  dormant: boolean;
  lesson: boolean;
}

function fallbackScreenPos(
  n: FallbackNode,
  w: number,
  h: number,
  hasPicked: boolean,
) {
  const shiftX = hasPicked && w > NARROW_PX ? -150 : 0;
  const cx = w / 2 + shiftX;
  const cy = h / 2 + 24;
  const rx = Math.max(80, Math.min(w * 0.42, 460));
  const ry = Math.max(80, Math.min((h - 140) * 0.46, 320));
  return { x: cx + n.x * rx, y: cy + n.y * ry };
}

function BundleFallbackCanvas({
  memories,
  day,
  pickedId,
  onPick,
  onHover,
}: {
  memories: readonly NotebookMemory[];
  day: boolean;
  pickedId: string | null;
  onPick: (id: string) => void;
  onHover: (id: string | null) => void;
  reducedMotion: boolean;
}): JSX.Element {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);
  const layoutRef = React.useRef<{
    nodes: FallbackNode[];
    edges: [number, number, number][];
    index: Map<string, number>;
  }>({ nodes: [], edges: [], index: new Map() });

  // Deterministic golden-angle phyllotaxis + light tie relaxation in unit coords.
  const graph = React.useMemo(() => {
    const visible = memories.filter((m) => m.state !== 'archived').slice(0, 600);
    const index = new Map<string, number>();
    const golden = Math.PI * (3 - Math.sqrt(5));
    const nodes: FallbackNode[] = visible.map((m, i) => {
      index.set(m.id, i);
      const frac = Math.sqrt((i + 0.5) / Math.max(1, visible.length));
      const ang = i * golden + (hashSeed(m.id) - 0.5) * 0.4;
      const strength = m.strength ?? 0.5;
      return {
        id: m.id,
        x: Math.cos(ang) * frac * 0.88,
        y: Math.sin(ang) * frac * 0.68,
        r: 3 + strength * 5.5 + (m.lesson ? 1.5 : 0),
        dormant: m.state === 'dormant',
        lesson: Boolean(m.lesson),
      };
    });
    const edges: [number, number, number][] = [];
    visible.forEach((m, s) => {
      if (!Array.isArray(m.ties)) return;
      for (const tie of m.ties) {
        const t = index.get(tie[0]);
        if (t === undefined || t <= s) continue;
        edges.push([s, t, Math.max(0.15, Math.min(1, tie[2] ?? 0.4))]);
      }
    });
    // Gentle spring pull along ties so connected clusters group visually.
    for (let step = 0; step < 8; step++) {
      for (const [s, t, w] of edges) {
        const a = nodes[s];
        const b = nodes[t];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const pull = 0.04 * w;
        a.x += dx * pull;
        a.y += dy * pull;
        b.x -= dx * pull;
        b.y -= dy * pull;
      }
    }
    return { nodes, edges, index };
  }, [memories]);

  layoutRef.current = graph;

  const paint = React.useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const activeId = pickedId ?? hoveredId;
    const activeIdx = activeId ? (graph.index.get(activeId) ?? -1) : -1;
    const neighbours = new Set<number>();
    if (activeIdx >= 0) {
      neighbours.add(activeIdx);
      for (const [s, t] of graph.edges) {
        if (s === activeIdx) neighbours.add(t);
        else if (t === activeIdx) neighbours.add(s);
      }
    }

    const hasPicked = Boolean(pickedId);
    const pts = graph.nodes.map((n) => fallbackScreenPos(n, w, h, hasPicked));
    const inkRgb = day ? '24, 28, 36' : '188, 204, 232';
    const litRgb = day ? '42, 98, 196' : '238, 242, 248';
    const massRgb = day ? '34, 40, 52' : '116, 146, 212';

    // Edges
    ctx.lineWidth = 0.75;
    for (const [s, t, weight] of graph.edges) {
      const linked = activeIdx >= 0 && (s === activeIdx || t === activeIdx);
      const alpha =
        activeIdx >= 0
          ? linked
            ? 0.48
            : 0.03
          : 0.06 + weight * 0.1;
      ctx.strokeStyle = `rgba(${linked ? litRgb : inkRgb}, ${alpha})`;
      ctx.beginPath();
      ctx.moveTo(pts[s].x, pts[s].y);
      ctx.lineTo(pts[t].x, pts[t].y);
      ctx.stroke();
    }

    // Cells
    graph.nodes.forEach((n, i) => {
      const p = pts[i];
      const isLit = i === activeIdx;
      const isNear = neighbours.has(i);
      const dim = activeIdx >= 0 && !isNear;
      const baseAlpha = n.dormant ? 0.3 : 0.72;
      const alpha = isLit ? 0.96 : dim ? 0.14 : isNear ? 0.85 : baseAlpha;

      ctx.beginPath();
      ctx.arc(p.x, p.y, n.r * (isLit ? 1.35 : 1), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${isLit ? litRgb : massRgb}, ${alpha * (day ? 0.18 : 0.24)})`;
      ctx.fill();
      if (n.dormant) ctx.setLineDash([2, 2]);
      else ctx.setLineDash([]);
      ctx.lineWidth = isLit ? 1.5 : 0.9;
      ctx.strokeStyle = `rgba(${isLit ? litRgb : massRgb}, ${alpha})`;
      ctx.stroke();

      if (!n.dormant) {
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(1.2, n.r * 0.28), 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${isLit ? litRgb : inkRgb}, ${alpha})`;
        ctx.fill();
      }
    });
    ctx.setLineDash([]);
  }, [day, graph, hoveredId, pickedId]);

  React.useEffect(() => {
    paint();
    const el = canvasRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(paint);
    watch.observe(el);
    return () => watch.disconnect();
  }, [paint]);

  const hitTest = (e: React.PointerEvent<HTMLCanvasElement>): string | null => {
    const el = canvasRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    let best: string | null = null;
    let bestDist = 18;
    for (const n of layoutRef.current.nodes) {
      const p = fallbackScreenPos(n, rect.width, rect.height, Boolean(pickedId));
      const d = Math.hypot(mx - p.x, my - p.y);
      if (d <= Math.max(10, n.r + 6) && d < bestDist) {
        bestDist = d;
        best = n.id;
      }
    }
    return best;
  };

  return (
    <canvas
      ref={canvasRef}
      aria-label="2D fallback map of the mind"
      className="poly-mind-fallback-canvas"
      data-testid="mnemos-mind-fallback-canvas"
      style={{ cursor: hoveredId ? 'pointer' : 'default' }}
      onPointerMove={(e) => {
        const hit = hitTest(e);
        if (hit !== hoveredId) {
          setHoveredId(hit);
          onHover(hit);
        }
      }}
      onPointerLeave={() => {
        if (hoveredId !== null) {
          setHoveredId(null);
          onHover(null);
        }
      }}
      onClick={(e) => {
        const hit = hitTest(e as unknown as React.PointerEvent<HTMLCanvasElement>);
        if (hit) onPick(hit);
      }}
    />
  );
}

// ── Error boundary guarding lazy 2D fallback ─────────────────────────

class FallbackErrorBoundary extends React.Component<
  {
    children: React.ReactNode;
    fallback?: React.ReactNode;
    onBackToMemories?: () => void;
  },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.fallback) return this.props.fallback;
    return (
      <p className="poly-mind-note" data-testid="mnemos-mind-cannot">
        {CANNOT_DRAW}
        {this.props.onBackToMemories ? (
          <>
            {' '}
            <button
              type="button"
              className="poly-mind-link"
              onClick={this.props.onBackToMemories}
            >
              Open Memories
            </button>
          </>
        ) : null}
      </p>
    );
  }
}

export default MindStage;
