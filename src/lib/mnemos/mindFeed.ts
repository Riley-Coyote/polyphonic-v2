/**
 * Same-origin iframe payload serializer & in-memory fetch interceptor contract
 * for the vendored WebGL2 Mind engine (`public/mnemos-mind/mind/index.html`).
 *
 * Ported from Polyphonic Desktop `features/mnemos/mind/mindFeed.ts`.
 * Answers `data/life.json`, `data/memories.json`, and `data/pulse.json` strictly
 * from memory and refuses `../act`, `data/search.json`, and any other path so
 * the iframe never hits the network.
 */
import { sameReading } from './placeClock';
import type {
  NotebookBundle,
  NotebookLife,
  NotebookMemories,
  NotebookPulse,
  NotebookRecalled,
} from './types';

/** Default iframe URL for the vendored WebGL2 mind scene. */
export const MIND_PAGE = '/mnemos-mind/mind/index.html?behind';

/** Live holdings read afresh for each intercepted iframe request. */
export type FeedHoldings = {
  life: NotebookLife;
  memories: NotebookMemories;
  pulse: (since: string | null) => Promise<NotebookPulse | unknown | null>;
};

export type FeedKind = 'life' | 'memories' | 'pulse' | 'search' | 'act' | 'other';

export type FeedAnswer = {
  kind: FeedKind;
  status: number;
  body: unknown;
  answered: 'memory' | 'refused';
};

export const REFUSED = {
  act: 'Writes are made in the place, not here.',
  search: 'The place has its own search.',
  other: 'Nothing else is answered here.',
} as const;

/** Classifies a request URL relative to the vendored bundle's `root` URL. */
export function kindOf(url: URL, root: URL): FeedKind {
  if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname))
    return 'other';
  const rest = url.pathname.slice(root.pathname.length);
  if (rest === 'data/life.json') return 'life';
  if (rest === 'data/memories.json') return 'memories';
  if (rest === 'data/pulse.json') return 'pulse';
  if (rest === 'data/search.json') return 'search';
  if (rest === 'act') return 'act';
  return 'other';
}

/**
 * Serializes `life` for the mind iframe: strips studio picture URLs (the frame
 * never displays paper thumbs) and pins `memory.version` to the handed version
 * so the page's internal poll doesn't refetch unnecessarily.
 */
export function lifeForFrame(
  life: NotebookLife,
  version?: string,
): NotebookLife {
  return {
    ...life,
    ...(version === undefined ? {} : { memory: { ...life.memory, version } }),
    studio: life.studio.map((item) => ({ ...item, picture: null })),
  };
}

export type Recalled = NotebookRecalled;

/** Extracts valid `[id, iso]` pairs from `memories.recalledLog`. */
export function recalledOf(memories: NotebookMemories): Recalled[] {
  const log = (memories as { recalledLog?: unknown }).recalledLog;
  if (!Array.isArray(log)) return [];
  return log.filter(
    (entry): entry is Recalled =>
      Array.isArray(entry) &&
      entry.length >= 2 &&
      typeof entry[0] === 'string' &&
      typeof entry[1] === 'string',
  );
}

/** Serializes `memories.json` in the exact shape expected by `mind.js`. */
export function memoriesForFrame(
  memories: NotebookMemories,
  made: string | null,
) {
  return {
    version: memories.version,
    made,
    memories: memories.memories,
    recalled: recalledOf(memories),
  };
}

/** Convenience serializer turning a `NotebookBundle` into `{ life, memories, pulse }`. */
export function serializeMindPayload(bundle: NotebookBundle) {
  return {
    life: lifeForFrame(bundle.life, bundle.memories.version),
    memories: memoriesForFrame(bundle.memories, bundle.life.made),
    pulse: bundle.pulse,
  };
}

/** Filters pulse events newer than `since` (ISO timestamp) when provided. */
export function pulseForFrame(
  pulse: NotebookPulse,
  since: string | null,
): NotebookPulse {
  if (!since) return pulse;
  const cutoff = Date.parse(since);
  if (Number.isNaN(cutoff)) return pulse;
  return {
    at: pulse.at,
    events: pulse.events.filter((ev) => {
      const t = Date.parse(ev.at);
      return !Number.isNaN(t) && t > cutoff;
    }),
  };
}

const refused = (
  kind: FeedKind,
  status: number,
  body: unknown,
): FeedAnswer => ({
  kind,
  status,
  body,
  answered: 'refused',
});

/** Answers one intercepted request from the same-origin WebGL2 mind iframe. */
export async function answerFeed(
  url: URL,
  method: string,
  root: URL,
  holdings: FeedHoldings | null,
): Promise<FeedAnswer> {
  const kind = kindOf(url, root);
  if (kind === 'act') return refused(kind, 403, { error: REFUSED.act });
  if (kind === 'search')
    return refused(kind, 403, { results: [], error: REFUSED.search });
  if (kind === 'other' || method.toUpperCase() !== 'GET')
    return refused(kind, 404, { error: REFUSED.other });
  if (!holdings) return refused(kind, 503, { error: 'Not read yet.' });
  if (kind === 'life') {
    return {
      kind,
      status: 200,
      body: lifeForFrame(holdings.life, holdings.memories.version),
      answered: 'memory',
    };
  }
  if (kind === 'memories') {
    return {
      kind,
      status: 200,
      body: memoriesForFrame(holdings.memories, holdings.life.made),
      answered: 'memory',
    };
  }
  const since = url.searchParams.get('since');
  const said = await holdings.pulse(since);
  if (!said) return refused(kind, 503, { error: 'Not now.' });
  return { kind, status: 200, body: said, answered: 'memory' };
}

export type FeedLog = Record<FeedKind, { memory: number; refused: number }>;

export const emptyLog = (): FeedLog => ({
  life: { memory: 0, refused: 0 },
  memories: { memory: 0, refused: 0 },
  pulse: { memory: 0, refused: 0 },
  search: { memory: 0, refused: 0 },
  act: { memory: 0, refused: 0 },
  other: { memory: 0, refused: 0 },
});

export const logLine = (log: FeedLog): string =>
  (Object.keys(log) as FeedKind[])
    .map((k) => `${k}:${log[k].memory}/${log[k].refused}`)
    .join(' ');

/**
 * Returns a plain empty-state formatter when there is no active or dormant
 * memory to draw, or `null` when the WebGL2 tissue has at least one cell.
 */
export function nothingToDraw(notebook: {
  life: NotebookLife;
  memories: NotebookMemories;
}): ((name: string) => string) | null {
  const states = notebook.life.memory.states;
  const list = notebook.memories.memories;
  const awake = Math.max(
    states.active + states.dormant,
    list.filter((m) => m.state !== 'archived').length,
  );
  if (awake > 0) return null;
  const ever = Math.max(states.archived, list.length);
  return ever > 0
    ? (name) => `${name} has let every memory go, so there is nothing to draw.`
    : (name) => `${name} has no memories yet, so there is nothing to draw.`;
}

export { sameReading };
