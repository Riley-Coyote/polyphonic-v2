/**
 * Filtering, searching, sorting, paging, and readings for the Memories room
 * (ported from Polyphonic Desktop `features/mnemos/memoryArrange.ts` and
 * `mnemos/companion/page/shared/room.js`).
 */
import type { NotebookHour, NotebookMemory } from './types';
import { AWAY_MS, HALF_LIFE_H, sameModel, temperature } from './words';

/** Filter chip ids in notebook order. */
export type MemoryFilter =
  | 'all'
  | 'new'
  | 'warm'
  | 'lessons'
  | 'standing'
  | 'asked'
  | 'quiet'
  | 'colleagues';

/** Sort keys (`reach` is canonical; `easiest` accepted as a desktop alias). */
export type MemorySort =
  | 'newest'
  | 'oldest'
  | 'recalled'
  | 'connected'
  | 'reach';

export type MemorySortInput = MemorySort | 'easiest';

export const MEMORY_SORTS: readonly [MemorySort, string][] = [
  ['newest', 'Newest'],
  ['oldest', 'Oldest'],
  ['recalled', 'Most recalled'],
  ['connected', 'Most connected'],
  ['reach', 'Easiest to reach'],
];

/** Initial page size & incremental scroll step (matching `room.js`). */
export const MEMORY_PAGE_SIZE = 60;
export const MEMORY_PAGE_STEP = 80;

/** Heat cutoff above which a memory is labeled "warm from its hours". */
export const WARM_THRESHOLD = 0.05;

/** Extra context needed for filters beyond the memory row itself. */
export type ArrangeContext = {
  /** When the person was last here (ms), 0 on a first visit. */
  since: number;
  /** Per-memory warmth map computed by `heatOf`. */
  heat: ReadonlyMap<string, number>;
  /** Model signing this mind's own memories. */
  model: string;
};

export type FilterChipCount = {
  id: MemoryFilter;
  label: string;
  n: number;
  /** True for chips shown only when non-empty in the compact notebook bar. */
  conditional: boolean;
};

const bornMs = (m: NotebookMemory) => {
  const t = m.born ? Date.parse(m.born) : Number.NaN;
  return Number.isNaN(t) ? 0 : t;
};

/** Formed since the person was last here. */
export const isNew = (m: NotebookMemory, since: number): boolean =>
  since > 0 && bornMs(m) > since;

/** Warm enough from recent quiet hours to badge. */
export const isWarm = (
  m: NotebookMemory,
  heat: ReadonlyMap<string, number>,
): boolean => (heat.get(m.id) ?? 0) > WARM_THRESHOLD;

/** Signed by a colleague model different from the mind's own. */
export const byColleague = (m: NotebookMemory, model: string): boolean =>
  !!m.model && !!model && !sameModel(m.model, model);

