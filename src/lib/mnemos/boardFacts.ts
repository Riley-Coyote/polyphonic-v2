/**
 * "At a glance" board facts & sparkline math (ported from Polyphonic Desktop
 * `features/mnemos/glance/boardFacts.ts`).
 *
 * Pure with `now` passed explicitly so every computation is deterministic.
 */
import type {
  NotebookAnswered,
  NotebookBelief,
  NotebookHandoff,
  NotebookHour,
  NotebookLife,
  NotebookMemory,
  NotebookNote,
  NotebookQuestions,
} from './types';
import {
  ASK,
  ASK_ORDER,
  clock,
  countPerDay,
  dayKey,
  dayName,
  firstLine,
  kindWords,
  modelName,
  pictureName,
  shortDay,
  tagsOf,
  threads,
  trailSentence,
  waitingOnYou,
  type NoteThread,
} from './words';

const time = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : Number.NaN;
  return Number.isNaN(t) ? null : t;
};

/** One row on the newest day plate: a memory kept, or a quiet hour. */
export type DayRow = {
  key: string;
  at: number;
  time: string;
  tag: string | null;
  text: string;
  room: 'memories' | 'hours';
  item: string;
};

/** The newest day with something kept, and up to `DAY_ROWS` entries. */
export type DayKept = {
  key: string;
  name: string;
  kept: number;
  rows: DayRow[];
};

export const DAY_ROWS = 9;

/** The newest day the mind kept a memory or ran a quiet hour, newest first. */
export function newestDayKept(
  life: Pick<NotebookLife, 'hours' | 'identity'>,
  memories: readonly NotebookMemory[],
  now: Date = new Date(),
): DayKept | null {
  const days = new Map<string, { date: Date; rows: DayRow[]; kept: number }>();
  const ensureDay = (at: number) => {
    const date = new Date(at);
    const key = dayKey(date);
    let d = days.get(key);
    if (!d) {
      d = {
        date: new Date(date.getFullYear(), date.getMonth(), date.getDate()),
        rows: [],
        kept: 0,
      };
      days.set(key, d);
    }
    return d;
  };
  for (const m of memories) {
    const at = time(m.born);
    if (at === null || m.state === 'archived') continue;
    const d = ensureDay(at);
    d.kept += 1;
    d.rows.push({
      key: `m:${m.id}`,
      at,
      time: clock(new Date(at)),
      tag: tagsOf(m, life.identity.model)[0] ?? null,
      text: firstLine(m.content, 150),
      room: 'memories',
      item: m.id,
    });
  }
  for (const h of life.hours) {
    const at = time(h.start ?? h.end);
    if (at === null) continue;
    ensureDay(at).rows.push({
      key: `h:${h.id}`,
      at,
      time: clock(new Date(at)),
      tag: kindWords(h.kind),
      text: trailSentence(h),
      room: 'hours',
      item: h.id,
    });
  }
  const newestEntry = [...days.entries()].sort(
    ([, a], [, b]) => b.date.getTime() - a.date.getTime(),
  )[0];
  if (!newestEntry) return null;
  const [key, d] = newestEntry;
  return {
    key,
    name: dayName(d.date, now),
    kept: d.kept,
    rows: [...d.rows].sort((a, b) => b.at - a.at).slice(0, DAY_ROWS),
  };
}

/** Days the 6-month daily barcode sparkline spans (26 weeks = 182 days). */
export const STRIP_DAYS = 182;

/** One daily bin on the 6-month kept-memory barcode strip. */
export type StripDay = {
  key: string;
  date: Date;
  count: number;
};

/** 6-month daily barcode strip, oldest first, ending on `now`. */
export function stripOf(
  counts: ReadonlyMap<string, number>,
  now: Date = new Date(),
): StripDay[] {
  const out: StripDay[] = [];
  for (let back = STRIP_DAYS - 1; back >= 0; back--) {
    const date = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - back,
    );
    const key = dayKey(date);
    out.push({ key, date, count: counts.get(key) ?? 0 });
  }
  return out;
}

/** Month labels aligned to each month's first day along `strip`. */
export function monthMarks(
  strip: readonly StripDay[],
): { index: number; name: string }[] {
  return strip.flatMap((d, index) =>
    d.date.getDate() === 1
      ? [{ index, name: d.date.toLocaleString('en-US', { month: 'short' }) }]
      : [],
  );
}

/** Memory plate headline counts + 6-month daily kept barcode bins. */
export function memoryNumbers(
  life: Pick<NotebookLife, 'memory'>,
  memories: readonly NotebookMemory[],
  now: Date = new Date(),
) {
  const { states } = life.memory;
  const counts = countPerDay(memories.filter((m) => m.state !== 'archived'));
  const first =
    [...counts.entries()]
      .filter(([, n]) => n > 0)
      .map(([key]) => key)
      .sort()[0] ?? null;
  const since = first
    ? new Date(
        Number(first.slice(0, 4)),
        Number(first.slice(5, 7)) - 1,
        Number(first.slice(8, 10)),
      )
    : null;
  const strip = stripOf(counts, now);
  const maxDay = strip.reduce((hi, d) => Math.max(hi, d.count), 0);
  return {
    reach: states.active + states.dormant,
    awake: states.active,
    quiet: states.dormant,
    letGo: states.archived,
    days: [...counts.values()].filter((n) => n > 0).length,
    since: since ? shortDay(since, now) : null,
    strip,
    maxDay,
    months: monthMarks(strip),
  };
}

