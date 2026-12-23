/**
 * Plain-words vocabulary for the Mnemos notebook and reading rooms.
 *
 * Ported from canonical `mnemos/companion/page/shared/words.js` together with
 * Polyphonic Desktop `notebookWords.ts`, `boardWords.ts`, `notebook.ts`, and
 * `notebookLog.ts`.
 *
 * The frame always speaks of the mind in the third person; only the mind's own
 * words say "I".
 */
import { getChatModelLabel, normalizeChatModelId } from '@/lib/chatRuntime';
import type {
  CanonicalRelation,
  NotebookAnswered,
  NotebookBelief,
  NotebookHandoff,
  NotebookHour,
  NotebookJournal,
  NotebookLife,
  NotebookMemory,
  NotebookMemoryFacts,
  NotebookNote,
} from './types';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

const en = (at: Date, options: Intl.DateTimeFormatOptions) =>
  at.toLocaleString('en-US', options);

/** Escapes HTML special characters. */
export const esc = (s: unknown): string =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[c] ?? c,
  );

/** Parses an ISO timestamp into a `Date`, or `null` when absent/invalid. */
export function atDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** A time of day, the notebook's way: "3:30 am". */
export function clock(at: Date): string {
  return en(at, { hour: 'numeric', minute: '2-digit' })
    .toLowerCase()
    .replace(/[\u202f\u00a0]/g, ' ');
}