/** Case-insensitive multi-term word search over content, impact, model, and tags. */
export function matchesSearch(m: NotebookMemory, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const terms = q.split(/\s+/).filter(Boolean);
  const haystack = [
    m.content,
    m.impact,
    m.model ?? '',
    m.kind ?? '',
    ...(m.tags ?? []),
  ]
    .join('\n')
    .toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

function passesFilter(
  m: NotebookMemory,
  filter: MemoryFilter,
  ctx: ArrangeContext,
): boolean {
  switch (filter) {
    case 'new':
      return isNew(m, ctx.since);
    case 'warm':
      return isWarm(m, ctx.heat);
    case 'lessons':
      return m.lesson === true;
    case 'standing':
      return m.standing === true;
    case 'asked':
      return m.asked === true;
    case 'quiet':
      return m.state === 'dormant';
    case 'colleagues':
      return byColleague(m, ctx.model);
    default:
      return true;
  }
}

/**
 * Filters (excluding `archived`), optionally searches, and sorts memories.
 * Accepts `query` as an optional 5th argument.
 */
export function arrange(
  memories: readonly NotebookMemory[],
  filter: MemoryFilter,
  sort: MemorySortInput,
  ctx: ArrangeContext,
  query = '',
): NotebookMemory[] {
  const out = memories.filter(
    (m) =>
      m.state !== 'archived' &&
      passesFilter(m, filter, ctx) &&
      matchesSearch(m, query),
  );
  const key: MemorySort = sort === 'easiest' ? 'reach' : sort;
  const order: Record<MemorySort, (a: NotebookMemory, b: NotebookMemory) => number> = {
    newest: (a, b) => bornMs(b) - bornMs(a),
    oldest: (a, b) => bornMs(a) - bornMs(b),
    recalled: (a, b) =>
      (b.recalls ?? 0) - (a.recalls ?? 0) || bornMs(b) - bornMs(a),
    connected: (a, b) =>
      (b.ties?.length ?? 0) - (a.ties?.length ?? 0) || bornMs(b) - bornMs(a),
    reach: (a, b) => b.acc - a.acc || bornMs(b) - bornMs(a),
  };
  return out.sort(order[key]);
}

/** Returns all filter chips with counts (including `New` when `ctx.since > 0`). */
export function filtersFor(
  memories: readonly NotebookMemory[],
  ctx: ArrangeContext,
  query = '',
): FilterChipCount[] {
  const reach = memories.filter(
    (m) => m.state !== 'archived' && matchesSearch(m, query),
  );
  const count = (id: MemoryFilter) =>
    reach.filter((m) => passesFilter(m, id, ctx)).length;
  const defs: Array<[MemoryFilter, string, boolean]> = [
    ['all', 'All', false],
    ...(ctx.since > 0
      ? ([['new', 'New', true]] as Array<[MemoryFilter, string, boolean]>)
      : []),
    ['warm', 'Warm', true],
    ['lessons', 'Lessons', false],
    ['standing', 'Standing', false],
    ['asked', 'Asked about', false],
    ['quiet', 'Gone quiet', false],
    ['colleagues', 'By colleagues', true],
  ];
  return defs.map(([id, label, conditional]) => ({
    id,
    label,
    n: count(id),
    conditional,
  }));
}

/** Returns filter chips hiding empty conditional chips (`new`, `warm`, `colleagues`) unless active. */
export function visibleFiltersFor(
  memories: readonly NotebookMemory[],
  ctx: ArrangeContext,
  active: MemoryFilter = 'all',
  query = '',
): FilterChipCount[] {
  return filtersFor(memories, ctx, query).filter(
    (chip) => !chip.conditional || chip.n > 0 || chip.id === active,
  );
}

/** Slices a memory list for infinite-scroll paging (`60`, then `+80` steps). */
export function paginateMemories<T>(
  list: readonly T[],
  shown: number = MEMORY_PAGE_SIZE,
): {
  items: T[];
  total: number;
  hasMore: boolean;
  remaining: number;
  nextCount: number;
} {
  const clamped = Math.max(0, Math.min(list.length, shown));
  const remaining = Math.max(0, list.length - clamped);
  return {
    items: list.slice(0, clamped),
    total: list.length,
    hasMore: remaining > 0,
    remaining,
    nextCount: Math.min(list.length, clamped + MEMORY_PAGE_STEP),
  };
}

/**
 * Per-memory warmth accumulated from recent quiet hours.
 * Light adds screen-style: `1 - (1 - cur) * (1 - level * k)` where `k` cools
 * with a 6-hour half-life (`HALF_LIFE_H`).
 */
export function heatOf(
  hours: readonly NotebookHour[],
  now: number = Date.now(),
): Map<string, number> {
  const heat = new Map<string, number>();
  for (const hour of hours) {
    const k = temperature(hour, now);
    if (k < 0.01) continue;
    const touch = (id: string, level: number) =>
      heat.set(id, 1 - (1 - (heat.get(id) ?? 0)) * (1 - level * k));
    for (const id of hour.trail.woke) touch(id, 0.42);
    for (const id of hour.trail.waiting) touch(id, 0.55);
    for (const id of hour.trail.reached) touch(id, 1);
  }
  return heat;
}

export { AWAY_MS, HALF_LIFE_H, sameModel, temperature };

/** Minimal storage handle storing visit timestamps only (never memory words). */
export type VisitStore = {
  get(key: string): string | null;
  set(key: string, value: string): void;
};

/** Computes and persists when the person was last here for `mind` (30-min gap). */
export function visitSince(
  mind: string,
  now: number,
  store: VisitStore | null,
): number {
  const key = `luca.mnemos.visit.${mind}`;
  let was: { since?: unknown; seen?: unknown } | null = null;
  try {
    was = JSON.parse(store?.get(key) ?? 'null');
  } catch {
    was = null;
  }
  const seen = typeof was?.seen === 'number' ? was.seen : 0;
  const kept = typeof was?.since === 'number' ? was.since : 0;
  const since = !seen || now - seen > AWAY_MS ? seen : kept;
  try {
    store?.set(key, JSON.stringify({ since, seen: now }));
  } catch {
    /* ignore storage errors */
  }
  return since;
}

const visits = new Map<string, number>();

export function visitOf(
  mind: string,
  now: number,
  store: VisitStore | null,
): number {
  const known = visits.get(mind);
  if (known !== undefined) return known;
  const since = visitSince(mind, now, store);
  visits.set(mind, since);
  return since;
}

export function resetVisits(): void {
  visits.clear();
}

/** The five JetBrains Mono instrument readings shown in the memory inspector. */
export type Readings = {
  strength: number;
  stability: number;
  reach: number;
  links: number;
  recalled: number;
};

export function readingsOf(
  memory: NotebookMemory,
  inView: ReadonlySet<string>,
): Readings {
  return {
    strength: memory.strength ?? 0.5,
    stability: memory.stability ?? 0.5,
    reach: memory.acc,
    links: (memory.ties ?? []).filter((t) => inView.has(t[0])).length,
    recalled: memory.recalls ?? 0,
  };
}