/** Beliefs ordered most firmly held first, then most recently revised/born. */
export function beliefsHeld(
  beliefs: readonly NotebookBelief[],
): NotebookBelief[] {
  const at = (b: NotebookBelief) => time(b.revised ?? b.born) ?? 0;
  return [...beliefs].sort(
    (a, b) => (b.confidence ?? 0) - (a.confidence ?? 0) || at(b) - at(a),
  );
}

/** One normalized confidence stick for the beliefs distribution barcode. */
export type BeliefStick = {
  id: string;
  text: string;
  confidence: number;
  pct: string;
};

/** Projects beliefs into sorted 0..1 distribution sticks (highest confidence first). */
export function beliefSticks(
  beliefs: readonly NotebookBelief[],
): BeliefStick[] {
  return beliefsHeld(beliefs).map((b, i) => {
    const confidence = Math.max(0, Math.min(1, b.confidence ?? 0));
    return {
      id: b.id ?? `belief-${i}`,
      text: b.text,
      confidence,
      pct: `${Math.round(confidence * 100)}%`,
    };
  });
}

const pct = (v: number | undefined) => `${Math.round((v ?? 0) * 100)}%`;

/** `"2, held at 58% to 84%"` (single belief: `"1, held at 84%"`). */
export function beliefsRange(list: readonly NotebookBelief[]): string {
  if (!list.length) return '0';
  const held = list.map((b) => b.confidence ?? 0);
  const lo = pct(Math.min(...held));
  const hi = pct(Math.max(...held));
  return `${list.length}, held at ${lo === hi ? hi : `${lo} to ${hi}`}`;
}

export const heldWords = (b: NotebookBelief): string =>
  `Held at ${pct(b.confidence)}`;

export type AskKindCount = {
  kind: string;
  count: number;
  title: string;
  description: string;
};

/** Open question counts grouped by kind in canonical `ASK_ORDER` (omitting zeros). */
export function asksByKind(q: NotebookQuestions): AskKindCount[] {
  return Object.entries(q.byKind)
    .filter(([, n]) => n > 0)
    .sort(([a], [b]) => (ASK_ORDER[a] ?? 9) - (ASK_ORDER[b] ?? 9))
    .map(([kind, count]) => ({
      kind,
      count,
      title: ASK[kind]?.[0] ?? kind,
      description: ASK[kind]?.[1] ?? '',
    }));
}

/** Most recently answered memory question, or `null`. */
export function latestAnswer(q: NotebookQuestions): NotebookAnswered | null {
  return newest(q.answered);
}

/** Threads whose last note is the agent's and ends in `?`. */
export function waitingNotes(notes: readonly NotebookNote[]): NoteThread[] {
  return waitingOnYou(threads(notes));
}

/** Latest `limit` notes left by the agent for the person (default 2, newest first). */
export function notesForPerson(
  notes: readonly NotebookNote[],
  limit = 2,
): NotebookNote[] {
  return notes
    .filter((n) => n.author === 'agent')
    .sort((a, b) => (time(b.at) ?? 0) - (time(a.at) ?? 0))
    .slice(0, limit);
}

/** Newest item of any list carrying `at`. */
export function newest<T extends { at?: string | null }>(
  list: readonly T[],
): T | null {
  return (
    [...list].sort((a, b) => (time(b.at) ?? 0) - (time(a.at) ?? 0))[0] ?? null
  );
}

/** Newest handoff note ("Carrying forward"), or `null`. */
export function latestHandoff(
  handoffs: readonly NotebookHandoff[],
): NotebookHandoff | null {
  return newest(handoffs);
}

/** Who left a handoff note: itself, or a colleague model. */
export function carriedBy(h: NotebookHandoff, ownModel: string): string {
  return !h.model || !ownModel || modelName(h.model) === modelName(ownModel)
    ? 'The note they left for later'
    : `Left by ${modelName(h.model)}, a colleague`;
}

/** One picture made in the mind's studio. */
export type Picture = {
  path: string;
  name: string;
  at: string | null;
  picture: string | null;
  hour: NotebookHour | null;
};

/** Every picture in the studio, newest first. */
export function picturesOf(
  life: Pick<NotebookLife, 'studio' | 'hours'>,
): Picture[] {
  return life.studio
    .filter((s) => Boolean(s.picture))
    .map((s) => ({
      path: s.path,
      name: pictureName(s.path),
      at: s.at,
      picture: s.picture,
      hour: life.hours.find((h) => h.made.includes(s.path)) ?? null,
    }))
    .sort((a, b) => (time(b.at) ?? 0) - (time(a.at) ?? 0));
}

/** Latest `limit` studio pictures ("Made lately", default 3). */
export function madeLately(
  life: Pick<NotebookLife, 'studio' | 'hours'>,
  limit = 3,
): Picture[] {
  return picturesOf(life).slice(0, limit);
}

/** Pictures created during a specific quiet hour, in the order listed. */
export function picturesMadeBy(
  life: Pick<NotebookLife, 'studio' | 'hours'>,
  hour: NotebookHour,
): Picture[] {
  const all = picturesOf(life);
  return hour.made
    .map((path) => all.find((p) => p.path === path))
    .filter((p): p is Picture => Boolean(p));
}

/** Clamped index step helper for keyboard navigation. */
export const stepTo = (index: number, delta: number, length: number): number =>
  length <= 0 ? 0 : Math.max(0, Math.min(length - 1, index + delta));