/** Local calendar day key: `YYYY-MM-DD`. */
export function dayKey(at: Date): string {
  const y = at.getFullYear();
  const m = String(at.getMonth() + 1).padStart(2, '0');
  const d = String(at.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** "Today", "Yesterday", or "Friday, November 13". */
export function dayName(at: Date, now: Date = new Date()): string {
  if (sameDay(at, now)) return 'Today';
  if (sameDay(at, new Date(now.getTime() - DAY_MS))) return 'Yesterday';
  return en(at, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: at.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

/** "Friday, November 13". */
export const longDay = (at: Date): string =>
  en(at, { weekday: 'long', day: 'numeric', month: 'long' });

/** "Nov 13", adding the year only when before `now`'s year. */
export function shortDay(at: Date, now: Date = new Date()): string {
  return en(at, {
    day: 'numeric',
    month: 'short',
    year: at.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

/** When something happened: "Today, 9:30 am". */
export function whenWords(
  iso: string | null | undefined,
  now: Date = new Date(),
): string {
  const at = atDate(iso);
  if (!at) return '';
  return `${dayName(at, now)}, ${clock(at)}`;
}

/** Relative elapsed time: "just now", "12 min ago", "4.3 h ago", "a day ago", "7 days ago". */
export function ago(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = ms / HOUR_MS;
  if (h < 24)
    return `${h < 10 ? h.toFixed(1).replace(/\.0$/, '') : Math.round(h)}h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'a day ago' : `${d} days ago`;
}

/** Pluralized count with US thousands separators. */
export const plural = (n: number, one: string, many = `${one}s`): string =>
  `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** WP-87a zero rule: omit room/rail counts when 0, negative, or unknown. */
export function formatRoomCount(n: number | null | undefined): string | undefined {
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return undefined;
  return n.toLocaleString('en-US');
}

/** Small numbers spelled out in prose ("no", "one" ... "twelve"). */
export const words = (n: number): string =>
  [
    'no',
    'one',
    'two',
    'three',
    'four',
    'five',
    'six',
    'seven',
    'eight',
    'nine',
    'ten',
    'eleven',
    'twelve',
  ][n] ?? n.toLocaleString('en-US');

/** How often a question was put to the mind. */
export const putTo = (n: number): string =>
  n
    ? `put to them ${n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`}`
    : 'not yet put to them';

/** Keeps only the question up to the first "?". */
export const question = (prompt: string | null | undefined): string => {
  const p = prompt || '';
  const i = p.indexOf('?');
  return i > 0 ? p.slice(0, i + 1) : p;
};

/** The first non-empty line, clipped cleanly at a word boundary near `n`. */
export function firstLine(text: string | null | undefined, n = 140): string {
  const s = (text || '').split('\n').find((l) => l.trim())?.trim() ?? '';
  if (s.length <= n) return s;
  const cut = s.lastIndexOf(' ', n);
  return `${s.slice(0, cut > 0 ? cut : n)}…`;
}

/** Folded preview preserving whole paragraphs up to roughly `long` characters. */
export function opening(text: string | null | undefined, long = 520): string {
  const paras = (text || '').split(/\n{2,}/);
  let out = paras[0] ?? '';
  for (const p of paras.slice(1)) {
    if ((out + p).length > long) break;
    out += `\n\n${p}`;
  }
  if (out.length <= long * 1.6) return out;
  const cut = out.lastIndexOf(' ', long);
  return `${out.slice(0, cut > 0 ? cut : long)} …`;
}

/**
 * Splits a mind-authored entry into its Newsreader title (its own first
 * sentence up to 160 chars, short first line up to 120 chars, or opening
 * clause) and the seamlessly continuing body.
 */
export function titleOf(text: string | null | undefined): {
  title: string;
  body: string;
} {
  const t = (text || '').trim();
  const line = t.split('\n')[0] ?? '';
  const sentence = line.match(/^(.{1,160}?[.!?…]["'’”)\]]*)(?=\s|$)/);
  let title = sentence
    ? sentence[1]
    : line.length <= 120
      ? line
      : '';
  if (!title) {
    const clause = line.slice(0, 110).match(/^(.{24,}?[,:;—])\s/);
    const space = line.lastIndexOf(' ', 90);
    title = clause
      ? clause[1]
      : space > 0
        ? line.slice(0, space)
        : line;
  }
  return { title, body: t.slice(title.length).trim() };
}

/** Model display name as Mnemos writes it: `claude-opus-5-5` → `Opus 5.5`, `openai/gpt-6.3-astra` → `GPT-6.3 Astra`. */
export function modelName(model: string | null | undefined): string {
  const raw = (model || '').trim();
  if (!raw) return '';
  const cleaned = raw.replace(/\[[^\]]*\]$/, '');
  const m = cleaned
    .split('/')
    .pop()
    ?.replace(/-\d{8}$/, '');
  if (!m) return raw;
  let x = m.match(/^claude-([a-z]+)-(\d+)(?:[-.](\d{1,2}))?$/);
  if (x)
    return `${x[1][0].toUpperCase()}${x[1].slice(1)} ${x[2]}${x[3] ? `.${x[3]}` : ''}`;
  x = m.match(/^claude-(\d+)(?:[-.](\d{1,2}))?-([a-z]+)$/);
  if (x)
    return `${x[3][0].toUpperCase()}${x[3].slice(1)} ${x[1]}${x[2] ? `.${x[2]}` : ''}`;
  const normalized = normalizeChatModelId(cleaned);
  const catalogLabel = getChatModelLabel(normalized);
  if (catalogLabel && catalogLabel !== normalized) return catalogLabel;
  return m
    .replace(/-preview$/i, '')
    .replace(/(\d)-(\d)/g, '$1.$2')
    .split('-')
    .map((part) => {
      if (!part) return '';
      if (/^(gpt|glm|o\d|v\d)$/i.test(part)) return part.toUpperCase();
      if (/^\d/.test(part)) return part;
      return part[0].toUpperCase() + part.slice(1);
    })
    .join(' ');
}

/** Whether two model strings identify the same model family/version. */
export const sameModel = (
  a: string | null | undefined,
  b: string | null | undefined,
): boolean => !!a && !!b && (a === b || modelName(a) === modelName(b));

/** Third-person authorship signature line for a memory. */
export function signedBy(
  m: Pick<NotebookMemory, 'author' | 'model'>,
  who: { name: string; model?: string; person?: string | null },
): string {
  if (m.author === 'person')
    return who.person ? `in ${who.person}’s words` : 'in your words';
  if (m.model && who.model && sameModel(m.model, who.model))
    return `signed ${who.name}`;
  if (m.model) return `written by ${modelName(m.model)}, a colleague`;
  if (m.author === 'agent')
    return m.model === undefined
      ? `written by ${who.name}`
      : `written by ${who.name} before memories were signed`;
  if (m.author === 'tool') return 'brought in by a tool';
  return 'no one can say who wrote it';
}

export const personName = (who: { person?: string | null }): string =>
  who.person || 'you';

export const forPerson = (who: { person?: string | null }): string =>
  who.person ? `for ${who.person}` : 'for you';

/** Possessive form: `"Luca’s"`, or `"Mnemos’"` when ending in `s`. */
export function possessive(name: string): string {
  return /s$/i.test(name.trim()) ? `${name}’` : `${name}’s`;
}

/** Hours for a quiet hour's warmth to halve. */
export const HALF_LIFE_H = 6;

export type WarmthLabel = 'White-hot' | 'Still warm' | 'Embers' | 'Cold';

/** Continuous warmth factor `k` (1 when an hour ends, halving every 6 hours). */
export function temperature(
  hour: Pick<NotebookHour, 'end'> | null | undefined,
  now: number = Date.now(),
): number {
  const end = hour?.end ? Date.parse(hour.end) : Number.NaN;
  if (Number.isNaN(end)) return 0;
  return 2 ** (-(now - end) / HOUR_MS / HALF_LIFE_H);
}

/** Maps a warmth factor `k` into its plain-word label. */
export function tempWord(k: number, hour: unknown): WarmthLabel {
  if (!hour) return 'Cold';
  if (k >= 0.96) return 'White-hot'; // first ~20 minutes
  if (k >= 0.4) return 'Still warm'; // to ~8 hours
  if (k >= 0.1) return 'Embers'; // to ~20 hours
  return 'Cold';
}

/** Combined warmth reading `{ k, label, word }` for a quiet hour (or ISO end time). */
export function warmthOf(
  hour: Pick<NotebookHour, 'end'> | string | null | undefined,
  now: number = Date.now(),
): { k: number; label: WarmthLabel; word: WarmthLabel } {
  const target = typeof hour === 'string' ? { end: hour } : hour;
  if (!target?.end) return { k: 0, label: 'Cold', word: 'Cold' };
  const k = temperature(target, now);
  const label = tempWord(k, target);
  return { k, label, word: label };
}

/** Quiet hour kinds in plain third-person phrasing. */
export const KIND: Record<string, string> = {
  mine: 'Their own hour',
  ours: 'Our hour',
  dream: 'A dream',
};

export const KIND_LONG: Record<string, string> = {
  mine: 'Their own hour',
  ours: 'Our hour, for the day’s work',
  dream: 'A dream, over their own memory',
};

export const kindWords = (kind: string): string =>
  (KIND[kind] ?? kind).toLowerCase();

/** Questions the memory asks its agent (not the person): `[title, description]`. */
export const ASK: Record<string, [string, string]> = {
  lesson: [
    'What did it teach?',
    'Memories fading, asked what they taught before they go.',
  ],
  impact: [
    'What did it change?',
    'Memories kept without saying what they changed.',
  ],
  belief: [
    'A belief?',
    'Asked from how often a word recurs. Kept out of their hours until they are grounded in meaning.',
  ],
  reaffirm: ['Still true?', 'Beliefs they hold, asked again each month.'],
  fact: [
    'Is it still true?',
    'Facts fading, asked whether they still hold before they go.',
  ],
  // Retired from asking; named only where an answered one stays in history.
  contradiction: [
    'A contradiction?',
    'Two memories that may disagree. No longer asked.',
  ],
};

export const ASK_ORDER: Record<string, number> = {
  lesson: 0,
  fact: 1,
  impact: 2,
  belief: 3,
  reaffirm: 4,
};

export function askLabel(kind: string): [string, string] {
  return ASK[kind] ?? [kind.replace(/[_-]+/g, ' '), ''];
}

/** Canonical tie relations in plain English. */
export const RELATION: Record<CanonicalRelation, string> = {
  co_activated: 'came back together',
  distilled_into: 'a lesson distilled from it',
  supports: 'supports it',
  contradicts: 'may contradict it',
};

const RELATION_ALIASES: Record<string, CanonicalRelation> = {
  co_activated: 'co_activated',
  coactivated: 'co_activated',
  'co-activated': 'co_activated',
  co_occurs: 'co_activated',
  co_recalled: 'co_activated',
  associated: 'co_activated',
  associative: 'co_activated',
  related: 'co_activated',
  relates_to: 'co_activated',
  semantic: 'co_activated',
  temporal: 'co_activated',
  similar: 'co_activated',
  context: 'co_activated',
  causal: 'co_activated',
  distilled_into: 'distilled_into',
  distilled: 'distilled_into',
  distills: 'distilled_into',
  distills_into: 'distilled_into',
  derived_into: 'distilled_into',
  abstracted_into: 'distilled_into',
  generalizes_to: 'distilled_into',
  generalizes: 'distilled_into',
  lesson_of: 'distilled_into',
  supports: 'supports',
  support: 'supports',
  supporting: 'supports',
  reinforces: 'supports',
  corroborates: 'supports',
  confirms: 'supports',
  evidences: 'supports',
  elaborates: 'supports',
  contradicts: 'contradicts',
  contradict: 'contradicts',
  contradicting: 'contradicts',
  contradiction: 'contradicts',
  conflicts: 'contradicts',
  conflicts_with: 'contradicts',
  refutes: 'contradicts',
  opposes: 'contradicts',
  tension: 'contradicts',
  tensions: 'contradicts',
};

/**
 * Normalizes any Cloud or Mac `connection_type` into one of the four canonical
 * Mnemos relations understood by `specimen.js` and `mind/build.js`.
 */
export function normalizeRelation(raw: string | null | undefined): CanonicalRelation {
  const key = (raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (!key) return 'co_activated';
  if (key in RELATION_ALIASES) return RELATION_ALIASES[key];
  if (key.includes('distill')) return 'distilled_into';
  if (key.includes('contradict') || key.includes('conflict') || key.includes('refut'))
    return 'contradicts';
  if (key.includes('support') || key.includes('reinforc') || key.includes('confirm'))
    return 'supports';
  return 'co_activated';
}

/** Plain-English label for a tie relation, gracefully formatting unknown types. */
export function relationLabel(raw: string | null | undefined): string {
  const key = (raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (!key) return RELATION.co_activated;
  if (key in RELATION_ALIASES) return RELATION[RELATION_ALIASES[key]];
  return key.replace(/_/g, ' ');
}

/** What a quiet hour did, in one sentence, from its own record. */
export function trailSentence(
  hour: Pick<NotebookHour, 'trail' | 'refused'>,
  inMemory: number | null = null,
): string {
  const trail = hour.trail ?? { woke: [], waiting: [], reached: [] };
  const woke = trail.woke.length;
  const waitingCount = trail.waiting.length;
  const reached = trail.reached.length;
  const memRefused = (hour.refused ?? []).some((r) => /^mnemos_/.test(r));
  const parts: string[] = [];
  if (woke)
    parts.push(
      `woke with ${words(woke)} ${woke === 1 ? 'memory' : 'memories'} in hand`,
    );
  if (waitingCount)
    parts.push(
      `found ${words(waitingCount)} ${waitingCount === 1 ? 'question' : 'questions'} waiting`,
    );
  const tail = reached
    ? `reached for ${words(reached)}`
    : memRefused
      ? 'reached for none: their memory tools were refused that hour'
      : 'reached for none of their own';
  const said = `They ${parts.length ? `${parts.join(', ')}, and ` : ''}${tail}.`;
  return inMemory === 0 && (woke || waitingCount || reached)
    ? `${said} None of it is in the memory shown here.`
    : said;
}

/** What a belief rests on, distinguishing the mind's own memories from colleagues'. */
export function restsOnWords(
  memories: readonly { model?: string }[],
  ownModel: string,
): string {
  if (!memories.length) return 'resting on no memory in view';
  const colleagueOf = (m: { model?: string }) =>
    m.model && ownModel && !sameModel(m.model, ownModel)
      ? modelName(m.model)
      : null;
  const own = memories.filter((m) => colleagueOf(m) === null).length;
  const theirs = new Map<string, number>();
  for (const m of memories) {
    const who = colleagueOf(m);
    if (who) theirs.set(who, (theirs.get(who) ?? 0) + 1);
  }
  const some = (n: number, first: boolean) =>
    n === 1 ? (first ? 'a memory' : 'one') : `${words(n)} memories`;
  const parts: string[] = [];
  if (own) parts.push(`${some(own, true)} of their own`);
  for (const [who, n] of theirs)
    parts.push(`${some(n, parts.length === 0)} ${who} wrote, a colleague`);
  return `rests on ${parts.join(' and ')}`;
}

export function stateWords(state: NotebookMemory['state']): string {
  if (state === 'dormant') return 'gone quiet';
  if (state === 'archived') return 'let go';
  return 'they can reach';
}

export const writtenWords = (written: string): string =>
  written === 'between_sessions'
    ? 'written between conversations'
    : 'written in conversation';

export function foundWords(found: string): string {
  if (found === 'meaning') return 'by meaning';
  if (found === 'words') return 'by its words';
  return 'through a link';
}

/** Small tags carried on a memory row. */
export function tagsOf(m: NotebookMemory, ownModel: string): string[] {
  const colleague =
    m.model && ownModel && !sameModel(m.model, ownModel)
      ? modelName(m.model)
      : null;
  return [
    m.lesson ? 'a lesson' : null,
    m.standing ? 'standing' : null,
    m.asked ? 'asked about' : null,
    m.state === 'dormant' ? 'gone quiet' : null,
    colleague,
  ].filter((t): t is string => t !== null);
}

/** Formats a studio path like `"night/sky.png"` as `"night / sky"`. */
export const pictureName = (path: string): string =>
  path
    .replace(/\.[a-z0-9]+$/i, '')
    .split('/')
    .join(' / ');

/** Read-only notice for another agent's notebook opened inside Hermes. */
export const onlyRead = (who: { onlyReadIn?: string | null; name: string }): string =>
  `This is ${who.onlyReadIn ?? 'another'}’s notebook. ${who.name}’s memory is only read here.`;

/** Canonical plain copy for the Shared memory room. */
export const SHARED = {
  title: 'Shared',
  you: 'You',
  all: 'Everyone',
  author: 'Who wrote it',
  search: 'Filter by words',
  empty:
    'Nothing has been shared yet. Shared memory holds words every agent on this machine can read.',
  off: 'Shared memory is off.',
  error: "Shared memory couldn't be read just now.",
  elsewhere:
    "This page shows this agent's own memory. What agents share isn't shown here; shared memory runs across agents on your Mac or inside group rooms.",
  add: 'Add',
  adding: 'Adding…',
  placeholder: 'Write something to share',
  hint: "Every agent on this machine can read these words. They're signed as you.",
  none: 'No shared memories match.',
  more: 'Load more',
  correction: 'Your earlier words stay in the archive.',
  withdraw:
    "It won't come back by its words, its meaning or its id. It's kept in the archive, never deleted.",
  failed: "Shared memory couldn't be changed just now.",
} as const;

// ── Schedule & rail status line ──────────────────────────────────────

export type ScheduledHour = {
  kind: string;
  at: { hour: number; minute: number } | null;
  loaded: boolean;
};

function parseScheduleTime(when: unknown): ScheduledHour['at'] {
  if (typeof when === 'string') {
    const m = when.match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const hour = Number(m[1]);
    const minute = Number(m[2]);
    return hour < 24 && minute < 60 ? { hour, minute } : null;
  }
  if (typeof when !== 'object' || when === null) return null;
  const w = when as Record<string, unknown>;
  const hour = typeof w.Hour === 'number' ? w.Hour : null;
  const minute = typeof w.Minute === 'number' ? w.Minute : 0;
  if (hour === null || hour < 0 || hour > 23 || minute < 0 || minute > 59)
    return null;
  return { hour, minute };
}

/** Reads `life.schedule` forgivingly. */
export function scheduleOf(
  schedule: readonly Record<string, unknown>[],
): ScheduledHour[] {
  return schedule
    .filter((s) => typeof s.kind === 'string' && s.kind !== '')
    .map((s) => ({
      kind: s.kind as string,
      at: parseScheduleTime(s.when),
      loaded: s.loaded === true,
    }));
}

export const hhmm = (at: ScheduledHour['at']): string =>
  at
    ? `${String(at.hour).padStart(2, '0')}:${String(at.minute).padStart(2, '0')}`
    : '';

/** Next quiet hour to wake: loaded entries first, then soonest start time. */
export function soonest(
  plan: readonly ScheduledHour[],
  now: Date,
): { kind: string; at: number | null } | null {
  const nextAt = (p: ScheduledHour) => {
    if (!p.at) return null;
    const d = new Date(now);
    d.setHours(p.at.hour, p.at.minute, 0, 0);
    if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
    return d.getTime();
  };
  const order = (p: ScheduledHour) => nextAt(p) ?? Number.POSITIVE_INFINITY;
  const first = [...plan].sort(
    (a, b) => Number(b.loaded) - Number(a.loaded) || order(a) - order(b),
  )[0];
  return first ? { kind: first.kind, at: nextAt(first) } : null;
}

export function nextWords(next: ReturnType<typeof soonest>): string {
  if (!next) return 'Hours not scheduled';
  return `Next, ${kindWords(next.kind)}${
    next.at === null ? '' : ` at ${clock(new Date(next.at))}`
  }`;
}

export function hourState(
  life: Pick<NotebookLife, 'hours' | 'memory'>,
  now: number = Date.now(),
): { word: string; rest: string; hour: NotebookHour | null } {
  const hour = life.hours[0] ?? null;
  if (!hour) {
    const count =
      life.memory.count ?? life.memory.states.active + life.memory.states.dormant;
    return {
      word: '',
      rest: `${plural(count, 'memory', 'memories')} · no quiet hour has run yet`,
      hour: null,
    };
  }
  const { label } = warmthOf(hour, now);
  const end = hour.end ? Date.parse(hour.end) : Number.NaN;
  const rest = Number.isNaN(end)
    ? kindWords(hour.kind)
    : `${kindWords(hour.kind)} ended ${ago(now - end)}`;
  return { word: label, rest: hour.practice ? `${rest} · practice` : rest, hour };
}

export function railStateLine(
  life: Pick<NotebookLife, 'hours' | 'memory'>,
  now: number = Date.now(),
): string {
  const { word, rest } = hourState(life, now);
  return word ? `${word} · ${rest}` : rest;
}

// ── Notes threading, waiting, and visit tracking ─────────────────────

export type NoteThread = {
  id: string;
  notes: NotebookNote[];
  last: NotebookNote;
  /** True when the thread tail is written by the mind and ends with `?`. */
  waits: boolean;
};

const timeMs = (iso: string | null | undefined): number => {
  const t = iso ? Date.parse(iso) : Number.NaN;
  return Number.isNaN(t) ? 0 : t;
};

/** Groups notes into threads (oldest note first inside each, newest thread first). */
export function threads(notes: readonly NotebookNote[]): NoteThread[] {
  const byId = new Map(notes.map((n) => [n.id, n]));
  const rootOf = (n: NotebookNote) => {
    let x = n;
    for (let i = 0; i < 50 && x.replyTo && byId.has(x.replyTo); i++) {
      x = byId.get(x.replyTo) as NotebookNote;
    }
    return x.id;
  };
  const groups = new Map<string, NotebookNote[]>();
  for (const n of notes) {
    const r = rootOf(n);
    const list = groups.get(r) ?? [];
    list.push(n);
    groups.set(r, list);
  }
  return [...groups.entries()]
    .map(([id, list]) => {
      const sorted = [...list].sort((a, b) => timeMs(a.at) - timeMs(b.at));
      const last = sorted[sorted.length - 1];
      return {
        id,
        notes: sorted,
        last,
        waits: last.author === 'agent' && /\?\s*$/.test(last.text.trim()),
      };
    })
    .sort((a, b) => timeMs(b.last.at) - timeMs(a.last.at));
}

/** Agent thread-tail notes waiting on a reply from the person (`words.js` `waiting`). */
export function waiting(notes: readonly NotebookNote[]): NotebookNote[] {
  return threads(notes)
    .filter((t) => t.waits)
    .map((t) => t.last);
}

/** Whole threads waiting on the person, newest first. */
export function waitingOnYou(list: readonly NoteThread[]): NoteThread[] {
  return list.filter((t) => t.waits);
}

export const isUnreadNote = (note: NotebookNote): boolean =>
  note.author === 'agent' && !note.read;

export const AWAY_MS = 30 * 60_000;

/** Tracks 30-minute session gap per agent (`mnemos.visit.<agent>`). */
export function visit(
  agent: string,
  now: number = Date.now(),
  store: Pick<Storage, 'getItem' | 'setItem'> | null = safeLocalStorage(),
): { since: number; keep: () => void } {
  const key = `mnemos.visit.${agent || 'agent'}`;
  let v: { since?: unknown; seen?: unknown } | null = null;
  try {
    v = JSON.parse(store?.getItem(key) ?? 'null');
  } catch {
    v = null;
  }
  const seen = typeof v?.seen === 'number' ? v.seen : 0;
  const kept = typeof v?.since === 'number' ? v.since : 0;
  const fresh = !seen || now - seen > AWAY_MS;
  const since = fresh ? seen : kept;
  const save = () => {
    try {
      store?.setItem(key, JSON.stringify({ since, seen: Date.now() }));
    } catch {
      /* private browsing */
    }
  };
  try {
    store?.setItem(key, JSON.stringify({ since, seen: now }));
  } catch {
    /* private browsing */
  }
  return { since, keep: save };
}

function safeLocalStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export type SinceItem = {
  n: number;
  say: string;
  go: 'notes' | 'new' | 'hours' | 'journal' | 'beliefs';
  you?: boolean;
};

/** Summarizes what changed since the viewer's previous visit (`since` ms). */
export function sinceThen(
  life: Pick<NotebookLife, 'notes' | 'hours' | 'journal' | 'beliefs'>,
  mems: readonly NotebookMemory[],
  since: number,
): SinceItem[] {
  const after = (t: string | null | undefined) =>
    !!since && !!t && Date.parse(t) > since;
  const ask = waiting(life.notes || []).length;
  const unread = (life.notes || []).filter(
    (n) =>
      n.author === 'agent' &&
      !n.read &&
      after(n.at) &&
      !/\?\s*$/.test(n.text.trim()),
  ).length;
  const made = mems.filter((m) => m.state !== 'archived' && after(m.born)).length;
  const hours = (life.hours || []).filter((h) => after(h.end)).length;
  const journal = (life.journal || []).filter((j) => after(j.at)).length;
  const beliefs = (life.beliefs || []).filter(
    (b) => after(b.revised) || after(b.born),
  ).length;

  const out: SinceItem[] = [];
  if (ask)
    out.push({
      n: ask,
      say:
        ask === 1
          ? 'a question waiting on you'
          : `${words(ask)} questions waiting on you`,
      go: 'notes',
      you: true,
    });
  if (unread)
    out.push({
      n: unread,
      say: unread === 1 ? 'a note for you' : `${words(unread)} notes for you`,
      go: 'notes',
      you: true,
    });
  if (made)
    out.push({
      n: made,
      say: plural(made, 'new memory', 'new memories'),
      go: 'new',
    });
  if (hours)
    out.push({
      n: hours,
      say: hours === 1 ? 'a quiet hour' : `${words(hours)} quiet hours`,
      go: 'hours',
    });
  if (journal)
    out.push({
      n: journal,
      say:
        journal === 1
          ? 'a journal entry'
          : `${words(journal)} journal entries`,
      go: 'journal',
    });
  if (beliefs)
    out.push({
      n: beliefs,
      say:
        beliefs === 1 ? 'a belief changed' : `${words(beliefs)} beliefs changed`,
      go: 'beliefs',
    });
  return out;
}

// ── Per-day counting, field limits, optimistic helpers ───────────────

export function countPerDay(
  memories: readonly Pick<NotebookMemory, 'born'>[],
  into: Map<string, number> = new Map(),
): Map<string, number> {
  for (const m of memories) {
    if (!m.born) continue;
    const at = new Date(m.born);
    if (Number.isNaN(at.getTime())) continue;
    const key = dayKey(at);
    into.set(key, (into.get(key) ?? 0) + 1);
  }
  return into;
}

export function dayLine(
  counts: ReadonlyMap<string, number>,
  today: Date = new Date(),
): { key: string; count: number }[] {
  const keys = [...counts.keys()].sort();
  if (!keys.length) return [];
  const [y, m, d] = keys[0].split('-').map(Number);
  const line: { key: string; count: number }[] = [];
  const last = dayKey(today);
  for (
    let at = new Date(y, m - 1, d);
    dayKey(at) <= last && line.length < 20_000;
    at = new Date(at.getFullYear(), at.getMonth(), at.getDate() + 1)
  ) {
    const key = dayKey(at);
    line.push({ key, count: counts.get(key) ?? 0 });
  }
  return line;
}

export function newestDay(newest: string | null | undefined): Date | null {
  if (!newest) return null;
  const only = /^(\d{4})-(\d{2})-(\d{2})$/.exec(newest);
  if (only) {
    const day = new Date(Number(only[1]), Number(only[2]) - 1, Number(only[3]));
    return dayKey(day) === newest ? day : null;
  }
  const at = Date.parse(newest);
  return Number.isNaN(at) ? null : new Date(at);
}

export function dayWords(
  newest: string | null | undefined,
  today: Date = new Date(),
): string | null {
  const day = newestDay(newest);
  if (!day) return null;
  if (dayKey(day) === dayKey(today)) return 'today';
  const yesterday = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() - 1,
  );
  if (dayKey(day) === dayKey(yesterday)) return 'yesterday';
  return day.toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'short',
    year: day.getFullYear() === today.getFullYear() ? undefined : 'numeric',
  });
}

export function newestWords(
  newest: string | null | undefined,
  today: Date = new Date(),
): string | null {
  const day = dayWords(newest, today);
  return day ? `newest ${day}` : null;
}

export const MAX_TEXT = 16_384;
export const NEAR_LIMIT = 15_000;

export function fieldState(text: string): {
  count: string | null;
  over: boolean;
  canSend: boolean;
} {
  const n = [...text].length;
  const over = n > MAX_TEXT;
  const count =
    n < NEAR_LIMIT
      ? null
      : over
        ? `${(n - MAX_TEXT).toLocaleString('en-US')} over`
        : `${(MAX_TEXT - n).toLocaleString('en-US')} left`;
  return { count, over, canSend: !over && text.trim().length > 0 };
}

export function withNote(
  notes: readonly NotebookNote[],
  note: NotebookNote,
): NotebookNote[] {
  const marked = notes.map((n) =>
    note.replyTo && n.id === note.replyTo && !n.read
      ? { ...n, read: note.at ?? new Date().toISOString() }
      : n,
  );
  return marked.some((n) => n.id === note.id) ? marked : [note, ...marked];
}

export function afterLetGo(
  facts: NotebookMemoryFacts,
  from: NotebookMemory['state'],
): NotebookMemoryFacts {
  if (from === 'archived') return facts;
  return {
    ...facts,
    states: {
      ...facts.states,
      [from]: Math.max(0, facts.states[from] - 1),
      archived: facts.states.archived + 1,
    },
  };
}

// ── Log day-grouping helpers (from desktop `notebookLog.ts`) ─────────

export function wordsHash(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

const stamp = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : Number.NaN;
  return Number.isNaN(t) ? '0' : t.toString(36);
};

export const leftKey = (left: Pick<NotebookHandoff, 'at' | 'text'>) =>
  `#left-${stamp(left.at)}-${wordsHash(left.text)}`;
export const beliefKey = (belief: Pick<NotebookBelief, 'born' | 'text'>) =>
  `#belief-${stamp(belief.born)}-${wordsHash(belief.text)}`;
export const answeredKey = (
  answered: Pick<NotebookAnswered, 'at' | 'prompt' | 'answer'>,
) =>
  `#answered-${stamp(answered.at)}-${wordsHash(`${answered.prompt}\n${answered.answer}`)}`;
export const dayItemKey = (day: string) => `#${day}`;

/** "1:26 to 1:56 am" (omitting duplicate am/pm when both fall in the same half). */
export function spanWords(
  start: string | null | undefined,
  end: string | null | undefined,
): string {
  const fmt = (iso: string) => clock(new Date(iso));
  if (!start || Number.isNaN(Date.parse(start))) return '';
  const from = fmt(start);
  if (!end || Number.isNaN(Date.parse(end))) return from;
  const to = fmt(end);
  const half = (s: string) => s.slice(-2);
  return `${half(from) === half(to) ? from.slice(0, -3) : from} to ${to}`;
}

export type LogEvent =
  | {
      type: 'hour';
      at: string;
      hour: NotebookHour;
      journal: NotebookJournal[];
      notes: { note: NotebookNote; thread: string }[];
    }
  | { type: 'journal'; at: string; entry: NotebookJournal }
  | { type: 'note'; at: string; note: NotebookNote; thread: string }
  | { type: 'left'; at: string; left: NotebookHandoff; key: string }
  | { type: 'answer'; at: string; answered: NotebookAnswered; key: string }
  | {
      type: 'belief';
      at: string;
      belief: NotebookBelief;
      from: number | null;
      to: number | null;
      key: string;
    }
  | { type: 'formed'; at: string; memories: NotebookMemory[] };

export type LogDay = { day: string; at: string; events: LogEvent[] };

const maybeTime = (iso: string | null | undefined): number | null => {
  const t = iso ? Date.parse(iso) : Number.NaN;
  return Number.isNaN(t) ? null : t;
};

/** Builds the 7 canonical Log event streams, sorted newest first. */
export function logEvents(
  life: NotebookLife,
  memories: readonly NotebookMemory[],
): LogEvent[] {
  const events: LogEvent[] = [];
  const threadOf = new Map<string, string>();
  for (const t of threads(life.notes)) {
    for (const n of t.notes) threadOf.set(n.id, t.id);
  }
  const hourIds = new Set(life.hours.map((h) => h.id));
  for (const hour of life.hours) {
    const at = hour.end ?? hour.start;
    if (!at) continue;
    const journal = life.journal.filter((e) => e.hour === hour.id);
    const notes = life.notes
      .filter((n) => n.hour === hour.id)
      .map((note) => ({ note, thread: threadOf.get(note.id) ?? note.id }));
    events.push({ type: 'hour', at, hour, journal, notes });
  }
  const inHour = (hour: string | undefined) => !!hour && hourIds.has(hour);
  for (const entry of life.journal) {
    if (!inHour(entry.hour) && entry.at)
      events.push({ type: 'journal', at: entry.at, entry });
  }
  for (const note of life.notes) {
    if (!inHour(note.hour) && note.at)
      events.push({
        type: 'note',
        at: note.at,
        note,
        thread: threadOf.get(note.id) ?? note.id,
      });
  }
  for (const left of life.handoffs) {
    if (left.at)
      events.push({ type: 'left', at: left.at, left, key: leftKey(left) });
  }
  for (const answered of life.questions.answered) {
    if (answered.at)
      events.push({
        type: 'answer',
        at: answered.at,
        answered,
        key: answeredKey(answered),
      });
  }
  for (const belief of life.beliefs) {
    for (const change of belief.history ?? []) {
      if (change.at)
        events.push({
          type: 'belief',
          at: change.at,
          belief,
          from: change.from,
          to: change.to,
          key: beliefKey(belief),
        });
    }
  }
  const formed = new Map<string, NotebookMemory[]>();
  for (const m of memories) {
    const t = maybeTime(m.born);
    if (t === null || m.state === 'archived') continue;
    const key = dayKey(new Date(t));
    const list = formed.get(key) ?? [];
    list.push(m);
    formed.set(key, list);
  }
  for (const list of formed.values()) {
    const sorted = [...list].sort(
      (a, b) => (maybeTime(b.born) ?? 0) - (maybeTime(a.born) ?? 0),
    );
    events.push({
      type: 'formed',
      at: sorted[0].born as string,
      memories: sorted,
    });
  }
  return events
    .filter((e) => maybeTime(e.at) !== null)
    .sort((a, b) => (maybeTime(b.at) ?? 0) - (maybeTime(a.at) ?? 0));
}

/** Groups `logEvents` into local days, newest day first. */
export function logDays(
  life: NotebookLife,
  memories: readonly NotebookMemory[],
): LogDay[] {
  const days: LogDay[] = [];
  for (const event of logEvents(life, memories)) {
    const day = dayKey(new Date(event.at));
    const last = days[days.length - 1];
    if (last && last.day === day) last.events.push(event);
    else days.push({ day, at: event.at, events: [event] });
  }
  return days;
}

/** One-line summary of a Log day: `"3 memories · 1 quiet hour"`. */
export function logDayWords(day: LogDay): string {
  const count = (type: LogEvent['type']) =>
    day.events.filter((e) => e.type === type).length;
  const formed = day.events
    .filter(
      (e): e is Extract<LogEvent, { type: 'formed' }> => e.type === 'formed',
    )
    .reduce((n, e) => n + e.memories.length, 0);
  const inHours = (fn: (e: Extract<LogEvent, { type: 'hour' }>) => number) =>
    day.events
      .filter(
        (e): e is Extract<LogEvent, { type: 'hour' }> => e.type === 'hour',
      )
      .reduce((sum, e) => sum + fn(e), 0);
  const said = (n: number, one: string, many: string) =>
    n ? `${n.toLocaleString('en-US')} ${n === 1 ? one : many}` : null;
  return [
    said(formed, 'memory', 'memories'),
    said(count('hour'), 'quiet hour', 'quiet hours'),
    said(
      count('journal') + inHours((e) => e.journal.length),
      'journal entry',
      'journal entries',
    ),
    said(count('note') + inHours((e) => e.notes.length), 'note', 'notes'),
    said(count('left'), 'note for later', 'notes for later'),
    said(count('answer'), 'answer', 'answers'),
    said(count('belief'), 'belief change', 'belief changes'),
  ]
    .filter(Boolean)
    .join(' · ');
}
