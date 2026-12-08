/**
 * Place lifecycle clock & referential stability helpers (WP-85).
 *
 * Ported from Polyphonic Desktop `features/mnemos/placeClock.ts`,
 * `notebookLoad.ts` (`keepSame`, `readNow`), and `mind/mindFeed.ts`
 * (`sameReading`).
 *
 * Keeps a mind's held notebook and WebGL2 frame alive through a 2-minute hidden
 * window, releasing them after so returning inside 2 minutes redoes nothing.
 */
import type { NotebookMemories, NotebookMemory, NotebookRecalled } from './types';

/** Hidden window before held mind resources are released (2 minutes). */
export const LET_GO_AFTER_MS = 120_000;

/** Minimum interval between refreshes that move no count (1 minute). */
export const READ_AGAIN_EVERY_MS = 60_000;

/**
 * Current holding state. `hold` becomes `null` after being hidden for the
 * full window; a new number signals a fresh holding session.
 */
export type Hold = {
  visible: boolean;
  hold: number | null;
};

type Timer = unknown;

export type ClockWorld = {
  visible: () => boolean;
  now: () => number;
  later: (run: () => void, ms: number) => Timer;
  cancel: (timer: Timer) => void;
};

export type PlaceClock = {
  /** Same object reference until `visible` or `hold` changes. */
  snapshot: () => Hold;
  /** Re-checks window visibility and arms/cancels the release timer. */
  look: () => void;
  subscribe: (heard: () => void) => () => void;
  /** Stops the pending release timer. */
  stop: () => void;
  /** Immediately releases the holding if currently hidden (idempotent). */
  letGoNow: () => void;
};

export function placeClock(
  world: ClockWorld,
  limit: number = LET_GO_AFTER_MS,
): PlaceClock {
  let next = 1;
  const born = world.visible();
  let held: Hold = { visible: born, hold: born ? next++ : null };
  let hiddenAt: number | null = held.visible ? null : world.now();
  let timer: Timer | null = null;
  const heard = new Set<() => void>();

  const become = (to: Hold) => {
    if (to.visible === held.visible && to.hold === held.hold) return;
    held = to;
    for (const tell of [...heard]) tell();
  };

  const letGo = () => {
    timer = null;
    if (!held.visible) become({ visible: false, hold: null });
  };

  const arm = () => {
    if (timer !== null || held.hold === null || hiddenAt === null) return;
    timer = world.later(letGo, Math.max(0, hiddenAt + limit - world.now()));
  };

  const look = () => {
    const visible = world.visible();
    if (!visible) {
      if (held.visible) {
        hiddenAt = world.now();
        become({ visible: false, hold: held.hold });
      }
      arm();
      return;
    }
    if (held.visible) return;
    if (timer !== null) world.cancel(timer);
    timer = null;
    // Do not trust throttled background timers; measure actual elapsed wall time.
    const long = hiddenAt !== null && world.now() - hiddenAt >= limit;
    hiddenAt = null;
    become({
      visible: true,
      hold: held.hold === null || long ? next++ : held.hold,
    });
  };

  arm();
  return {
    snapshot: () => held,
    look,
    subscribe(tell) {
      heard.add(tell);
      return () => {
        heard.delete(tell);
      };
    },
    stop() {
      if (timer !== null) world.cancel(timer);
      timer = null;
    },
    letGoNow() {
      if (timer !== null) world.cancel(timer);
      letGo();
    },
  };
}

/** Browser-backed `ClockWorld` helper for React hooks. */
export function browserClockWorld(): ClockWorld {
  return {
    visible: () =>
      typeof document === 'undefined'
        ? true
        : document.visibilityState === 'visible',
    now: () => Date.now(),
    later: (run, ms) => setTimeout(run, ms),
    cancel: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
  };
}

/** Deep-equality check for one memory row (including `ties` and optional `tags`). */
export function sameMemory(a: NotebookMemory, b: NotebookMemory): boolean {
  if (a === b) return true;
  const ka = Object.keys(a) as (keyof NotebookMemory)[];
  if (ka.length !== Object.keys(b).length) return false;
  for (const key of ka) {
    if (key === 'ties' || key === 'tags') continue;
    if (a[key] !== b[key]) return false;
  }
  if ('tags' in a !== 'tags' in b) return false;
  const ga = a.tags ?? [];
  const gb = b.tags ?? [];
  if (ga.length !== gb.length) return false;
  for (let i = 0; i < ga.length; i++) if (ga[i] !== gb[i]) return false;

  if ('ties' in a !== 'ties' in b) return false;
  const ta = a.ties ?? [];
  const tb = b.ties ?? [];
  if (ta.length !== tb.length) return false;
  for (let i = 0; i < ta.length; i++) {
    const x = ta[i];
    const y = tb[i];
    if (!x || !y || x.length !== y.length) return false;
    for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return false;
  }
  return true;
}

/**
 * Preserves referential identity for unchanged `NotebookMemory` items, and
 * preserves the `memories` array reference itself when every item & order matches.
 */
export function keepSame(
  before: NotebookMemories | null,
  after: NotebookMemories,
): NotebookMemories {
  if (!before) return after;
  const was = new Map(before.memories.map((m) => [m.id, m]));
  let all = before.memories.length === after.memories.length;
  const memories = after.memories.map((m, i) => {
    const old = was.get(m.id);
    if (old && sameMemory(old, m)) {
      if (before.memories[i] !== old) all = false;
      return old;
    }
    all = false;
    return m;
  });
  return { ...after, memories: all ? before.memories : memories };
}

function validRecalled(memories: NotebookMemories): NotebookRecalled[] {
  const log = (memories as { recalledLog?: unknown }).recalledLog;
  if (!Array.isArray(log)) return [];
  return log.filter(
    (entry): entry is NotebookRecalled =>
      Array.isArray(entry) &&
      entry.length >= 2 &&
      typeof entry[0] === 'string' &&
      typeof entry[1] === 'string',
  );
}

/**
 * True when two `NotebookMemories` readings hold the exact same `memories`
 * array reference (via `keepSame`) and the same recall log, so no-op polls
 * never rebuild the WebGL2 tissue scene.
 */
export function sameReading(a: NotebookMemories, b: NotebookMemories): boolean {
  if (a === b) return true;
  if (a.memories !== b.memories) return false;
  const x = validRecalled(a);
  const y = validRecalled(b);
  if (x.length !== y.length) return false;
  const p = x[x.length - 1];
  const q = y[y.length - 1];
  return p?.[0] === q?.[0] && p?.[1] === q?.[1];
}

export type ReadMoment = {
  empty: boolean;
  wrote: boolean;
  arriving: boolean;
  countsMoved: boolean;
  lastRead: number | null;
  now: number;
};

/** Throttles non-count updates (e.g. recall ticks) to at most once per minute. */
export function readNow(moment: ReadMoment): boolean {
  if (moment.empty || moment.wrote || moment.arriving || moment.countsMoved)
    return true;
  return (
    moment.lastRead === null ||
    moment.now - moment.lastRead >= READ_AGAIN_EVERY_MS
  );
}
